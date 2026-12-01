/// <reference types="jest" />
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import type { Express } from 'express';
import Redis from 'ioredis';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * H-4: failed logins are limited per (IP, account) with a high per-account
 * ceiling, so an attacker cannot lock the real user out with a few attempts.
 * The app trusts one proxy hop so X-Forwarded-For simulates client IPs.
 */
const describeWithInfra =
  process.env.DATABASE_URL && process.env.JWT_SECRET && process.env.REDIS_HOST
    ? describe
    : describe.skip;

const PASSWORD = 'Password123';

describeWithInfra('Login lockout resistance (H-4)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const prefix = `lockout-${randomUUID().slice(0, 8)}-`;
  let seq = 0;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    (app.getHttpAdapter().getInstance() as Express).set('trust proxy', 1);
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    // One listening server: per-request ephemeral servers drop connections
    // under load (see src/auth/auth-session.spec.ts).
    await app.listen(0, '127.0.0.1');
    prisma = moduleRef.get(PrismaService);
    redis = new Redis({
      host: process.env.REDIS_HOST,
      port: Number(process.env.REDIS_PORT),
      password: process.env.REDIS_PASSWORD || undefined,
    });
  });

  beforeEach(async () => {
    const keys = await redis.keys('rate-limit:*');
    if (keys.length > 0) await redis.del(...keys);
  });

  afterAll(async () => {
    try {
      await prisma.user.deleteMany({
        where: { email: { startsWith: prefix } },
      });
    } finally {
      await redis?.quit();
      await app?.close();
    }
  });

  async function newUser() {
    const email = `${prefix}${++seq}@example.test`;
    await prisma.user.create({
      data: {
        email,
        fullName: 'Lockout Test',
        passwordHash: await bcrypt.hash(PASSWORD, 4),
      },
    });
    return email;
  }

  const http = () =>
    request(app.getHttpServer() as Parameters<typeof request>[0]);
  const login = (ip: string, email: string, password: string) =>
    http()
      .post('/api/v1/auth/mobile/login')
      .set('X-Forwarded-For', ip)
      .send({ email, password });

  it('lets the real user in from another IP after an attacker failed 20 times', async () => {
    const email = await newUser();
    for (const ip of ['203.0.113.1', '203.0.113.2']) {
      for (let i = 0; i < 10; i++) {
        await login(ip, email, 'wrong-password1').expect(401);
      }
    }
    // The old per-account limit (20 attempts) locked this account here.
    await login('198.51.100.20', email, PASSWORD).expect(200);
  });

  it('blocks the attacking IP for that account, even with the right password', async () => {
    const email = await newUser();
    for (let i = 0; i < 10; i++) {
      await login('203.0.113.3', email, 'wrong-password1').expect(401);
    }
    // Spread over time the per-route IP limit would allow this; the pair limit does not.
    await redis.del(...(await redis.keys('rate-limit:auth:*')));
    const blocked = await login('203.0.113.3', email, PASSWORD).expect(429);
    expect((blocked.body as { code?: string }).code).toBe('RATE_LIMITED');
    expect(blocked.headers['retry-after']).toBeDefined();
  });

  it('does not count successful logins and clears the pair after one', async () => {
    const email = await newUser();
    for (let i = 0; i < 9; i++) {
      await login('203.0.113.4', email, 'wrong-password1').expect(401);
    }
    await login('203.0.113.4', email, PASSWORD).expect(200);
    await redis.del(...(await redis.keys('rate-limit:auth:*')));
    // A fresh window for this source: nine more failures are still allowed.
    for (let i = 0; i < 9; i++) {
      await login('203.0.113.4', email, 'wrong-password1').expect(401);
    }
    await login('203.0.113.4', email, PASSWORD).expect(200);
  });

  it('applies the account ceiling to distributed guessing from many IPs', async () => {
    const email = await newUser();
    for (let ip = 1; ip <= 10; ip++) {
      for (let i = 0; i < 10; i++) {
        await login(`192.0.2.${ip}`, email, 'wrong-password1').expect(401);
      }
    }
    await login('198.51.100.99', email, PASSWORD).expect(429);
    // Emails never appear in Redis keys.
    const keys = await redis.keys('rate-limit:login-fail*');
    expect(keys.join(' ')).not.toContain(prefix);
  });
});

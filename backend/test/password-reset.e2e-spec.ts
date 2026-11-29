/// <reference types="jest" />
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import Redis from 'ioredis';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import {
  hashResetToken,
  PASSWORD_RESET_REQUESTED_EVENT,
  type PasswordResetRequestedEvent,
} from '../src/auth/password-reset';
import { PASSWORD_RESET_REQUEST_MESSAGE } from '../src/auth/password-reset.service';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { PrismaService } from '../src/prisma/prisma.service';

/** Forgot-password flow against real PostgreSQL and Redis. */
const describeWithInfra =
  process.env.DATABASE_URL && process.env.JWT_SECRET && process.env.REDIS_HOST
    ? describe
    : describe.skip;

const OLD_PASSWORD = 'Password123';
const NEW_PASSWORD = 'NewPassword456';

describeWithInfra('Password reset', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const prefix = `reset-${randomUUID().slice(0, 8)}-`;
  let seq = 0;
  const issued: PasswordResetRequestedEvent[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    prisma = moduleRef.get(PrismaService);
    // The raw token only exists in the event (and the email); capture it.
    moduleRef
      .get(EventEmitter2)
      .on(PASSWORD_RESET_REQUESTED_EVENT, (e: PasswordResetRequestedEvent) =>
        issued.push(e),
      );
    redis = new Redis({
      host: process.env.REDIS_HOST,
      port: Number(process.env.REDIS_PORT),
      password: process.env.REDIS_PASSWORD || undefined,
    });
  });

  beforeEach(async () => {
    issued.length = 0;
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

  const http = () =>
    request(app.getHttpServer() as Parameters<typeof request>[0]);

  async function newUser() {
    const email = `${prefix}${++seq}@example.test`;
    const user = await prisma.user.create({
      data: {
        email,
        fullName: 'Reset Test',
        passwordHash: await bcrypt.hash(OLD_PASSWORD, 4),
      },
    });
    return { id: user.id, email };
  }

  const ask = (email: string) =>
    http().post('/api/v1/auth/password-reset/request').send({ email });
  const confirm = (token: string, newPassword = NEW_PASSWORD) =>
    http()
      .post('/api/v1/auth/password-reset/confirm')
      .send({ token, newPassword });
  const login = (email: string, password: string) =>
    http().post('/api/v1/auth/mobile/login').send({ email, password });
  const tokenOf = (event: PasswordResetRequestedEvent) =>
    event.resetUrl.split('#')[1];

  it('answers the same for known and unknown addresses', async () => {
    const { email, id } = await newUser();
    const known = await ask(email.toUpperCase()).expect(200);
    const unknown = await ask(`${prefix}nobody@example.test`).expect(200);

    expect(known.body).toEqual({ message: PASSWORD_RESET_REQUEST_MESSAGE });
    expect(unknown.body).toEqual(known.body);
    expect(issued).toHaveLength(1);
    expect(issued[0].resetUrl).toMatch(/\/reset-password#[A-Za-z0-9_-]{43}$/);

    // Only the hash is stored; it expires in about an hour.
    const rows = await prisma.passwordResetToken.findMany({
      where: { userId: id },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).toBe(hashResetToken(tokenOf(issued[0])));
    const ttl = rows[0].expiresAt.getTime() - rows[0].createdAt.getTime();
    expect(ttl).toBeGreaterThan(59 * 60 * 1000);
    expect(ttl).toBeLessThanOrEqual(60 * 60 * 1000 + 1000);
  });

  it('sets the new password, signs out every session and works once', async () => {
    const { email } = await newUser();
    const session = await login(email, OLD_PASSWORD).expect(200);
    await ask(email).expect(200);
    const token = tokenOf(issued[0]);

    await confirm(token).expect(200);
    await login(email, OLD_PASSWORD).expect(401);
    await login(email, NEW_PASSWORD).expect(200);
    await http()
      .post('/api/v1/auth/mobile/refresh')
      .send({
        refreshToken: (session.body as { refreshToken: string }).refreshToken,
      })
      .expect(401);

    const reused = await confirm(token, 'Another789').expect(400);
    expect((reused.body as { code: string }).code).toBe('INVALID_RESET_TOKEN');
  });

  it('invalidates an older link when a new one is requested', async () => {
    const { email } = await newUser();
    await ask(email).expect(200);
    await ask(email).expect(200);
    const [first, second] = issued.map(tokenOf);

    await confirm(first).expect(400);
    await confirm(second).expect(200);
  });

  it('rejects expired and unknown links', async () => {
    const { email, id } = await newUser();
    await ask(email).expect(200);
    await prisma.passwordResetToken.updateMany({
      where: { userId: id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    await confirm(tokenOf(issued[0])).expect(400);
    await confirm('x'.repeat(43)).expect(400);
    await login(email, OLD_PASSWORD).expect(200);
  });

  it('sends at most five emails per address per hour without revealing it', async () => {
    const { email } = await newUser();
    for (let i = 0; i < 6; i++) {
      const res = await ask(email).expect(200);
      expect(res.body).toEqual({ message: PASSWORD_RESET_REQUEST_MESSAGE });
      // Stay under the per-IP auth limit (10 per minute per route).
      if (i === 4) await redis.del(...(await redis.keys('rate-limit:auth:*')));
    }
    expect(issued).toHaveLength(5);
  });

  it('applies the sign-up password rules', async () => {
    const { email } = await newUser();
    await ask(email).expect(200);
    const res = await confirm(tokenOf(issued[0]), 'short').expect(400);
    expect((res.body as { code: string }).code).toBe('VALIDATION_FAILED');
  });
});

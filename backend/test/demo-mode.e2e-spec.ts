/// <reference types="jest" />
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import Redis from 'ioredis';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { PrismaService } from '../src/prisma/prisma.service';

/** Public demo mode (DEMO_MODE=true) against real PostgreSQL and Redis. */
const describeWithInfra =
  process.env.DATABASE_URL && process.env.JWT_SECRET && process.env.REDIS_HOST
    ? describe
    : describe.skip;

describeWithInfra('Demo mode', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const original = process.env.DEMO_MODE;
  const email = `demo-e2e-${randomUUID().slice(0, 8)}@example.test`;
  let token = '';
  let workspaceId = '';
  let projectId = '';
  let membershipId = '';

  const http = () =>
    request(app.getHttpServer() as Parameters<typeof request>[0]);
  const auth = (req: request.Test) =>
    req.set('Authorization', `Bearer ${token}`);

  beforeAll(async () => {
    delete process.env.DEMO_MODE;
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
    // One listening server: per-request ephemeral servers drop connections
    // under load (see src/auth/auth-session.spec.ts).
    await app.listen(0, '127.0.0.1');
    prisma = moduleRef.get(PrismaService);
    redis = new Redis({
      host: process.env.REDIS_HOST,
      port: Number(process.env.REDIS_PORT),
      password: process.env.REDIS_PASSWORD || undefined,
    });
    const keys = await redis.keys('rate-limit:*');
    if (keys.length > 0) await redis.del(...keys);

    await http()
      .post('/api/v1/auth/register')
      .send({ email, password: 'Password123', fullName: 'Demo Test' })
      .expect(201);
    const login = await http()
      .post('/api/v1/auth/mobile/login')
      .send({ email, password: 'Password123' })
      .expect(200);
    token = (login.body as { accessToken: string }).accessToken;
    const ws = await auth(http().post('/api/v1/workspaces'))
      .send({ name: 'Demo test', slug: `demo-e2e-${randomUUID().slice(0, 8)}` })
      .expect(201);
    workspaceId = (ws.body as { id: string }).id;
    const project = await auth(
      http().post(`/api/v1/workspaces/${workspaceId}/projects`),
    )
      .send({ name: 'P1' })
      .expect(201);
    projectId = (project.body as { id: string }).id;
    const membership = await prisma.workspaceMembership.findFirstOrThrow({
      where: { workspaceId },
      select: { id: true },
    });
    membershipId = membership.id;
  });

  afterEach(() => {
    delete process.env.DEMO_MODE;
  });

  afterAll(async () => {
    try {
      if (workspaceId) {
        await prisma.task.deleteMany({ where: { workspaceId } });
        await prisma.project.deleteMany({ where: { workspaceId } });
        await prisma.workspace.deleteMany({ where: { id: workspaceId } });
      }
      await prisma.user.deleteMany({ where: { email } });
    } finally {
      if (original === undefined) delete process.env.DEMO_MODE;
      else process.env.DEMO_MODE = original;
      await redis?.quit();
      await app?.close();
    }
  });

  it('hides the demo accounts when demo mode is off', async () => {
    await http().get('/api/v1/demo').expect(404);
  });

  it('lists the demo accounts without signing in when demo mode is on', async () => {
    process.env.DEMO_MODE = 'true';
    const res = await http().get('/api/v1/demo').expect(200);
    const accounts = (res.body as { accounts: { role: string }[] }).accounts;
    expect(accounts.map((a) => a.role)).toEqual(['OWNER', 'MEMBER', 'VIEWER']);
  });

  it('refuses every restricted action in demo mode', async () => {
    process.env.DEMO_MODE = 'true';
    const ws = `/api/v1/workspaces/${workspaceId}`;
    // Sent one at a time, in order.
    const restricted: (() => request.Test)[] = [
      () => http().post('/api/v1/auth/password-reset/request').send({ email }),
      () =>
        http()
          .post('/api/v1/auth/password-reset/confirm')
          .send({ token: 'x', newPassword: 'Password456' }),
      () =>
        auth(http().patch('/api/v1/users/me')).send({ fullName: 'Changed' }),
      () =>
        auth(http().patch('/api/v1/users/me/password')).send({
          currentPassword: 'Password123',
          newPassword: 'Password456',
        }),
      () => auth(http().patch(ws)).send({ name: 'Renamed' }),
      () =>
        auth(http().patch(`${ws}/members/${membershipId}`)).send({
          role: 'ADMIN',
        }),
      () => auth(http().delete(`${ws}/members/${membershipId}`)),
      () => auth(http().delete(`${ws}/projects/${projectId}`)),
      () => auth(http().patch(`${ws}/risk-model`)).send({ enabled: false }),
      () => auth(http().post(`${ws}/risk-model/train`)),
      () => auth(http().post(`${ws}/risk-model/rollback`)),
    ];
    for (const [index, send] of restricted.entries()) {
      const res = await send();
      // The index names the failing request in the assertion message.
      expect({ index, status: res.status, body: res.body as unknown }).toEqual({
        index,
        status: 403,
        body: expect.objectContaining({ code: 'DEMO_RESTRICTED' }) as unknown,
      });
    }

    // Nothing changed.
    const user = await prisma.user.findFirstOrThrow({ where: { email } });
    expect(user.fullName).toBe('Demo Test');
    const project = await prisma.project.findUniqueOrThrow({
      where: { id: projectId },
    });
    expect(project.deletedAt).toBeNull();
  });

  it('still allows normal work in demo mode', async () => {
    process.env.DEMO_MODE = 'true';
    const ws = `/api/v1/workspaces/${workspaceId}`;
    await auth(http().post(`${ws}/tasks`))
      .send({ title: 'Try the demo', projectId })
      .expect(201);
    await auth(http().get(`${ws}/members`)).expect(200);
  });

  it('allows the same actions when demo mode is off', async () => {
    await auth(http().patch('/api/v1/users/me'))
      .send({ fullName: 'Changed' })
      .expect(200);
  });
});

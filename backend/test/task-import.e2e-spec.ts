/// <reference types="jest" />
/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { randomUUID } from 'crypto';
import Redis from 'ioredis';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { PrismaService } from '../src/prisma/prisma.service';
import { replayTaskEvents } from '../src/task-events/task-history';

/** CSV task import against real PostgreSQL: preview, import, permissions. */
const describeWithInfra =
  process.env.DATABASE_URL && process.env.JWT_SECRET && process.env.REDIS_HOST
    ? describe
    : describe.skip;

const PASSWORD = 'Password123';
const CSV =
  'Title,Status,Priority,Assignee,Due date,Created,Started,Completed\n' +
  'Write spec,Done,High,{owner},2026-11-10,2026-11-01,2026-11-02,2026-11-12\n' +
  'Fix login,In progress,,stranger@example.test,2026-12-20,2026-11-20,2026-11-21,\n' +
  'Broken row,Sleeping,,,,,,\n';

describeWithInfra('Task CSV import against PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const prefix = `import-${randomUUID().slice(0, 8)}-`;
  const tokens: Record<string, string> = {};
  let workspaceId: string;
  let projectId: string;
  let ownerEmail: string;

  const http = () => request(app.getHttpServer());
  const upload = (who: string, csv: string, query = '') =>
    http()
      .post(`/api/v1/workspaces/${workspaceId}/imports/tasks${query}`)
      .set({ Authorization: `Bearer ${tokens[who]}` })
      .field('projectId', projectId)
      .attach('file', Buffer.from(csv), 'tasks.csv');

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
    await app.listen(0, '127.0.0.1');
    prisma = moduleRef.get(PrismaService);
    redis = new Redis({
      host: process.env.REDIS_HOST,
      port: Number(process.env.REDIS_PORT),
      password: process.env.REDIS_PASSWORD || undefined,
    });
    const keys = await redis.keys('rate-limit:*');
    if (keys.length > 0) await redis.del(...keys);

    for (const who of ['owner', 'member']) {
      const email = `${prefix}${who}@example.test`;
      await prisma.user.create({
        data: {
          email,
          fullName: who,
          passwordHash: await bcrypt.hash(PASSWORD, 4),
        },
      });
      const login = await http()
        .post('/api/v1/auth/mobile/login')
        .send({ email, password: PASSWORD })
        .expect(200);
      tokens[who] = login.body.accessToken;
    }
    ownerEmail = `${prefix}owner@example.test`;
    workspaceId = (
      await http()
        .post('/api/v1/workspaces')
        .set({ Authorization: `Bearer ${tokens.owner}` })
        .send({ name: 'Team', slug: `${prefix}ws` })
        .expect(201)
    ).body.id;
    projectId = (
      await http()
        .post(`/api/v1/workspaces/${workspaceId}/projects`)
        .set({ Authorization: `Bearer ${tokens.owner}` })
        .send({ name: 'Project' })
        .expect(201)
    ).body.id;
    const member = await prisma.user.findUniqueOrThrow({
      where: { email: `${prefix}member@example.test` },
    });
    await prisma.workspaceMembership.create({
      data: {
        workspaceId,
        userId: member.id,
        role: 'MEMBER',
        status: 'ACTIVE',
        joinedAt: new Date(),
      },
    });
  });

  afterAll(async () => {
    try {
      if (workspaceId) {
        await prisma.task.deleteMany({ where: { workspaceId } });
        await prisma.auditLogEntry.deleteMany({ where: { workspaceId } });
        await prisma.workspaceMembership.deleteMany({ where: { workspaceId } });
        await prisma.project.deleteMany({ where: { workspaceId } });
        await prisma.workspace.deleteMany({ where: { id: workspaceId } });
      }
      await prisma.user.deleteMany({
        where: { email: { startsWith: prefix } },
      });
    } finally {
      await redis?.quit();
      await app?.close();
    }
  });

  it('previews without writing anything', async () => {
    const res = await upload(
      'owner',
      CSV.replace('{owner}', ownerEmail),
      '?dryRun=true',
    ).expect(201);
    expect(res.body).toMatchObject({
      imported: 0,
      summary: { rows: 3, valid: 2, invalid: 1, done: 1 },
      errors: [{ line: 4, message: expect.stringContaining('Sleeping') }],
    });
    expect(res.body.summary.unknownAssignees).toEqual([
      'stranger@example.test',
    ]);
    expect(await prisma.task.count({ where: { workspaceId } })).toBe(0);
  });

  it('imports valid rows with their dated history', async () => {
    const res = await upload(
      'owner',
      CSV.replace('{owner}', ownerEmail),
    ).expect(201);
    expect(res.body.imported).toBe(2);
    const tasks = await prisma.task.findMany({
      where: { workspaceId },
      include: { events: { orderBy: { seq: 'asc' } } },
      orderBy: { position: 'asc' },
    });
    expect(tasks.map((t) => [t.title, t.status])).toEqual([
      ['Write spec', 'DONE'],
      ['Fix login', 'IN_PROGRESS'],
    ]);
    const [done] = tasks;
    expect(done.createdAt.toISOString()).toBe('2026-11-01T00:00:00.000Z');
    expect(done.completedAt?.toISOString()).toBe('2026-11-12T00:00:00.000Z');
    expect(done.events.every((e) => e.source === 'IMPORT')).toBe(true);
    // The stored history replays to the stored task.
    const replayed = replayTaskEvents(
      done.events.map((e) => ({
        seq: e.seq,
        type: e.type,
        newValue: e.newValue as Record<string, unknown> | null,
        oldValue: e.oldValue as Record<string, unknown> | null,
        occurredAt: e.occurredAt,
      })),
    );
    expect(replayed).toMatchObject({
      status: 'DONE',
      assigneeId: done.assigneeId,
      completedAt: '2026-11-12T00:00:00.000Z',
    });
    expect(tasks[1].assigneeId).toBeNull(); // not a member
    const audit = await prisma.auditLogEntry.findFirst({
      where: { workspaceId, action: 'TASKS_IMPORTED' },
    });
    expect(audit?.metadata).toEqual({ imported: 2, skipped: 1 });
  });

  it('lets only owners and admins import', async () => {
    const res = await upload('member', CSV).expect(403);
    expect(res.body.message).toContain('owners and admins');
  });

  it('rejects files that cannot be imported', async () => {
    const res = await upload('owner', 'heading,status\nA,Open\n').expect(400);
    expect(res.body).toMatchObject({ code: 'IMPORT_FILE_INVALID' });
    await http()
      .post(`/api/v1/workspaces/${workspaceId}/imports/tasks`)
      .set({ Authorization: `Bearer ${tokens.owner}` })
      .field('projectId', projectId)
      .expect(400);
  });
});

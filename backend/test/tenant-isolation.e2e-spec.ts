/// <reference types="jest" />
/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment */
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import cookieParser from 'cookie-parser';
import { randomUUID } from 'crypto';
import Redis from 'ioredis';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Tenant isolation: two organisations on one server, each with its own
 * workspace. The owner of workspace B is a fully signed-in user with every
 * right in B, and tries to reach workspace A's data in three ways:
 *
 * 1. Directly: requests under /workspaces/<A>/... -> "not found" (every
 *    workspace route, including transfer, leave, delete and export).
 * 2. Through their own workspace: /workspaces/<B>/... with A's task,
 *    project, comment, membership or invitation ids -> "not found".
 * 3. By linking A's data into B: a task in B under A's project or assigned
 *    to A's owner -> refused.
 *
 * After every attempt, A's rows in the database are compared with a snapshot
 * taken before: nothing may have changed. Requires a migrated, disposable
 * PostgreSQL (DATABASE_URL), Redis (REDIS_HOST/REDIS_PORT) and JWT_SECRET.
 */
const describeWithInfra =
  process.env.DATABASE_URL && process.env.JWT_SECRET && process.env.REDIS_HOST
    ? describe
    : describe.skip;

const PASSWORD = 'Password123';

describeWithInfra('Tenant isolation between workspaces', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const runId = randomUUID().slice(0, 8);
  const prefix = `iso-${runId}-`;

  // Organisation A (the target) and organisation B (the one trying).
  const a = {} as Org;
  const b = {} as Org;
  let snapshotOfA: unknown;

  interface Org {
    userId: string;
    token: string;
    workspaceId: string;
    projectId: string;
    taskId: string;
    taskVersion: number;
    commentId: string;
    membershipId: string;
    invitationId: string;
  }

  const http = () => request(app.getHttpServer());
  const as = (org: Org) => ({ Authorization: `Bearer ${org.token}` });

  async function createOrg(label: string): Promise<Org> {
    const email = `${prefix}${label}@example.test`;
    const user = await prisma.user.create({
      data: {
        email,
        fullName: `Owner ${label}`,
        passwordHash: await bcrypt.hash(PASSWORD, 4),
      },
    });
    const login = await http()
      .post('/api/v1/auth/mobile/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    const org = { userId: user.id, token: login.body.accessToken } as Org;

    const ws = await http()
      .post('/api/v1/workspaces')
      .set(as(org))
      .send({ name: `Org ${label}`, slug: `${prefix}${label}` })
      .expect(201);
    org.workspaceId = ws.body.id;
    const base = `/api/v1/workspaces/${org.workspaceId}`;

    const project = await http()
      .post(`${base}/projects`)
      .set(as(org))
      .send({ name: `Project ${label}` })
      .expect(201);
    org.projectId = project.body.id;

    const task = await http()
      .post(`${base}/tasks`)
      .set(as(org))
      .send({ projectId: org.projectId, title: `Secret task ${label}` })
      .expect(201);
    org.taskId = task.body.id;
    org.taskVersion = task.body.version;

    const comment = await http()
      .post(`${base}/tasks/${org.taskId}/comments`)
      .set(as(org))
      .send({ body: `Secret comment ${label}` })
      .expect(201);
    org.commentId = comment.body.id;

    const invitation = await http()
      .post(`${base}/members/invite`)
      .set(as(org))
      .send({ email: `${prefix}${label}-invitee@example.test`, role: 'MEMBER' })
      .expect(201);
    org.invitationId = invitation.body.invitationId;

    const membership = await prisma.workspaceMembership.findUniqueOrThrow({
      where: {
        workspaceId_userId: {
          workspaceId: org.workspaceId,
          userId: org.userId,
        },
      },
    });
    org.membershipId = membership.id;
    return org;
  }

  /** Everything of workspace A that an attack could change. */
  const stateOfA = async () => ({
    workspace: await prisma.workspace.findUnique({
      where: { id: a.workspaceId },
    }),
    projects: await prisma.project.findMany({
      where: { workspaceId: a.workspaceId },
      orderBy: { id: 'asc' },
    }),
    tasks: await prisma.task.findMany({
      where: { workspaceId: a.workspaceId },
      orderBy: { id: 'asc' },
    }),
    comments: await prisma.comment.findMany({
      where: { task: { workspaceId: a.workspaceId } },
      orderBy: { id: 'asc' },
    }),
    memberships: await prisma.workspaceMembership.findMany({
      where: { workspaceId: a.workspaceId },
      orderBy: { id: 'asc' },
    }),
    invitations: await prisma.workspaceInvitation.findMany({
      where: { workspaceId: a.workspaceId },
      orderBy: { id: 'asc' },
    }),
  });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.use(cookieParser());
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

    Object.assign(a, await createOrg('a'));
    Object.assign(b, await createOrg('b'));
    snapshotOfA = await stateOfA();
  });

  beforeEach(async () => {
    // All requests come from 127.0.0.1; keep the real limiter, reset counters.
    const keys = await redis.keys('rate-limit:*');
    if (keys.length > 0) await redis.del(...keys);
  });

  afterEach(async () => {
    // Whatever a test tried, workspace A must be exactly as it was.
    expect(await stateOfA()).toEqual(snapshotOfA);
  });

  afterAll(async () => {
    try {
      // Children first: tasks reference projects, comments reference tasks.
      const workspaceIds = [a.workspaceId, b.workspaceId].filter(Boolean);
      const where = { workspaceId: { in: workspaceIds } };
      await prisma.comment.deleteMany({ where: { task: where } });
      await prisma.task.deleteMany({ where });
      await prisma.project.deleteMany({ where });
      await prisma.workspace.deleteMany({
        where: { id: { in: workspaceIds } },
      });
      await prisma.user.deleteMany({
        where: { email: { startsWith: prefix } },
      });
    } finally {
      await redis?.quit();
      await app?.close();
    }
  });

  it('does not list workspace A anywhere for B', async () => {
    const workspaces = await http()
      .get('/api/v1/workspaces')
      .set(as(b))
      .expect(200);
    const ids = (workspaces.body as { id: string }[]).map((w) => w.id);
    expect(ids).toContain(b.workspaceId);
    expect(ids).not.toContain(a.workspaceId);

    // B's own lists do not leak A's rows either.
    const base = `/api/v1/workspaces/${b.workspaceId}`;
    for (const path of [
      'projects',
      'tasks',
      'members',
      'invitations',
      'audit',
    ]) {
      const res = await http().get(`${base}/${path}`).set(as(b)).expect(200);
      const text = JSON.stringify(res.body);
      for (const id of [a.workspaceId, a.projectId, a.taskId, a.userId]) {
        expect(text).not.toContain(id);
      }
    }
  });

  it('answers "not found" to every request under workspace A', async () => {
    const base = `/api/v1/workspaces/${a.workspaceId}`;
    const attempts: [string, string, object?][] = [
      ['get', base],
      ['patch', base, { name: 'Taken over' }],
      ['get', `${base}/projects`],
      ['post', `${base}/projects`, { name: 'Planted' }],
      ['patch', `${base}/projects/${a.projectId}`, { name: 'Renamed' }],
      ['delete', `${base}/projects/${a.projectId}`],
      ['get', `${base}/tasks`],
      ['get', `${base}/tasks/${a.taskId}`],
      ['post', `${base}/tasks`, { projectId: a.projectId, title: 'Planted' }],
      [
        'patch',
        `${base}/tasks/${a.taskId}`,
        { title: 'Changed', version: a.taskVersion },
      ],
      ['delete', `${base}/tasks/${a.taskId}`],
      ['get', `${base}/tasks/${a.taskId}/comments`],
      ['post', `${base}/tasks/${a.taskId}/comments`, { body: 'Planted' }],
      ['delete', `${base}/tasks/${a.taskId}/comments/${a.commentId}`],
      ['get', `${base}/members`],
      [
        'post',
        `${base}/members/invite`,
        { email: `${prefix}spy@example.test`, role: 'ADMIN' },
      ],
      ['patch', `${base}/members/${a.membershipId}`, { role: 'VIEWER' }],
      ['delete', `${base}/members/${a.membershipId}`],
      ['get', `${base}/invitations`],
      ['delete', `${base}/invitations/${a.invitationId}`],
      ['post', `${base}/invitations/${a.invitationId}/resend`],
      ['get', `${base}/audit`],
      ['get', `${base}/risk-model`],
      ['patch', `${base}/risk-model`, { trainingEnabled: false }],
      ['post', `${base}/risk-model/train`],
      ['post', `${base}/risk-model/rollback`],
      ['post', `${base}/imports/tasks`],
      ['post', `${base}/members/${a.membershipId}/transfer-ownership`],
      ['post', `${base}/leave`],
      ['get', `${base}/exports/tasks`],
      ['delete', base, { confirmName: 'Org a' }],
    ];
    for (const [method, path, body] of attempts) {
      const req = (
        http() as unknown as Record<string, (p: string) => request.Test>
      )
        [method](path)
        .set(as(b));
      const res = await (body ? req.send(body) : req);
      expect({ method, path, status: res.status }).toEqual({
        method,
        path,
        status: 404,
      });
    }
  });

  it("refuses A's ids sent through B's own workspace", async () => {
    const base = `/api/v1/workspaces/${b.workspaceId}`;
    const attempts: [string, string, object?][] = [
      ['get', `${base}/tasks/${a.taskId}`],
      [
        'patch',
        `${base}/tasks/${a.taskId}`,
        { title: 'Changed', version: a.taskVersion },
      ],
      ['delete', `${base}/tasks/${a.taskId}`],
      ['get', `${base}/tasks/${a.taskId}/comments`],
      ['post', `${base}/tasks/${a.taskId}/comments`, { body: 'Planted' }],
      ['delete', `${base}/tasks/${a.taskId}/comments/${a.commentId}`],
      // A's comment under B's own task: the comment id alone is not enough.
      ['delete', `${base}/tasks/${b.taskId}/comments/${a.commentId}`],
      ['patch', `${base}/projects/${a.projectId}`, { name: 'Renamed' }],
      ['delete', `${base}/projects/${a.projectId}`],
      ['patch', `${base}/members/${a.membershipId}`, { role: 'VIEWER' }],
      ['delete', `${base}/members/${a.membershipId}`],
      ['delete', `${base}/invitations/${a.invitationId}`],
      ['post', `${base}/invitations/${a.invitationId}/resend`],
      // A's owner made owner of B through B's own address.
      ['post', `${base}/members/${a.membershipId}/transfer-ownership`],
    ];
    for (const [method, path, body] of attempts) {
      const req = (
        http() as unknown as Record<string, (p: string) => request.Test>
      )
        [method](path)
        .set(as(b));
      const res = await (body ? req.send(body) : req);
      expect({ method, path, status: res.status }).toEqual({
        method,
        path,
        status: 404,
      });
    }

    // Exporting B's tasks filtered by A's project returns none of A's tasks.
    const exported = await http()
      .get(`${base}/exports/tasks`)
      .query({ projectId: a.projectId })
      .set(as(b))
      .expect(200);
    expect(exported.text).not.toContain('Secret task a');

    // Filtering B's tasks by A's project returns nothing.
    const filtered = await http()
      .get(`${base}/tasks`)
      .query({ projectId: a.projectId })
      .set(as(b))
      .expect(200);
    expect(JSON.stringify(filtered.body)).not.toContain(a.taskId);
  });

  it("refuses to link A's project or people into B's tasks", async () => {
    const base = `/api/v1/workspaces/${b.workspaceId}`;
    const intoAProject = await http()
      .post(`${base}/tasks`)
      .set(as(b))
      .send({ projectId: a.projectId, title: 'In A project' });
    expect(intoAProject.status).toBe(404);

    // A's owner is not a member of B, so B cannot assign work to them,
    // neither on a new task nor on an existing one.
    const newTask = await http()
      .post(`${base}/tasks`)
      .set(as(b))
      .send({ projectId: b.projectId, title: 'For A', assigneeId: a.userId });
    expect(newTask.status).toBeGreaterThanOrEqual(400);
    expect(newTask.status).toBeLessThan(500);

    const current = await prisma.task.findUniqueOrThrow({
      where: { id: b.taskId },
    });
    const reassign = await http()
      .patch(`${base}/tasks/${b.taskId}`)
      .set(as(b))
      .send({ assigneeId: a.userId, version: current.version });
    expect(reassign.status).toBeGreaterThanOrEqual(400);
    expect(reassign.status).toBeLessThan(500);

    expect(
      await prisma.task.count({
        where: { workspaceId: b.workspaceId, assigneeId: a.userId },
      }),
    ).toBe(0);
  });
});

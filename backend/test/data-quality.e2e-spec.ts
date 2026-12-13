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
import { loadChecks, runChecks } from '../src/data-quality/data-quality';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * SQL data-quality checks (prisma/data-quality) against real PostgreSQL.
 *
 * 1. Real use through the API (status changes, reassignments, comments, a CSV
 *    import, removing a member, deleting a project) must leave every rule
 *    intact.
 * 2. Each check must catch its own kind of damage: the test breaks the data
 *    on purpose, expects that check to report it, and repairs the data.
 *
 * Checks are scoped to this suite's workspaces, so rows left by other suites
 * do not matter. Requires DATABASE_URL, REDIS_HOST/REDIS_PORT and JWT_SECRET.
 */
const describeWithInfra =
  process.env.DATABASE_URL && process.env.JWT_SECRET && process.env.REDIS_HOST
    ? describe
    : describe.skip;

const PASSWORD = 'Password123';

describeWithInfra('SQL data-quality checks', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const prefix = `dq-${randomUUID().slice(0, 8)}-`;
  const tokens: Record<string, string> = {};
  const users: Record<string, string> = {};
  let ws: string;
  let otherWs: string;
  let projectId: string;
  let doneTaskId: string;

  const http = () => request(app.getHttpServer());
  const as = (who: string) => ({ Authorization: `Bearer ${tokens[who]}` });
  const base = () => `/api/v1/workspaces/${ws}`;
  const check = async () => runChecks(prisma, { workspaceIds: [ws, otherWs] });

  async function newUser(label: string) {
    const email = `${prefix}${label}@example.test`;
    const user = await prisma.user.create({
      data: {
        email,
        fullName: `Person ${label}`,
        passwordHash: await bcrypt.hash(PASSWORD, 4),
      },
    });
    const login = await http()
      .post('/api/v1/auth/mobile/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    tokens[label] = login.body.accessToken;
    users[label] = user.id;
    return email;
  }

  async function newWorkspace(owner: string, slug: string) {
    const res = await http()
      .post('/api/v1/workspaces')
      .set(as(owner))
      .send({ name: slug, slug: `${prefix}${slug}` })
      .expect(201);
    return res.body.id as string;
  }

  async function update(taskId: string, change: object) {
    const { version } = await prisma.task.findUniqueOrThrow({
      where: { id: taskId },
    });
    await http()
      .patch(`${base()}/tasks/${taskId}`)
      .set(as('owner'))
      .send({ ...change, version })
      .expect(200);
  }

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

    const ownerEmail = await newUser('owner');
    const memberEmail = await newUser('member');
    await newUser('outsider');
    ws = await newWorkspace('owner', 'main');
    otherWs = await newWorkspace('outsider', 'other');

    // The member joins through a real invitation.
    const invite = await http()
      .post(`${base()}/members/invite`)
      .set(as('owner'))
      .send({ email: memberEmail, role: 'MEMBER' })
      .expect(201);
    const token = String(invite.body.acceptUrl).split('#')[1];
    await http()
      .post('/api/v1/invitations/accept')
      .set(as('member'))
      .send({ token })
      .expect((r) => expect([200, 201]).toContain(r.status));

    const project = await http()
      .post(`${base()}/projects`)
      .set(as('owner'))
      .send({ name: 'Website' })
      .expect(201);
    projectId = project.body.id;

    // A task that goes through a full life: assigned, rescheduled, done,
    // reopened, done again, commented.
    const done = await http()
      .post(`${base()}/tasks`)
      .set(as('owner'))
      .send({ projectId, title: 'Ship it', dueDate: '2027-01-10' })
      .expect(201);
    doneTaskId = done.body.id;
    await update(doneTaskId, { assigneeId: users.owner, priority: 3 });
    await update(doneTaskId, { status: 'IN_PROGRESS' });
    await update(doneTaskId, { dueDate: '2027-01-20T15:00:00.000Z' });
    await update(doneTaskId, { status: 'DONE' });
    await update(doneTaskId, { status: 'IN_REVIEW' });
    await update(doneTaskId, { status: 'DONE' });
    await http()
      .post(`${base()}/tasks/${doneTaskId}/comments`)
      .set(as('owner'))
      .send({ body: 'Released.' })
      .expect(201);

    // Work assigned to the member, who is then removed from the workspace.
    const membersWork = await http()
      .post(`${base()}/tasks`)
      .set(as('owner'))
      .send({ projectId, title: 'Member work', assigneeId: users.member })
      .expect(201);
    const membership = await prisma.workspaceMembership.findUniqueOrThrow({
      where: { workspaceId_userId: { workspaceId: ws, userId: users.member } },
    });
    await http()
      .delete(`${base()}/members/${membership.id}`)
      .set(as('owner'))
      .expect((r) => expect([200, 204]).toContain(r.status));
    expect(
      (
        await prisma.task.findUniqueOrThrow({
          where: { id: membersWork.body.id },
        })
      ).assigneeId,
    ).toBeNull();

    // Tasks with their whole history from a CSV file.
    await http()
      .post(`${base()}/imports/tasks`)
      .set(as('owner'))
      .field('projectId', projectId)
      .attach(
        'file',
        Buffer.from(
          'Title,Status,Priority,Assignee,Due date,Created,Started,Completed\n' +
            `Old spec,Done,High,${ownerEmail},2026-11-10,2026-11-01,2026-11-02,2026-11-12\n` +
            'Old bug,In progress,,,2026-12-20,2026-11-20,2026-11-21,\n',
        ),
        'tasks.csv',
      )
      .expect(201);

    // A project deleted with its tasks.
    const gone = await http()
      .post(`${base()}/projects`)
      .set(as('owner'))
      .send({ name: 'Cancelled' })
      .expect(201);
    const goneTask = await http()
      .post(`${base()}/tasks`)
      .set(as('owner'))
      .send({ projectId: gone.body.id, title: 'Never mind' })
      .expect(201);
    await http()
      .delete(`${base()}/projects/${gone.body.id}`)
      .set(as('owner'))
      .expect(200);
    await http()
      .get(`${base()}/tasks/${goneTask.body.id}`)
      .set(as('owner'))
      .expect(404);
  });

  beforeEach(async () => {
    const keys = await redis.keys('rate-limit:*');
    if (keys.length > 0) await redis.del(...keys);
  });

  afterAll(async () => {
    try {
      const where = { workspaceId: { in: [ws, otherWs].filter(Boolean) } };
      await prisma.comment.deleteMany({ where: { task: where } });
      await prisma.task.deleteMany({ where });
      await prisma.project.deleteMany({ where });
      await prisma.workspace.deleteMany({
        where: { id: { in: [ws, otherWs].filter(Boolean) } },
      });
      await prisma.user.deleteMany({
        where: { email: { startsWith: prefix } },
      });
    } finally {
      await redis?.quit();
      await app?.close();
    }
  });

  it('ships ten checks, each stating its rule', () => {
    const checks = loadChecks();
    expect(checks).toHaveLength(10);
    for (const c of checks) {
      expect(c.rule.length).toBeGreaterThan(10);
      expect(c.sql).toMatch(/^--/);
    }
  });

  it('finds nothing wrong after real use of the app', async () => {
    const results = await check();
    const broken = results.filter((r) => r.violations > 0);
    expect(broken).toEqual([]);
  });

  // Each case damages the data the way its rule forbids, then repairs it.
  const damage: [string, () => Promise<() => Promise<unknown>>][] = [
    [
      '01_task_project_in_other_workspace',
      async () => {
        await prisma.task.update({
          where: { id: doneTaskId },
          data: { workspaceId: otherWs },
        });
        return () =>
          prisma.task.update({
            where: { id: doneTaskId },
            data: { workspaceId: ws },
          });
      },
    ],
    [
      '02_task_event_in_other_workspace',
      async () => {
        const event = await prisma.taskEvent.findFirstOrThrow({
          where: { taskId: doneTaskId },
        });
        await prisma.taskEvent.update({
          where: { id: event.id },
          data: { workspaceId: otherWs },
        });
        return () =>
          prisma.taskEvent.update({
            where: { id: event.id },
            data: { workspaceId: ws },
          });
      },
    ],
    [
      '03_assignee_not_active_member',
      async () => {
        await prisma.$executeRaw`UPDATE "Task" SET "assigneeId" = ${users.outsider} WHERE id = ${doneTaskId}`;
        return () =>
          prisma.$executeRaw`UPDATE "Task" SET "assigneeId" = ${users.owner} WHERE id = ${doneTaskId}`;
      },
    ],
    [
      '04_done_and_completed_at_disagree',
      async () => {
        const { completedAt } = await prisma.task.findUniqueOrThrow({
          where: { id: doneTaskId },
        });
        await prisma.task.update({
          where: { id: doneTaskId },
          data: { completedAt: null },
        });
        return () =>
          prisma.task.update({
            where: { id: doneTaskId },
            data: { completedAt },
          });
      },
    ],
    [
      '05_impossible_timestamps',
      async () => {
        const { completedAt, createdAt } = await prisma.task.findUniqueOrThrow({
          where: { id: doneTaskId },
        });
        await prisma.task.update({
          where: { id: doneTaskId },
          data: { completedAt: new Date(createdAt.getTime() - 86_400_000) },
        });
        return () =>
          prisma.task.update({
            where: { id: doneTaskId },
            data: { completedAt },
          });
      },
    ],
    [
      '06_task_differs_from_its_history',
      async () => {
        // Changed behind the application's back: no event records it.
        await prisma.$executeRaw`UPDATE "Task" SET priority = priority + 1 WHERE id = ${doneTaskId}`;
        return () =>
          prisma.$executeRaw`UPDATE "Task" SET priority = priority - 1 WHERE id = ${doneTaskId}`;
      },
    ],
    [
      '07_live_task_in_deleted_project',
      async () => {
        await prisma.project.update({
          where: { id: projectId },
          data: { deletedAt: new Date() },
        });
        return () =>
          prisma.project.update({
            where: { id: projectId },
            data: { deletedAt: null },
          });
      },
    ],
    [
      '08_invalid_risk_prediction',
      async () => {
        const row = await prisma.riskAssessment.create({
          data: {
            taskId: doneTaskId,
            riskLevel: 'HIGH',
            riskScore: 1.7,
            factors: [],
            modelVersion: 'broken',
          },
        });
        return () => prisma.riskAssessment.delete({ where: { id: row.id } });
      },
    ],
    [
      '09_invitation_in_impossible_state',
      async () => {
        const invitation = await prisma.workspaceInvitation.findFirstOrThrow({
          where: { workspaceId: ws },
        });
        await prisma.workspaceInvitation.update({
          where: { id: invitation.id },
          data: { revokedAt: new Date() },
        });
        return () =>
          prisma.workspaceInvitation.update({
            where: { id: invitation.id },
            data: { revokedAt: invitation.revokedAt },
          });
      },
    ],
    [
      '10_workspace_without_active_owner',
      async () => {
        const where = {
          workspaceId_userId: { workspaceId: ws, userId: users.owner },
        };
        await prisma.workspaceMembership.update({
          where,
          data: { role: 'ADMIN' },
        });
        return () =>
          prisma.workspaceMembership.update({
            where,
            data: { role: 'OWNER' },
          });
      },
    ],
  ];

  it.each(damage)('%s catches its kind of damage', async (name, breakIt) => {
    const repair = await breakIt();
    try {
      const result = (await check()).find((r) => r.name === name);
      expect(result?.violations).toBeGreaterThan(0);
      expect(result?.sample.length).toBeGreaterThan(0);
    } finally {
      await repair();
    }
    // Repaired: the rule holds again.
    const after = (await check()).find((r) => r.name === name);
    expect(after?.violations).toBe(0);
  });

  it('cannot change data, even if a check tried to', async () => {
    const dir = `${process.cwd()}/test/support/data-quality-write`;
    await expect(runChecks(prisma, { dir })).rejects.toThrow(/read-only/i);
  });
});

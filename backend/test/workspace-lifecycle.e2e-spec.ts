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
import { runChecks } from '../src/data-quality/data-quality';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Workspace and account life cycle against real PostgreSQL: transferring
 * ownership, leaving, deleting a workspace, deleting an account, and the CSV
 * export. After each change the SQL data-quality checks must still pass.
 * Requires DATABASE_URL, REDIS_HOST/REDIS_PORT and JWT_SECRET.
 */
const describeWithInfra =
  process.env.DATABASE_URL && process.env.JWT_SECRET && process.env.REDIS_HOST
    ? describe
    : describe.skip;

const PASSWORD = 'Password123';

describeWithInfra('Workspace and account life cycle', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let redis: Redis;
  const prefix = `life-${randomUUID().slice(0, 8)}-`;
  let seq = 0;
  const workspaceIds: string[] = [];
  const userIds: string[] = [];

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  interface Person {
    id: string;
    email: string;
    token: string;
  }

  async function person(label: string): Promise<Person> {
    const email = `${prefix}${label}-${++seq}@example.test`;
    const user = await prisma.user.create({
      data: {
        email,
        fullName: `Person ${label}`,
        passwordHash: await bcrypt.hash(PASSWORD, 4),
      },
    });
    userIds.push(user.id);
    const login = await http()
      .post('/api/v1/auth/mobile/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    return { id: user.id, email, token: login.body.accessToken };
  }

  async function workspace(owner: Person, name = 'Life Team') {
    const res = await http()
      .post('/api/v1/workspaces')
      .set(auth(owner.token))
      .send({ name, slug: `${prefix}ws-${++seq}` })
      .expect(201);
    workspaceIds.push(res.body.id);
    return res.body.id as string;
  }

  async function join(
    workspaceId: string,
    who: Person,
    role: 'ADMIN' | 'MEMBER' | 'VIEWER' = 'MEMBER',
  ) {
    return prisma.workspaceMembership.create({
      data: {
        workspaceId,
        userId: who.id,
        role,
        status: 'ACTIVE',
        joinedAt: new Date(),
      },
    });
  }

  async function project(owner: Person, workspaceId: string, name = 'Web') {
    const res = await http()
      .post(`/api/v1/workspaces/${workspaceId}/projects`)
      .set(auth(owner.token))
      .send({ name })
      .expect(201);
    return res.body.id as string;
  }

  async function task(
    actor: Person,
    workspaceId: string,
    projectId: string,
    title: string,
    assigneeId?: string,
  ) {
    const res = await http()
      .post(`/api/v1/workspaces/${workspaceId}/tasks`)
      .set(auth(actor.token))
      .send({ projectId, title, ...(assigneeId && { assigneeId }) })
      .expect(201);
    return res.body.id as string;
  }

  const checksPass = async () => {
    const broken = (await runChecks(prisma, { workspaceIds })).filter(
      (r) => r.violations > 0,
    );
    expect(broken).toEqual([]);
  };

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
  });

  beforeEach(async () => {
    const keys = await redis.keys('rate-limit:*');
    if (keys.length > 0) await redis.del(...keys);
  });

  afterAll(async () => {
    try {
      const where = { workspaceId: { in: workspaceIds } };
      await prisma.comment.deleteMany({ where: { task: where } });
      await prisma.task.deleteMany({ where });
      await prisma.project.deleteMany({ where });
      await prisma.workspace.deleteMany({
        where: { id: { in: workspaceIds } },
      });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    } finally {
      await redis?.quit();
      await app?.close();
    }
  });

  describe('transferring ownership', () => {
    it('only the owner can do it, to another active member', async () => {
      const owner = await person('owner');
      const admin = await person('admin');
      const ws = await workspace(owner);
      const adminMembership = await join(ws, admin, 'ADMIN');
      const ownerMembership =
        await prisma.workspaceMembership.findUniqueOrThrow({
          where: { workspaceId_userId: { workspaceId: ws, userId: owner.id } },
        });
      const transfer = (actor: Person, membershipId: string) =>
        http()
          .post(
            `/api/v1/workspaces/${ws}/members/${membershipId}/transfer-ownership`,
          )
          .set(auth(actor.token));

      await transfer(admin, adminMembership.id).expect(403);
      const self = await transfer(owner, ownerMembership.id).expect(400);
      expect(self.body.code).toBe('OWNERSHIP_TRANSFER_TO_SELF');

      await transfer(owner, adminMembership.id).expect(201);
      const roles = await prisma.workspaceMembership.findMany({
        where: { workspaceId: ws },
        select: { userId: true, role: true },
      });
      expect(roles).toEqual(
        expect.arrayContaining([
          { userId: admin.id, role: 'OWNER' },
          { userId: owner.id, role: 'ADMIN' },
        ]),
      );
      // The former owner is an admin now and can leave.
      await http()
        .post(`/api/v1/workspaces/${ws}/leave`)
        .set(auth(owner.token))
        .expect(201);
      await checksPass();
    });
  });

  describe('leaving a workspace', () => {
    it("refuses the last owner and unassigns a leaving member's open tasks", async () => {
      const owner = await person('owner');
      const member = await person('member');
      const ws = await workspace(owner);
      await join(ws, member);
      const proj = await project(owner, ws);
      const taskId = await task(owner, ws, proj, 'Assigned work', member.id);

      const lastOwner = await http()
        .post(`/api/v1/workspaces/${ws}/leave`)
        .set(auth(owner.token))
        .expect(409);
      expect(lastOwner.body.code).toBe('LAST_OWNER_PROTECTION');

      await http()
        .post(`/api/v1/workspaces/${ws}/leave`)
        .set(auth(member.token))
        .expect(201);
      const after = await prisma.task.findUniqueOrThrow({
        where: { id: taskId },
      });
      expect(after.assigneeId).toBeNull();
      // Gone from the workspace: "not found" from now on.
      await http()
        .get(`/api/v1/workspaces/${ws}/projects`)
        .set(auth(member.token))
        .expect(404);
      await checksPass();
    });
  });

  describe('deleting a workspace', () => {
    it('needs the owner and the exact name, then removes all of its data', async () => {
      const owner = await person('owner');
      const admin = await person('admin');
      const ws = await workspace(owner, 'Delete Me');
      await join(ws, admin, 'ADMIN');
      const proj = await project(owner, ws);
      const taskId = await task(owner, ws, proj, 'Doomed');
      await http()
        .post(`/api/v1/workspaces/${ws}/tasks/${taskId}/comments`)
        .set(auth(owner.token))
        .send({ body: 'bye' })
        .expect(201);
      const other = await workspace(owner, 'Keep Me');
      const keptTask = await task(
        owner,
        other,
        await project(owner, other),
        'Kept',
      );

      const del = (who: Person, confirmName: string) =>
        http()
          .delete(`/api/v1/workspaces/${ws}`)
          .set(auth(who.token))
          .send({ confirmName });
      await del(admin, 'Delete Me').expect(403);
      const wrong = await del(owner, 'Delete me please').expect(400);
      expect(wrong.body.code).toBe('WORKSPACE_NAME_MISMATCH');
      await del(owner, ' Delete Me ').expect(200);

      expect(
        await prisma.workspace.findUnique({ where: { id: ws } }),
      ).toBeNull();
      expect(await prisma.task.count({ where: { workspaceId: ws } })).toBe(0);
      expect(await prisma.taskEvent.count({ where: { workspaceId: ws } })).toBe(
        0,
      );
      expect(await prisma.comment.count({ where: { taskId } })).toBe(0);
      expect(
        await prisma.workspaceMembership.count({ where: { workspaceId: ws } }),
      ).toBe(0);
      // Another workspace of the same owner is untouched.
      expect(
        await prisma.task.findUnique({ where: { id: keptTask } }),
      ).not.toBeNull();
      await http()
        .get(`/api/v1/workspaces/${ws}`)
        .set(auth(owner.token))
        .expect(404);
      await checksPass();
    });
  });

  describe('deleting an account', () => {
    it('is refused for the only owner of a workspace', async () => {
      const owner = await person('owner');
      await workspace(owner, 'Owned Alone');
      const res = await http()
        .delete('/api/v1/users/me')
        .set(auth(owner.token))
        .send({ password: PASSWORD })
        .expect(409);
      expect(res.body.code).toBe('SOLE_OWNER');
      expect(res.body.message).toContain('Owned Alone');
    });

    it('needs the password, then removes personal data and ends every session', async () => {
      const owner = await person('owner');
      const member = await person('member');
      const ws = await workspace(owner);
      await join(ws, member);
      const proj = await project(owner, ws);
      const taskId = await task(owner, ws, proj, 'For the member', member.id);
      await http()
        .post(`/api/v1/workspaces/${ws}/tasks/${taskId}/comments`)
        .set(auth(member.token))
        .send({ body: `${prefix}a comment` })
        .expect(201);

      await http()
        .delete('/api/v1/users/me')
        .set(auth(member.token))
        .send({ password: 'wrong-password-1' })
        .expect(401);
      await http()
        .delete('/api/v1/users/me')
        .set(auth(member.token))
        .send({ password: PASSWORD })
        .expect(200);

      const user = await prisma.user.findUniqueOrThrow({
        where: { id: member.id },
      });
      expect(user.email).not.toContain(prefix);
      expect(user.email).toMatch(/@deleted\.invalid$/);
      expect(user.fullName).toBe('Deleted user');
      expect(user.deletedAt).toBeInstanceOf(Date);
      expect(
        (await prisma.task.findUniqueOrThrow({ where: { id: taskId } }))
          .assigneeId,
      ).toBeNull();
      expect(
        await prisma.workspaceMembership.count({
          where: { userId: member.id },
        }),
      ).toBe(0);
      expect(
        await prisma.refreshToken.count({ where: { userId: member.id } }),
      ).toBe(0);
      // The comment stays, now by "Deleted user".
      const comments = await http()
        .get(`/api/v1/workspaces/${ws}/tasks/${taskId}/comments`)
        .set(auth(owner.token))
        .expect(200);
      expect(JSON.stringify(comments.body)).toContain('Deleted user');
      expect(JSON.stringify(comments.body)).not.toContain(member.email);
      // The old access token and the old password no longer work.
      await http().get('/api/v1/users/me').set(auth(member.token)).expect(401);
      await http()
        .post('/api/v1/auth/mobile/login')
        .send({ email: member.email, password: PASSWORD })
        .expect(401);
      await checksPass();
    });
  });

  describe('exporting tasks', () => {
    it('gives every member a CSV of live tasks, safe to open in a spreadsheet', async () => {
      const owner = await person('owner');
      const viewer = await person('viewer');
      const stranger = await person('stranger');
      const ws = await workspace(owner);
      await join(ws, viewer, 'VIEWER');
      const web = await project(owner, ws, 'Web');
      const app2 = await project(owner, ws, 'App');
      await task(owner, ws, web, '=HYPERLINK("http://evil")', owner.id);
      await task(owner, ws, app2, 'App task');
      const removed = await task(owner, ws, web, 'Removed task');
      await http()
        .delete(`/api/v1/workspaces/${ws}/tasks/${removed}`)
        .set(auth(owner.token))
        .expect((r) => expect([200, 204]).toContain(r.status));

      const all = await http()
        .get(`/api/v1/workspaces/${ws}/exports/tasks`)
        .set(auth(viewer.token))
        .expect(200);
      expect(all.headers['content-type']).toContain('text/csv');
      expect(all.headers['content-disposition']).toContain('attachment');
      const lines = all.text
        .replace(/^\uFEFF/, '')
        .trim()
        .split('\r\n');
      expect(lines[0]).toBe(
        'Project,Title,Description,Status,Priority,Assignee,Due date,Created,Started,Completed',
      );
      expect(lines).toHaveLength(3);
      expect(all.text).not.toContain('Removed task');
      expect(all.text).toContain(`"'=HYPERLINK(""http://evil"")"`);
      expect(all.text).toContain(owner.email);

      const one = await http()
        .get(`/api/v1/workspaces/${ws}/exports/tasks`)
        .query({ projectId: app2 })
        .set(auth(owner.token))
        .expect(200);
      expect(one.text).toContain('App task');
      expect(one.text).not.toContain('HYPERLINK');

      await http()
        .get(`/api/v1/workspaces/${ws}/exports/tasks`)
        .set(auth(stranger.token))
        .expect(404);
    });
  });
});

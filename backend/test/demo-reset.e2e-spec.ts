/// <reference types="jest" />
import { execFile } from 'child_process';
import { randomBytes } from 'crypto';
import { resolve } from 'path';
import { promisify } from 'util';
import { Queue } from 'bullmq';
import { Client } from 'pg';
import { RISK_MODEL_QUEUE } from '../src/risk-model/risk-model.queue';

/**
 * `demo:reset` deletes ALL data, so this suite runs the real command against
 * its own temporary database, never against the one in DATABASE_URL.
 */
const describeWithInfra =
  process.env.DATABASE_URL && process.env.JWT_SECRET && process.env.REDIS_HOST
    ? describe
    : describe.skip;

const run = promisify(execFile);
const BACKEND = resolve(__dirname, '..');

describeWithInfra('demo:reset', () => {
  const database = `demo_reset_${randomBytes(4).toString('hex')}`;
  const url = new URL(process.env.DATABASE_URL ?? 'postgresql://unused');
  url.pathname = `/${database}`;
  const env = {
    ...process.env,
    DATABASE_URL: url.toString(),
    DEMO_MODE: 'true',
  };
  let admin: Client;
  let db: Client;

  const reset = () =>
    run(
      process.execPath,
      [
        '-r',
        'ts-node/register/transpile-only',
        'src/cli/demo-workspace.ts',
        'reset',
        '--yes',
      ],
      { cwd: BACKEND, env },
    );
  const rows = async <T>(sql: string) => (await db.query(sql)).rows as T[];
  const state = async () => ({
    workspaces: await rows<{ slug: string }>('SELECT slug FROM "Workspace"'),
    users: (
      await rows<{ email: string }>('SELECT email FROM "User" ORDER BY email')
    ).map((u) => u.email),
    tasks: (await rows<{ n: number }>('SELECT count(*)::int n FROM "Task"'))[0]
      .n,
  });

  /** Queued training jobs, also of runs a later reset deletes. */
  const jobIds = new Set<string>();
  const rememberJobs = async () => {
    for (const { id } of await rows<{ id: string }>(
      'SELECT id FROM "RiskModelTraining"',
    )) {
      jobIds.add(`train-${id}`);
    }
  };

  beforeAll(async () => {
    admin = new Client({ connectionString: process.env.DATABASE_URL });
    await admin.connect();
    await admin.query(`CREATE DATABASE "${database}"`);
    await run('npx', ['prisma', 'migrate', 'deploy'], { cwd: BACKEND, env });
    db = new Client({ connectionString: url.toString() });
    await db.connect();
  }, 60_000);

  afterAll(async () => {
    // Training jobs of the temporary workspaces must not reach other suites.
    if (db) await rememberJobs();
    const queue = new Queue(RISK_MODEL_QUEUE, {
      connection: {
        host: process.env.REDIS_HOST,
        port: Number(process.env.REDIS_PORT),
        password: process.env.REDIS_PASSWORD || undefined,
      },
    });
    for (const id of jobIds) await queue.remove(id);
    await queue.close();
    await db?.end();
    await admin.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
    await admin.end();
  }, 60_000);

  it('replaces all data, and keeps the old data when it fails', async () => {
    await reset();
    await rememberJobs();
    const first = await state();
    expect(first.workspaces).toHaveLength(1);
    expect(first.tasks).toBeGreaterThan(1000);
    expect(first.users).toEqual(
      expect.arrayContaining([
        'owner@demo.test',
        'member@demo.test',
        'viewer@demo.test',
        'alex.rivera@demo.taskflow.invalid',
      ]),
    );
    expect(first.users).toHaveLength(8);

    // A visitor's leftovers, including rows that block a plain delete.
    await db.query(`INSERT INTO "User" (id, email, "fullName", "passwordHash", "updatedAt")
      VALUES ('visitor', 'visitor@example.test', 'Visitor', 'x', now())`);
    await db.query(`UPDATE "Comment" SET "authorId" = 'visitor'
      WHERE id = (SELECT id FROM "Comment" LIMIT 1)`);

    await reset();
    await rememberJobs();
    const second = await state();
    expect(second.workspaces).toHaveLength(1);
    expect(second.workspaces).not.toEqual(first.workspaces);
    expect(second.users).toEqual(first.users);
    expect(second.tasks).toBe(first.tasks);

    // Fail late, while the new comments are written.
    await db.query(`CREATE FUNCTION fail() RETURNS trigger LANGUAGE plpgsql
      AS $$ BEGIN RAISE EXCEPTION 'simulated failure'; END $$`);
    await db.query(`CREATE TRIGGER fail BEFORE INSERT ON "Comment"
      FOR EACH ROW EXECUTE FUNCTION fail()`);
    await expect(reset()).rejects.toMatchObject({ code: 1 });
    expect(await state()).toEqual(second);
  }, 120_000);
});

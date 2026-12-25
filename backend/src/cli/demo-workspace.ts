/**
 * Operator command for the optional "Demo data" workspace.
 *
 *   docker compose exec backend npm run demo:create -- you@example.com
 *   docker compose exec backend npm run demo:remove -- <workspace-slug>
 *   docker compose exec backend npm run demo:reset -- --yes
 *
 * create: adds a workspace marked as demo data to the given account, with
 * five sample teammates (they cannot sign in), two projects and about five
 * months of synthetic task history, then queues risk-model training on the
 * running backend. Predictions appear once training has finished (usually
 * well under a minute). The synthetic data and its model say nothing about
 * accuracy on real work.
 *
 * remove: deletes a demo workspace (only workspaces marked as demo data).
 *
 * reset: for the public demo server only (DEMO_MODE=true). Deletes ALL data
 * and recreates the shared demo accounts with a fresh demo workspace. Run it
 * nightly from cron. It is all or nothing: if it fails, the old data stays.
 */
import { randomBytes, randomUUID } from 'crypto';
import * as bcrypt from 'bcrypt';
import type { Prisma } from '@prisma/client';
import { Queue } from 'bullmq';
import { addDemoComments, demoActivity } from '../demo/demo-activity';
import { DEMO_PROJECTS, generateDemoHistory } from '../demo/demo-history';
import { DEMO_ACCOUNTS, DEMO_PASSWORD, isDemoMode } from '../demo/demo-mode';
import { writeTasksWithHistory } from '../imports/write-history';
import { PrismaService } from '../prisma/prisma.service';
import {
  RISK_MODEL_QUEUE,
  RISK_MODEL_TRAIN_JOB,
} from '../risk-model/risk-model.queue';

const TEAMMATES = [
  'Alex Rivera',
  'Sam Okafor',
  'Mia Lindqvist',
  'Noah Kimura',
  'Lea Duarte',
];
const PROJECTS = DEMO_PROJECTS.map((p) => p.name);

type Role = 'OWNER' | 'ADMIN' | 'MEMBER' | 'VIEWER';

interface SeededIds {
  workspaceId: string;
  teammates: { id: string; email: string }[];
}

/**
 * Creates the demo workspace for `ownerId` and queues its model training.
 * `members` join with their role; MEMBERs also get synthetic tasks. The hooks
 * run in the same transaction, before and after the workspace is written.
 */
async function seedWorkspace(
  prisma: PrismaService,
  ownerId: string,
  members: { userId: string; role: Role }[] = [],
  hooks: {
    before?: (tx: Prisma.TransactionClient) => Promise<void>;
    after?: (tx: Prisma.TransactionClient, ids: SeededIds) => Promise<void>;
  } = {},
): Promise<string> {
  const tag = randomBytes(3).toString('hex');
  const now = new Date();
  // Unusable password and disabled: sample teammates can never sign in.
  const unusable = await bcrypt.hash(randomBytes(32).toString('hex'), 10);
  const teammateIds = TEAMMATES.map(() => randomUUID());
  const memberAssignees = members
    .filter((m) => m.role === 'MEMBER')
    .map((m) => m.userId);
  // The first teammate stays the overloaded one; real members come next.
  const assigneeIds = [
    teammateIds[0],
    ...memberAssignees,
    ...teammateIds.slice(1),
  ];
  const workspaceId = randomUUID();
  const projectIds = PROJECTS.map(() => randomUUID());
  const history = generateDemoHistory({
    now,
    days: 150,
    tasksPerDay: 12,
    assigneeIds,
    projects: PROJECTS.length,
    seed: parseInt(tag, 16),
  });
  const comments = addDemoComments(history, {
    now,
    seed: parseInt(tag, 16),
    authorIds: [ownerId, ...assigneeIds],
  });
  // Readable addresses (alex.rivera@…); the tag is added only when another
  // demo workspace on this server already uses them. .invalid is reserved and
  // never routable, so no email can reach them.
  const plainEmails = TEAMMATES.map(
    (name) =>
      `${name.toLowerCase().replace(/\s+/g, '.')}@demo.taskflow.invalid`,
  );
  const emailsTaken = await prisma.user.count({
    where: { email: { in: plainEmails } },
  });
  const emails = emailsTaken
    ? plainEmails.map((email) => email.replace('@', `.${tag}@`))
    : plainEmails;

  await prisma.$transaction(
    async (tx) => {
      await hooks.before?.(tx);
      await tx.user.createMany({
        data: TEAMMATES.map((name, i) => ({
          id: teammateIds[i],
          email: emails[i],
          fullName: `${name} (demo)`,
          passwordHash: unusable,
          disabledAt: now,
        })),
      });
      await tx.workspace.create({
        data: {
          id: workspaceId,
          name: 'Demo data · Sample team',
          slug: `demo-${tag}`,
          timezone: 'UTC',
          isDemo: true,
          riskTrainingEnabled: true,
          riskTrainingEnabledAt: now,
        },
      });
      await tx.workspaceMembership.createMany({
        data: [
          {
            workspaceId,
            userId: ownerId,
            role: 'OWNER',
            status: 'ACTIVE',
            joinedAt: now,
          },
          ...members.map(({ userId, role }) => ({
            workspaceId,
            userId,
            role,
            status: 'ACTIVE' as const,
            joinedAt: now,
          })),
          ...teammateIds.map((userId) => ({
            workspaceId,
            userId,
            role: 'MEMBER' as const,
            status: 'ACTIVE' as const,
            joinedAt: now,
          })),
        ],
      });
      await tx.project.createMany({
        data: PROJECTS.map((name, i) => ({
          id: projectIds[i],
          workspaceId,
          name,
          description: 'Sample project with synthetic tasks (demo data).',
        })),
      });

      const taskIds = await writeTasksWithHistory(
        tx,
        workspaceId,
        null,
        history.map(({ projectIndex, ...task }) => ({
          ...task,
          projectId: projectIds[projectIndex],
        })),
      );
      await tx.comment.createMany({
        data: comments.map((c) => ({
          id: c.id,
          taskId: taskIds[c.taskIndex],
          authorId: c.authorId,
          body: c.body,
          createdAt: c.createdAt,
        })),
      });
      await tx.auditLogEntry.createMany({
        data: demoActivity(history, taskIds, comments, {
          now,
          days: 3,
          fallbackActorId: ownerId,
        }).map((entry) => ({ ...entry, workspaceId })),
      });
      await hooks.after?.(tx, {
        workspaceId,
        teammates: teammateIds.map((id, i) => ({ id, email: plainEmails[i] })),
      });
    },
    // Generous: a 1 GB server needs over two minutes for about 1,800 tasks.
    { maxWait: 60_000, timeout: 600_000 },
  );

  // Train on the running backend's queue, exactly like a manual run.
  const run = await prisma.riskModelTraining.create({
    data: { workspaceId, trigger: 'MANUAL', requestedById: ownerId },
  });
  const queue = new Queue(RISK_MODEL_QUEUE, {
    connection: {
      host: process.env.REDIS_HOST,
      port: Number(process.env.REDIS_PORT),
      password: process.env.REDIS_PASSWORD || undefined,
    },
  });
  try {
    await queue.add(
      RISK_MODEL_TRAIN_JOB,
      { workspaceId, runId: run.id },
      {
        jobId: `train-${run.id}`,
        attempts: 1,
        removeOnComplete: { age: 7 * 24 * 3600, count: 1000 },
        removeOnFail: { age: 30 * 24 * 3600, count: 1000 },
      },
    );
  } finally {
    await queue.close();
  }

  console.log(
    `Demo workspace created: "Demo data · Sample team" (/w/demo-${tag}) with ${history.length} synthetic tasks.`,
  );
  console.log(
    'Risk-model training is queued; predictions appear on the board when it finishes.',
  );
  return `demo-${tag}`;
}

async function create(prisma: PrismaService, email: string): Promise<number> {
  const owner = await prisma.user.findFirst({
    where: { email, deletedAt: null, disabledAt: null },
    select: { id: true },
  });
  if (!owner) {
    console.error(`No active account with the email ${email}.`);
    return 1;
  }
  const slug = await seedWorkspace(prisma, owner.id);
  console.log(`Remove it later with: npm run demo:remove -- ${slug}`);
  return 0;
}

async function reset(prisma: PrismaService, confirm: string): Promise<number> {
  // Two locks, because this deletes everything: demo mode and an explicit flag.
  if (!isDemoMode()) {
    console.error(
      'demo:reset deletes ALL data and only runs when DEMO_MODE=true (public demo servers).',
    );
    return 1;
  }
  if (confirm !== '--yes') {
    console.error('Run it as: npm run demo:reset -- --yes');
    return 2;
  }
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const accounts = DEMO_ACCOUNTS.map((account) => ({
    ...account,
    id: randomUUID(),
  }));
  // The new data is written next to the old, which is deleted at the very end
  // of the same transaction. Visitors keep a working demo meanwhile, and a
  // reset that fails halfway changes nothing.
  await seedWorkspace(
    prisma,
    accounts[0].id,
    accounts.slice(1).map(({ id, role }) => ({ userId: id, role })),
    {
      before: async (tx) => {
        await tx.user.createMany({
          data: accounts.map(({ id, fullName }) => ({
            id,
            // Temporary: the old account still holds the real address.
            email: `${id}@demo.taskflow.invalid`,
            fullName,
            passwordHash,
          })),
        });
      },
      after: async (tx, { workspaceId, teammates }) => {
        const newUsers = [...accounts, ...teammates];
        // Tasks and comments first: they block deleting projects and users.
        // Everything else goes with its workspace or user (onDelete: Cascade).
        const old = { workspaceId: { not: workspaceId } };
        await tx.comment.deleteMany({ where: { task: old } });
        await tx.task.deleteMany({ where: old });
        await tx.workspace.deleteMany({ where: { id: { not: workspaceId } } });
        await tx.user.deleteMany({
          where: { id: { notIn: newUsers.map((u) => u.id) } },
        });
        for (const { id, email } of newUsers) {
          await tx.user.update({ where: { id }, data: { email } });
        }
      },
    },
  );
  console.log(
    `Demo reset done: ${DEMO_ACCOUNTS.map((a) => a.email).join(', ')}.`,
  );
  return 0;
}

async function remove(prisma: PrismaService, slug: string): Promise<number> {
  const workspace = await prisma.workspace.findFirst({
    where: { slug, deletedAt: null },
    select: { id: true, isDemo: true },
  });
  if (!workspace) {
    console.error(`No workspace with the address ${slug}.`);
    return 1;
  }
  if (!workspace.isDemo) {
    console.error(`${slug} is not a demo workspace; it was left unchanged.`);
    return 1;
  }
  const teammates = await prisma.workspaceMembership.findMany({
    where: {
      workspaceId: workspace.id,
      user: { email: { endsWith: '@demo.taskflow.invalid' } },
    },
    select: { userId: true },
  });
  await prisma.$transaction([
    // Same soft delete as elsewhere; the model is pruned by the nightly job.
    prisma.workspace.update({
      where: { id: workspace.id },
      data: { deletedAt: new Date(), riskTrainingEnabled: false },
    }),
    prisma.user.updateMany({
      where: { id: { in: teammates.map((t) => t.userId) } },
      data: { deletedAt: new Date() },
    }),
  ]);
  console.log(`Demo workspace ${slug} removed.`);
  return 0;
}

async function main(): Promise<number> {
  const [command, arg] = process.argv.slice(2);
  const known = ['create', 'remove', 'reset'];
  if (!known.includes(command) || (command !== 'reset' && !arg)) {
    console.error(
      'Usage: npm run demo:create -- <owner email>\n       npm run demo:remove -- <workspace slug>\n       npm run demo:reset -- --yes   (DEMO_MODE=true only; deletes all data)',
    );
    return 2;
  }
  const prisma = new PrismaService();
  try {
    if (command === 'reset') return await reset(prisma, arg ?? '');
    return command === 'create'
      ? await create(prisma, arg.trim().toLowerCase())
      : await remove(prisma, arg.trim());
  } finally {
    await prisma.onModuleDestroy();
  }
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(
      'The demo command failed:',
      error instanceof Error ? error.message : error,
    );
    process.exit(1);
  },
);

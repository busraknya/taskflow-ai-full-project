/**
 * Operator command for the optional "Demo data" workspace.
 *
 *   docker compose exec backend npm run demo:create -- you@example.com
 *   docker compose exec backend npm run demo:remove -- <workspace-slug>
 *
 * create: adds a workspace marked as demo data to the given account, with
 * five sample teammates (they cannot sign in), two projects and about five
 * months of synthetic task history, then queues risk-model training on the
 * running backend. Predictions appear once training has finished (usually
 * well under a minute). The synthetic data and its model say nothing about
 * accuracy on real work.
 *
 * remove: deletes a demo workspace (only workspaces marked as demo data).
 */
import { randomBytes, randomUUID } from 'crypto';
import * as bcrypt from 'bcrypt';
import { Queue } from 'bullmq';
import { generateDemoHistory } from '../demo/demo-history';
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
const PROJECTS = ['Website relaunch', 'Mobile app'];

async function create(prisma: PrismaService, email: string): Promise<number> {
  const owner = await prisma.user.findFirst({
    where: { email, deletedAt: null, disabledAt: null },
    select: { id: true },
  });
  if (!owner) {
    console.error(`No active account with the email ${email}.`);
    return 1;
  }

  const tag = randomBytes(3).toString('hex');
  const now = new Date();
  // Unusable password and disabled: sample teammates can never sign in.
  const unusable = await bcrypt.hash(randomBytes(32).toString('hex'), 10);
  const teammateIds = TEAMMATES.map(() => randomUUID());
  const workspaceId = randomUUID();
  const projectIds = PROJECTS.map(() => randomUUID());
  const history = generateDemoHistory({
    now,
    days: 150,
    tasksPerDay: 12,
    assigneeIds: teammateIds,
    projects: PROJECTS.length,
    seed: parseInt(tag, 16),
  });

  await prisma.$transaction(
    async (tx) => {
      await tx.user.createMany({
        data: TEAMMATES.map((name, i) => ({
          id: teammateIds[i],
          // .invalid is reserved and never routable: no email can reach it.
          email: `demo-${tag}-${i + 1}@demo.taskflow.invalid`,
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
            userId: owner.id,
            role: 'OWNER',
            status: 'ACTIVE',
            joinedAt: now,
          },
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

      await writeTasksWithHistory(
        tx,
        workspaceId,
        null,
        history.map(({ projectIndex, ...task }) => ({
          ...task,
          projectId: projectIds[projectIndex],
        })),
      );
    },
    { timeout: 120_000 },
  );

  // Train on the running backend's queue, exactly like a manual run.
  const run = await prisma.riskModelTraining.create({
    data: { workspaceId, trigger: 'MANUAL', requestedById: owner.id },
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
  console.log(`Remove it later with: npm run demo:remove -- demo-${tag}`);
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
  if ((command !== 'create' && command !== 'remove') || !arg) {
    console.error(
      'Usage: npm run demo:create -- <owner email>\n       npm run demo:remove -- <workspace slug>',
    );
    return 2;
  }
  const prisma = new PrismaService();
  try {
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

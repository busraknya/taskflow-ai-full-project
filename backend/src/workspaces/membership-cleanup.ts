import type { Prisma } from '@prisma/client';
import { toEventRows } from '../task-events/task-history';

/**
 * Unassigns the person's open tasks in one workspace, as ASSIGNEE_CHANGED
 * events so the task history (and the risk model) stays exact. Used when a
 * member is removed, leaves, or deletes their account. Run it inside the
 * transaction that ends the membership.
 */
export async function unassignOpenTasks(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  userId: string,
  actorId: string | null,
): Promise<number> {
  const tasks = await tx.task.findMany({
    where: { workspaceId, assigneeId: userId, deletedAt: null },
    select: { id: true },
  });
  if (tasks.length === 0) return 0;
  const ids = tasks.map((t) => t.id);
  await tx.task.updateMany({
    where: { id: { in: ids }, assigneeId: userId },
    data: { assigneeId: null, version: { increment: 1 } },
  });
  const occurredAt = new Date();
  await tx.taskEvent.createMany({
    data: ids.flatMap((taskId) =>
      toEventRows(
        [
          {
            type: 'ASSIGNEE_CHANGED',
            oldValue: { assigneeId: userId },
            newValue: { assigneeId: null },
          },
        ],
        { workspaceId, taskId, actorId, occurredAt },
      ),
    ),
  });
  return ids.length;
}

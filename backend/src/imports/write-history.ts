/**
 * Writes tasks together with their full event history, in insert order so
 * each task's events keep their sequence. Shared by the CSV import and the
 * demo workspace command. Events are marked as IMPORT.
 */
import type { Prisma, TaskEventType } from '@prisma/client';
import { randomUUID } from 'crypto';
import {
  diffTaskState,
  type TaskHistoryState,
} from '../task-events/task-history';

export interface HistoryEvent {
  type: TaskEventType;
  oldValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
  occurredAt: Date;
}

export interface HistoryTask {
  projectId: string;
  title: string;
  description: string | null;
  createdAt: Date;
  /** State after the last event. */
  state: TaskHistoryState;
  events: HistoryEvent[];
}

const CHUNK = 2000;
const json = (v: Record<string, unknown> | null) =>
  (v ?? undefined) as Prisma.InputJsonValue | undefined;

export async function writeTasksWithHistory(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  actorId: string | null,
  tasks: readonly HistoryTask[],
  firstPosition = 0,
): Promise<string[]> {
  const ids = tasks.map(() => randomUUID());
  for (let i = 0; i < tasks.length; i += CHUNK) {
    await tx.task.createMany({
      data: tasks.slice(i, i + CHUNK).map((t, k) => ({
        id: ids[i + k],
        workspaceId,
        projectId: t.projectId,
        title: t.title,
        description: t.description,
        status: t.state.status as Prisma.TaskCreateManyInput['status'],
        priority: t.state.priority,
        position: firstPosition + i + k,
        assigneeId: t.state.assigneeId,
        dueDate: t.state.dueDate ? new Date(t.state.dueDate) : null,
        dueDateIsDateOnly: t.state.dueDateIsDateOnly,
        completedAt: t.state.completedAt ? new Date(t.state.completedAt) : null,
        createdAt: t.createdAt,
      })),
    });
  }
  const events = tasks.flatMap((t, i) =>
    t.events.map((e) => ({
      workspaceId,
      taskId: ids[i],
      type: e.type,
      oldValue: json(e.oldValue),
      newValue: json(e.newValue),
      occurredAt: e.occurredAt,
      actorId,
      source: 'IMPORT' as const,
    })),
  );
  for (let i = 0; i < events.length; i += CHUNK) {
    await tx.taskEvent.createMany({ data: events.slice(i, i + CHUNK) });
  }
  // The new task ids, in the order of `tasks`.
  return ids;
}

/** Records state changes as events, using the production diff. */
export function historyRecorder(initial: TaskHistoryState, createdAt: Date) {
  let state = { ...initial };
  const events: HistoryEvent[] = [
    {
      type: 'CREATED',
      oldValue: null,
      newValue: { ...state },
      occurredAt: createdAt,
    },
  ];
  return {
    events,
    get state() {
      return state;
    },
    change(at: Date, next: Partial<TaskHistoryState>) {
      const after = { ...state, ...next };
      for (const c of diffTaskState(state, after)) {
        events.push({ ...c, occurredAt: at });
      }
      state = after;
    },
  };
}

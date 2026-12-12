/**
 * Comments and recent activity for the demo workspace, so a visitor sees a
 * team at work: a few comments on open tasks and an activity feed for the
 * last days. Both follow the generated history: each comment is also a
 * COMMENT_ADDED event on its task, and the feed describes events that are in
 * the history. Finished tasks are left alone, so the training data and the
 * model do not change.
 */
import { randomUUID } from 'crypto';
import { createRandom, type DemoTask } from './demo-history';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Short notes that fit any task. */
const COMMENTS = [
  'Started on this. First draft by tomorrow.',
  'Can someone take a look before I move it to review?',
  'Blocked until the final texts arrive from marketing.',
  'Looks good to me. Two small notes, nothing blocking.',
  'Tested on Chrome, Safari and Firefox. All fine.',
  'Pairing on this tomorrow morning.',
  'Waiting for feedback from the client.',
  'Moved the open questions to Thursday’s sync.',
  'This is bigger than we thought. I split out the edge cases.',
  'Done on my side. Over to you for the review.',
  'Found one more issue on small screens, fixing it now.',
  'Thanks! Merged and deployed to staging.',
];

export interface DemoComment {
  id: string;
  /** Index into the generated tasks. */
  taskIndex: number;
  authorId: string;
  body: string;
  createdAt: Date;
}

export interface DemoAuditEntry {
  actorId: string;
  entityType: 'TASK' | 'COMMENT';
  entityId: string;
  action: 'TASK_CREATED' | 'TASK_UPDATED' | 'COMMENT_CREATED';
  metadata: Record<string, string>;
  createdAt: Date;
}

/**
 * Adds 1–3 comments to some open tasks, as COMMENT_ADDED events at times
 * after the task's last event. Changes `tasks` in place.
 */
export function addDemoComments(
  tasks: DemoTask[],
  options: { now: Date; seed: number; authorIds: readonly string[] },
): DemoComment[] {
  const rng = createRandom(options.seed ^ 0xc0ffee);
  const now = options.now.getTime();
  const comments: DemoComment[] = [];
  tasks.forEach((task, taskIndex) => {
    const status = task.state.status;
    if (status === 'DONE') return;
    if (!rng.chance(status === 'TODO' ? 0.2 : 0.45)) return;
    let at = task.events[task.events.length - 1].occurredAt.getTime();
    const count = 1 + Math.floor(rng.next() * 3);
    for (let k = 0; k < count; k++) {
      at += rng.between(1, 30) * HOUR;
      if (at > now) break;
      const id = randomUUID();
      const authorId =
        k === 0 && task.state.assigneeId
          ? task.state.assigneeId
          : rng.pick(options.authorIds);
      comments.push({
        id,
        taskIndex,
        authorId,
        body: rng.pick(COMMENTS),
        createdAt: new Date(at),
      });
      task.events.push({
        type: 'COMMENT_ADDED',
        oldValue: null,
        newValue: { commentId: id },
        occurredAt: new Date(at),
      });
      task.state = { ...task.state, commentCount: task.state.commentCount + 1 };
    }
  });
  return comments;
}

/**
 * Activity feed entries for the history of the last `days` days, worded like
 * the entries the API writes. A task's changes are credited to its assignee.
 */
export function demoActivity(
  tasks: readonly DemoTask[],
  taskIds: readonly string[],
  comments: readonly DemoComment[],
  options: { now: Date; days: number; fallbackActorId: string },
): DemoAuditEntry[] {
  const since = options.now.getTime() - options.days * DAY;
  const entries: DemoAuditEntry[] = [];
  tasks.forEach((task, i) => {
    const actorId = task.state.assigneeId ?? options.fallbackActorId;
    for (const event of task.events) {
      if (event.occurredAt.getTime() < since) continue;
      const base = {
        actorId,
        entityType: 'TASK' as const,
        entityId: taskIds[i],
        createdAt: event.occurredAt,
      };
      if (event.type === 'CREATED') {
        entries.push({
          ...base,
          action: 'TASK_CREATED',
          metadata: { title: task.title, status: 'TODO' },
        });
      } else if (event.type === 'STATUS_CHANGED') {
        const status = event.newValue?.status;
        if (typeof status !== 'string') continue;
        entries.push({
          ...base,
          action: 'TASK_UPDATED',
          metadata: { title: task.title, status },
        });
      }
    }
  });
  for (const c of comments) {
    if (c.createdAt.getTime() < since) continue;
    entries.push({
      actorId: c.authorId,
      entityType: 'COMMENT',
      entityId: c.id,
      action: 'COMMENT_CREATED',
      metadata: {
        taskId: taskIds[c.taskIndex],
        bodySnippet: c.body.slice(0, 30),
      },
      createdAt: c.createdAt,
    });
  }
  return entries;
}

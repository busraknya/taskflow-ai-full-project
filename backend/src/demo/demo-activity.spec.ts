import { addDemoComments, demoActivity } from './demo-activity';
import { generateDemoHistory } from './demo-history';

const now = new Date('2026-11-28T12:00:00Z');
const assigneeIds = ['a1', 'a2', 'a3', 'a4', 'a5'];
const options = {
  now,
  days: 150,
  tasksPerDay: 12,
  assigneeIds,
  projects: 2,
  seed: 7,
};

describe('demo activity', () => {
  const tasks = generateDemoHistory(options);
  const doneBefore = tasks
    .filter((t) => t.state.status === 'DONE')
    .map((t) => t.events.length);
  const comments = addDemoComments(tasks, {
    now,
    seed: 7,
    authorIds: ['owner', ...assigneeIds],
  });
  const taskIds = tasks.map((_, i) => `t${i}`);

  it('comments only on open tasks and records each one as an event', () => {
    expect(comments.length).toBeGreaterThan(10);
    for (const c of comments) {
      const task = tasks[c.taskIndex];
      expect(task.state.status).not.toBe('DONE');
      expect(
        task.events.some(
          (e) =>
            e.type === 'COMMENT_ADDED' &&
            (e.newValue as { commentId: string }).commentId === c.id,
        ),
      ).toBe(true);
    }
    // Finished tasks (the training data) are unchanged.
    expect(
      tasks
        .filter((t) => t.state.status === 'DONE')
        .map((t) => t.events.length),
    ).toEqual(doneBefore);
  });

  it('keeps every task history in order and never after now', () => {
    for (const task of tasks) {
      const times = task.events.map((e) => e.occurredAt.getTime());
      expect([...times].sort((a, b) => a - b)).toEqual(times);
      expect(Math.max(...times)).toBeLessThanOrEqual(now.getTime());
      expect(task.state.commentCount).toBe(
        task.events.filter((e) => e.type === 'COMMENT_ADDED').length,
      );
    }
  });

  it('describes the last days with existing tasks and comments', () => {
    const entries = demoActivity(tasks, taskIds, comments, {
      now,
      days: 3,
      fallbackActorId: 'owner',
    });
    expect(entries.length).toBeGreaterThan(20);
    const since = now.getTime() - 3 * 24 * 3_600_000;
    const commentIds = new Set(comments.map((c) => c.id));
    for (const e of entries) {
      expect(e.createdAt.getTime()).toBeGreaterThanOrEqual(since);
      expect(e.createdAt.getTime()).toBeLessThanOrEqual(now.getTime());
      if (e.entityType === 'TASK') expect(taskIds).toContain(e.entityId);
      else expect(commentIds.has(e.entityId)).toBe(true);
    }
    expect(new Set(entries.map((e) => e.action))).toEqual(
      new Set(['TASK_CREATED', 'TASK_UPDATED', 'COMMENT_CREATED']),
    );
  });
});

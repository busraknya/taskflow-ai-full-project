import { buildTrainingRows } from '../risk-features/labels';
import { TimelineTask, WorkloadIndex } from '../risk-features/timeline';
import { assessReadiness } from '../risk-model/readiness';
import { readinessConfig } from '../risk-model/risk-model.config';
import { DEMO_PROJECTS, generateDemoHistory } from './demo-history';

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

describe('demo history', () => {
  const tasks = generateDemoHistory(options);

  it('is deterministic for a seed', () => {
    const again = generateDemoHistory(options);
    expect(again.map((t) => t.title)).toEqual(tasks.map((t) => t.title));
    expect(again.map((t) => t.events.length)).toEqual(
      tasks.map((t) => t.events.length),
    );
  });

  it('starts every task with CREATED and never writes events after now', () => {
    for (const task of tasks) {
      expect(task.events[0].type).toBe('CREATED');
      const times = task.events.map((e) => e.occurredAt.getTime());
      expect([...times].sort((a, b) => a - b)).toEqual(times);
      expect(Math.max(...times)).toBeLessThanOrEqual(now.getTime());
    }
  });

  it('passes the default readiness checks, so the normal pipeline can train on it', () => {
    let seq = 0;
    const timelines: TimelineTask[] = tasks.map((t, i) => ({
      id: `t${i}`,
      projectId: `p${t.projectIndex}`,
      removedAt: null,
      events: t.events.map((e) => ({ ...e, seq: ++seq })),
    }));
    const rows = buildTrainingRows(timelines, {
      observedAt: now,
      timeZone: 'UTC',
      workload: new WorkloadIndex(timelines, 'UTC'),
    });
    const readiness = assessReadiness(
      rows,
      { assignees: assigneeIds.length, now },
      readinessConfig(),
    );
    expect(readiness.checks.filter((c) => !c.passed)).toEqual([]);
    // Both outcomes are well represented (late is not rare or universal).
    const late = rows.filter((r) => r.label === 1).length / rows.length;
    expect(late).toBeGreaterThan(0.15);
    expect(late).toBeLessThan(0.6);
  });

  it('leaves recent tasks open, so the demo has live predictions', () => {
    const open = tasks.filter((t) => t.state.status !== 'DONE');
    expect(open.length).toBeGreaterThan(50);
  });

  it('has a planned backlog in To do for every project', () => {
    for (const index of DEMO_PROJECTS.keys()) {
      const todo = tasks.filter(
        (t) => t.projectIndex === index && t.state.status === 'TODO',
      );
      expect(todo.length).toBeGreaterThanOrEqual(8);
    }
  });

  it('gives the open tasks of each project distinct titles that fit the project', () => {
    for (const [index, project] of DEMO_PROJECTS.entries()) {
      const open = tasks.filter(
        (t) => t.projectIndex === index && t.state.status !== 'DONE',
      );
      expect(new Set(open.map((t) => t.title)).size).toBe(open.length);
      const topics = project.topics.map(([topic]) => topic);
      for (const task of open) {
        expect(topics.some((topic) => task.title.endsWith(` ${topic}`))).toBe(
          true,
        );
      }
    }
    expect(new Set(tasks.map((t) => t.description)).size).toBeGreaterThan(100);
  });
});

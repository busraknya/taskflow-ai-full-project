/**
 * Synthetic task history for the optional "Demo data" workspace. It lets a
 * new installation show delay-risk predictions on day one. The data and the
 * model trained on it say nothing about accuracy on real work; the workspace
 * is labelled as demo data everywhere it appears.
 *
 * Delays follow a few planted, realistic drivers (an overloaded teammate,
 * postponed due dates, stalled tasks, urgent work moving faster) plus noise,
 * so the normal training pipeline, with all its gates, can learn them.
 * Events are derived with the production diff, so they match what the API
 * writes.
 */
import type { TaskHistoryState } from '../task-events/task-history';
import {
  historyRecorder,
  type HistoryEvent,
  type HistoryTask,
} from '../imports/write-history';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export type DemoEvent = HistoryEvent;

/** A generated task; `projectIndex` picks one of the demo projects. */
export type DemoTask = Omit<HistoryTask, 'projectId'> & {
  projectIndex: number;
};

export interface DemoOptions {
  now: Date;
  /** Days of history before `now`. */
  days: number;
  tasksPerDay: number;
  assigneeIds: readonly string[];
  projects: number;
  seed: number;
}

/** Small deterministic PRNG (mulberry32): the same seed gives the same data. */
export function createRandom(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    between: (min: number, max: number) => min + (max - min) * next(),
    chance: (p: number) => next() < p,
    pick: <T>(items: readonly T[]) => items[Math.floor(next() * items.length)],
  };
}

const VERBS = [
  'Draft',
  'Review',
  'Update',
  'Design',
  'Test',
  'Prepare',
  'Fix',
  'Plan',
  'Write',
  'Check',
];
const THINGS = [
  'onboarding emails',
  'pricing page copy',
  'release notes',
  'checkout flow',
  'API documentation',
  'customer survey',
  'sprint report',
  'error messages',
  'search filters',
  'invoice template',
  'push notifications',
  'settings screen',
  'analytics dashboard',
  'help center article',
  'login screen',
];

/** Calendar date at UTC midnight, as date-only due dates are stored. */
const dateOnly = (at: number) => {
  const d = new Date(at);
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
  );
};

export function generateDemoHistory(options: DemoOptions): DemoTask[] {
  const rng = createRandom(options.seed);
  const now = options.now.getTime();
  const start = now - options.days * DAY;
  const total = Math.round(options.days * options.tasksPerDay);
  // The first person carries about twice the load and finishes later.
  const weights = options.assigneeIds.map((_, i) => (i === 0 ? 2 : 1));
  const weightSum = weights.reduce((a, b) => a + b, 0);
  const pickAssignee = () => {
    let r = rng.next() * weightSum;
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i];
      if (r < 0) return i;
    }
    return weights.length - 1;
  };

  const tasks: DemoTask[] = [];
  for (let n = 0; n < total; n++) {
    const createdAt =
      start + (n / total) * (options.days - 2) * DAY + rng.between(0, 6) * HOUR;
    const assignee = pickAssignee();
    const priority = rng.pick([0, 0, 1, 1, 2, 3]);
    const leadDays = Math.round(rng.between(3, 14));
    let due = dateOnly(createdAt + leadDays * DAY);

    // Planted drivers of delay, each with noise.
    let duration = leadDays * DAY * rng.between(0.45, 1.05);
    if (assignee === 0) duration *= rng.between(1.15, 1.6);
    const postponed = rng.chance(0.28);
    if (postponed) duration *= rng.between(1.2, 1.6);
    const stalled = rng.chance(0.2);
    if (stalled) duration *= rng.between(1.2, 1.7);
    if (priority === 3) duration *= rng.between(0.6, 0.9);
    const reopened = rng.chance(0.06);

    const initial: TaskHistoryState = {
      status: 'TODO',
      priority,
      assigneeId: options.assigneeIds[assignee],
      dueDate: due.toISOString(),
      dueDateIsDateOnly: true,
      completedAt: null,
      commentCount: 0,
    };
    const history = historyRecorder(initial, new Date(createdAt));
    // Changes after `now` have not happened yet.
    const change = (at: number, next: Partial<TaskHistoryState>) => {
      if (at > now) return false;
      history.change(new Date(at), next);
      return true;
    };

    // Stalled tasks start late: a long quiet spell before any progress.
    const startAt =
      createdAt +
      duration * (stalled ? rng.between(0.45, 0.6) : rng.between(0.05, 0.25));
    change(startAt, { status: 'IN_PROGRESS' });
    if (postponed) {
      // After any start (stalled tasks start by 0.6) and before review.
      const at = createdAt + duration * rng.between(0.62, 0.72);
      due = dateOnly(due.getTime() + Math.round(rng.between(3, 8)) * DAY);
      change(at, { dueDate: due.toISOString() });
    }
    change(createdAt + duration * rng.between(0.75, 0.88), {
      status: 'IN_REVIEW',
    });
    let doneAt = createdAt + duration;
    if (
      change(doneAt, {
        status: 'DONE',
        completedAt: new Date(doneAt).toISOString(),
      }) &&
      reopened
    ) {
      const reopenAt = doneAt + rng.between(0.5, 2) * DAY;
      if (change(reopenAt, { status: 'IN_PROGRESS', completedAt: null })) {
        doneAt = reopenAt + rng.between(1, 4) * DAY;
        change(doneAt, {
          status: 'DONE',
          completedAt: new Date(doneAt).toISOString(),
        });
      }
    }

    tasks.push({
      projectIndex: n % options.projects,
      title: `${rng.pick(VERBS)} ${rng.pick(THINGS)}`,
      description: 'Sample task generated for the demo workspace.',
      createdAt: new Date(createdAt),
      state: history.state,
      events: history.events,
    });
  }
  return tasks;
}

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

/** Verbs that read naturally with every topic, and the first sentence each one adds. */
const VERBS: readonly (readonly [string, string])[] = [
  [
    'Review',
    'Go through the current version and leave comments for the owner.',
  ],
  ['Update', 'Bring it in line with the latest product decisions.'],
  ['Design', 'Agree on the approach with the team before building it.'],
  ['Test', 'Check it on the main browsers and devices and log any problems.'],
  ['Fix', 'Fix the problems reported by users last week.'],
  ['Plan', 'Split the work into small steps and estimate them.'],
  ['Polish', 'Small visual and wording improvements before the release.'],
  ['Simplify', 'Remove steps and options that most people never use.'],
  ['Document', 'Write down how it works so support can answer questions.'],
  ['Finish', 'Close the remaining open points from the last review.'],
];

/**
 * The demo projects, in the order the demo workspace creates them, each with
 * topics that fit it. Each topic carries a second sentence of context.
 */
export const DEMO_PROJECTS: readonly {
  name: string;
  topics: readonly (readonly [string, string])[];
}[] = [
  {
    name: 'Website relaunch',
    topics: [
      [
        'pricing page',
        'Visitors compare the three plans here before signing up.',
      ],
      ['checkout flow', 'Card payments and invoices for yearly plans.'],
      ['landing page hero', 'The first screen new visitors see.'],
      [
        'help center search',
        'Most support tickets start with a failed search.',
      ],
      ['sign-up form', 'Fewer fields should mean more completed sign-ups.'],
      ['onboarding emails', 'The five emails sent during the first two weeks.'],
      ['blog layout', 'Articles should read well on phones too.'],
      ['contact form', 'Requests go to the sales inbox.'],
      ['cookie banner', 'Needs to meet the new consent rules.'],
      ['SEO metadata', 'Titles and descriptions for the top 20 pages.'],
      ['customer stories page', 'Three new case studies are ready to publish.'],
      ['404 page', 'Help lost visitors find the right page.'],
      ['footer links', 'Several links still point to the old site.'],
      ['analytics events', 'We need to know where visitors drop off.'],
      ['accessibility audit', 'Keyboard navigation and contrast on key pages.'],
    ],
  },
  {
    name: 'Mobile app',
    topics: [
      ['push notifications', 'Reminders for due tasks and new comments.'],
      ['login screen', 'Includes the "forgot password" path.'],
      ['offline mode', 'Changes made without a connection must sync later.'],
      ['settings screen', 'Notification and account preferences.'],
      ['dark mode', 'Every screen should stay readable in dark mode.'],
      ['app store screenshots', 'Five screenshots for each store listing.'],
      ['crash reporting', 'Group crashes by app version and device.'],
      ['onboarding tour', 'Three short screens for first-time users.'],
      ['profile screen', 'Name, photo and time zone.'],
      [
        'task list performance',
        'Long lists should scroll smoothly on older phones.',
      ],
      ['deep links', 'Links in emails should open the right screen.'],
      ['biometric sign-in', 'Fingerprint and face unlock where available.'],
      ['image caching', 'Avatars should not reload on every screen.'],
      ['tablet layout', 'Use the extra space on larger screens.'],
      ['release checklist', 'Steps to follow before every store release.'],
    ],
  },
];

/** Every verb and topic pair of a project once, in a shuffled order. */
function shuffledTexts(
  project: (typeof DEMO_PROJECTS)[number],
  rng: ReturnType<typeof createRandom>,
) {
  const pairs = VERBS.flatMap(([verb, lead]) =>
    project.topics.map(([topic, context]) => ({
      title: `${verb} ${topic}`,
      description: `${context} ${lead}`,
    })),
  );
  for (let i = pairs.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [pairs[i], pairs[j]] = [pairs[j], pairs[i]];
  }
  return pairs;
}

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

    // Two draws the old title picker made, kept so the timings stay the same.
    rng.next();
    rng.next();
    tasks.push({
      projectIndex: n % options.projects,
      title: '',
      description: '',
      createdAt: new Date(createdAt),
      state: history.state,
      events: history.events,
    });
  }
  addBacklog(tasks, options);
  nameTasks(tasks, options);
  return tasks;
}

/** Planned tasks per project that nobody has started yet. */
const BACKLOG_PER_PROJECT = 8;

/**
 * A planned backlog: tasks added in the last few days and not started yet,
 * so the To do column looks like a real team's. They come from their own
 * random stream and stay open, so the history above, and the model trained
 * on it, do not change.
 */
function addBacklog(tasks: DemoTask[], options: DemoOptions) {
  const rng = createRandom(options.seed ^ 0xb4c106);
  const now = options.now.getTime();
  for (let p = 0; p < options.projects; p++) {
    for (let k = 0; k < BACKLOG_PER_PROJECT; k++) {
      const createdAt = now - rng.between(0.1, 2.5) * DAY;
      const history = historyRecorder(
        {
          status: 'TODO',
          priority: rng.pick([0, 0, 1, 1, 2, 3]),
          assigneeId: rng.pick(options.assigneeIds),
          dueDate: dateOnly(
            createdAt + Math.round(rng.between(10, 28)) * DAY,
          ).toISOString(),
          dueDateIsDateOnly: true,
          completedAt: null,
          commentCount: 0,
        },
        new Date(createdAt),
      );
      tasks.push({
        projectIndex: p,
        title: '',
        description: '',
        createdAt: new Date(createdAt),
        state: history.state,
        events: history.events,
      });
    }
  }
}

/**
 * Titles and descriptions come from their own random stream, so the timings
 * (and the model trained on them) do not depend on the wording. Within a
 * project, the open tasks and then the newest finished ones take the pairs
 * in order, so the tasks on the board never share a title.
 */
function nameTasks(tasks: DemoTask[], options: DemoOptions) {
  const rng = createRandom(options.seed ^ 0x5eed);
  for (let p = 0; p < options.projects; p++) {
    const texts = shuffledTexts(DEMO_PROJECTS[p % DEMO_PROJECTS.length], rng);
    const own = tasks.filter((t) => t.projectIndex === p).reverse();
    const ordered = [
      ...own.filter((t) => t.state.status !== 'DONE'),
      ...own.filter((t) => t.state.status === 'DONE'),
    ];
    ordered.forEach((task, i) => {
      Object.assign(task, texts[i % texts.length]);
    });
  }
}

/**
 * Turns CSV rows into tasks with event history. Pure: no database access, so
 * the preview and the real import run exactly the same checks.
 *
 * History is rebuilt only from the dates in the file: created, started and
 * completed. A status change without a date is recorded at the start date,
 * or at creation when there is none. Nothing else is invented.
 */
import {
  TASK_DESCRIPTION_MAX_LENGTH,
  TASK_TITLE_MAX_LENGTH,
} from '../tasks/dto/create-task.dto';
import { parseDueDateInput } from '../task-events/due-date';
import type { TaskHistoryState } from '../task-events/task-history';
import { historyRecorder, type HistoryTask } from './write-history';

export const IMPORT_MAX_ROWS = 5000;
const MAX_REPORTED_ERRORS = 50;
/** Small clock skew between the file's source and this server. */
const FUTURE_TOLERANCE_MS = 5 * 60_000;

type Column =
  | 'title'
  | 'description'
  | 'status'
  | 'priority'
  | 'assignee'
  | 'due'
  | 'created'
  | 'started'
  | 'completed';

/** Accepted header names, compared without case, spaces, '_' or '-'. */
const ALIASES: Record<Column, string[]> = {
  title: ['title', 'summary', 'name', 'task', 'taskname'],
  description: ['description', 'details', 'notes'],
  status: ['status', 'state'],
  priority: ['priority'],
  assignee: ['assignee', 'assigneeemail', 'assignedto', 'owner', 'email'],
  due: ['due', 'duedate', 'deadline', 'dueat', 'dueon'],
  created: ['created', 'createdat', 'createddate', 'datecreated'],
  started: ['started', 'startedat', 'startdate', 'start'],
  completed: [
    'completed',
    'completedat',
    'completeddate',
    'resolved',
    'resolutiondate',
    'doneat',
    'closed',
    'closedat',
  ],
};

const STATUS: Record<string, string> = {};
for (const [status, names] of Object.entries({
  TODO: [
    'todo',
    'open',
    'backlog',
    'new',
    'notstarted',
    'tobedone',
    'reopened',
    'selectedfordevelopment',
  ],
  IN_PROGRESS: ['inprogress', 'doing', 'started', 'active', 'wip'],
  IN_REVIEW: [
    'inreview',
    'review',
    'codereview',
    'testing',
    'qa',
    'waitingforreview',
  ],
  DONE: [
    'done',
    'closed',
    'resolved',
    'complete',
    'completed',
    'finished',
    'fixed',
  ],
})) {
  for (const name of names) STATUS[name] = status;
}

/** TaskFlow priorities: 0 Normal, 1 Low, 2 Medium, 3 Urgent. */
const PRIORITY: Record<string, number> = {
  '': 0,
  normal: 0,
  none: 0,
  '0': 0,
  low: 1,
  lowest: 1,
  minor: 1,
  trivial: 1,
  '1': 1,
  medium: 2,
  major: 2,
  '2': 2,
  high: 3,
  highest: 3,
  urgent: 3,
  critical: 3,
  blocker: 3,
  '3': 3,
};

const key = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, '');

export interface ImportError {
  line: number;
  message: string;
}

export interface ImportSummary {
  rows: number;
  valid: number;
  invalid: number;
  /** Assignee emails that are not active members; imported unassigned. */
  unknownAssignees: string[];
  withoutCreatedDate: number;
  withDueDate: number;
  done: number;
}

export interface ImportPlan {
  tasks: HistoryTask[];
  errors: ImportError[];
  summary: ImportSummary;
  /** Problems with the file as a whole (no rows imported). */
  fileError?: string;
}

const DATE_TIME =
  /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

/** ISO dates only: other formats (03/04/2025) are ambiguous across locales. */
function parseDate(value: string): Date | null | 'invalid' {
  const v = value.trim();
  if (!v) return null;
  if (!DATE_TIME.test(v)) return 'invalid';
  // Times without a zone are taken as UTC.
  const iso =
    v.length === 10
      ? `${v}T00:00:00Z`
      : /(Z|[+-]\d{2}:?\d{2})$/.test(v)
        ? v.replace(' ', 'T')
        : `${v.replace(' ', 'T')}Z`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'invalid' : d;
}

export function planTaskImport(
  rows: string[][],
  options: {
    projectId: string;
    /** Active members by lower-case email. */
    members: ReadonlyMap<string, string>;
    now: Date;
  },
): ImportPlan {
  const summary: ImportSummary = {
    rows: 0,
    valid: 0,
    invalid: 0,
    unknownAssignees: [],
    withoutCreatedDate: 0,
    withDueDate: 0,
    done: 0,
  };
  const empty = (fileError: string): ImportPlan => ({
    tasks: [],
    errors: [],
    summary,
    fileError,
  });
  if (rows.length < 2) return empty('The file has no task rows.');

  const header = rows[0].map(key);
  const index = {} as Record<Column, number>;
  for (const column of Object.keys(ALIASES) as Column[]) {
    index[column] = header.findIndex((h) => ALIASES[column].includes(h));
  }
  if (index.title < 0) {
    return empty(
      'A "title" column is required (also accepted: summary, name, task).',
    );
  }
  const data = rows.slice(1);
  summary.rows = data.length;
  if (data.length > IMPORT_MAX_ROWS) {
    return empty(
      `At most ${IMPORT_MAX_ROWS} tasks can be imported at once; this file has ${data.length}.`,
    );
  }

  const now = options.now.getTime();
  const tasks: HistoryTask[] = [];
  const errors: ImportError[] = [];
  const unknown = new Set<string>();

  data.forEach((row, i) => {
    const line = i + 2;
    const cell = (c: Column) =>
      index[c] >= 0 ? (row[index[c]] ?? '').trim() : '';
    const fail = (message: string) => {
      summary.invalid += 1;
      if (errors.length < MAX_REPORTED_ERRORS) errors.push({ line, message });
    };

    const title = cell('title');
    if (!title) return fail('Title is empty.');
    if (title.length > TASK_TITLE_MAX_LENGTH)
      return fail(`Title is longer than ${TASK_TITLE_MAX_LENGTH} characters.`);
    const description = cell('description');
    if (description.length > TASK_DESCRIPTION_MAX_LENGTH)
      return fail('Description is too long.');

    const rawStatus = cell('status');
    const status = rawStatus ? STATUS[key(rawStatus)] : 'TODO';
    if (!status)
      return fail(
        `Unknown status "${rawStatus}" (use To do, In progress, In review or Done).`,
      );
    const priority = PRIORITY[key(cell('priority'))];
    if (priority === undefined)
      return fail(
        `Unknown priority "${cell('priority')}" (use Low, Normal, Medium or Urgent).`,
      );

    const dates: Record<'created' | 'started' | 'completed', Date | null> = {
      created: null,
      started: null,
      completed: null,
    };
    for (const c of ['created', 'started', 'completed'] as const) {
      const parsed = parseDate(cell(c));
      if (parsed === 'invalid')
        return fail(
          `The ${c} date "${cell(c)}" is not in YYYY-MM-DD or ISO 8601 format.`,
        );
      if (parsed && parsed.getTime() > now + FUTURE_TOLERANCE_MS)
        return fail(`The ${c} date is in the future.`);
      dates[c] = parsed;
    }
    const due = cell('due');
    if (due && parseDate(due) === 'invalid')
      return fail(
        `The due date "${due}" is not in YYYY-MM-DD or ISO 8601 format.`,
      );
    if (status === 'DONE' && !dates.completed)
      return fail('Done tasks need a completed date.');

    const created = dates.created ?? options.now;
    const started = dates.started;
    const completed = status === 'DONE' ? dates.completed : null;
    if (started && started < created)
      return fail('The start date is before the created date.');
    if (completed && completed < (started ?? created))
      return fail('The completed date is before the created or start date.');

    let assigneeId: string | null = null;
    const email = cell('assignee').toLowerCase();
    if (email) {
      assigneeId = options.members.get(email) ?? null;
      if (!assigneeId) unknown.add(email);
    }
    const parsedDue = due ? parseDueDateInput(due) : undefined;

    const initial: TaskHistoryState = {
      status: 'TODO',
      priority,
      assigneeId,
      dueDate: parsedDue?.dueDate ? parsedDue.dueDate.toISOString() : null,
      dueDateIsDateOnly: parsedDue?.dueDateIsDateOnly ?? false,
      completedAt: null,
      commentCount: 0,
    };
    const finalOpen = status !== 'DONE' && status !== 'TODO' ? status : null;
    // Without any dated progress the task is created in its current status.
    if (finalOpen && !started) initial.status = finalOpen;
    const history = historyRecorder(initial, created);
    if (started)
      history.change(started, { status: finalOpen ?? 'IN_PROGRESS' });
    if (completed)
      history.change(completed, {
        status: 'DONE',
        completedAt: completed.toISOString(),
      });

    tasks.push({
      projectId: options.projectId,
      title,
      description: description || null,
      createdAt: created,
      state: history.state,
      events: history.events,
    });
    summary.valid += 1;
    if (!dates.created) summary.withoutCreatedDate += 1;
    if (initial.dueDate) summary.withDueDate += 1;
    if (status === 'DONE') summary.done += 1;
  });

  summary.unknownAssignees = [...unknown].slice(0, 20);
  return { tasks, errors, summary };
}

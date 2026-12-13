/**
 * Early warnings: plain rules on a task's current state, shown from day one,
 * before (or alongside) a workspace's own model. They are not predictions and
 * the clients say so. They use the same as-of features as the model, so both
 * look at exactly the same facts.
 */
import type { FeatureVector } from '../risk-features/feature-spec';
import { formatHours } from './risk-explanations';

export type WarningCode =
  | 'NOT_STARTED_NEAR_DEADLINE'
  | 'UNASSIGNED_NEAR_DEADLINE'
  | 'NO_RECENT_UPDATES'
  | 'STUCK_IN_REVIEW';

export interface TaskWarning {
  code: WarningCode;
  explanation: string;
}

/**
 * Rule thresholds. Each rule was checked on real issue histories (9,202
 * due-dated issues from public Jira servers, tools/validation/warning_lift.py):
 * the share of tasks that ended late is higher when the rule fires than when
 * it does not. Rules on repeated postponement and assignee workload showed no
 * such difference and are not used.
 */
export const WARNING_RULES = {
  notStartedWithinHours: 48,
  unassignedWithinHours: 72,
  noUpdatesForHours: 7 * 24,
  inReviewForHours: 10 * 24,
} as const;

export const MAX_WARNINGS = 3;

/** Warnings for one open task with a future deadline, most urgent first. */
export function taskWarnings(f: FeatureVector): TaskWarning[] {
  const r = WARNING_RULES;
  // "Due within the hour" rather than "Due in 0 hours".
  const due =
    Math.round(f.hours_to_deadline) < 1
      ? 'within the hour'
      : `in ${formatHours(f.hours_to_deadline)}`;
  const out: TaskWarning[] = [];
  const add = (code: WarningCode, explanation: string) =>
    out.push({ code, explanation });

  if (f.status_todo && f.hours_to_deadline <= r.notStartedWithinHours) {
    add('NOT_STARTED_NEAR_DEADLINE', `Due ${due} and not started yet`);
  }
  if (!f.has_assignee && f.hours_to_deadline <= r.unassignedWithinHours) {
    add('UNASSIGNED_NEAR_DEADLINE', `Due ${due} and nobody is assigned`);
  }
  if (f.hours_since_last_event >= r.noUpdatesForHours) {
    add(
      'NO_RECENT_UPDATES',
      `No updates for ${formatHours(f.hours_since_last_event)}`,
    );
  }
  if (f.status_in_review && f.hours_in_status >= r.inReviewForHours) {
    add(
      'STUCK_IN_REVIEW',
      `Waiting in review for ${formatHours(f.hours_in_status)}`,
    );
  }
  return out.slice(0, MAX_WARNINGS);
}

/** Same codes in the same order: the stored warnings need no update. */
export function sameWarnings(a: unknown, b: readonly TaskWarning[]): boolean {
  const stored: unknown[] = Array.isArray(a) ? a : [];
  if (stored.length !== b.length) return false;
  return stored.every(
    (w, i) =>
      typeof w === 'object' &&
      w !== null &&
      (w as TaskWarning).code === b[i].code &&
      (w as TaskWarning).explanation === b[i].explanation,
  );
}

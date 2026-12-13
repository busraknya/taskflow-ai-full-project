/**
 * Plain-language reasons for a delay-risk prediction. The ML service reports
 * which features raised a task's risk (measured on the workspace's own model);
 * this turns each one into a short sentence for the web and Android apps.
 */

/** One reason as reported by the ML service. */
export interface ModelFactor {
  feature: string;
  value: number;
  /** The feature's typical (training median) value in this workspace. */
  typical: number;
  /** Drop in predicted probability when the feature is set to `typical`. */
  effect: number;
}

/** Stored on RiskAssessment.factors and shown to people. */
export interface ExplainedFactor extends ModelFactor {
  explanation: string;
}

const PRIORITY: Record<number, string> = {
  0: 'Normal',
  1: 'Low',
  2: 'Medium',
  3: 'Urgent',
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** 18 → "18 hours", 50 → "2 days". */
export function formatHours(hours: number): string {
  const h = Math.max(0, Math.round(hours));
  return h < 48 ? plural(h, 'hour') : plural(Math.round(h / 24), 'day');
}

const count = (value: number) => Math.max(0, Math.round(value));

/**
 * A duration sentence that still reads well under an hour, where
 * formatHours would say "0 hours" ("No updates for 0 hours").
 */
const duration = (
  hours: number,
  recent: string,
  text: (d: string) => string,
) => (Math.round(hours) < 1 ? recent : text(formatHours(hours)));

export function explainFactor(feature: string, value: number): string {
  const n = count(value);
  switch (feature) {
    case 'hours_to_deadline':
      return duration(value, 'Due within the hour', (d) => `Due in ${d}`);
    case 'deadline_is_date_only':
      return value ? 'Due date has no time of day' : 'Due at a specific time';
    case 'task_age_hours':
      return duration(
        value,
        'Created in the last hour',
        (d) => `Open for ${d}`,
      );
    case 'deadline_lead_hours':
      return duration(
        value,
        'Due date was set less than an hour ahead',
        (d) => `Due date was set only ${d} ahead`,
      );
    case 'status_todo':
      return value ? 'Not started yet' : 'Already started';
    case 'status_in_progress':
      return value ? 'Still in progress' : 'Not in progress';
    case 'status_in_review':
      return value ? 'Waiting in review' : 'Not in review';
    case 'hours_in_status':
      return duration(
        value,
        'Status changed in the last hour',
        (d) => `Same status for ${d}`,
      );
    case 'status_change_count':
      return `Status changed ${plural(n, 'time')}`;
    case 'reopen_count':
      return `Reopened ${plural(n, 'time')}`;
    case 'due_date_change_count':
      return `Due date changed ${plural(n, 'time')}`;
    case 'postpone_count':
      return `Due date moved later ${plural(n, 'time')}`;
    case 'has_assignee':
      return value ? 'Assigned to someone' : 'Nobody is assigned';
    case 'assignee_change_count':
      return `Reassigned ${plural(n, 'time')}`;
    case 'assignee_open_tasks':
      return `Assignee has ${plural(n, 'other open task')}`;
    case 'assignee_overdue_tasks':
      return `Assignee has ${plural(n, 'overdue task')}`;
    case 'comment_count':
      return n === 0 ? 'No comments' : plural(n, 'comment');
    case 'comments_last_7d':
      return n === 0
        ? 'No comments in the last 7 days'
        : `${plural(n, 'comment')} in the last 7 days`;
    case 'events_last_7d':
      return n === 0
        ? 'No updates in the last 7 days'
        : `${plural(n, 'update')} in the last 7 days`;
    case 'hours_since_last_event':
      return duration(
        value,
        'Updated in the last hour',
        (d) => `No updates for ${d}`,
      );
    case 'priority':
      return `Priority: ${PRIORITY[n] ?? n}`;
    default:
      return feature.replace(/_/g, ' ');
  }
}

/** Keeps only well-formed factors and adds their sentence. */
export function explainFactors(raw: unknown): ExplainedFactor[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (f): f is ModelFactor =>
        typeof f === 'object' &&
        f !== null &&
        typeof (f as ModelFactor).feature === 'string' &&
        Number.isFinite((f as ModelFactor).value) &&
        Number.isFinite((f as ModelFactor).typical) &&
        Number.isFinite((f as ModelFactor).effect),
    )
    .slice(0, 3)
    .map((f) => ({
      feature: f.feature,
      value: f.value,
      typical: f.typical,
      effect: f.effect,
      explanation: explainFactor(f.feature, f.value),
    }));
}

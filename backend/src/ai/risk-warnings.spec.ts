import type { FeatureVector } from '../risk-features/feature-spec';
import { FEATURE_NAMES } from '../risk-features/feature-spec';
import { sameWarnings, taskWarnings, WARNING_RULES } from './risk-warnings';

/** A calm task: assigned, in progress, recently updated, due in 10 days. */
function features(overrides: Partial<FeatureVector> = {}): FeatureVector {
  const base = Object.fromEntries(
    FEATURE_NAMES.map((n) => [n, 0]),
  ) as FeatureVector;
  return {
    ...base,
    hours_to_deadline: 240,
    status_in_progress: 1,
    has_assignee: 1,
    assignee_open_tasks: 3,
    hours_since_last_event: 12,
    ...overrides,
  };
}
const codes = (f: FeatureVector) => taskWarnings(f).map((w) => w.code);

describe('early warnings', () => {
  it('gives no warning for a task on track', () => {
    expect(taskWarnings(features())).toEqual([]);
  });

  it('flags a task that is not started close to its deadline', () => {
    expect(
      taskWarnings(
        features({
          status_in_progress: 0,
          status_todo: 1,
          hours_to_deadline: 30,
        }),
      ),
    ).toEqual([
      {
        code: 'NOT_STARTED_NEAR_DEADLINE',
        explanation: 'Due in 30 hours and not started yet',
      },
    ]);
    expect(
      codes(
        features({
          status_in_progress: 0,
          status_todo: 1,
          hours_to_deadline: 60,
        }),
      ),
    ).toEqual([]);
  });

  it('says "within the hour" instead of "0 hours"', () => {
    expect(
      taskWarnings(
        features({
          status_in_progress: 0,
          status_todo: 1,
          hours_to_deadline: 0.4,
        }),
      )[0].explanation,
    ).toBe('Due within the hour and not started yet');
  });

  it('flags each rule at its threshold', () => {
    const r = WARNING_RULES;
    expect(
      codes(
        features({
          has_assignee: 0,
          hours_to_deadline: r.unassignedWithinHours,
        }),
      ),
    ).toEqual(['UNASSIGNED_NEAR_DEADLINE']);
    expect(
      codes(features({ hours_since_last_event: r.noUpdatesForHours })),
    ).toEqual(['NO_RECENT_UPDATES']);
    expect(
      codes(
        features({
          status_in_progress: 0,
          status_in_review: 1,
          hours_in_status: r.inReviewForHours,
        }),
      ),
    ).toEqual(['STUCK_IN_REVIEW']);
    // Measured without signal on real data, so never a warning.
    expect(
      codes(features({ postpone_count: 5, assignee_open_tasks: 40 })),
    ).toEqual([]);
  });

  it('keeps at most three, most urgent first', () => {
    const all = features({
      status_in_progress: 0,
      status_todo: 1,
      has_assignee: 0,
      hours_to_deadline: 20,
      hours_since_last_event: 200,
    });
    expect(codes(all)).toEqual([
      'NOT_STARTED_NEAR_DEADLINE',
      'UNASSIGNED_NEAR_DEADLINE',
      'NO_RECENT_UPDATES',
    ]);
  });

  it('compares stored warnings by code and text', () => {
    const w = taskWarnings(features({ hours_since_last_event: 200 }));
    expect(sameWarnings(JSON.parse(JSON.stringify(w)), w)).toBe(true);
    expect(sameWarnings([], w)).toBe(false);
    expect(sameWarnings(null, [])).toBe(true);
    // Same rule, different text ("No updates for 8 days" vs "17 days").
    const later = taskWarnings(features({ hours_since_last_event: 400 }));
    expect(later.map((x) => x.code)).toEqual(w.map((x) => x.code));
    expect(sameWarnings(w, later)).toBe(false);
  });
});

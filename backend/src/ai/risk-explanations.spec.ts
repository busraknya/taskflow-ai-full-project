import {
  explainFactor,
  explainFactors,
  formatHours,
} from './risk-explanations';

describe('risk explanations', () => {
  it('formats durations in hours, then days', () => {
    expect(formatHours(1)).toBe('1 hour');
    expect(formatHours(18.4)).toBe('18 hours');
    expect(formatHours(50)).toBe('2 days');
  });

  it.each([
    ['hours_to_deadline', 30, 'Due in 30 hours'],
    ['assignee_open_tasks', 14, 'Assignee has 14 other open tasks'],
    ['assignee_open_tasks', 1, 'Assignee has 1 other open task'],
    ['postpone_count', 2, 'Due date moved later 2 times'],
    ['status_in_review', 1, 'Waiting in review'],
    ['has_assignee', 0, 'Nobody is assigned'],
    ['events_last_7d', 0, 'No updates in the last 7 days'],
    ['priority', 3, 'Priority: Urgent'],
    // Under an hour reads as "recent", never as "0 hours".
    ['hours_since_last_event', 0.2, 'Updated in the last hour'],
    ['hours_since_last_event', 5, 'No updates for 5 hours'],
    ['hours_in_status', 0, 'Status changed in the last hour'],
    ['task_age_hours', 0.4, 'Created in the last hour'],
    ['hours_to_deadline', 0.3, 'Due within the hour'],
    ['deadline_lead_hours', 0, 'Due date was set less than an hour ahead'],
  ])('%s = %s → "%s"', (feature, value, text) => {
    expect(explainFactor(feature, value)).toBe(text);
  });

  it('keeps at most three well-formed factors and adds the sentence', () => {
    const raw = [
      { feature: 'assignee_open_tasks', value: 14, typical: 3, effect: 0.21 },
      { feature: 'bad', value: 'x', typical: 1, effect: 0.1 },
      { feature: 'postpone_count', value: 2, typical: 0, effect: 0.08 },
      { feature: 'hours_to_deadline', value: 20, typical: 96, effect: 0.05 },
      { feature: 'priority', value: 3, typical: 1, effect: 0.02 },
    ];
    const factors = explainFactors(raw);
    expect(factors.map((f) => f.feature)).toEqual([
      'assignee_open_tasks',
      'postpone_count',
      'hours_to_deadline',
    ]);
    expect(factors[0]).toEqual({
      feature: 'assignee_open_tasks',
      value: 14,
      typical: 3,
      effect: 0.21,
      explanation: 'Assignee has 14 other open tasks',
    });
  });

  it('returns nothing for missing or malformed input', () => {
    expect(explainFactors(undefined)).toEqual([]);
    expect(explainFactors({})).toEqual([]);
  });
});

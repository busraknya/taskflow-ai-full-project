/* eslint-disable @typescript-eslint/no-unsafe-assignment -- jest asymmetric matchers are typed any */
import { replayTaskEvents } from '../task-events/task-history';
import { parseCsv } from './csv';
import { IMPORT_MAX_ROWS, planTaskImport } from './task-import';

const now = new Date('2026-11-29T12:00:00Z');
const members = new Map([['ana@example.com', 'u-ana']]);
const plan = (csv: string) =>
  planTaskImport(parseCsv(csv), { projectId: 'p1', members, now });
const seq = (events: ReturnType<typeof plan>['tasks'][number]['events']) =>
  events.map((e, i) => ({ ...e, seq: i + 1 }));

describe('parseCsv', () => {
  it('handles quotes, escaped quotes, embedded newlines, CRLF and a BOM', () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi""\nthere"\r\n\r\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'say "hi"\nthere'],
    ]);
  });

  it('accepts semicolon-separated files', () => {
    expect(parseCsv('title;status\nA;Done')).toEqual([
      ['title', 'status'],
      ['A', 'Done'],
    ]);
  });
});

describe('planTaskImport', () => {
  it('rebuilds history from the dates in the file', () => {
    const { tasks, errors, summary } = plan(
      'Summary,Status,Priority,Assignee,Due date,Created,Started,Resolved\n' +
        'Ship it,Done,High,ANA@example.com,2026-11-10,2026-11-01,2026-11-03T09:00:00Z,2026-11-12 17:30\n',
    );
    expect(errors).toEqual([]);
    expect(summary).toMatchObject({ valid: 1, done: 1, withDueDate: 1 });
    const t = tasks[0];
    expect(t.events.map((e) => [e.type, e.occurredAt.toISOString()])).toEqual([
      ['CREATED', '2026-11-01T00:00:00.000Z'],
      ['STATUS_CHANGED', '2026-11-03T09:00:00.000Z'],
      ['STATUS_CHANGED', '2026-11-12T17:30:00.000Z'],
    ]);
    // Replaying the events gives exactly the stored state.
    expect(replayTaskEvents(seq(t.events))).toEqual(t.state);
    expect(t.state).toMatchObject({
      status: 'DONE',
      priority: 3,
      assigneeId: 'u-ana',
      dueDate: '2026-11-10T00:00:00.000Z',
      dueDateIsDateOnly: true,
      completedAt: '2026-11-12T17:30:00.000Z',
    });
  });

  it('creates an undated open task in its current status and invents nothing', () => {
    const { tasks, summary } = plan('title,status\nReview copy,In review\n');
    expect(tasks[0].events).toHaveLength(1);
    expect(tasks[0].state.status).toBe('IN_REVIEW');
    expect(tasks[0].createdAt).toEqual(now);
    expect(summary.withoutCreatedDate).toBe(1);
  });

  it('imports unknown assignees unassigned and reports them', () => {
    const { tasks, summary } = plan('title,assignee\nA,someone@else.com\n');
    expect(tasks[0].state.assigneeId).toBeNull();
    expect(summary.unknownAssignees).toEqual(['someone@else.com']);
  });

  it('reports bad rows by line and imports the rest', () => {
    const { tasks, errors, summary } = plan(
      [
        'title,status,priority,created,completed',
        ',Open,,,',
        'A,Sleeping,,,',
        'B,Open,Huge,,',
        'C,Done,,2026-11-01,',
        'D,Open,,03/04/2026,',
        'E,Done,,2026-11-05,2026-11-01',
        'F,Open,,2027-01-01,',
        'G,Open,,,',
      ].join('\n'),
    );
    expect(errors).toEqual([
      { line: 2, message: 'Title is empty.' },
      {
        line: 3,
        message: expect.stringContaining('Unknown status "Sleeping"'),
      },
      { line: 4, message: expect.stringContaining('Unknown priority "Huge"') },
      { line: 5, message: 'Done tasks need a completed date.' },
      { line: 6, message: expect.stringContaining('YYYY-MM-DD') },
      { line: 7, message: expect.stringContaining('completed date is before') },
      { line: 8, message: 'The created date is in the future.' },
    ]);
    expect(tasks.map((t) => t.title)).toEqual(['G']);
    expect(summary).toMatchObject({ rows: 8, valid: 1, invalid: 7 });
  });

  it('rejects files without a title column or with too many rows', () => {
    expect(plan('name2,status\nA,Open').fileError).toContain('"title" column');
    expect(plan('title\n').fileError).toBe('The file has no task rows.');
    const big = 'title\n' + 'x\n'.repeat(IMPORT_MAX_ROWS + 1);
    expect(plan(big).fileError).toContain(`At most ${IMPORT_MAX_ROWS}`);
  });
});

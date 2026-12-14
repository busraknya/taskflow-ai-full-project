import { csvCell, EXPORT_HEADER, tasksToCsv } from './task-export';

const base = {
  description: null,
  status: 'TODO',
  priority: 0,
  assigneeEmail: null,
  dueDate: null,
  dueDateIsDateOnly: false,
  createdAt: new Date('2026-12-01T09:00:00.000Z'),
  startedAt: null,
  completedAt: null,
  projectName: 'Website',
};

describe('task export CSV', () => {
  it('quotes commas, quotes and line breaks', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a, b')).toBe('"a, b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line\nbreak')).toBe('"line\nbreak"');
    expect(csvCell(null)).toBe('');
  });

  it.each(['=SUM(A1)', '+1', '-2', '@cmd', '\tx'])(
    'stops %j from running as a spreadsheet formula',
    (value) => {
      expect(csvCell(value).replace(/^"/, '').startsWith("'")).toBe(true);
    },
  );

  it('writes the import columns with readable values and a UTF-8 BOM', () => {
    const csv = tasksToCsv([
      {
        ...base,
        title: 'Görev ğüş',
        status: 'DONE',
        priority: 3,
        assigneeEmail: 'ann@example.test',
        dueDate: new Date('2026-12-20T00:00:00.000Z'),
        dueDateIsDateOnly: true,
        startedAt: new Date('2026-12-02T10:00:00.000Z'),
        completedAt: new Date('2026-12-03T11:00:00.000Z'),
      },
      {
        ...base,
        title: 'Exact deadline',
        dueDate: new Date('2026-12-21T15:30:00.000Z'),
      },
    ]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const [header, first, second] = csv.slice(1).trim().split('\r\n');
    expect(header).toBe(EXPORT_HEADER.join(','));
    expect(first).toBe(
      'Website,Görev ğüş,,Done,Urgent,ann@example.test,2026-12-20,2026-12-01T09:00:00.000Z,2026-12-02T10:00:00.000Z,2026-12-03T11:00:00.000Z',
    );
    expect(second).toContain(',To do,Normal,,2026-12-21T15:30:00.000Z,');
  });
});

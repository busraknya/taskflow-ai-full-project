/**
 * Task export as CSV. The columns match what the CSV import reads, so an
 * export can be imported into another TaskFlow (the Project column is extra
 * and ignored there).
 */
export interface ExportTask {
  title: string;
  description: string | null;
  status: string;
  priority: number;
  assigneeEmail: string | null;
  dueDate: Date | null;
  dueDateIsDateOnly: boolean;
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
  projectName: string;
}

export const EXPORT_HEADER = [
  'Project',
  'Title',
  'Description',
  'Status',
  'Priority',
  'Assignee',
  'Due date',
  'Created',
  'Started',
  'Completed',
];

const STATUS_NAME: Record<string, string> = {
  TODO: 'To do',
  IN_PROGRESS: 'In progress',
  IN_REVIEW: 'In review',
  DONE: 'Done',
};
const PRIORITY_NAME: Record<number, string> = {
  0: 'Normal',
  1: 'Low',
  2: 'Medium',
  3: 'Urgent',
};

/**
 * One CSV cell. Values that a spreadsheet would run as a formula (starting
 * with = + - @, tab or CR) get a leading apostrophe (CSV injection).
 */
export function csvCell(value: string | null | undefined): string {
  let text = value ?? '';
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const iso = (date: Date | null) => (date ? date.toISOString() : '');

export function tasksToCsv(tasks: ExportTask[]): string {
  const rows = tasks.map((t) => [
    t.projectName,
    t.title,
    t.description,
    STATUS_NAME[t.status] ?? t.status,
    PRIORITY_NAME[t.priority] ?? String(t.priority),
    t.assigneeEmail,
    t.dueDate
      ? t.dueDateIsDateOnly
        ? t.dueDate.toISOString().slice(0, 10)
        : t.dueDate.toISOString()
      : '',
    iso(t.createdAt),
    iso(t.startedAt),
    iso(t.completedAt),
  ]);
  // BOM so Excel opens UTF-8 (names with ğ, ü …) correctly.
  return (
    '\uFEFF' +
    [EXPORT_HEADER, ...rows]
      .map((row) => row.map(csvCell).join(','))
      .join('\r\n') +
    '\r\n'
  );
}

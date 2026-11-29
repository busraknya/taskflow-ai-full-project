/**
 * Converts issues fetched by fetch_jira.py into TaskFlow task histories and
 * builds training rows with the production feature and label code, one
 * workspace per Jira project. Validation tooling, not part of the product.
 *
 *   cd backend && npx ts-node --transpile-only ../tools/validation/jira-to-rows.ts <data_dir>
 *
 * Writes <data_dir>/rows/<source>-<project>.json (rows for the ML pipeline)
 * and <data_dir>/projects.json (counts and production readiness per project).
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { gunzipSync } from 'zlib';
import { historyRecorder } from '../../backend/src/imports/write-history';
import { buildTrainingRows } from '../../backend/src/risk-features/labels';
import { TimelineTask, WorkloadIndex } from '../../backend/src/risk-features/timeline';
import { assessReadiness } from '../../backend/src/risk-model/readiness';
import { readinessConfig } from '../../backend/src/risk-model/risk-model.config';
import type { TaskHistoryState } from '../../backend/src/task-events/task-history';

interface Change { at: string; field: string; from: string | null; to: string | null }
interface Issue {
  project: string;
  issue: string;
  created: string;
  duedate: string | null;
  status: 'new' | 'indeterminate' | 'done' | null;
  statusName: string | null;
  assignee: string | null;
  priority: string | null;
  commentTimes: string[];
  history: Change[];
}

/** Jira writes "+0000"; JavaScript wants "+00:00". */
const time = (s: string) => new Date(s.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'));
const day = (s: string | null) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? `${s.slice(0, 10)}T00:00:00.000Z` : null);

const PRIORITY: Record<string, number> = {
  trivial: 1, minor: 1, low: 1, lowest: 1,
  major: 2, medium: 2,
  critical: 3, blocker: 3, high: 3, highest: 3, urgent: 3,
};
const priority = (name: string | null) => PRIORITY[(name ?? '').toLowerCase().split(' ')[0]] ?? 0;

export function convert(issues: Issue[]): Map<string, TimelineTask[]> {
  // Status names to categories, learnt from current statuses; names never
  // seen as a current status fall back to keywords.
  const category = new Map<string, string>();
  for (const i of issues) if (i.statusName && i.status) category.set(i.statusName.toLowerCase(), i.status);
  const status = (name: string | null): string => {
    const n = (name ?? '').toLowerCase();
    const c = category.get(n) ?? (/(closed|resolved|done|fixed|complete)/.test(n) ? 'done' : /(open|new|backlog|to do|reopen)/.test(n) ? 'new' : 'indeterminate');
    if (c === 'done') return 'DONE';
    if (c === 'new') return 'TODO';
    return /(review|verif|test|qa)/.test(n) ? 'IN_REVIEW' : 'IN_PROGRESS';
  };

  const byProject = new Map<string, TimelineTask[]>();
  let seq = 0;
  for (const issue of issues) {
    const changes = [...issue.history].sort((a, b) => time(a.at).getTime() - time(b.at).getTime());
    const first = (field: string) => changes.find((c) => c.field === field);
    // Initial values: the "from" of the first change, else the current value.
    const initial: TaskHistoryState = {
      status: first('status') ? status(first('status')!.from) : status(issue.statusName),
      priority: priority(first('priority') ? first('priority')!.from : issue.priority),
      assigneeId: first('assignee') ? first('assignee')!.from : issue.assignee,
      dueDate: day(first('duedate') ? first('duedate')!.from : issue.duedate),
      dueDateIsDateOnly: true,
      completedAt: null,
      commentCount: 0,
    };
    const created = time(issue.created);
    if (initial.status === 'DONE') initial.completedAt = created.toISOString();
    const recorder = historyRecorder(initial, created);

    const steps: Array<{ at: Date; apply: () => void }> = changes.map((c) => ({
      at: time(c.at),
      apply: () => {
        if (c.field === 'status') {
          const next = status(c.to);
          recorder.change(time(c.at), {
            status: next,
            completedAt: next === 'DONE' ? recorder.state.completedAt ?? time(c.at).toISOString() : null,
          });
        } else if (c.field === 'duedate') recorder.change(time(c.at), { dueDate: day(c.to) });
        else if (c.field === 'assignee') recorder.change(time(c.at), { assigneeId: c.to });
        else if (c.field === 'priority') recorder.change(time(c.at), { priority: priority(c.to) });
      },
    }));
    for (const at of issue.commentTimes) {
      steps.push({ at: time(at), apply: () => recorder.change(time(at), { commentCount: recorder.state.commentCount + 1 }) });
    }
    steps.sort((a, b) => a.at.getTime() - b.at.getTime()).forEach((s) => s.apply());

    const list = byProject.get(issue.project) ?? [];
    list.push({
      id: issue.issue,
      projectId: issue.project,
      removedAt: null,
      events: recorder.events.map((e) => ({ ...e, seq: ++seq })),
    });
    byProject.set(issue.project, list);
  }
  return byProject;
}

if (require.main === module) {
  const dir = process.argv[2];
  const observedAt = new Date();
  mkdirSync(join(dir, 'rows'), { recursive: true });
  const report: unknown[] = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.jsonl.gz'))) {
    const source = file.replace('.jsonl.gz', '');
    const issues = gunzipSync(readFileSync(join(dir, file)))
      .toString('utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Issue);
    for (const [project, timelines] of convert(issues)) {
      const workload = new WorkloadIndex(timelines, 'UTC');
      const rows = buildTrainingRows(timelines, { observedAt, timeZone: 'UTC', workload });
      const assignees = new Set(timelines.flatMap((t) => t.events.map((e) => (e.newValue as { assigneeId?: string } | null)?.assigneeId).filter(Boolean))).size;
      const readiness = assessReadiness(rows, { assignees, now: observedAt }, readinessConfig());
      const name = `${source}-${project}`;
      report.push({
        name,
        issues: timelines.length,
        rows: rows.length,
        labelledTasks: readiness.labelableTasks,
        lateShare: rows.length ? rows.filter((r) => r.label === 1).length / rows.length : null,
        productionReady: readiness.ready,
        checks: Object.fromEntries(readiness.checks.map((c) => [c.name, c.value])),
      });
      if (rows.length > 0) {
        writeFileSync(
          join(dir, 'rows', `${name}.json`),
          JSON.stringify(rows.map((r) => ({ taskId: r.taskId, projectId: r.projectId, asOf: r.asOf.toISOString(), label: r.label, features: r.features }))),
        );
      }
    }
  }
  writeFileSync(join(dir, 'projects.json'), JSON.stringify(report, null, 1));
  console.log(`${report.length} projects; production-ready: ${report.filter((r) => (r as { productionReady: boolean }).productionReady).length}`);
}

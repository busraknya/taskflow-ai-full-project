"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { getErrorMessage, type ApiErrorBody } from "@/lib/errors";
import { Alert } from "@/components/ui/Alert";
import { Button } from "@/components/ui/Button";
import { Field, Select } from "@/components/ui/Field";
import { useFeedback } from "@/components/ui/Feedback";

interface ImportReport {
  imported: number;
  errors: Array<{ line: number; message: string }>;
  summary: {
    rows: number;
    valid: number;
    invalid: number;
    unknownAssignees: string[];
    withoutCreatedDate: number;
    withDueDate: number;
    done: number;
  };
}

const COLUMNS =
  "title, status, priority, assignee, due date, created, started, completed, description";

/**
 * Imports tasks from a CSV export (Jira, Trello, Asana, a spreadsheet). The
 * file is checked first; nothing is written until the preview is confirmed.
 */
export function TaskImport({ workspaceId }: { workspaceId: string }) {
  const { toast } = useFeedback();
  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>(
    [],
  );
  const [projectId, setProjectId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.get(`/workspaces/${workspaceId}/projects`).then(
      (res) => {
        const list = res.data as Array<{ id: string; name: string }>;
        setProjects(list);
        setProjectId((current) => current || list[0]?.id || "");
      },
      () => setError("Projects could not be loaded."),
    );
  }, [workspaceId]);

  const send = async (dryRun: boolean) => {
    if (!file || !projectId) return;
    setBusy(true);
    setError("");
    try {
      const form = new FormData();
      form.append("projectId", projectId);
      form.append("file", file);
      const res = await api.post(
        `/workspaces/${workspaceId}/imports/tasks${dryRun ? "?dryRun=true" : ""}`,
        form,
        {
          headers: { "Content-Type": "multipart/form-data" },
        },
      );
      const report = res.data as ImportReport;
      if (dryRun) {
        setPreview(report);
      } else {
        toast(
          `${report.imported} ${report.imported === 1 ? "task" : "tasks"} imported.`,
        );
        setPreview(null);
        setFile(null);
        if (input.current) input.current.value = "";
      }
    } catch (err) {
      setError(
        getErrorMessage(
          (err as { response?: { data?: ApiErrorBody } }).response?.data,
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  const s = preview?.summary;
  return (
    <section className="flex flex-col gap-4 rounded-card border border-line bg-surface p-5">
      <div>
        <h2 className="text-sm font-semibold text-fg">Import tasks</h2>
        <p className="mt-1 text-[13px] text-fg-muted">
          Bring in tasks from a CSV file, for example an export from another
          tool. Columns: {COLUMNS}. Only &ldquo;title&rdquo; is required; dates
          use YYYY-MM-DD. Created, started and completed dates become the task
          history, so delay-risk training can use your past work.
        </p>
      </div>
      <Alert message={error} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Into project">
          {(props) => (
            <Select
              {...props}
              value={projectId}
              onChange={(e) => {
                setProjectId(e.target.value);
                setPreview(null);
              }}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="CSV file" hint="Up to 5,000 tasks and 2 MB.">
          {(props) => (
            <input
              {...props}
              ref={input}
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => {
                setFile(e.target.files?.[0] ?? null);
                setPreview(null);
              }}
              className="block w-full text-[13px] text-fg-muted file:mr-3 file:rounded file:border file:border-line file:bg-subtle file:px-3 file:py-1.5 file:text-[13px] file:text-fg"
            />
          )}
        </Field>
      </div>

      {s && (
        <div
          className="flex flex-col gap-2 rounded-card border border-line bg-subtle p-4 text-[13px]"
          aria-live="polite"
        >
          <p className="font-medium text-fg">
            {s.valid} of {s.rows} rows can be imported
            {s.invalid > 0 && `; ${s.invalid} will be skipped`}.
          </p>
          <ul className="list-disc space-y-0.5 pl-5 text-fg-muted">
            <li>
              {s.done} done, {s.valid - s.done} open
            </li>
            <li>{s.withDueDate} with a due date</li>
            {s.withoutCreatedDate > 0 && (
              <li>
                {s.withoutCreatedDate} without a created date (they start today
                and add no history)
              </li>
            )}
            {s.unknownAssignees.length > 0 && (
              <li>
                Not workspace members, imported unassigned:{" "}
                {s.unknownAssignees.join(", ")}
              </li>
            )}
          </ul>
          {preview.errors.length > 0 && (
            <details>
              <summary className="cursor-pointer text-fg">Skipped rows</summary>
              <ul className="mt-1 space-y-0.5 text-fg-muted">
                {preview.errors.map((e) => (
                  <li key={e.line}>
                    Line {e.line}: {e.message}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      <div className="flex justify-end gap-2">
        {preview && preview.summary.valid > 0 ? (
          <Button variant="primary" loading={busy} onClick={() => send(false)}>
            Import {preview.summary.valid}{" "}
            {preview.summary.valid === 1 ? "task" : "tasks"}
          </Button>
        ) : (
          <Button
            variant="secondary"
            loading={busy}
            disabled={!file || !projectId}
            onClick={() => send(true)}
          >
            Check file
          </Button>
        )}
      </div>
    </section>
  );
}

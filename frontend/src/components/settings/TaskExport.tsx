'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { useFeedback } from '@/components/ui/Feedback';

/** Every member can download the workspace's tasks as CSV (the import's format). */
export function TaskExport({ workspaceId }: { workspaceId: string }) {
  const { toast } = useFeedback();
  const [loading, setLoading] = useState(false);

  const download = async () => {
    setLoading(true);
    try {
      const res = await api.get<Blob>(`/workspaces/${workspaceId}/exports/tasks`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = `taskflow-tasks-${new Date().toISOString().slice(0, 10)}.csv`;
      // Attached and revoked a moment later: some browsers cancel the download otherwise.
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      toast('The tasks could not be exported. Try again.', 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="flex flex-col gap-4 rounded-card border border-line bg-surface p-5">
      <div>
        <h2 className="text-sm font-semibold text-fg">Export tasks</h2>
        <p className="mt-1 text-[13px] text-fg-muted">
          Download all tasks of this workspace as a CSV file. It opens in a spreadsheet, and it can be imported into
          another TaskFlow workspace.
        </p>
      </div>
      <div>
        <Button onClick={download} loading={loading}>
          Download CSV
        </Button>
      </div>
    </section>
  );
}

'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { getErrorMessage, type ApiErrorBody } from '@/lib/errors';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';
import { useFeedback } from '@/components/ui/Feedback';

const errorBody = (err: unknown) => (err as { response?: { data?: ApiErrorBody } }).response?.data;

/**
 * Leaving is open to everyone (the last owner is told to hand over first).
 * Deleting is for the owner only, confirmed by typing the workspace name.
 */
export function LeaveOrDeleteWorkspace({ workspace }: { workspace: { id: string; name: string; role: string } }) {
  const router = useRouter();
  const { toast, confirm } = useFeedback();
  const [confirmName, setConfirmName] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const isOwner = workspace.role === 'OWNER';

  const leave = async () => {
    const ok = await confirm({
      title: `Leave ${workspace.name}?`,
      description: 'You lose access to this workspace. Your open tasks become unassigned; your comments stay.',
      confirmLabel: 'Leave workspace',
      destructive: true,
    });
    if (!ok) return;
    try {
      await api.post(`/workspaces/${workspace.id}/leave`);
      toast(`You left ${workspace.name}.`);
      router.push('/workspaces');
    } catch (err) {
      toast(getErrorMessage(errorBody(err)), 'error');
    }
  };

  const remove = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleting(true);
    setError('');
    try {
      await api.delete(`/workspaces/${workspace.id}`, { data: { confirmName } });
      toast(`${workspace.name} was deleted.`);
      router.push('/workspaces');
    } catch (err) {
      setError(getErrorMessage(errorBody(err)));
      setDeleting(false);
    }
  };

  return (
    <section className="flex flex-col gap-5 rounded-card border border-danger/40 bg-surface p-5">
      <div className="flex flex-col gap-3">
        <div>
          <h2 className="text-sm font-semibold text-fg">Leave workspace</h2>
          <p className="mt-1 text-[13px] text-fg-muted">
            {isOwner
              ? 'An owner can leave only if another owner remains: first make another member the owner on the Members page, or delete the workspace.'
              : 'You can come back only with a new invitation.'}
          </p>
        </div>
        <div>
          <Button variant="secondary" onClick={leave}>
            Leave workspace
          </Button>
        </div>
      </div>

      {isOwner && (
        <form onSubmit={remove} className="flex flex-col gap-3 border-t border-line pt-5">
          <div>
            <h2 className="text-sm font-semibold text-danger">Delete workspace</h2>
            <p className="mt-1 text-[13px] text-fg-muted">
              Deletes all projects, tasks, comments, history, members, invitations and the workspace&apos;s risk model.
              This cannot be undone. Download a CSV export first if you want to keep the tasks.
            </p>
          </div>
          <Alert message={error} />
          <Field label={`Type "${workspace.name}" to confirm`}>
            {(props) => <Input {...props} autoComplete="off" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} />}
          </Field>
          <div>
            <Button type="submit" variant="danger" loading={deleting} disabled={confirmName.trim() !== workspace.name.trim()}>
              Delete workspace
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

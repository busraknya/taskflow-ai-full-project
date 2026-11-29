'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { getErrorMessage, type ApiErrorBody } from '@/lib/errors';
import { useWorkspace } from '@/lib/workspace';
import { PageHeader } from '@/components/layout/AppShell';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Field, Input, Select } from '@/components/ui/Field';
import { useFeedback } from '@/components/ui/Feedback';
import { TaskImport } from '@/components/settings/TaskImport';

/** Owners and admins rename the workspace, set its time zone and import tasks. */
export default function WorkspaceSettingsPage() {
  const { workspace, canManage, reload } = useWorkspace();
  const router = useRouter();
  const { toast } = useFeedback();
  const [name, setName] = useState(workspace.name);
  const [timezone, setTimezone] = useState(workspace.timezone || 'UTC');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const zones = useMemo(() => {
    const all = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
    return all.includes(timezone) ? all : [timezone, ...all];
  }, [timezone]);

  if (!canManage) {
    return (
      <div className="px-4 py-10 sm:px-6">
        <EmptyState title="Only owners and admins can change workspace settings" />
      </div>
    );
  }

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.patch(`/workspaces/${workspace.id}`, { name: name.trim(), timezone });
      await reload();
      toast('Workspace settings saved.');
      router.refresh();
    } catch (err) {
      setError(getErrorMessage((err as { response?: { data?: ApiErrorBody } }).response?.data));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader title="Settings" description={`General settings for ${workspace.name}.`} />
      <div className="flex w-full max-w-3xl flex-col gap-6 px-4 py-6 sm:px-6">
        <form onSubmit={save} className="flex flex-col gap-4 rounded-card border border-line bg-surface p-5">
          <Alert message={error} />
          <Field label="Workspace name">
            {(props) => <Input {...props} required minLength={2} maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />}
          </Field>
          <Field label="Time zone" hint="Due dates without a time end at midnight in this time zone.">
            {(props) => (
              <Select {...props} value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                {zones.map((zone) => (
                  <option key={zone} value={zone}>
                    {zone.replace(/_/g, ' ')}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <p className="text-[13px] text-fg-muted">
            The address <span className="font-mono">/w/{workspace.slug}</span> stays the same.
          </p>
          <div className="flex justify-end">
            <Button type="submit" variant="primary" loading={saving}>
              Save changes
            </Button>
          </div>
        </form>
        <TaskImport workspaceId={workspace.id} />
      </div>
    </>
  );
}

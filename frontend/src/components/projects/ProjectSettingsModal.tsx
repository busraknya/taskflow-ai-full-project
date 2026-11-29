'use client';

import { useState } from 'react';
import { getErrorMessage, type ApiErrorBody } from '@/lib/errors';
import type { Project } from '@/lib/tasks';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Field, Input, Textarea } from '@/components/ui/Field';

interface ProjectSettingsModalProps {
  project: Project | null;
  onClose: () => void;
  onSave: (changes: { name: string; description: string }) => Promise<void>;
  onDelete: () => Promise<void>;
}

/** Rename a project or delete it (owners and admins). */
export function ProjectSettingsModal({ project, onClose, onSave, onDelete }: ProjectSettingsModalProps) {
  return (
    <Dialog open={project !== null} onClose={onClose} title="Project settings">
      {project && <ProjectForm key={project.id} project={project} onClose={onClose} onSave={onSave} onDelete={onDelete} />}
    </Dialog>
  );
}

function ProjectForm({ project, onClose, onSave, onDelete }: Omit<ProjectSettingsModalProps, 'project'> & { project: Project }) {
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const run = async (action: () => Promise<void>) => {
    setSaving(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(getErrorMessage((err as { response?: { data?: ApiErrorBody } }).response?.data));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => onSave({ name: name.trim(), description }));
        }}
        className="flex flex-col gap-4"
      >
        <Alert message={error} />
        <Field label="Name">
          {(props) => <Input {...props} data-autofocus required minLength={2} maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label="Description" hint="Optional">
          {(props) => <Textarea {...props} value={description} onChange={(e) => setDescription(e.target.value)} />}
        </Field>
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" loading={saving}>
            Save changes
          </Button>
        </div>
      </form>
      <section className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-sm font-semibold text-fg">Delete project</h3>
          <p className="text-[13px] text-fg-muted">Its board and tasks will no longer be shown.</p>
        </div>
        <Button variant="danger" disabled={saving} onClick={() => run(onDelete)}>
          Delete project
        </Button>
      </section>
    </div>
  );
}

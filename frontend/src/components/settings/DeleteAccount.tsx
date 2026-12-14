'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { getErrorMessage, type ApiErrorBody } from '@/lib/errors';
import { useAuthStore } from '@/store/useAuthStore';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';
import { useFeedback } from '@/components/ui/Feedback';

/**
 * Deletes the signed-in account after the password. The server refuses while
 * the person is the only owner of a workspace and says which one.
 */
export function DeleteAccount() {
  const router = useRouter();
  const { confirm } = useFeedback();
  const clearAuth = useAuthStore((state) => state.clearAuth);
  const [password, setPassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  const remove = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await confirm({
      title: 'Delete your account?',
      description: 'You leave every workspace and your name and email are removed. Your comments stay as "Deleted user". This cannot be undone.',
      confirmLabel: 'Delete my account',
      destructive: true,
    });
    if (!ok) return;
    setDeleting(true);
    setError('');
    try {
      await api.delete('/users/me', { data: { password } });
      clearAuth();
      router.push('/login');
    } catch (err) {
      setError(getErrorMessage((err as { response?: { data?: ApiErrorBody } }).response?.data));
      setDeleting(false);
    }
  };

  return (
    <form onSubmit={remove} className="flex flex-col gap-3 border-t border-line pt-5">
      <div>
        <h3 className="text-sm font-semibold text-danger">Delete account</h3>
        <p className="mt-1 text-[13px] text-fg-muted">
          Removes your name and email from this server and signs you out everywhere. If you are the only owner of a
          workspace, make someone else the owner or delete that workspace first.
        </p>
      </div>
      <Alert message={error} />
      <Field label="Password to confirm">
        {(props) => <Input {...props} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />}
      </Field>
      <div>
        <Button type="submit" variant="danger" loading={deleting} disabled={!password}>
          Delete account
        </Button>
      </div>
    </form>
  );
}

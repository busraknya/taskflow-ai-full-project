'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { getErrorMessage, type ApiErrorBody } from '@/lib/errors';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';

export default function ResetPasswordPage() {
  const [token, setToken] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [done, setDone] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const fromHash = window.location.hash.slice(1);
    // Keep the single-use token out of the address bar and history.
    if (fromHash) window.history.replaceState(null, '', '/reset-password');
    queueMicrotask(() => setToken(fromHash || ''));
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setLoading(true);
    setError('');
    try {
      const res = await api.post<{ message: string }>('/auth/password-reset/confirm', { token, newPassword: password });
      setDone(res.data.message);
    } catch (err) {
      setError(getErrorMessage((err as { response?: { data?: ApiErrorBody } }).response?.data));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Choose a new password"
      footer={
        <Link href="/login" className="font-medium text-accent hover:underline">
          Back to sign in
        </Link>
      }
    >
      {done ? (
        <div className="flex flex-col gap-4">
          <Alert type="success" message={done} />
          <Link href="/login" className="inline-flex h-9 items-center justify-center rounded-control bg-accent px-3.5 text-sm font-medium text-accent-fg hover:bg-accent-hover">
            Sign in
          </Link>
        </div>
      ) : token === '' ? (
        <div className="flex flex-col gap-3">
          <Alert message="This page needs the link from your password reset email." />
          <Link href="/forgot-password" className="text-sm font-medium text-accent hover:underline">
            Request a new link
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Alert message={error} />
          <Field label="New password" hint="At least 8 characters, including a number. You will be signed out on all devices.">
            {(props) => (
              <Input {...props} type="password" autoComplete="new-password" required minLength={8} pattern=".*\d.*" value={password} onChange={(e) => setPassword(e.target.value)} />
            )}
          </Field>
          <Button type="submit" variant="primary" loading={loading} disabled={token === null} className="mt-2 w-full">
            Set new password
          </Button>
          {error && (
            <Link href="/forgot-password" className="text-[13px] font-medium text-accent hover:underline">
              Request a new link
            </Link>
          )}
        </form>
      )}
    </AuthLayout>
  );
}

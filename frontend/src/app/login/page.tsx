'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { getErrorMessage, type ApiErrorBody } from '@/lib/errors';
import { pendingInvitation, postLoginPath } from '@/lib/invitations';
import { useRegistrationOpen } from '@/lib/registration';
import { useAuthStore } from '@/store/useAuthStore';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';

interface DemoAccount {
  role: string;
  email: string;
  password: string;
}

const ROLE_LABELS: Record<string, string> = { OWNER: 'Owner', MEMBER: 'Member', VIEWER: 'Viewer' };

export default function LoginPage() {
  const router = useRouter();
  const setAuth = useAuthStore((state) => state.setAuth);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  // Only a live demo server (DEMO_MODE=true) answers; elsewhere it is a 404.
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);
  const registrationOpen = useRegistrationOpen();
  // Someone who opened an invitation link but has no account yet must be able
  // to sign up from here, even on an invite-only server. Read lazily: the
  // server render has no sessionStorage, and the footer waits for
  // registrationOpen anyway, so the first render does not depend on it.
  const [invited] = useState(() => typeof window !== 'undefined' && Boolean(pendingInvitation()));

  useEffect(() => {
    api
      .get<{ accounts: DemoAccount[] }>('/demo')
      .then((res) => setDemoAccounts(res.data.accounts))
      .catch(() => {});
  }, []);

  const signIn = async (credentials: { email: string; password: string }) => {
    setError('');
    setLoading(true);
    try {
      const res = await api.post('/auth/login', credentials);
      setAuth(res.data.user, res.data.accessToken);
      // Returns to a pending invitation or a safe ?next= path.
      router.push(postLoginPath(window.location.search));
    } catch (err) {
      setError(getErrorMessage((err as { response?: { data?: ApiErrorBody } }).response?.data));
      setLoading(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void signIn({ email, password });
  };

  return (
    <AuthLayout
      title="Sign in"
      description="Welcome back. Sign in to your workspaces."
      footer={
        invited && registrationOpen !== null ? (
          <>
            Invited and new to TaskFlow?{' '}
            <Link href={`/register?next=${encodeURIComponent('/invite')}`} className="font-medium text-accent hover:underline">
              Create an account
            </Link>
          </>
        ) : registrationOpen ? (
          <>
            New to TaskFlow?{' '}
            <Link href="/register" className="font-medium text-accent hover:underline">
              Create an account
            </Link>
          </>
        ) : registrationOpen === false ? (
          'New here? Ask a workspace owner or admin to invite you.'
        ) : undefined
      }
    >
      {demoAccounts.length > 0 && (
        <section aria-labelledby="demo-heading" className="flex flex-col gap-3 rounded-card border border-line bg-subtle p-4">
          <div>
            <h2 id="demo-heading" className="text-sm font-semibold text-fg">
              Live demo
            </h2>
            <p className="mt-1 text-[13px] text-fg-muted">
              Sign in with a sample account. Data resets every night, and account and workspace settings are turned off.
            </p>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {demoAccounts.map((account) => (
              <Button
                key={account.email}
                size="sm"
                disabled={loading}
                onClick={() => {
                  // Signs in without filling the form, so the browser does not
                  // offer to save, or check, a shared demo password. Only the
                  // credentials: the API rejects unknown fields such as role.
                  void signIn({ email: account.email, password: account.password });
                }}
              >
                {ROLE_LABELS[account.role] ?? account.role}
              </Button>
            ))}
          </div>
        </section>
      )}
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Alert message={error} />
        <Field label="Email">
          {(props) => <Input {...props} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />}
        </Field>
        <Field label="Password">
          {(props) => <Input {...props} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />}
        </Field>
        <Link href="/forgot-password" className="-mt-2 self-end text-[13px] font-medium text-accent hover:underline">
          Forgot password?
        </Link>
        <Button type="submit" variant="primary" loading={loading} className="mt-2 w-full">
          Sign in
        </Button>
      </form>
    </AuthLayout>
  );
}

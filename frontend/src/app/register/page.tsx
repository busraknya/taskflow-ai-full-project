'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { getErrorMessage, type ApiErrorBody } from '@/lib/errors';
import { pendingInvitation, safeNextPath } from '@/lib/invitations';
import { useRegistrationStatus } from '@/lib/registration';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';

export default function RegisterPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [fullName, setFullName] = useState('');
  // Prefilled from an invitation link (?email=).
  const [email, setEmail] = useState(searchParams.get('email') ?? '');
  const [password, setPassword] = useState('');
  const [setupCode, setSetupCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const registration = useRegistrationStatus();
  const registrationOpen = registration?.open ?? null;
  // Set by the invitation page; lets invited people sign up on an invite-only server.
  // Read lazily: the server render has no sessionStorage, and the first render
  // does not depend on it (registrationOpen is still null then).
  const [invitationToken] = useState(() => (typeof window === 'undefined' ? null : pendingInvitation()));
  const closed = registrationOpen === false && !invitationToken;
  // Coming from the sign-in page, the invited address is not in the URL:
  // read it from the invitation, since only that address can sign up with it.
  useEffect(() => {
    if (!invitationToken || searchParams.get('email')) return;
    api
      .post<{ email: string }>('/invitations/preview', { token: invitationToken })
      .then((res) => setEmail((current) => current || res.data.email))
      .catch(() => undefined);
  }, [invitationToken, searchParams]);
  // First account on a fresh invite-only server: prove access to the server's .env.
  const askSetupCode = Boolean(registration?.setupCode) && !invitationToken;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await api.post('/auth/register', {
        fullName,
        email,
        password,
        ...(invitationToken && { invitationToken }),
        ...(askSetupCode && { setupCode }),
      });
      const next = safeNextPath(searchParams.get('next'));
      router.push(next ? `/login?next=${encodeURIComponent(next)}` : '/login');
    } catch (err) {
      setError(getErrorMessage((err as { response?: { data?: ApiErrorBody } }).response?.data));
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Create your account"
      description={
        closed
          ? undefined
          : askSetupCode
            ? 'This server has no accounts yet. Create the first one: yours.'
            : 'You can create a workspace or accept an invitation next.'
      }
      footer={
        <>
          Already have an account?{' '}
          <Link href="/login" className="font-medium text-accent hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      {closed ? (
        <p className="text-sm text-fg-muted">
          Sign-up on this server is by invitation only. Ask a workspace owner or admin to invite you, then open the link from your invitation.
        </p>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Alert message={error} />
          <Field label="Full name">
            {(props) => <Input {...props} autoComplete="name" required maxLength={100} value={fullName} onChange={(e) => setFullName(e.target.value)} />}
          </Field>
          <Field label="Email">
            {(props) => <Input {...props} type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />}
          </Field>
          <Field label="Password" hint="At least 8 characters, including a number.">
            {(props) => (
              <Input {...props} type="password" autoComplete="new-password" required minLength={8} pattern=".*\d.*" value={password} onChange={(e) => setPassword(e.target.value)} />
            )}
          </Field>
          {askSetupCode && (
            <Field label="Setup code" hint="The SETUP_CODE value from your server's .env file. Only the first account needs it.">
              {(props) => <Input {...props} type="password" autoComplete="off" required value={setupCode} onChange={(e) => setSetupCode(e.target.value)} />}
            </Field>
          )}
          <Button type="submit" variant="primary" loading={loading} className="mt-2 w-full">
            Create account
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}

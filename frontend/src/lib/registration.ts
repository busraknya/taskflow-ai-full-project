import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

export interface RegistrationStatus {
  /** Sign-up works without an invitation (REGISTRATION_MODE, enforced by the backend). */
  open: boolean;
  /** The first account on this server must enter SETUP_CODE from the server's .env. */
  setupCode: boolean;
}

/**
 * Who can sign up on this server. `null` while loading; if the check fails the
 * form is shown and the backend decides.
 */
export function useRegistrationStatus(): RegistrationStatus | null {
  const [status, setStatus] = useState<RegistrationStatus | null>(null);
  useEffect(() => {
    api
      .get<Partial<RegistrationStatus>>('/auth/registration')
      .then((res) => setStatus({ open: Boolean(res.data.open), setupCode: Boolean(res.data.setupCode) }))
      .catch(() => setStatus({ open: true, setupCode: false }));
  }, []);
  return status;
}

/** Whether this server lets people sign up without an invitation; `null` while loading. */
export function useRegistrationOpen(): boolean | null {
  return useRegistrationStatus()?.open ?? null;
}

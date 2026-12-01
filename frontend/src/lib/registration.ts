import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

/**
 * Whether this server lets people sign up without an invitation
 * (REGISTRATION_MODE on the backend, which also enforces it). `null` while
 * loading; if the check fails the form is shown and the backend decides.
 */
export function useRegistrationOpen(): boolean | null {
  const [open, setOpen] = useState<boolean | null>(null);
  useEffect(() => {
    api
      .get<{ open: boolean }>('/auth/registration')
      .then((res) => setOpen(res.data.open))
      .catch(() => setOpen(true));
  }, []);
  return open;
}

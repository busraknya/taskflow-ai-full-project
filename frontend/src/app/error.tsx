'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { Button } from '@/components/ui/Button';

/** Shown when a page fails unexpectedly, instead of a blank or unbranded screen. */
export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    // Visible in the browser console for support; no details are shown on screen.
    console.error(error);
  }, [error]);

  return (
    <AuthLayout
      title="Something went wrong"
      description="This page could not be shown. Try again; if it keeps happening, tell your administrator."
      footer={
        <Link href="/workspaces" className="font-medium text-accent hover:underline">
          Go to your workspaces
        </Link>
      }
    >
      <Button variant="primary" className="w-full" onClick={() => retry()}>
        Try again
      </Button>
    </AuthLayout>
  );
}

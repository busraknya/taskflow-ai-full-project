import Link from 'next/link';
import { AuthLayout } from '@/components/layout/AuthLayout';

/** Shown for any address the app does not know. A Server Component: it ships with every page. */
export default function NotFound() {
  return (
    <AuthLayout title="Page not found" description="This address does not exist, or the link is old.">
      <Link
        href="/workspaces"
        className="inline-flex h-9 items-center justify-center rounded-control bg-accent px-3.5 text-sm font-medium text-accent-fg hover:bg-accent-hover"
      >
        Go to your workspaces
      </Link>
    </AuthLayout>
  );
}

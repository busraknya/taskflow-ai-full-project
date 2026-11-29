/**
 * Operator command: prints a single-use password reset link for an account.
 * Use it when email delivery is not configured.
 *
 *   docker compose exec backend npm run user:reset-link -- someone@example.com
 *
 * Send the link to the user through a trusted channel; it is valid for 1 hour.
 */
import { PrismaService } from '../prisma/prisma.service';
import { issuePasswordResetToken } from '../auth/password-reset';

async function main(): Promise<number> {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) {
    console.error('Usage: npm run user:reset-link -- <email>');
    return 2;
  }
  const prisma = new PrismaService();
  try {
    const user = await prisma.user.findFirst({
      where: { email, deletedAt: null, disabledAt: null },
      select: { id: true },
    });
    if (!user) {
      console.error(`No active account with the email ${email}.`);
      return 1;
    }
    const { resetUrl, expiresAt } = await issuePasswordResetToken(
      prisma,
      user.id,
    );
    console.log(
      `Password reset link for ${email} (valid until ${expiresAt.toISOString()}, single use):`,
    );
    console.log(resetUrl);
    return 0;
  } finally {
    await prisma.onModuleDestroy();
  }
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(
      'Could not create a reset link:',
      error instanceof Error ? error.message : error,
    );
    process.exit(1);
  },
);

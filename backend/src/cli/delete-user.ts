/**
 * Operator command: deletes an account and its personal data (for example
 * after an erasure request), without the person's password.
 *
 *   docker compose exec backend npm run user:delete -- someone@example.com
 *
 * Same rules as deleting from the app: refused while the person is the only
 * owner of a workspace.
 */
import { HttpException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { deleteAccount } from '../users/account-deletion';

async function main(): Promise<number> {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) {
    console.error('Usage: npm run user:delete -- <email>');
    return 2;
  }
  const prisma = new PrismaService();
  try {
    const user = await prisma.user.findFirst({
      where: { email, deletedAt: null },
      select: { id: true },
    });
    if (!user) {
      console.error(`No account with the email ${email}.`);
      return 1;
    }
    try {
      await deleteAccount(prisma, user.id);
    } catch (error) {
      if (error instanceof HttpException) {
        const body = error.getResponse() as { message?: string };
        console.error(body.message ?? error.message);
        return 1;
      }
      throw error;
    }
    console.log(
      `Account ${email} deleted: personal data removed, sessions ended, open tasks unassigned.`,
    );
    return 0;
  } finally {
    await prisma.onModuleDestroy();
  }
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(
      'The account could not be deleted:',
      error instanceof Error ? error.message : error,
    );
    process.exit(1);
  },
);

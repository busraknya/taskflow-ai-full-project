import { createHash, randomBytes } from 'crypto';
import type { PrismaClient } from '@prisma/client';

export const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;
export const PASSWORD_RESET_REQUESTED_EVENT = 'password-reset.requested';

export interface PasswordResetRequestedEvent {
  tokenId: string;
  email: string;
  fullName: string;
  resetUrl: string;
  expiresAt: Date;
}

export function hashResetToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/**
 * The token travels in the URL fragment (#...), which browsers never send to
 * servers, so it stays out of access logs and Referer headers.
 */
export function resetUrlFor(token: string): string {
  const base = (process.env.FRONTEND_URL || 'http://localhost:3000').replace(
    /\/+$/,
    '',
  );
  return `${base}/reset-password#${token}`;
}

/**
 * Issues a new single-use reset link for a user and invalidates older unused
 * ones. Shared by the API and the operator CLI.
 */
export async function issuePasswordResetToken(
  prisma: Pick<PrismaClient, '$transaction'>,
  userId: string,
  now = new Date(),
): Promise<{ tokenId: string; resetUrl: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + PASSWORD_RESET_TTL_MS);
  const created = await prisma.$transaction(async (tx) => {
    await tx.passwordResetToken.updateMany({
      where: { userId, usedAt: null },
      data: { usedAt: now },
    });
    return tx.passwordResetToken.create({
      data: { userId, tokenHash: hashResetToken(token), expiresAt },
      select: { id: true },
    });
  });
  return { tokenId: created.id, resetUrl: resetUrlFor(token), expiresAt };
}

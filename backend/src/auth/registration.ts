/**
 * Who may create an account (`REGISTRATION_MODE`).
 *
 * - `invite` (default): only people holding a valid invitation for the email
 *   address they register with. While the server has no account at all, the
 *   first person may register, so the installer can sign up without a CLI.
 * - `open`: anyone who can reach the server.
 *
 * Enforced in AuthService.register; clients only read the state from
 * GET /auth/registration to show or hide the sign-up link.
 */
import { ForbiddenException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { hashToken } from '../workspaces/invitations.service';

export type RegistrationMode = 'open' | 'invite';

/** Throws on an unknown value; main.ts calls it at startup. */
export function registrationMode(): RegistrationMode {
  const raw = (process.env.REGISTRATION_MODE ?? '').trim().toLowerCase();
  if (raw === '' || raw === 'invite') return 'invite';
  if (raw === 'open') return 'open';
  throw new Error('REGISTRATION_MODE must be "invite" or "open".');
}

/** Any fixed key works; it only serialises first-account checks. */
const FIRST_ACCOUNT_LOCK = 4_242_001;

export const registrationClosed = () =>
  new ForbiddenException({
    code: 'REGISTRATION_CLOSED',
    message:
      'Sign-up on this server is by invitation only. Ask a workspace owner or admin to invite you.',
  });

/**
 * Throws REGISTRATION_CLOSED unless this sign-up is allowed. Call it inside
 * the transaction that creates the user: the advisory lock makes concurrent
 * "first account" sign-ups wait, so only one of them sees an empty server.
 */
export async function assertRegistrationAllowed(
  tx: Prisma.TransactionClient,
  email: string,
  invitationToken?: string,
): Promise<void> {
  if (registrationMode() === 'open') return;

  if (invitationToken && invitationToken.length <= 128) {
    const invitation = await tx.workspaceInvitation.findUnique({
      where: { tokenHash: hashToken(invitationToken) },
      select: {
        email: true,
        acceptedAt: true,
        revokedAt: true,
        expiresAt: true,
        workspace: { select: { deletedAt: true } },
      },
    });
    if (
      invitation &&
      !invitation.acceptedAt &&
      !invitation.revokedAt &&
      invitation.expiresAt > new Date() &&
      !invitation.workspace.deletedAt &&
      invitation.email === email.trim().toLowerCase()
    ) {
      return;
    }
  }

  await tx.$executeRaw`SELECT pg_advisory_xact_lock(${FIRST_ACCOUNT_LOCK})`;
  if ((await tx.user.count()) === 0) return;

  throw registrationClosed();
}

/** What the sign-up screens show. `open` is false when sign-up needs an invitation. */
export async function registrationStatus(
  prisma: Prisma.TransactionClient,
): Promise<{ mode: RegistrationMode; open: boolean }> {
  const mode = registrationMode();
  const open = mode === 'open' || (await prisma.user.count()) === 0;
  return { mode, open };
}

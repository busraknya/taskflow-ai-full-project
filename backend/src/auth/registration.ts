/**
 * Who may create an account (`REGISTRATION_MODE`).
 *
 * - `invite` (default): only people holding a valid invitation for the email
 *   address they register with. While the server has no account at all, the
 *   first person may register if they enter `SETUP_CODE` from the server's
 *   .env, so whoever finds a fresh install before its owner cannot take it.
 * - `open`: anyone who can reach the server.
 *
 * Enforced in AuthService.register; clients only read the state from
 * GET /auth/registration to show or hide the sign-up link.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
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

/** Shortest SETUP_CODE accepted; `openssl rand -hex 32` gives 64 characters. */
export const SETUP_CODE_MIN_LENGTH = 16;

/** SETUP_CODE from the environment, or null when missing or too short to be safe. */
function configuredSetupCode(): string | null {
  const code = process.env.SETUP_CODE?.trim() ?? '';
  return code.length >= SETUP_CODE_MIN_LENGTH ? code : null;
}

/** Constant-time comparison, so response timing does not reveal the code. */
function sameCode(given: string, expected: string): boolean {
  const digest = (v: string) => createHash('sha256').update(v).digest();
  return timingSafeEqual(digest(given.trim()), digest(expected));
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
  setupCode?: string,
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
  if ((await tx.user.count()) > 0) throw registrationClosed();

  // Empty server: the first account must prove access to the server's .env.
  const expected = configuredSetupCode();
  if (!expected) {
    throw new ForbiddenException({
      code: 'SETUP_CODE_NOT_CONFIGURED',
      message: `Set SETUP_CODE (at least ${SETUP_CODE_MIN_LENGTH} characters) in the server's .env file and restart TaskFlow to create the first account.`,
    });
  }
  if (!setupCode || !sameCode(setupCode, expected)) {
    throw new ForbiddenException({
      code: 'SETUP_CODE_INVALID',
      message:
        "The setup code is not correct. It is the SETUP_CODE value in the server's .env file.",
    });
  }
}

/**
 * What the sign-up screens show. `open` is false when sign-up needs an
 * invitation; `setupCode` is true when the form must ask for SETUP_CODE
 * (invite mode on a server without accounts).
 */
export async function registrationStatus(
  prisma: Prisma.TransactionClient,
): Promise<{ mode: RegistrationMode; open: boolean; setupCode: boolean }> {
  const mode = registrationMode();
  if (mode === 'open') return { mode, open: true, setupCode: false };
  const empty = (await prisma.user.count()) === 0;
  return { mode, open: empty, setupCode: empty };
}

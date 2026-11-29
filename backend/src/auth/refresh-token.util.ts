import { createHash, randomBytes } from 'crypto';

/** Refresh token lifetime. Also used for the cookie maxAge. */
export const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * A rotated token presented again within this window is treated as a benign
 * concurrent request (e.g. two tabs refreshing at once) instead of reuse.
 * Kept short so a stolen token is detected quickly (go_live M-4).
 */
export const REFRESH_REUSE_GRACE_MS = 10_000;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Absolute session lifetime from sign-in, however often the session is
 * refreshed (go_live M-3). SESSION_MAX_AGE_DAYS, 1–365, default 90.
 */
export function sessionMaxAgeMs(): number {
  const raw = process.env.SESSION_MAX_AGE_DAYS?.trim();
  const days = raw ? Number(raw) : 90;
  if (!Number.isInteger(days) || days < 1 || days > 365) {
    throw new Error(
      'SESSION_MAX_AGE_DAYS must be an integer between 1 and 365.',
    );
  }
  return days * DAY_MS;
}

/** Opaque, high-entropy refresh token (32 random bytes, base64url). */
export function generateRefreshToken(): string {
  return randomBytes(32).toString('base64url');
}

/** SHA-256 hex digest; the only form of the refresh token that is persisted. */
export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

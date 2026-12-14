import { Logger } from '@nestjs/common';
import * as nodemailer from 'nodemailer';

/**
 * Email delivery is off unless SMTP_HOST is configured. The product never
 * falls back to a third-party mail server: on a self-hosted installation no
 * data may leave the server without the operator's explicit configuration.
 */
export function isEmailDeliveryEnabled(): boolean {
  return Boolean(process.env.SMTP_HOST?.trim());
}

/** SMTP transport from the environment, or null when email is disabled. */
export function createMailTransport(): nodemailer.Transporter | null {
  if (!isEmailDeliveryEnabled()) return null;
  const port = Number.parseInt(process.env.SMTP_PORT || '587', 10);
  const user = process.env.SMTP_USER?.trim();
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST!.trim(),
    port,
    // 465 is implicit TLS; other ports upgrade with STARTTLS when offered.
    secure: port === 465,
    ...(user ? { auth: { user, pass: process.env.SMTP_PASSWORD || '' } } : {}),
  });
}

/**
 * Whether the SMTP server last accepted us: null until the startup check or a
 * send has answered. Kept per process; each backend checks at startup.
 */
let smtpWorking: boolean | null = null;

/** What the inviter is told about the invitation email. */
export type EmailDeliveryStatus = 'queued' | 'failing' | 'disabled';

export function emailDeliveryStatus(): EmailDeliveryStatus {
  if (!isEmailDeliveryEnabled()) return 'disabled';
  return smtpWorking === false ? 'failing' : 'queued';
}

/**
 * Errors that mean the SMTP settings (host, port, credentials, TLS) are wrong,
 * as opposed to one message being refused (for example a bad recipient).
 */
const SETTINGS_ERRORS: Record<string, string> = {
  EAUTH:
    'the SMTP server rejected the username or password (SMTP_USER, SMTP_PASSWORD). For Gmail, use an app password.',
  ECONNECTION:
    'the SMTP server could not be reached. Check SMTP_HOST and SMTP_PORT, and that the server may open outgoing connections on that port.',
  ETIMEDOUT:
    'the SMTP server did not answer in time. Check SMTP_HOST and SMTP_PORT, and the firewall.',
  ESOCKET:
    'the connection to the SMTP server failed. Check SMTP_HOST and SMTP_PORT (587 for STARTTLS, 465 for TLS).',
  EDNS: 'SMTP_HOST could not be found. Check its spelling.',
  ETLS: 'the secure connection failed. Use port 587 (STARTTLS) or 465 (TLS), as your provider says.',
};

const errorCode = (error: unknown): string | undefined =>
  error && typeof error === 'object' && 'code' in error
    ? String(error.code)
    : undefined;

/** A plain-language reason for an SMTP settings error, or null for other errors. */
export function smtpSettingsProblem(error: unknown): string | null {
  const code = errorCode(error);
  return code ? (SETTINGS_ERRORS[code] ?? null) : null;
}

/** Records the result of an SMTP check or send: 'ok', or the error it threw. */
export function recordSmtpResult(result: unknown): void {
  if (result === 'ok') smtpWorking = true;
  else if (smtpSettingsProblem(result)) smtpWorking = false;
}

const logger = new Logger('EmailDelivery');
let disabledWarningLogged = false;

/** Logs once per process that email is disabled. */
export function warnEmailDisabledOnce(): void {
  if (disabledWarningLogged) return;
  disabledWarningLogged = true;
  logger.warn(
    'Email delivery is disabled because SMTP_HOST is not set. Invitation links must be shared manually; see "Email delivery" in README.md.',
  );
}

/** For tests only. */
export function resetEmailWarningForTests(): void {
  disabledWarningLogged = false;
  smtpWorking = null;
}

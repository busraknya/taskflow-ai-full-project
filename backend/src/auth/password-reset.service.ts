import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import * as bcrypt from 'bcrypt';
import { RateLimitService } from '../common/rate-limit/rate-limit.service';
import { sha256Prefix } from '../common/rate-limit/rate-limit.util';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';
import {
  hashResetToken,
  issuePasswordResetToken,
  PASSWORD_RESET_REQUESTED_EVENT,
  type PasswordResetRequestedEvent,
} from './password-reset';

/** Reset emails per address per hour; more requests are answered but not sent. */
const EMAILS_PER_HOUR = 5;

export const PASSWORD_RESET_REQUEST_MESSAGE =
  'If an account exists for this email, we sent a link to reset the password. The link is valid for 1 hour.';

@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly authService: AuthService,
    private readonly rateLimit: RateLimitService,
    private readonly events: EventEmitter2,
  ) {}

  /**
   * Always answers the same way, so the endpoint does not reveal which
   * addresses have accounts. Without SMTP no email is sent; an operator can
   * issue a link with the CLI instead (see README).
   */
  async request(rawEmail: string): Promise<{ message: string }> {
    const email = rawEmail.trim().toLowerCase();
    // Counts every request for the address, so mailbox flooding is bounded
    // for unknown addresses too. Fails closed when Redis is down.
    const quota = await this.rateLimit.consume(
      `rate-limit:password-reset:${sha256Prefix(email)}`,
      EMAILS_PER_HOUR,
      60 * 60,
    );
    const user = await this.prisma.user.findFirst({
      where: { email, deletedAt: null, disabledAt: null },
      select: { id: true, email: true, fullName: true },
    });
    if (user && quota.allowed) {
      const issued = await issuePasswordResetToken(this.prisma, user.id);
      const event: PasswordResetRequestedEvent = {
        ...issued,
        email: user.email,
        fullName: user.fullName,
      };
      this.events.emit(PASSWORD_RESET_REQUESTED_EVENT, event);
    }
    return { message: PASSWORD_RESET_REQUEST_MESSAGE };
  }

  /**
   * Sets a new password with a valid, unused, unexpired link and signs the
   * user out everywhere. The link is consumed atomically under the same
   * per-user lock as password changes and refreshes.
   */
  async confirm(
    token: string,
    newPassword: string,
  ): Promise<{ message: string }> {
    const tokenHash = hashResetToken(token);
    const candidate = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      select: { userId: true },
    });
    if (!candidate) throw invalidLink();

    const passwordHash = await bcrypt.hash(newPassword, 10);
    const now = new Date();
    const done = await this.prisma.$transaction(async (tx) => {
      const locked = await this.authService.lockUser(tx, candidate.userId);
      if (!locked || locked.blocked) return false;
      const used = await tx.passwordResetToken.updateMany({
        where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (used.count !== 1) return false;
      await tx.user.update({
        where: { id: candidate.userId },
        data: { passwordHash, passwordChangedAt: now },
      });
      await this.authService.revokeAllForUser(candidate.userId, tx);
      return true;
    });
    if (!done) throw invalidLink();

    this.logger.log(`Password reset completed for user ${candidate.userId}.`);
    return {
      message: 'Your password has been reset. Sign in with your new password.',
    };
  }
}

function invalidLink() {
  return new BadRequestException({
    code: 'INVALID_RESET_TOKEN',
    message:
      'This password reset link is invalid or has expired. Request a new one.',
  });
}

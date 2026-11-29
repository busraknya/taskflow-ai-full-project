import { Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { describeError } from '../common/logging/log-sanitizer';
import {
  PASSWORD_RESET_REQUESTED_EVENT,
  type PasswordResetRequestedEvent,
} from '../auth/password-reset';
import {
  isEmailDeliveryEnabled,
  warnEmailDisabledOnce,
} from './mail-transport';

@Injectable()
export class PasswordResetListener {
  private readonly logger = new Logger(PasswordResetListener.name);

  constructor(@InjectQueue('email') private readonly emailQueue: Queue) {}

  @OnEvent(PASSWORD_RESET_REQUESTED_EVENT)
  async handle(payload: PasswordResetRequestedEvent): Promise<void> {
    if (!isEmailDeliveryEnabled()) {
      // Without SMTP an operator issues the link with the CLI (see README).
      warnEmailDisabledOnce();
      return;
    }
    try {
      await this.emailQueue.add(
        'send-email',
        {
          recipient: payload.email,
          subject: 'Reset your TaskFlow AI password',
          templateData: {
            type: 'password-reset',
            fullName: payload.fullName,
            resetUrl: payload.resetUrl,
            expiresAt: payload.expiresAt.toISOString(),
          },
        },
        {
          jobId: `password-reset-${payload.tokenId}`,
          // The job carries the secret link: keep it in Redis only briefly.
          removeOnComplete: true,
          removeOnFail: { age: 60 * 60 },
        },
      );
    } catch (error) {
      const { summary, stack } = describeError(error);
      this.logger.error(
        `Failed to enqueue password reset email for token ${payload.tokenId}: ${summary}`,
        stack,
      );
    }
  }
}

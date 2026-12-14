import { Logger } from '@nestjs/common';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import {
  escapeHtml,
  safeHttpUrl,
  sanitizeHeaderText,
} from './email-template.util';
import { describeError, maskEmail } from '../common/logging/log-sanitizer';
import {
  createMailTransport,
  recordSmtpResult,
  smtpSettingsProblem,
  warnEmailDisabledOnce,
} from './mail-transport';

type TaskAssignedTemplateData = {
  type?: 'task-assigned';
  fullName: string;
  taskTitle: string;
  taskId: string;
  /** Opens the task on its board; absent in jobs queued before it existed. */
  taskUrl?: string;
};

type WorkspaceInvitationTemplateData = {
  type: 'workspace-invitation';
  /** Unknown for addresses without an account. */
  fullName?: string | null;
  inviterName?: string | null;
  workspaceName: string;
  expiresAt: string;
  acceptUrl: string;
};

type PasswordResetTemplateData = {
  type: 'password-reset';
  fullName: string;
  resetUrl: string;
  expiresAt: string;
};

type EmailJobData = {
  recipient: string;
  subject: string;
  templateData:
    | TaskAssignedTemplateData
    | WorkspaceInvitationTemplateData
    | PasswordResetTemplateData;
};

@Processor('email')
export class EmailProcessor extends WorkerHost {
  private readonly logger = new Logger(EmailProcessor.name);

  async process(job: Job<EmailJobData>): Promise<{ sent: boolean }> {
    const { recipient, subject, templateData } = job.data;
    const transporter = createMailTransport();
    if (!transporter) {
      // Email is disabled (no SMTP_HOST): never contact any mail server.
      warnEmailDisabledOnce();
      return { sent: false };
    }

    let text: string;
    let html: string;

    if (templateData.type === 'password-reset') {
      // Validated before escaping: escaping alone would allow javascript: links.
      const resetUrl = safeHttpUrl(templateData.resetUrl);
      text = [
        `Hello ${templateData.fullName},`,
        'Someone asked to reset the password of your TaskFlow account.',
        resetUrl
          ? `Open this link to choose a new password (valid for 1 hour, once): ${resetUrl}`
          : 'Request a new link from the sign-in page.',
        'If you did not ask for this, ignore this email; your password stays the same.',
      ].join('\n\n');
      html = [
        `<p>Hello <b>${escapeHtml(templateData.fullName)}</b>,</p>`,
        '<p>Someone asked to reset the password of your TaskFlow account.</p>',
        resetUrl
          ? `<p><a href="${escapeHtml(resetUrl)}">Choose a new password</a>. The link is valid for 1 hour and works once.</p>`
          : '<p>Request a new link from the sign-in page.</p>',
        '<p>If you did not ask for this, ignore this email; your password stays the same.</p>',
      ].join('');
    } else if (templateData.type === 'workspace-invitation') {
      const expiresAt = new Date(templateData.expiresAt).toLocaleString();
      // URLs are validated (http/https only) before HTML-escaping; escaping
      // alone would still allow e.g. javascript: links.
      const acceptUrl = safeHttpUrl(templateData.acceptUrl);
      const inviter = templateData.inviterName?.trim();
      const invitedBy = inviter ? `${inviter} invited you` : 'You were invited';
      text = [
        templateData.fullName ? `Hello ${templateData.fullName},` : 'Hello,',
        `${invitedBy} to join ${templateData.workspaceName} on TaskFlow.`,
        acceptUrl
          ? `Open this link to accept (you can create an account there if you do not have one): ${acceptUrl}`
          : 'Ask the person who invited you for a new invitation link.',
        `This invitation expires on ${expiresAt}. If you did not expect it, you can ignore this email.`,
      ].join('\n\n');
      html = [
        templateData.fullName
          ? `<p>Hello <b>${escapeHtml(templateData.fullName)}</b>,</p>`
          : '<p>Hello,</p>',
        inviter
          ? `<p><b>${escapeHtml(inviter)}</b> invited you to join <b>${escapeHtml(templateData.workspaceName)}</b> on TaskFlow.</p>`
          : `<p>You were invited to join <b>${escapeHtml(templateData.workspaceName)}</b> on TaskFlow.</p>`,
        acceptUrl
          ? `<p><a href="${escapeHtml(acceptUrl)}">Accept the invitation</a> (you can create an account there if you do not have one).</p>`
          : '<p>Ask the person who invited you for a new invitation link.</p>',
        `<p>This invitation expires on ${escapeHtml(expiresAt)}. If you did not expect it, you can ignore this email.</p>`,
      ].join('');
    } else {
      const taskUrl = safeHttpUrl(templateData.taskUrl);
      text = [
        `Hello ${templateData.fullName},`,
        `You have been assigned to task: ${templateData.taskTitle}`,
        ...(taskUrl ? [`Open it: ${taskUrl}`] : []),
      ].join('\n\n');
      html = [
        `<p>Hello <b>${escapeHtml(templateData.fullName)}</b>,</p>`,
        `<p>You have been assigned to task: <b>${escapeHtml(templateData.taskTitle)}</b></p>`,
        ...(taskUrl
          ? [`<p><a href="${escapeHtml(taskUrl)}">Open the task</a></p>`]
          : []),
      ].join('');
    }

    try {
      await transporter.sendMail({
        from: process.env.SMTP_FROM || 'noreply@taskflow.local',
        to: recipient,
        // Subjects embed user-controlled names (workspace, task title).
        subject: sanitizeHeaderText(subject),
        text,
        html,
      });
      recordSmtpResult('ok');
      this.logger.log(`Email sent to ${maskEmail(recipient)}.`);
      return { sent: true };
    } catch (error) {
      // SMTP replies can echo the recipient; describeError masks addresses.
      recordSmtpResult(error);
      const { summary, stack } = describeError(error);
      const problem = smtpSettingsProblem(error);
      this.logger.error(
        `Failed to send email to ${maskEmail(recipient)}: ${summary}` +
          (problem ? `: ${problem}` : ''),
        stack,
      );
      throw error;
    }
  }
}

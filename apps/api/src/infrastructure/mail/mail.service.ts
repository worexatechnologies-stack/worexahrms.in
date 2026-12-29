import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';
import { BullQueueService, HRMS_MAIL_QUEUE } from '../queue/bull-queue.service';

export interface OutboundEmailPayload {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripEnvQuotes(value?: string | null): string {
  if (value === undefined || value === null) return '';
  const trimmed = String(value).trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function formatSmtpError(err: any): string {
  if (!err) return 'Unknown SMTP error';
  const tags: string[] = [];
  if (err.code) tags.push(`code=${err.code}`);
  if (err.responseCode) tags.push(`responseCode=${err.responseCode}`);
  if (err.command) tags.push(`command=${err.command}`);
  const detail = err.message || String(err);
  return tags.length > 0 ? `[${tags.join(' ')}] ${detail}` : detail;
}

const SMTP_CONNECTION_TIMEOUT_MS = 15_000;
const SMTP_GREETING_TIMEOUT_MS = 15_000;
const SMTP_SOCKET_TIMEOUT_MS = 20_000;

@Injectable()
export class MailService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MailService.name);
  private transporter: Transporter | null = null;

  constructor(
    private readonly configService: ConfigService,
    @Optional() private readonly bullQueue?: BullQueueService,
  ) {}

  onModuleInit() {
    this.bullQueue?.registerHandler<OutboundEmailPayload>(
      HRMS_MAIL_QUEUE,
      'send-email',
      async (payload) => {
        await this.sendMail(payload);
      },
    );

    const transporter = this.getTransporter();
    if (!transporter) {
      this.logger.warn(
        'Nodemailer SMTP is not configured (set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS in root .env for Docker or apps/api/.env locally).',
      );
      return;
    }

    transporter
      .verify()
      .then(() => {
        this.logger.log('Nodemailer SMTP transporter verified and ready.');
      })
      .catch((err) => {
        this.logger.error(
          `Nodemailer SMTP verification failed: ${formatSmtpError(err)}`,
        );
      });
  }

  onModuleDestroy(): void {
    if (this.transporter && typeof this.transporter.close === 'function') {
      this.transporter.close();
    }
    this.transporter = null;
  }

  private getTransporter(): Transporter | null {
    if (this.transporter) return this.transporter;

    const smtpUrl = stripEnvQuotes(this.configService.get<string>('SMTP_URL')).trim();
    if (smtpUrl) {
      this.transporter = nodemailer.createTransport(smtpUrl);
      return this.transporter;
    }

    const service = stripEnvQuotes(this.configService.get<string>('SMTP_SERVICE')).trim();
    const host = stripEnvQuotes(this.configService.get<string>('SMTP_HOST')).trim();
    if (!host && !service) return null;

    const rawPort = stripEnvQuotes(this.configService.get<string>('SMTP_PORT')).trim();
    const parsedPort = rawPort ? Number(rawPort) : 587;
    const port =
      Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort <= 65535
        ? Math.floor(parsedPort)
        : 587;
    const rawSecure = stripEnvQuotes(this.configService.get<string>('SMTP_SECURE'))
      .trim()
      .toLowerCase();
    const secure = rawSecure === 'true' || rawSecure === '1' || port === 465;
    const user = stripEnvQuotes(this.configService.get<string>('SMTP_USER')).trim();
    const pass = stripEnvQuotes(this.configService.get<string>('SMTP_PASS'));

    if ((user && !pass) || (!user && pass)) {
      this.logger.warn(
        'Incomplete SMTP auth configuration: both SMTP_USER and SMTP_PASS must be set.',
      );
    }

    this.transporter = nodemailer.createTransport({
      ...(service ? { service } : { host, port, secure }),
      ...(user && pass ? { auth: { user, pass } } : {}),
      connectionTimeout: SMTP_CONNECTION_TIMEOUT_MS,
      greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
      socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
    });

    return this.transporter;
  }

  private async queueOrSendMail(
    payload: OutboundEmailPayload,
    contextLabel: string,
  ): Promise<void> {
    try {
      if (this.bullQueue) {
        await this.bullQueue.enqueue(HRMS_MAIL_QUEUE, 'send-email', payload, {
          attempts: 3,
          backoff: { type: 'exponential', delay: 2000 },
          removeOnComplete: true,
          removeOnFail: 50,
        });
        return;
      }

      await this.sendMail(payload);
    } catch (err) {
      this.logger.warn(
        `Failed to ${contextLabel} to ${payload.to}: ${(err as Error)?.message}`,
      );
    }
  }

  async sendMail(
    payload: OutboundEmailPayload,
  ): Promise<{ queued: boolean; mode: 'smtp'; messageId: string }> {
    const transporter = this.getTransporter();

    if (!transporter) {
      this.logger.error(
        `Cannot send email "${payload.subject}" to ${payload.to}: SMTP is not configured.`,
      );
      throw new ServiceUnavailableException(
        'Email service is not configured. Please configure SMTP_HOST, SMTP_PORT, SMTP_USER, and SMTP_PASS.',
      );
    }

    const fromAddress =
      stripEnvQuotes(this.configService.get<string>('SMTP_FROM')).trim() ||
      stripEnvQuotes(this.configService.get<string>('SMTP_USER')).trim() ||
      'no-reply@worexa.com';
    const from = fromAddress.includes('<') ? fromAddress : `"Worexa HRMS" <${fromAddress}>`;

    const safeTo = String(payload.to || '').replace(/[\r\n]+/g, '').trim();
    const safeSubject = String(payload.subject || '').replace(/[\r\n]+/g, ' ').trim();

    try {
      const info = await transporter.sendMail({
        from,
        to: safeTo,
        subject: safeSubject,
        text: payload.text,
        html: payload.html,
      });

      this.logger.log(
        `[SMTP] Email sent to=${safeTo} subject="${safeSubject}" messageId=${info.messageId}`,
      );
      return { queued: true, mode: 'smtp', messageId: info.messageId };
    } catch (err: any) {
      this.logger.error(
        `[SMTP] Failed to send email to=${safeTo} subject="${safeSubject}": ${formatSmtpError(err)}`,
      );
      throw new ServiceUnavailableException(
        'Unable to deliver email via SMTP. Please verify your SMTP configuration and try again.',
      );
    }
  }

  async sendPasswordResetOtpEmail(params: {
    to: string;
    name: string;
    companyName: string;
    otp: string;
    expiresMinutes: number;
  }): Promise<{ queued: boolean; mode: 'smtp'; messageId: string }> {
    const safeName = escapeHtml(params.name || 'Team Member');
    const safeCompany = escapeHtml(params.companyName || 'Worexa HRMS');
    const safeOtp = escapeHtml(params.otp);

    const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#edf2f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;background:#ffffff;border-radius:16px;border:1px solid #e2e8f0;overflow:hidden;">
          <tr>
            <td style="background:#0f172a;padding:22px 28px;">
              <div style="font-size:16px;font-weight:800;letter-spacing:-0.02em;color:#ffffff;">WOREXA <span style="color:#f97316;">HRMS</span></div>
              <div style="font-size:11px;color:#94a3b8;margin-top:2px;">${safeCompany} · Security Verification</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <p style="margin:0 0 12px;font-size:15px;font-weight:600;">Hi ${safeName},</p>
              <p style="margin:0 0 20px;font-size:13.5px;line-height:1.6;color:#475569;">
                We received a request to reset your Worexa HRMS password. Use the one-time verification code below to proceed:
              </p>
              <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:12px;padding:18px;text-align:center;margin:0 0 20px;">
                <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.12em;color:#64748b;font-weight:700;margin-bottom:6px;">Verification Code</div>
                <div style="font-size:32px;font-weight:800;letter-spacing:0.28em;color:#2563eb;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${safeOtp}</div>
              </div>
              <p style="margin:0 0 12px;font-size:12.5px;line-height:1.5;color:#64748b;">
                This code expires in <strong>${params.expiresMinutes} minutes</strong> and can only be used once.
              </p>
              <p style="margin:0;font-size:12px;line-height:1.5;color:#94a3b8;">
                If you did not request a password reset, you can safely ignore this email—your account remains secure.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    return this.sendMail({
      to: params.to,
      subject: `${params.otp} is your Worexa HRMS password reset code`,
      text: `Hi ${params.name || 'Team Member'},\n\nYour Worexa HRMS password reset verification code is: ${params.otp}\nThis code expires in ${params.expiresMinutes} minutes.\n\nIf you did not request this, please ignore this email.`,
      html,
    });
  }

  async sendPasswordResetConfirmationEmail(params: {
    to: string;
    name: string;
    companyName: string;
  }): Promise<void> {
    const safeName = escapeHtml(params.name || 'Team Member');
    const safeCompany = escapeHtml(params.companyName || 'Worexa HRMS');

    const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"></head>
<body style="margin:0;padding:24px;background:#edf2f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;border:1px solid #e2e8f0;padding:28px;">
    <div style="font-size:15px;font-weight:800;color:#0f172a;margin-bottom:12px;">WOREXA <span style="color:#f97316;">HRMS</span> · ${safeCompany}</div>
    <p style="font-size:14px;margin:0 0 10px;">Hi ${safeName},</p>
    <p style="font-size:13.5px;line-height:1.6;color:#475569;margin:0 0 12px;">
      Your Worexa HRMS account password was successfully changed. All previous active sessions have been signed out.
    </p>
    <p style="font-size:12px;color:#94a3b8;margin:0;">
      If you did not perform this change, please contact your HR Administrator immediately.
    </p>
  </div>
</body>
</html>`;

    await this.queueOrSendMail(
      {
        to: params.to,
        subject: 'Your Worexa HRMS password has been updated',
        text: `Hi ${params.name || 'Team Member'}, your Worexa HRMS password was successfully updated.`,
        html,
      },
      'send password change confirmation',
    );
  }

  async sendOnboardingWelcomeEmail(params: {
    to: string;
    name: string;
    companyName: string;
    employeeCode: string;
    designation?: string | null;
    joiningDate?: string | null;
    setupUrl: string;
  }): Promise<{ queued: boolean; mode: 'smtp'; messageId: string }> {
    const safeName = escapeHtml(params.name || 'Team Member');
    const safeCompany = escapeHtml(params.companyName || 'Worexa HRMS');
    const safeCode = escapeHtml(params.employeeCode || '');
    const safeRole = escapeHtml(params.designation || 'Team Member');
    const safeJoin = escapeHtml(params.joiningDate || 'Upcoming');
    const safeUrl = escapeHtml(params.setupUrl);

    const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#edf2f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#ffffff;border-radius:16px;border:1px solid #e2e8f0;overflow:hidden;">
          <tr>
            <td style="background:#0f172a;padding:24px 28px;">
              <div style="font-size:16px;font-weight:800;letter-spacing:-0.02em;color:#ffffff;">WOREXA <span style="color:#f97316;">HRMS</span></div>
              <div style="font-size:11px;color:#94a3b8;margin-top:3px;">${safeCompany} · Welcome &amp; Employee Onboarding</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <p style="margin:0 0 10px;font-size:16px;font-weight:700;">Welcome aboard, ${safeName}!</p>
              <p style="margin:0 0 18px;font-size:13.5px;line-height:1.6;color:#475569;">
                Your onboarding profile at <strong>${safeCompany}</strong> has been initiated. Please set your portal password and complete your Employee Self-Service (ESS) onboarding forms and document uploads.
              </p>
              <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:14px 16px;margin:0 0 22px;font-size:12.5px;line-height:1.7;color:#334155;">
                <div><strong>Employee Code:</strong> ${safeCode}</div>
                <div><strong>Role:</strong> ${safeRole}</div>
                <div><strong>Joining Date:</strong> ${safeJoin}</div>
                <div><strong>Login Email:</strong> ${escapeHtml(params.to)}</div>
              </div>
              <div style="text-align:center;margin:0 0 22px;">
                <a href="${safeUrl}" style="display:inline-block;background:#2563eb;color:#ffffff;font-weight:700;font-size:13.5px;padding:12px 24px;border-radius:10px;text-decoration:none;">
                  Set Password &amp; Open ESS Onboarding Portal
                </a>
              </div>
              <p style="margin:0 0 8px;font-size:12px;line-height:1.5;color:#64748b;">
                If the button above does not work, copy and paste this link into your browser:
              </p>
              <p style="margin:0 0 14px;font-size:11px;word-break:break-all;color:#2563eb;">${safeUrl}</p>
              <p style="margin:0;font-size:11.5px;color:#94a3b8;">
                This onboarding link remains valid for 24 hours. After 24 hours it will expire—please contact HR if you need a new link.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

    return this.sendMail({
      to: params.to,
      subject: `Welcome to ${params.companyName || 'Worexa'} — Set your password & complete onboarding`,
      text: `Welcome aboard, ${params.name}!\n\nSet your password and complete your onboarding here:\n${params.setupUrl}\n\nThis onboarding link is valid for 24 hours.\n\nEmployee Code: ${params.employeeCode}\nLogin Email: ${params.to}\nJoining Date: ${params.joiningDate || 'Upcoming'}`,
      html,
    });
  }

  async sendOnboardingActionEmail(params: {
    to: string;
    name: string;
    companyName: string;
    subject: string;
    heading: string;
    bodyText: string;
    ctaUrl?: string;
    ctaLabel?: string;
  }): Promise<void> {
    const safeName = escapeHtml(params.name || 'Team Member');
    const safeCompany = escapeHtml(params.companyName || 'Worexa HRMS');
    const safeHeading = escapeHtml(params.heading);
    const safeBody = escapeHtml(params.bodyText).replace(/\n/g, '<br/>');

    const ctaHtml =
      params.ctaUrl && params.ctaLabel
        ? `<div style="margin:20px 0 8px;"><a href="${escapeHtml(params.ctaUrl)}" style="display:inline-block;background:#2563eb;color:#ffffff;font-weight:700;font-size:13px;padding:10px 20px;border-radius:10px;text-decoration:none;">${escapeHtml(params.ctaLabel)}</a></div>`
        : '';

    const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"></head>
<body style="margin:0;padding:24px;background:#edf2f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <div style="max-width:500px;margin:0 auto;background:#ffffff;border-radius:16px;border:1px solid #e2e8f0;padding:28px;">
    <div style="font-size:15px;font-weight:800;color:#0f172a;margin-bottom:12px;">WOREXA <span style="color:#f97316;">HRMS</span> · ${safeCompany}</div>
    <h2 style="font-size:16px;margin:0 0 10px;">${safeHeading}</h2>
    <p style="font-size:13.5px;margin:0 0 10px;">Hi ${safeName},</p>
    <p style="font-size:13.5px;line-height:1.6;color:#475569;margin:0 0 12px;">${safeBody}</p>
    ${ctaHtml}
  </div>
</body>
</html>`;

    await this.queueOrSendMail(
      {
        to: params.to,
        subject: params.subject,
        text: `Hi ${params.name},\n\n${params.bodyText}`,
        html,
      },
      'send onboarding action email',
    );
  }
}

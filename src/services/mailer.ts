import nodemailer, { type Transporter } from 'nodemailer';
import type { SmtpConfig } from '../config.js';
import { AppError } from '../lib/errors.js';

export interface Mailer {
  /** True when SMTP is configured on the server. */
  isConfigured(): boolean;
  sendTestEmail(input: { to: string; subject: string; body: string }): Promise<void>;
}

/**
 * Test-email-only mailer. Recipients are validated against TEST_EMAIL in the
 * route layer as well as here (defence in depth); this service refuses to
 * send to any other address regardless of caller input. SMTP credentials
 * never leave the server.
 */
export class SmtpTestMailer implements Mailer {
  private readonly transporter: Transporter | null;
  private readonly testEmail: string | undefined;

  constructor(
    private readonly smtp: SmtpConfig | null,
    testEmail: string | undefined,
    transporterOverride?: Transporter,
  ) {
    this.testEmail = testEmail;
    if (transporterOverride) {
      this.transporter = transporterOverride;
    } else if (smtp) {
      this.transporter = nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.port === 465,
        ...(smtp.user ? { auth: { user: smtp.user, pass: smtp.pass ?? '' } } : {}),
      });
    } else {
      this.transporter = null;
    }
  }

  isConfigured(): boolean {
    return this.transporter !== null && Boolean(this.testEmail);
  }

  async sendTestEmail(input: { to: string; subject: string; body: string }): Promise<void> {
    if (!this.isConfigured() || !this.transporter || !this.smtp) {
      throw new AppError(
        503,
        'SMTP_NOT_CONFIGURED',
        'SMTP is not configured. Set SMTP_HOST, SMTP_FROM and TEST_EMAIL on the server to enable test sending; the draft has been retained.',
      );
    }
    if (!this.testEmail || input.to.trim().toLowerCase() !== this.testEmail.trim().toLowerCase()) {
      throw new AppError(
        403,
        'TEST_RECIPIENT_ONLY',
        'Test email can only be sent to the TEST_EMAIL address configured on the server.',
      );
    }
    await this.transporter.sendMail({
      from: this.smtp.from,
      to: this.testEmail,
      subject: input.subject,
      text: input.body,
    });
  }
}

/** Mailer used when SMTP is absent: reports configuration, never sends. */
export class UnconfiguredMailer implements Mailer {
  isConfigured(): boolean {
    return false;
  }
  async sendTestEmail(): Promise<void> {
    throw new AppError(
      503,
      'SMTP_NOT_CONFIGURED',
      'SMTP is not configured. Set SMTP_HOST, SMTP_FROM and TEST_EMAIL on the server to enable test sending; the draft has been retained.',
    );
  }
}

export function createMailer(smtp: SmtpConfig | null, testEmail: string | undefined): Mailer {
  if (!smtp || !testEmail) return new UnconfiguredMailer();
  return new SmtpTestMailer(smtp, testEmail);
}

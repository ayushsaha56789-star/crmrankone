import nodemailer, { type Transporter } from 'nodemailer';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

let transporter: Transporter | null = null;
if (env.SMTP_HOST) {
  transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD ?? '' } } : {}),
  });
}

/** Messages captured in tests (and when SMTP isn't configured). */
export const outbox: MailMessage[] = [];

/**
 * Send an email. Without SMTP (local dev) the message is logged so you can
 * click verification and reset links straight from the API console.
 * Failures are logged, not thrown: a mail outage must not break sign-up.
 */
export async function sendMail(message: MailMessage): Promise<void> {
  if (!transporter) {
    outbox.push(message);
    if (outbox.length > 100) outbox.shift();
    if (!env.isTest)
      logger.info(
        { to: message.to, subject: message.subject },
        `Email (not sent, no SMTP):\n${message.text}`,
      );
    return;
  }
  try {
    await transporter.sendMail({ from: env.EMAIL_FROM, ...message });
  } catch (err) {
    logger.error({ err, to: message.to, subject: message.subject }, 'Failed to send email');
  }
}

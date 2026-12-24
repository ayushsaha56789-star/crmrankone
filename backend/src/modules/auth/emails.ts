import { env } from '../../config/env.js';
import { escapeHtml } from '../../lib/http.js';
import type { MailMessage } from '../../lib/mailer.js';

function layout(title: string, intro: string, cta: { label: string; url: string }, footer: string): string {
  const t = escapeHtml(title);
  return `<!doctype html><html><body style="margin:0;background:#f8f8fa;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1f2937">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:40px 16px">
<table role="presentation" width="100%" style="max-width:520px;background:#ffffff;border-radius:16px;border:1px solid #ececf3;padding:36px">
<tr><td style="font-weight:700;font-size:18px;color:#5046e5;padding-bottom:24px">RankOne CRM</td></tr>
<tr><td style="font-size:22px;font-weight:650;padding-bottom:12px">${t}</td></tr>
<tr><td style="font-size:15px;line-height:1.6;color:#4b5563;padding-bottom:28px">${intro}</td></tr>
<tr><td><a href="${escapeHtml(cta.url)}" style="display:inline-block;background:#5046e5;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:10px">${escapeHtml(cta.label)}</a></td></tr>
<tr><td style="font-size:13px;line-height:1.6;color:#9ca3af;padding-top:28px">${footer}</td></tr>
</table></td></tr></table></body></html>`;
}

export function verifyEmailMessage(to: string, firstName: string, token: string): MailMessage {
  const url = `${env.APP_URL}/verify-email?token=${encodeURIComponent(token)}`;
  return {
    to,
    subject: 'Confirm your email for RankOne CRM',
    text: `Hi ${firstName},\n\nConfirm your email address: ${url}\n\nThis link expires in 24 hours.`,
    html: layout(
      'Confirm your email',
      `Hi ${escapeHtml(firstName)}, confirm your email address to finish setting up your workspace.`,
      { label: 'Confirm email', url },
      'This link expires in 24 hours. If you did not create an account, you can ignore this email.',
    ),
  };
}

export function resetPasswordMessage(to: string, firstName: string, token: string): MailMessage {
  const url = `${env.APP_URL}/reset-password?token=${encodeURIComponent(token)}`;
  return {
    to,
    subject: 'Reset your RankOne CRM password',
    text: `Hi ${firstName},\n\nReset your password: ${url}\n\nThis link expires in 30 minutes. If you didn't ask for this, ignore this email.`,
    html: layout(
      'Reset your password',
      `Hi ${escapeHtml(firstName)}, we received a request to reset your password.`,
      { label: 'Choose a new password', url },
      "This link expires in 30 minutes and works once. If you didn't ask for this, your password is unchanged and you can ignore this email.",
    ),
  };
}

export function inviteMessage(
  to: string,
  inviterName: string,
  organizationName: string,
  token: string,
): MailMessage {
  const url = `${env.APP_URL}/invite?token=${encodeURIComponent(token)}`;
  return {
    to,
    subject: `${inviterName} invited you to ${organizationName} on RankOne CRM`,
    text: `${inviterName} invited you to join ${organizationName} on RankOne CRM.\n\nAccept the invite: ${url}\n\nThis invite expires in 7 days.`,
    html: layout(
      `Join ${organizationName}`,
      `<strong>${escapeHtml(inviterName)}</strong> invited you to join <strong>${escapeHtml(organizationName)}</strong> on RankOne CRM.`,
      { label: 'Accept invite', url },
      'This invite expires in 7 days.',
    ),
  };
}

import nodemailer from 'nodemailer';
import { config } from '../config.js';

const transport = config.SMTP_HOST
  ? nodemailer.createTransport({
      host: config.SMTP_HOST,
      port: config.SMTP_PORT,
      secure: config.SMTP_SECURE,
      auth: config.SMTP_USER ? { user: config.SMTP_USER, pass: config.SMTP_PASS } : undefined,
    })
  : null;

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export async function sendPasswordReset(to: string, name: string, link: string, log: { info: (msg: string) => void }) {
  const subject = 'Reset your OpenShelves admin password';
  const text = `Hi ${name},\n\nUse this link to choose a new password. It works once and expires in 60 minutes:\n\n${link}\n\nIf you didn't ask for this, ignore this email; your password hasn't changed.\n`;
  const html = `<p>Hi ${escapeHtml(name)},</p><p>Use this link to choose a new password. It works once and expires in 60 minutes:</p><p><a href="${escapeHtml(link)}">Reset your password</a></p><p>If you didn't ask for this, ignore this email; your password hasn't changed.</p>`;
  if (!transport) {
    log.info(`[mail disabled] Password reset for ${to}: ${link}`);
    return;
  }
  await transport.sendMail({ from: config.MAIL_FROM, to, subject, text, html });
}

/** one email to one person; with no mail server set up it is only written to the log */
export async function sendMail(to: string, subject: string, text: string, html: string, log: { info: (msg: string) => void }) {
  if (!transport) {
    log.info(`[mail disabled] To ${to}: ${subject}`);
    return;
  }
  await transport.sendMail({ from: config.MAIL_FROM, to, subject, text, html });
}

export { escapeHtml };

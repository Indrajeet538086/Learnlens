import { Injectable, Logger } from "@nestjs/common";
import nodemailer from "nodemailer";

import { config } from "../config.js";

function getAuth() {
  if (config.SMTP_USER) {
    return { user: config.SMTP_USER, pass: config.SMTP_PASS };
  }
  return undefined;
}

// locally the mailpit container catches the emails (http://localhost:8025)
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  private readonly transport = nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_PORT === 465,
    auth: getAuth(),

    // keep connections open and reuse them, so an email does not start with a slow login
    pool: true,
    maxConnections: 3,
    maxMessages: 100,

    // give up on a stuck connection, the caller can try again
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });

  // open the first connection when the app starts, so the first sign up is not slow
  onModuleInit() {
    this.transport.verify().catch((error) => {
      this.logger.warn(
        `mail server is not reachable yet: ${(error as Error).message}`,
      );
    });
  }

  async sendVerificationCode(to: string, name: string, code: string) {
    await this.transport.sendMail({
      from: config.MAIL_FROM,
      replyTo: config.MAIL_REPLY_TO,
      to,
      subject: `${code} is your LearnLens verification code`,
      text:
        `Hi ${name},\n\n` +
        `Your LearnLens verification code is: ${code}\n\n` +
        `Type it on the sign up page to finish creating your account. ` +
        `It works for 15 minutes.\n\n` +
        `If you did not try to create a LearnLens account, you can ignore this email: ` +
        `nobody can use your address without this code.\n\n` +
        `This is an automatic message, replies are not read.\n` +
        `LearnLens`,
      html: verificationHtml(name, code),
      // tells mail programs this is an automatic message, so they don't send auto-replies
      headers: {
        "Auto-Submitted": "auto-generated",
        "X-Auto-Response-Suppress": "All",
      },
    });
  }
}

// table layout and inline styles because mail programs ignore style sheets
function verificationHtml(name: string, code: string) {
  return `<!doctype html>
<html>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f1f5f9;padding:24px 12px">
    <tr><td align="center">
      <table role="presentation" width="480" cellspacing="0" cellpadding="0" style="max-width:480px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden">
        <tr><td style="background:#4f46e5;padding:20px 28px;color:#ffffff;font-size:20px;font-weight:bold">LearnLens</td></tr>
        <tr><td style="padding:28px">
          <p style="margin:0 0 12px;font-size:16px">Hi ${escapeHtml(name)},</p>
          <p style="margin:0 0 20px;font-size:16px;line-height:1.5">Use this code to finish creating your LearnLens account:</p>
          <p style="margin:0 0 20px;text-align:center">
            <span style="display:inline-block;background:#eef2ff;border:1px solid #c7d2fe;border-radius:10px;padding:14px 26px;font-size:34px;font-weight:bold;letter-spacing:8px;color:#3730a3">${code}</span>
          </p>
          <p style="margin:0 0 8px;font-size:14px;line-height:1.5;color:#475569">It works for 15 minutes. Type it on the sign up page.</p>
          <p style="margin:0;font-size:14px;line-height:1.5;color:#475569">If you did not try to create an account, you can ignore this email: nobody can use your address without this code.</p>
        </td></tr>
        <tr><td style="padding:16px 28px;background:#f8fafc;font-size:12px;color:#94a3b8">You got this email because this address was used to sign up at LearnLens. This is an automatic message, replies are not read.</td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

// the name comes from the user, so escape it
function escapeHtml(text: string) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

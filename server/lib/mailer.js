import nodemailer from 'nodemailer';

/* Sending email.
   Nodemailer is only the code that hands a message to a mail server. Which server is set by .env:

   - SMTP_HOST set (plus SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM): a real provider. Use this once the site is deployed.
   - Nothing set (the default while you build): "Ethereal", a free fake mail service for testing. Nothing is delivered to a
     real inbox. Each message gets a web link that shows it, and that link is printed in the server's console.

   Either way, in development the console also prints the message's reset link, so you can click it right away. */

const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM, NODE_ENV } = process.env;

let transportPromise = null;
function getTransport() {
  transportPromise ??= (async () => {
    if (SMTP_HOST) {
      return nodemailer.createTransport({
        host: SMTP_HOST,
        port: Number(SMTP_PORT) || 587,
        auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASS } : undefined,
      });
    }
    // Ethereal makes a throwaway test inbox on request (no sign-up needed).
    const account = await nodemailer.createTestAccount();
    return nodemailer.createTransport({
      host: account.smtp.host,
      port: account.smtp.port,
      secure: account.smtp.secure,
      auth: { user: account.user, pass: account.pass },
    });
  })().catch((err) => {
    transportPromise = null; // try again next time
    throw err;
  });
  return transportPromise;
}

export async function sendPasswordResetEmail(to, link, minutes) {
  // In development, always show the link in the console. (Never in production: it is a secret that logs should not hold.)
  if (NODE_ENV !== 'production') console.log(`[mail] password reset link for ${to}: ${link}`);

  try {
    const transport = await getTransport();
    const info = await transport.sendMail({
      from: MAIL_FROM || '"Motorsport Telemetry" <no-reply@example.com>',
      to,
      subject: 'Reset your password',
      text:
        `Someone asked to reset the password for this email address.\n\n` +
        `Open this link to choose a new password (it works once and expires in ${minutes} minutes):\n${link}\n\n` +
        `If this was not you, ignore this email. Your password stays the same.`,
    });
    const preview = nodemailer.getTestMessageUrl(info); // only exists for Ethereal
    if (preview) console.log(`[mail] preview of the email (Ethereal test inbox): ${preview}`);
  } catch (err) {
    // The caller does not wait for this, so the request still answers normally. The reason goes to the log only.
    console.error('[mail] could not send the email:', err.message);
  }
}

/**
 * Email notification service using SendGrid.
 *
 * Activation: set SENDGRID_API_KEY and EMAIL_FROM in Railway backend variables.
 * If not set, emails are silently skipped — nothing breaks.
 *
 * Free tier: 100 emails/day, no domain required.
 * Sign up at: https://sendgrid.com
 */

const logger = require('../utils/logger');

const SENDGRID_API_KEY = process.env.SENDGRID_API_KEY;
const EMAIL_FROM       = process.env.EMAIL_FROM || 'viasupport6@gmail.com';
const APP_URL          = process.env.FRONTEND_URL || 'https://via-savings.up.railway.app';

let sgMail = null;
const getSgMail = () => {
  if (!SENDGRID_API_KEY) return null;
  if (!sgMail) {
    sgMail = require('@sendgrid/mail');
    sgMail.setApiKey(SENDGRID_API_KEY);
  }
  return sgMail;
};

/**
 * Send an email via SendGrid.
 * @param {object} opts - { to, subject, text, html }
 */
const sendEmail = async ({ to, subject, text, html }) => {
  const sg = getSgMail();
  if (!sg) {
    logger.info(`[Email] SendGrid not configured — skipped email to ${to}: ${subject}`);
    return { sent: false, reason: 'not_configured' };
  }
  if (!to) {
    logger.warn('[Email] No recipient address — skipped');
    return { sent: false, reason: 'no_recipient' };
  }
  try {
    await sg.send({ from: EMAIL_FROM, to, subject, text, html });
    logger.info(`[Email] Sent "${subject}" to ${to}`);
    return { sent: true };
  } catch (err) {
    // Log but never throw — email failure should never crash the main flow
    logger.error(`[Email] Failed to send to ${to}: ${err.message}`);
    return { sent: false, reason: err.message };
  }
};

// ── Pre-built email templates ────────────────────────────────────────────

/**
 * Notify user their withdrawal has been processed.
 */
const sendWithdrawalProcessed = async ({ email, name, xafAmount, method }) => {
  if (!email) return;
  await sendEmail({
    to: email,
    subject: '✅ Your withdrawal has been sent — Via',
    text: `Hi ${name},\n\nYour withdrawal of ${Number(xafAmount).toLocaleString()} XAF via ${method.replace(/_/g, ' ')} has been processed and sent.\n\nLog in to Via to check your wallet balance.\n${APP_URL}/wallet\n\n— The Via team`,
    html: emailTemplate({
      title:   'Withdrawal Processed',
      preview: `Your ${Number(xafAmount).toLocaleString()} XAF withdrawal has been sent.`,
      body: `
        <p>Hi <strong>${name}</strong>,</p>
        <p>Your withdrawal of <strong>${Number(xafAmount).toLocaleString()} XAF</strong>
           via <strong>${method.replace(/_/g, ' ')}</strong> has been processed and sent to your account.</p>
        <p>If you haven't received it within 24 hours, please contact us at
           <a href="mailto:viasupport6@gmail.com">viasupport6@gmail.com</a>.</p>
      `,
      ctaText: 'View Wallet',
      ctaUrl:  `${APP_URL}/wallet`,
    }),
  });
};

/**
 * Notify user their withdrawal failed and TC has been refunded.
 */
const sendWithdrawalFailed = async ({ email, name, xafAmount, reason }) => {
  if (!email) return;
  await sendEmail({
    to: email,
    subject: '❌ Withdrawal could not be processed — Via',
    text: `Hi ${name},\n\nUnfortunately your withdrawal of ${Number(xafAmount).toLocaleString()} XAF could not be processed${reason ? ': ' + reason : '.'}. Your TC balance has been fully refunded.\n\nLog in to Via to check your wallet.\n${APP_URL}/wallet\n\n— The Via team`,
    html: emailTemplate({
      title:   'Withdrawal Failed — TC Refunded',
      preview: `Your ${Number(xafAmount).toLocaleString()} XAF withdrawal failed. Your TC has been refunded.`,
      body: `
        <p>Hi <strong>${name}</strong>,</p>
        <p>Unfortunately your withdrawal of <strong>${Number(xafAmount).toLocaleString()} XAF</strong>
           could not be processed${reason ? ': <em>' + reason + '</em>' : '.'}.</p>
        <p>Your TC balance has been <strong>fully refunded</strong> to your wallet.</p>
        <p>Please try again or contact us if you need help.</p>
      `,
      ctaText: 'Try Again',
      ctaUrl:  `${APP_URL}/wallet/withdraw`,
    }),
  });
};

/**
 * Notify user they received a payout.
 */
const sendPayoutReceived = async ({ email, name, xafAmount, groupName }) => {
  if (!email) return;
  await sendEmail({
    to: email,
    subject: `💰 You received a payout from ${groupName} — Via`,
    text: `Hi ${name},\n\nYou received a payout of ${Number(xafAmount).toLocaleString()} XAF from your group "${groupName}". The funds are in your Via wallet.\n\n${APP_URL}/wallet\n\n— The Via team`,
    html: emailTemplate({
      title:   'Payout Received! 💰',
      preview: `You received ${Number(xafAmount).toLocaleString()} XAF from ${groupName}.`,
      body: `
        <p>Hi <strong>${name}</strong>,</p>
        <p>Great news! You received a payout of
           <strong>${Number(xafAmount).toLocaleString()} XAF</strong>
           from your group <strong>"${groupName}"</strong>.</p>
        <p>The funds have been credited to your Via wallet and are ready to withdraw.</p>
      `,
      ctaText: 'View Wallet',
      ctaUrl:  `${APP_URL}/wallet`,
    }),
  });
};

/**
 * Notify user they were approved to a group.
 */
const sendGroupApproved = async ({ email, name, groupName, groupId }) => {
  if (!email) return;
  await sendEmail({
    to: email,
    subject: `✅ You've been approved to join ${groupName} — Via`,
    text: `Hi ${name},\n\nYou've been approved to join the group "${groupName}" on Via. Log in to see the group details and upcoming contributions.\n\n${APP_URL}/groups/${groupId}\n\n— The Via team`,
    html: emailTemplate({
      title:   'Group Membership Approved',
      preview: `You've been approved to join ${groupName}.`,
      body: `
        <p>Hi <strong>${name}</strong>,</p>
        <p>You've been approved to join <strong>"${groupName}"</strong>.</p>
        <p>Log in to see the group details and prepare for upcoming contributions.</p>
      `,
      ctaText: 'View Group',
      ctaUrl:  `${APP_URL}/groups/${groupId}`,
    }),
  });
};

// ── Minimal HTML email template ─────────────────────────────────────────
const emailTemplate = ({ title, preview, body, ctaText, ctaUrl }) => `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
  <span style="display:none;font-size:1px;color:#fff;max-height:0">${preview}</span>
</head>
<body style="margin:0;padding:0;background:#f3f4f6;font-family:Inter,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6;padding:40px 0;">
    <tr>
      <td align="center">
        <table width="520" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.08);">
          <!-- Header -->
          <tr>
            <td style="background:#6C63FF;padding:28px 40px;text-align:center;">
              <span style="font-size:28px;font-weight:700;color:#ffffff;letter-spacing:-0.5px;">Via</span>
            </td>
          </tr>
          <!-- Body -->
          <tr>
            <td style="padding:36px 40px;">
              <h1 style="margin:0 0 20px;font-size:22px;font-weight:700;color:#1a1a2e;">${title}</h1>
              <div style="font-size:15px;color:#374151;line-height:1.6;">
                ${body}
              </div>
              ${ctaText && ctaUrl ? `
              <div style="margin-top:32px;text-align:center;">
                <a href="${ctaUrl}" style="display:inline-block;background:#6C63FF;color:#ffffff;text-decoration:none;padding:14px 32px;border-radius:10px;font-weight:600;font-size:15px;">
                  ${ctaText}
                </a>
              </div>` : ''}
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td style="padding:20px 40px;border-top:1px solid #e5e7eb;text-align:center;">
              <p style="margin:0;font-size:12px;color:#9ca3af;">
                Via · Digital Njangi Savings Groups ·
                <a href="${APP_URL}/privacy" style="color:#6C63FF;text-decoration:none;">Privacy Policy</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

module.exports = {
  sendEmail,
  sendWithdrawalProcessed,
  sendWithdrawalFailed,
  sendPayoutReceived,
  sendGroupApproved,
};

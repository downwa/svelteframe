// FILE: src/routes/svelteframe/lib/server/email.ts
import { promises as fs } from 'fs';
import path from 'path';
import { env } from '$env/dynamic/private';
import type { User } from './auth';
import { debugLog } from '../debug';
import { render } from 'svelte/server';
import { convert } from 'html-to-text';

// Default template for account verification
import VerifyAccount from '../assets/templates/VerifyAccountEmail.svelte';
import { env as publicEnv } from '$env/dynamic/public';
const DEFAULT_SUBJECT = `Confirm Your ${publicEnv.PUBLIC_APP_NAME || 'SvelteFrame'} Account`;

import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const nodemailer = require('nodemailer');

function createTransporter() {
  const isBrevo = Boolean(env.BREVO_SMTP_KEY);
  const host = isBrevo ? 'smtp-relay.brevo.com' : env.MAIL_SERVER;
  if (!host) { throw new Error('No MAIL_SERVER or BREVO_SMTP_KEY configured.'); }

  return nodemailer.createTransport({
    host,
    port: env.MAIL_PORT ? parseInt(env.MAIL_PORT, 10) : 587,
    secure: false,
    auth: {
      user: env.MAIL_USER,
      pass: isBrevo ? env.BREVO_SMTP_KEY : env.MAIL_PASS
    }
  });
}

async function sendBrevoApi(
  apiKey: string,
  params: { to: string; subject: string; html: string; text: string }
) {
  const senderEmail = env.EMAIL_FROM_ADDRESS || env.MAIL_USER || 'no-reply@example.com';
  const senderName = env.EMAIL_FROM_NAME || 'SvelteFrame';

  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'accept': 'application/json',
      'api-key': apiKey,
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      sender: { name: senderName, email: senderEmail },
      to: [{ email: params.to }],
      subject: params.subject,
      htmlContent: params.html,
      textContent: params.text
    }),
    signal: AbortSignal.timeout(5000)
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Brevo API returned ${response.status}: ${errText}`);
  }

  return { success: true };
}

// Graph token cache
let graphToken: string | null = null;
let tokenExpiry = 0;

// Get OAuth token for Graph (caches for ~1hr)
async function getGraphToken(): Promise<string> {
  if (graphToken && Date.now() < tokenExpiry) {
    return graphToken;
  }

  const tokenUrl = `https://login.microsoftonline.com/${env.MSGRAPH_TENID}/oauth2/v2.0/token`;

  const response = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: env.MSGRAPH_APPID!,
      client_secret: env.MSGRAPH_SECRET!,
      scope: 'https://graph.microsoft.com/.default'
    })
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Graph token failed: ${response.status} ${errText}`);
  }

  const data = await response.json();
  graphToken = data.access_token as string;
  tokenExpiry = Date.now() + (data.expires_in * 1000 * 0.9); // 90% of expiry
  return graphToken;
}

// Send via Microsoft Graph (replaces Nodemailer)
export async function sendGraphEmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
}) {
  const token = await getGraphToken();
  const sender = env.MAIL_USER!;

  const message = {
    message: {
      subject: params.subject,
      body: {
        contentType: 'HTML' as const,
        content: params.html
      },
      toRecipients: [{
        emailAddress: { address: params.to }
      }]
    },
    saveToSentItems: true
  };

  const res = await fetch(
    `https://graph.microsoft.com/v1.0/users/${sender}/sendMail`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(message)
    }
  );

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Graph send failed for sender ${sender}: ${res.status} ${err}`);
  }

  return { success: true };
}

/**
 * Generic email sender using a Svelte template component.
 */
export async function sendTemplatedEmail<
  TProps extends Record<string, unknown> = Record<string, unknown>
>(user: User, props: TProps, options?: {
  subject?: string;
  template?: any;
  to?: string;
}) {
  const Template = options?.template ?? VerifyAccount;
  const subject = options?.subject ?? DEFAULT_SUBJECT;

  const { body } = render(Template, { props: props as any });
  const text = convert(body, {
    selectors: [{ selector: 'a', format: 'inlineTag' }],
    wordwrap: false,
    preserveNewlines: true
  });

  const recipient = options?.to || user.username || (user as any).email;

  // Basic email format validation
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (recipient && !emailRegex.test(recipient)) {
    return { success: false, error: `Invalid email format: ${recipient}` };
  }

  // Console delivery: when no provider is configured (or console mode was
  // chosen in setup, or outgoing email is disabled), print the verification
  // link to the server console instead of silently dropping it. This keeps
  // first-run registration working with zero third-party accounts.
  const consoleMode =
    env.SVELTEFRAME_EMAIL_MODE === 'console' ||
    !isEmailConfigured() ||
    env.ENABLE_OUTGOING_EMAILS !== 'true';
  if (consoleMode) {
    console.log('\n================================================================');
    console.log(' svelteframe VERIFICATION LINK (console delivery)');
    console.log('================================================================');
    console.log(` To:      ${recipient}`);
    console.log(` Subject: ${subject}`);
    const linkMatch = (text || body || '').match(/https?:\/\/[^\s"'<]+/);
    if (linkMatch) console.log(` Link:    ${linkMatch[0]}`);
    console.log(' No email provider is active; share this link with the user');
    console.log(' or configure email in Setup -> Email Delivery Method.');
    console.log('================================================================\n');
    await logEmail({
      timestamp: new Date().toISOString(),
      recipient,
      subject,
      status: 'console',
      environment: process.env.NODE_ENV || 'development'
    });
    return { success: true, status: 'console', delivery: 'console' };
  }

  const isEnabled = env.ENABLE_OUTGOING_EMAILS === 'true';
  let targetEmail = recipient;
  let status = isEnabled ? 'sent' : 'skipped';

  try {
    if (!isEnabled) {
      // REDIRECTION LOGIC: If disabled, try to redirect to the storage approver for testing
      try {
        const CONFIG_FILE = path.join(process.cwd(), 'data/storage/config.json');
        const configData = await fs.readFile(CONFIG_FILE, 'utf-8');
        const config = JSON.parse(configData);
        if (config.approver && emailRegex.test(config.approver)) {
          targetEmail = config.approver;
          status = 'redirected';
          debugLog(`Email REDIRECTED from ${recipient} to ${targetEmail}`, subject);
        } else {
          debugLog(
            config.approver
              ? `Email SKIPPED (approver '${config.approver}' is not a valid email)`
              : 'Email SKIPPED (disabled by flag and no approver found)',
            recipient,
            subject
          );
        }
      } catch (e) {
        debugLog('Email SKIPPED (disabled by flag and no approver found)', recipient, subject);
      }
    }

    if (isEnabled || status === 'redirected') {
      if (!targetEmail) {
        throw new Error('Target email is missing');
      }

      // 1. Try Microsoft Graph (Primary)
      const isGraphConfigured = Boolean(env.MSGRAPH_TENID && env.MSGRAPH_APPID && env.MSGRAPH_SECRET && env.MAIL_USER);
      if (isGraphConfigured) {
        await sendGraphEmail({ to: targetEmail, subject, html: body, text });
        debugLog('Email sent to', targetEmail, subject, '(via MS Graph)');
      }
      // 2. Try Brevo API (Secondary)
      else if (env.BREVO_API_KEY || env.BREVO_SMTP_KEY) {
        await sendBrevoApi(env.BREVO_API_KEY || env.BREVO_SMTP_KEY!, { to: targetEmail, subject, html: body, text });
        debugLog('Email sent to', targetEmail, subject, '(via Brevo API)');
      }
      // 3. Try Nodemailer / SMTP (Tertiary)
      else if (env.MAIL_SERVER) {
        const transporter = createTransporter();
        const fromAddress = env.EMAIL_FROM_ADDRESS || env.MAIL_USER || 'no-reply@example.com';
        await transporter.sendMail({
          from: `"${env.EMAIL_FROM_NAME || 'SvelteFrame'}" <${fromAddress}>`,
          to: targetEmail,
          subject,
          text,
          html: body
        });
        debugLog('Email sent to', targetEmail, subject, '(via SMTP)');
      }
      else {
        throw new Error('No email provider (MS Graph, Brevo, or SMTP) is configured');
      }
    }

    await logEmail({
      timestamp: new Date().toISOString(),
      recipient,
      targetEmail: status === 'redirected' ? targetEmail : undefined,
      subject,
      status,
      environment: process.env.NODE_ENV || 'development'
    });

    return { success: true, status };
  } catch (error) {
    const errorStr = String(error);
    debugLog(`Error sending email to ${recipient}:`, errorStr);

    await logEmail({
      timestamp: new Date().toISOString(),
      recipient,
      subject,
      status: 'failed',
      error: errorStr,
      environment: process.env.NODE_ENV || 'development'
    });

    return { success: false, error: errorStr };
  }
}

async function logEmail(entry: any) {
  try {
    const LOG_FILE = path.join(process.cwd(), 'data/logs/emails.json');
    await fs.mkdir(path.dirname(LOG_FILE), { recursive: true });

    let logs = [];
    try {
      const data = await fs.readFile(LOG_FILE, 'utf-8');
      logs = JSON.parse(data);
    } catch (e) { }

    logs.unshift(entry); // Newest first
    if (logs.length > 1000) logs = logs.slice(0, 1000); // Cap at 1000 entries

    await fs.writeFile(LOG_FILE, JSON.stringify(logs, null, 2));
  } catch (e) {
    console.error('[EmailLog] Failed to write email log:', e);
  }
}

/**
 * Backwards-compatible helper for the original verification email.
 *
 * @param user The user object containing their email and display name.
 * @param verifyUrl The unique verification URL they need to click.
 * @param toEmail Optional override for the recipient email address.
 */
export function isEmailConfigured(): boolean {
  return Boolean(
    (env.MSGRAPH_TENID && env.MSGRAPH_APPID && env.MSGRAPH_SECRET && env.MAIL_USER) ||
    env.BREVO_API_KEY ||
    env.BREVO_SMTP_KEY ||
    env.MAIL_SERVER
  );
}

export async function sendVerificationEmail(user: User, verifyUrl: string, toEmail?: string) {
  return sendTemplatedEmail(
    user,
    { user, verifyUrl },
    {
      subject: DEFAULT_SUBJECT,
      template: VerifyAccount,
      to: toEmail
    }
  );
}

// FILE: src/routes/svelteframe/auth/verify-email/+page.server.ts
import { error, redirect, fail } from '@sveltejs/kit';
import crypto from 'crypto';
import {
  getUserByUsername,
  saveUser,
  listUserFiles,
  type User,
} from '$routes/svelteframe/lib/server/auth';
import { debugLog } from '$routes/svelteframe/lib/debug';
import type { PageServerLoad, Actions } from './$types';
import { env } from '$env/dynamic/private';

const TOKEN_EXPIRATION_MS = 120 * 60 * 60 * 1000; // 120 hours

async function findUserByToken(token: string) {
  const { active } = await listUserFiles();
  for (const file of active) {
    const username = file.replace('.json', '');
    const user = await getUserByUsername(username);
    if (user?.verificationToken === token) {
      return user;
    }
  }
  return null;
}

export const load: PageServerLoad = async ({ url }) => {
  const token = url.searchParams.get('token');
  if (!token) {
    throw error(400, 'Verification token is missing.');
  }

  const foundUser = await findUserByToken(token);
  if (!foundUser) {
    throw error(404, 'Invalid or expired verification token.');
  }

  if (Date.now() - (foundUser.tokenTimestamp || 0) > TOKEN_EXPIRATION_MS) {
    throw error(400, 'Verification token has expired. Please request a new one.');
  }

  return {
    username: foundUser.username,
    email: foundUser.email ?? null,
    token
  };
};

async function verifyTurnstile(token: string | null) {
  if (!token) return false;
  const form = new URLSearchParams();
  form.set('secret', env.TURNSTILE_SECRET_KEY || '');
  form.set('response', token);

  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body: form
  });

  if (!res.ok) return false;
  const data = (await res.json()) as { success: boolean };
  return data.success;
}

export const actions: Actions = {
  default: async ({ request, url, cookies }) => {
    const formData = await request.formData();
    const token = formData.get('token') as string;
    const turnstileToken = formData.get('turnstileToken') as string | null;

    if (!token) {
      return fail(400, { error: 'Token is missing.' });
    }

    // Verify Turnstile
    const isHuman = await verifyTurnstile(turnstileToken);
    if (!isHuman) {
      return fail(400, { error: 'Human verification failed. Please try the checkbox again.' });
    }

    const foundUser = await findUserByToken(token);
    if (!foundUser) {
      return fail(404, { error: 'Invalid or expired verification token.' });
    }

    // --- Verification Logic ---
    const GRACE_PERIOD_MS = 10 * 60 * 1000; // 10 minutes

    if (foundUser.tokenConsumedTimestamp) {
      const timeSinceConsumed = Date.now() - foundUser.tokenConsumedTimestamp;
      // Only block if the user is ALREADY verified. If they are Unverified,
      // it means a previous attempt failed or a scanner hit it without completing.
      if (foundUser.verified && timeSinceConsumed >= GRACE_PERIOD_MS) {
        return fail(400, { error: 'Verification token has already been used.' });
      }
      debugLog('Token reused within grace period or user not yet verified.');
    }

    if (!foundUser.verified) {
      foundUser.verified = true;
      foundUser.status = 'Verified';
      foundUser.tokenConsumedTimestamp = Date.now();
      await saveUser(foundUser); // MANDATORY SAVE: Ensure status is persisted immediately
      debugLog('Verifying user and starting grace period.');
    }

    // --- Session Setup ---
    let sessionToken = foundUser.registrationSessionToken;
    const SESSION_TIMEOUT_MS = 15 * 60 * 1000;

    if (
      !sessionToken ||
      !foundUser.registrationSessionTimestamp ||
      (Date.now() - foundUser.registrationSessionTimestamp > SESSION_TIMEOUT_MS)
    ) {
      sessionToken = crypto.randomBytes(32).toString('hex');
      foundUser.registrationSessionToken = sessionToken;
      foundUser.registrationSessionTimestamp = Date.now();
      await saveUser(foundUser);
      debugLog('Generated NEW session token.');
    }

    // Issue ticket cookie
    const ticketPayload = JSON.stringify({
      username: foundUser.username,
      token: sessionToken,
      email: foundUser.email ?? null,
    });
    cookies.set('registration-ticket', ticketPayload, {
      path: '/',
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 60 * 15,
    });

    throw redirect(
      303,
      `/svelteframe/auth/register?username=${encodeURIComponent(foundUser.username)}&verified=true`
    );
  }
};

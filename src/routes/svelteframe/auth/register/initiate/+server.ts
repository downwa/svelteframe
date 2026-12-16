// FILE: src/routes/svelteframe/auth/register/initiate/+server.ts
import { json, error } from '@sveltejs/kit';
import crypto from 'crypto';
import {
    getUserByUsername,
    createUser,
    saveUser,
} from '$routes/svelteframe/lib/server/auth';
import { sendVerificationEmail } from '$routes/svelteframe/lib/server/email';
import { verifyTurnstileToken, turnstileMisconfigured } from '$routes/svelteframe/lib/server/turnstile';
import { debugLog } from '$routes/svelteframe/lib/debug';

// Baseline bot protection that works with zero configuration:
// a honeypot field (silent drop), a minimum form-fill time, and
// per-IP / per-username rate limits. Turnstile adds on top when configured.
const RATE_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_IP = 10;
const RATE_LIMIT_USERNAME = 3;
const MIN_FILL_MS = 1200;
const attempts = new Map<string, number[]>();

function rateLimited(key: string, limit: number): boolean {
    const now = Date.now();
    const recent = (attempts.get(key) || []).filter((t) => now - t < RATE_WINDOW_MS);
    recent.push(now);
    attempts.set(key, recent);
    return recent.length > limit;
}

export async function POST({ request, url, getClientAddress }) {
    try {
        const { username, turnstileToken, company_website, formRenderedAt } = await request.json();

        if (!username) {
            throw error(400, 'Username (email) is required.');
        }

        // Honeypot: humans never see this field. Pretend success, create nothing.
        if (company_website) {
            debugLog('register/initiate: Honeypot tripped; silently dropping request.');
            return json({ success: true, delivery: 'email', message: 'Verification email sent.' });
        }

        if (typeof formRenderedAt === 'number' && Date.now() - formRenderedAt < MIN_FILL_MS) {
            throw error(400, 'Please wait a moment and try again.');
        }

        let ip = 'unknown';
        try { ip = getClientAddress(); } catch { /* keep default */ }
        if (rateLimited(`ip:${ip}`, RATE_LIMIT_IP) || rateLimited(`user:${username.toLowerCase()}`, RATE_LIMIT_USERNAME)) {
            throw error(429, 'Too many registration attempts. Please wait a few minutes and try again.');
        }

        if (turnstileMisconfigured()) {
            throw error(500, 'Bot protection is misconfigured on this server (Turnstile needs both keys, or neither). Please contact the administrator.');
        }

        const isHuman = await verifyTurnstileToken(turnstileToken || null);
        if (!isHuman) {
            debugLog('register/initiate: Turnstile verification failed.');
            throw error(400, 'Human verification failed. Please try again.');
        }

        debugLog('register/initiate: Received request for', username);

        let user = await getUserByUsername(username);

        // If user exists and is verified, they should just login.
        if (user && user.verified) {
            debugLog('register/initiate: User already verified.');
            throw error(409, 'User with this email already exists and is verified. Please log in.');
        }

        // If user does not exist, create a pending user.
        if (!user) {
            debugLog('register/initiate: Creating new pending user.');
            user = await createUser(username, username.split('@')[0]);
        } else {
            debugLog('register/initiate: User exists but not verified. Resending token.');
        }

        // Generate verification token
        const token = crypto.randomBytes(32).toString('hex');
        user.verificationToken = token;
        user.tokenTimestamp = Date.now();
        user.source = 'self';
        delete user.tokenConsumedTimestamp;
        await saveUser(user);
        debugLog('register/initiate: User saved with token.');

        const verifyUrl = `${url.origin}/svelteframe/auth/verify-email?token=${token}#username=${encodeURIComponent(username)}`;
        debugLog('register/initiate: Sending verification to', username, verifyUrl);

        const emailResult: any = await sendVerificationEmail(user, verifyUrl, username);

        if (!emailResult.success) {
            debugLog('register/initiate: Email failed', emailResult.error);
            throw error(500, 'Failed to send verification email. Please contact support.');
        }

        const delivery = emailResult.delivery || (emailResult.status === 'console' ? 'console' : 'email');
        debugLog('register/initiate: Verification delivered via', delivery);
        return json({
            success: true,
            delivery,
            message: delivery === 'console'
                ? 'Verification link printed to the server console (no email provider configured).'
                : 'Verification email sent.'
        });

    } catch (err: any) {
        console.error('register/initiate CRITICAL ERROR:', err);
        debugLog('register/initiate CRITICAL ERROR', err.message, err.stack);
        if (err.status && err.body) throw err;
        throw error(500, `Internal Error: ${err.message}`);
    }
}

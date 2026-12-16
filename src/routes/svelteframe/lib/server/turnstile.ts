// FILE: src/routes/svelteframe/lib/server/turnstile.ts
// Cloudflare Turnstile verification with an explicit "not configured" mode.
//
// Bot protection is OPTIONAL until configured: when both keys are empty,
// verification is skipped (registration still has honeypot + rate-limit
// protection). Set SVELTEFRAME_REQUIRE_TURNSTILE=1 to fail closed instead.
// A mismatched pair (exactly one key set) always fails closed.
import { env } from '$env/dynamic/private';
import { env as publicEnv } from '$env/dynamic/public';
import { debugLog } from '$routes/svelteframe/lib/debug';

export function turnstileConfigured(): boolean {
	return Boolean(publicEnv.PUBLIC_TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY);
}

export function turnstileMisconfigured(): boolean {
	return Boolean(publicEnv.PUBLIC_TURNSTILE_SITE_KEY) !== Boolean(env.TURNSTILE_SECRET_KEY);
}

export async function verifyTurnstileToken(token: string | null): Promise<boolean> {
	const siteKey = publicEnv.PUBLIC_TURNSTILE_SITE_KEY || '';
	const secret = env.TURNSTILE_SECRET_KEY || '';

	if (!siteKey && !secret) {
		if (env.SVELTEFRAME_REQUIRE_TURNSTILE === '1') {
			console.error('Turnstile is required (SVELTEFRAME_REQUIRE_TURNSTILE=1) but no keys are configured.');
			return false;
		}
		debugLog('Turnstile not configured; skipping human verification.');
		return true;
	}

	if (!siteKey || !secret) {
		console.error('Turnstile misconfigured: set both PUBLIC_TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY, or neither.');
		return false;
	}

	if (!token) return false;

	const form = new URLSearchParams();
	form.set('secret', secret);
	form.set('response', token);

	try {
		const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
			method: 'POST',
			body: form
		});
		if (!res.ok) return false;
		const data = (await res.json()) as { success: boolean };
		return data.success;
	} catch (e) {
		console.error('Turnstile siteverify request failed:', e);
		return false;
	}
}

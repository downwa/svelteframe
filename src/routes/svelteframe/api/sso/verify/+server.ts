import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { verifySsoToken } from '$routes/svelteframe/auth/sso/sign';

/**
 * POST /svelteframe/api/sso/verify
 * Body: { token: string }
 *
 * Verifies a token signed by the SSO endpoint and returns the payload.
 * This endpoint does NOT require authentication — it's called by consumer
 * sites that have just received a token via redirect.
 */
export const POST: RequestHandler = async ({ request }) => {
  let body: { token?: string };
  try {
    body = await request.json();
  } catch {
    return json({ valid: false, error: 'invalid request body' }, { status: 400 });
  }

  if (!body.token) {
    return json({ valid: false, error: 'missing token' }, { status: 400 });
  }

  const payload = verifySsoToken(body.token);
  if (!payload) {
    return json({ valid: false, error: 'invalid or expired token' }, { status: 401 });
  }

  return json({ valid: true, ...payload });
};

import { signSsoToken } from './sign';
import { isAllowedRedirect, getAuthSiteByRedirect } from '$routes/svelteframe/lib/server/authsites';
import { getSession, getUserByUsername } from '$routes/svelteframe/lib/server/auth';
import { env } from '$env/dynamic/private';
import { error, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/**
 * GET /svelteframe/auth/sso?redirectTo=https://app.example.com/auth/sso/callback
 *
 * If the user is already authenticated (has a valid session), signs a JWT
 * containing their identity and ACL, then redirects to the consumer site's
 * callback with ?token=<jwt>.
 *
 * If not authenticated, redirects to the login page with redirectTo set to
 * this endpoint (so after login, the user comes back here and gets a token).
 */
export const GET: RequestHandler = async ({ url, cookies }) => {
  const redirectTo = url.searchParams.get('redirectTo');

  if (!redirectTo) {
    throw error(400, 'Missing redirectTo parameter');
  }

  // Validate the redirect target
  if (!isAllowedRedirect(redirectTo)) {
    throw error(400, `Redirect not allowed: ${redirectTo}`);
  }

  // Check if user has a valid session
  const sessionId = cookies.get('sessionId');
  if (!sessionId) {
    // Not authenticated — redirect to login, then come back here
    const loginUrl = new URL('/svelteframe/auth/login', url.origin);
    loginUrl.searchParams.set('redirectTo', url.pathname + url.search);
    throw redirect(303, loginUrl.toString());
  }

  let session;
  try {
    session = await getSession(sessionId);
  } catch (err) {
    console.error('[SSO] Error loading session', { sessionId, error: err });
    throw error(500, 'Internal server error');
  }
  if (!session) {
    // Session expired — same as not authenticated
    const loginUrl = new URL('/svelteframe/auth/login', url.origin);
    loginUrl.searchParams.set('redirectTo', url.pathname + url.search);
    throw redirect(303, loginUrl.toString());
  }

  // Defensive: session.username must be a non-empty string
  if (!session.username || typeof session.username !== 'string' || session.username.trim() === '') {
    console.error('[SSO] Invalid session: missing or empty username', { sessionId, session });
    const loginUrl = new URL('/svelteframe/auth/login', url.origin);
    loginUrl.searchParams.set('redirectTo', url.pathname + url.search);
    throw redirect(303, loginUrl.toString());
  }

  let user;
  try {
    user = await getUserByUsername(session.username);
  } catch (err) {
    console.error('[SSO] Failed to load user', { username: session.username, error: err });
    throw error(500, 'Internal server error');
  }
  if (!user || user.status === 'disabled') {
    throw error(403, 'Account not available');
  }
  // Ensure user has a valid username
  if (!user.username || typeof user.username !== 'string' || user.username.trim() === '') {
    console.error('[SSO] User missing username', { sessionId, session, user });
    throw error(500, 'Internal server error');
  }

  // Find which auth site this redirect targets
  const site = getAuthSiteByRedirect(redirectTo);

  // Determine access for this site
  let siteAccess = false;
  if (site) {
    // Check if the user's ACL grants access to this site
    const { hasPermission } = await import('$routes/svelteframe/lib/server/auth');
    siteAccess = hasPermission(user, site.aclPath, site.aclPermission);
  }

  // Build token payload
  const payload = {
    sub: user.username,
    displayName: user.displayName || user.email || user.username,
    email: user.email || null,
    siteAccess,
    siteId: site?.id || null,
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + 300, // 5 minutes
  };

  const token = await signSsoToken(payload);

  // Build callback URL — append token
  const cbUrl = new URL(redirectTo);
  cbUrl.searchParams.set('token', token);

  throw redirect(303, cbUrl.toString());
};

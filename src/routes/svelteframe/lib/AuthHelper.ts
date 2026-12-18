import { error, redirect, type Handle, type RequestEvent } from '@sveltejs/kit';
import {
  getSession,
  getUserByUsername,
  type User
} from '$routes/svelteframe/lib/server/auth';
import { hasPermission, normalizePath } from '$routes/svelteframe/lib/client/access';
import { hasExceptionAccess } from '$lib/authExceptions';
import { debugLog } from '$routes/svelteframe/lib/debug';
import { initializeSvelteFrame } from '$routes/svelteframe/lib/server/startup';

const svelteframe_PATH = '/svelteframe';
const LOGIN_PATH = '/svelteframe/auth/login';
const AUTH_PATH_PREFIX = '/svelteframe/auth/';
const LOGOUT_PATH = '/svelteframe/auth/logout';
const API_ROUTE_PREFIX = '/svelteframe/api/';
const SETUP_PATH = '/svelteframe/setup';

const svelteframe_EXCEPTIONS = [
  '/svelteframe/portal',
  '/svelteframe/api/protected-files',
  '/svelteframe/auth/login/generate-options',
  '/svelteframe/auth/login/verify-authentication',
  LOGOUT_PATH
];

const ANONYMOUS_AUTH_ROUTES = [
  LOGIN_PATH,
  '/svelteframe/auth/register',
  '/svelteframe/auth/verify-email',
  '/svelteframe/auth/add-device',
  '/svelteframe/auth/sso'
];

const ANONYMOUS_API_ROUTES = [
  '/svelteframe/api/user/device-token',
  '/svelteframe/api/capture/',
  '/svelteframe/api/sso/verify',
  '/svelteframe/api/sso/sites'
];


/**
 * Aggressively strips large headers to avoid CapRover/Nginx 502/Internal errors.
 * Crucially, it only rebuilds the Response if stripping is required,
 * allowing standard streams to bypass the wrapper which prevents 30-sec client-side hangs.
 */
function handleLargeHeaders(response: Response, event: RequestEvent): Response {
  let headerSize = 0;
  let hasLargeHeaders = false;

  const keys = Array.from(response.headers.keys());
  for (const key of keys) {
    const value = response.headers.get(key) || '';
    const size = key.length + value.length + 4; // 4 for ": " and CRLF
    headerSize += size;

    const isTest = process.env.NODE_ENV === 'test' || event.url.hostname === 'localhost';
    if (!isTest && value.length > 3500) {
      hasLargeHeaders = true;
    }
  }

  if (headerSize > 8000) {
    console.warn(`⚠️ Remaining Large Headers Detected for ${event.url.pathname}: ${headerSize} bytes`);
  }

  if (!hasLargeHeaders) {
    // console.log(`[Hooks] Streaming: No large headers detected for ${event.url.pathname}`);
    return response; // Safe to stream uninterrupted!
  }

  console.log(`[Hooks] Recreating response for ${event.url.pathname}`);
  // Only recreate response if we absolutely must strip a header
  const newHeaders = new Headers(response.headers);
  for (const key of Array.from(newHeaders.keys())) {
    const value = newHeaders.get(key) || '';
    if (value.length > 3500) {
      console.warn(`[Hooks] Stripping large header ${key} of size: ${value.length} (url: ${event.url.pathname})`);
      newHeaders.delete(key);
    }
  }

  console.log(`[Hooks] Recreated response for ${event.url.pathname}`);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: newHeaders
  });
}

async function getAuthenticatedUser(event: RequestEvent): Promise<User | null> {
  const { cookies } = event;
  const sessionId = cookies.get('sessionId');

  if (!sessionId) return null;

  const session = await getSession(sessionId);
  if (!session) return null;

  const user = await getUserByUsername(session.username);
  if (!user) return null;

  // Attach permissions
  const canEditAny = hasPermission(user, 'src/routes/svelteframe/', 'W');
  user.permissions = {
    canEditHtml: canEditAny || hasPermission(user, 'virtual:svelteframe/edit/html', 'W'),
    canEditProps: canEditAny || hasPermission(user, 'virtual:svelteframe/edit/script-props', 'W'),
    canEditStyle: canEditAny || hasPermission(user, 'virtual:svelteframe/edit/style', 'W'),
    canEditSource: canEditAny
  };

  return user;
}

async function checkAclAccess(user: User, url: URL) {
  // 1. Determine the logical path for ACL checks
  const isPreviewRoute = url.pathname.startsWith('/svelteframe/preview/');
  const isEditorRoute =
    url.pathname === '/svelteframe' ||
    url.pathname === '/svelteframe/' ||
    url.pathname.startsWith('/svelteframe/editor');

  let routePathForAcl = '';
  if (isPreviewRoute) {
    routePathForAcl = url.pathname.substring('/svelteframe/preview/'.length);
  } else if (isEditorRoute) {
    routePathForAcl = `src/routes${url.pathname}/+page.svelte`.replace('//', '/');
  } else {
    routePathForAcl = url.pathname.endsWith('/')
      ? `src/routes${url.pathname}+page.svelte`
      : `src/routes${url.pathname}/+page.svelte`;
  }

  // 2. Check explicit Deny rules
  const isDenied = user.acl?.some((acl) => {
    if (acl.permission !== 'D') return false;
    const normalizedAclPath = normalizePath(acl.path);
    const normalizedCheckPath = normalizePath(routePathForAcl);
    return normalizedAclPath.endsWith('/')
      ? normalizedCheckPath.startsWith(normalizedAclPath)
      : normalizedCheckPath === normalizedAclPath;
  });

  if (isDenied) {
    debugLog('DENIED: User ACL:', user.acl);
    return 'Access to this page is explicitly denied.';
  }

  const isException = svelteframe_EXCEPTIONS.some((p) => url.pathname.startsWith(p));
  if (isException) return null;

  // 3. Check for partial access
  let isPartialAccessAllowed = false;
  const hasVirtualAccess =
    hasPermission(user, 'virtual:svelteframe/edit/html', 'W') ||
    hasPermission(user, 'virtual:svelteframe/edit/script-props', 'W') ||
    hasPermission(user, 'virtual:svelteframe/edit/style', 'W');

  if (isEditorRoute && hasVirtualAccess) {
    isPartialAccessAllowed = true;
  } else if (isPreviewRoute && hasVirtualAccess) {
    if (routePathForAcl && hasPermission(user, routePathForAcl, 'W')) {
      isPartialAccessAllowed = true;
    }
  }

  if (!isPartialAccessAllowed) {
    const isPortalRoute = url.pathname.startsWith('/portal/');

    // Check for Portal Exceptions first (data-driven access control)
    if (isPortalRoute) {
      try {
        const fs = await import('fs/promises');
        const path = await import('path');
        const exceptionsPath = path.join(process.cwd(), 'data/portalexceptions.json');
        const exceptionsData = await fs.readFile(exceptionsPath, 'utf-8');
        const exceptions = JSON.parse(exceptionsData);

        const matchedException = exceptions.find((ex: any) =>
          url.pathname === ex.path || url.pathname.startsWith(ex.path + '/')
        );

        if (matchedException) {
          // If access is empty string, only registration/login is required (which is true if we are here)
          if (matchedException.access === '') {
            return null;
          }
          // Otherwise, check for the specific required permission
          if (!hasPermission(user, routePathForAcl, matchedException.access)) {
            return matchedException.access === 'W'
              ? 'Access requires administrative write permissions.'
              : 'Access requires read permissions.';
          }
          return null;
        }
      } catch (e) {
        // Log silently or handle; if file missing, fall back to default logic
      }
    }

    // Default ACL check
    const requiredPerm = isPortalRoute ? 'R' : 'W';

    if (hasExceptionAccess(user, url.pathname)) {
      // Allowed via site-specific auth exception (see src/lib/authExceptions.ts)
    } else if (!hasPermission(user, routePathForAcl, requiredPerm)) {
      console.warn(
        `[AuthHelper] ACCESS DENIED\n` +
        `  URL: ${url.pathname}\n` +
        `  Checked ACL path: "${routePathForAcl}"\n` +
        `  Required permission: ${requiredPerm}\n` +
        `  User ACL entries: ${JSON.stringify(user.acl)}`
      );

      const message = isPortalRoute
        ? `Access requires read permissions to ${routePathForAcl}`
        : `Access requires administrative write permissions to ${routePathForAcl}`;

      return message;
    }
  }
  return null;
}

function isAnonymousAllowed(event: RequestEvent): boolean {
  const { url, cookies } = event;

  // API Check
  if (url.pathname.startsWith(API_ROUTE_PREFIX)) {
    // Live-edited pages load compiled source modules/assets as
    // anonymous visitors; those endpoints enforce the public-module
    // guard themselves.
    if (
      process.env.SVELTEFRAME_LIVE_EDIT === '1' &&
      (url.pathname === '/svelteframe/api/editor-component' ||
        url.pathname === '/svelteframe/api/files/asset')
    ) return true;
    return ANONYMOUS_API_ROUTES.some((p) => url.pathname.startsWith(p)) ||
      (url.pathname === '/svelteframe/api/project-structure' && !!cookies.get('svelteframe_setup_session'));
  }

  // Auth Routes Check
  if (url.pathname.startsWith(AUTH_PATH_PREFIX)) {
    return ANONYMOUS_AUTH_ROUTES.some((p) => url.pathname.startsWith(p)) ||
      !!cookies.get('registration-ticket');
  }

  // Mobile Signature Capture
  if (url.pathname.startsWith('/svelteframe/capture/')) return true;

  // Live-edited pages are public site pages rendered from source;
  // the live route's load 404s unless live editing is enabled and
  // the route is registered as modified.
  if (url.pathname === '/svelteframe/live' || url.pathname.startsWith('/svelteframe/live/')) return true;

  return false;
}

export const handleAuth: Handle = async ({ event, resolve }) => {
  const { url, cookies, locals } = event;
  console.log(`[Hooks] handleAuth - Request URL: ${url.pathname}${url.search}`);
  const isAnon = isAnonymousAllowed(event);
  console.log(`[Hooks] handleAuth - isAnonymousAllowed: ${isAnon}`);
  await initializeSvelteFrame();
  const user = await getAuthenticatedUser(event);

  // Skip deep auth for non-SvelteFrame routes (but still attach user if present)
  if (
    !url.pathname.startsWith(svelteframe_PATH) &&
    !url.pathname.startsWith('/portal')
  ) {
    if (user) {
      locals.user = user;
      locals.sessionId = cookies.get('sessionId');
    }
    const response = await resolve(event, { preload: () => false });

    // --- Dynamic Content Security Policy (CSP) ---
    // Apply a base CSP to all pages (non-API routes). Host sites can allow
    // additional origins (payment widgets, embeds, CDNs) via SVELTEFRAME_CSP_ORIGINS.
    const isSvelteFrameApi = url.pathname.startsWith('/svelteframe/api');
    const isPublicApi = url.pathname.startsWith('/api/');

    if (!isSvelteFrameApi && !isPublicApi) {
      const forwardedProto = event.request.headers.get('x-forwarded-proto') || 'http';
      const forwardedHost = event.request.headers.get('x-forwarded-host');
      const hostHeader = event.request.headers.get('host');
      const externalOrigin = forwardedHost ? `${forwardedProto}://${forwardedHost}` :
        (hostHeader ? `${forwardedProto}://${hostHeader}` : url.origin);

      // Extra origins a host site may need (apex/www aliases, payment or
      // embed providers, CDNs) can be listed in SVELTEFRAME_CSP_ORIGINS
      // as a space-separated list of origins.
      const extraOrigins = (process.env.SVELTEFRAME_CSP_ORIGINS || '').trim();
      const allowedOrigins = `'self' ${externalOrigin}${extraOrigins ? ' ' + extraOrigins : ''}`;
      const csp = [
        "default-src 'self'",
        `script-src ${allowedOrigins} 'unsafe-inline' 'unsafe-eval' blob: https://challenges.cloudflare.com`,
        `style-src ${allowedOrigins} 'unsafe-inline' https://fonts.googleapis.com`,
        `font-src 'self' https://fonts.gstatic.com`,
        `frame-src ${allowedOrigins} https://challenges.cloudflare.com`,
        `frame-ancestors 'self'`,
        `img-src ${allowedOrigins} data:`,
        `connect-src ${allowedOrigins} https://challenges.cloudflare.com https://cloudflare-dns.com https://raw.githubusercontent.com https://api.zippopotam.us`
      ].join('; ');

      response.headers.set('Content-Security-Policy', csp);
    }

    return handleLargeHeaders(response, event);
  }

  // Setup page bypass
  if (url.pathname.startsWith(SETUP_PATH)) {
    if (user) locals.user = user;
    return handleLargeHeaders(await resolve(event, { preload: () => false }), event);
  }

  if (user) {
    locals.user = user;
    locals.sessionId = cookies.get('sessionId');

    // Redirect if on login page but already authenticated
    if (url.pathname.startsWith(AUTH_PATH_PREFIX) &&
      url.pathname !== LOGOUT_PATH &&
      !url.pathname.includes('/generate-options') &&
      !url.pathname.includes('/verify-authentication') &&
      !url.pathname.includes('/sso')) {
      throw redirect(303, '/svelteframe/portal');
    }

    // Perform ACL checks for SvelteFrame routes
    if (!url.pathname.startsWith(API_ROUTE_PREFIX)) {
      const aclError = await checkAclAccess(user, url);
      if (aclError) {
        return handleLargeHeaders(new Response(`
          <!DOCTYPE html>
          <html lang="en">
          <head>
            <meta charset="utf-8" />
            <meta name="viewport" content="width=device-width, initial-scale=1" />
            <title>Forbidden</title>
            <style>
              body { font-family: sans-serif; background: #1e1e1e; color: #d4d4d4; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
              .card { background: #2a2a2a; border: 1px solid #444; border-radius: 8px; padding: 2.5rem; text-align: center; max-width: 500px; width: 90%; }
              h1 { color: #ff6b6b; margin-top: 0; }
              .msg { font-size: 1.1rem; margin: 1.5rem 0; line-height: 1.4; }
              .btn-group { display: flex; gap: 12px; justify-content: center; margin-top: 2rem; }
              .btn { display: inline-block; padding: 10px 22px; border-radius: 4px; text-decoration: none; font-size: 1rem; transition: background 0.2s; }
              .btn.primary { background: #0e639c; color: white; }
              .btn.primary:hover { background: #157ac0; }
              .btn.secondary { background: #444; color: #d4d4d4; }
              .btn.secondary:hover { background: #555; }
            </style>
          </head>
          <body>
            <div class="card">
              <h1>Access Denied</h1>
              <p style="font-size: 1.2rem; font-weight: bold; color: #aaa;">Error 403</p>
              <p class="msg">${aclError}</p>
              <div class="btn-group">
                <a href="/" class="btn secondary">Back to Homepage</a>
                <a href="/svelteframe/auth/login" class="btn primary">Go to Login</a>
              </div>
            </div>
          </body>
          </html>
        `, {
          status: 403,
          headers: { 'Content-Type': 'text/html' }
        }), event);
      }
    }

    // Refresh Session Cookie
    const sessionId = cookies.get('sessionId');
    cookies.set('sessionId', sessionId!, {
      path: '/',
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 60 * 60 * 24
    });

    return handleLargeHeaders(await resolve(event, { preload: () => false }), event);
  }

  // Not authenticated
  if (isAnon) {
    console.log(`[Hooks] handleAuth - Resolving anonymous route: ${url.pathname}`);
    const response = await resolve(event, { preload: () => false });
    console.log(`[Hooks] handleAuth - Resolved with status: ${response.status}`);
    return handleLargeHeaders(response, event);
  }

  if (url.pathname.startsWith(API_ROUTE_PREFIX)) {
    return handleLargeHeaders(new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    }), event);
  }

  const loginUrl = new URL(LOGIN_PATH, url.origin);
  loginUrl.searchParams.set('redirectTo', url.pathname + url.search);
  throw redirect(303, loginUrl.toString());
};

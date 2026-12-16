// FILE: src/routes/svelteframe/auth/logout/+server.ts
import { json, redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { isAllowedRedirect } from '$routes/svelteframe/lib/server/authsites';

export const POST: RequestHandler = async ({ cookies, url }) => {
  console.log('User requested logout');
  // Delete the session cookie
  cookies.delete('sessionId', { path: '/' });

  const redirectTo = url.searchParams.get('redirectTo');
  if (redirectTo && isAllowedRedirect(redirectTo)) {
    throw redirect(303, redirectTo);
  }
  
  // Redirect the user to the login page after logging out
  throw redirect(303, '/svelteframe/auth/login');
};

export const GET: RequestHandler = POST;

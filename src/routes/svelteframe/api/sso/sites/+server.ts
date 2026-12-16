import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAuthSites } from '$routes/svelteframe/lib/server/authsites';

/**
 * GET /svelteframe/api/sso/sites
 * Returns the list of registered auth sites (public metadata only).
 */
export const GET: RequestHandler = async () => {
  const sites = getAuthSites();
  return json({
    sites: sites.map((s) => ({
      id: s.id,
      name: s.name,
      domain: s.domain,
    })),
  });
};

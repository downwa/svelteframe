import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

export interface AuthSite {
  id: string;
  name: string;
  domain: string;
  redirects: string[];
  aclPath: string;
  aclLabel: string;
  aclDescription: string;
  aclPermission: 'R' | 'E' | 'W' | 'A' | 'D';
}

let _sites: AuthSite[] | null = null;

export function getAuthSites(): AuthSite[] {
  if (_sites) return _sites;

  const paths = [
    join(process.cwd(), 'data/authsites.json'),
    join(process.cwd(), 'site/data/authsites.json'),
    join(import.meta.dirname, 'authsites.json'),
  ];

  for (const p of paths) {
    if (existsSync(p)) {
      try {
        _sites = JSON.parse(readFileSync(p, 'utf-8'));
        return _sites!;
      } catch {
        // fall through
      }
    }
  }

  _sites = [];
  return _sites;
}

export function getAuthSiteById(id: string): AuthSite | undefined {
  return getAuthSites().find((s) => s.id === id);
}

export function isAllowedRedirect(redirectTo: string): boolean {
  const sites = getAuthSites();
  if (!redirectTo) return false;

  // Allow relative paths within the current site
  if (redirectTo.startsWith('/')) return true;

  // Check against registered auth site redirects
  const url = redirectTo.toLowerCase();
  return sites.some((site) =>
    site.redirects.some((allowed) => url.startsWith(allowed.toLowerCase())),
  );
}

export function getAuthSiteByDomain(domain: string): AuthSite | undefined {
  return getAuthSites().find(
    (s) => s.domain.toLowerCase() === domain.toLowerCase(),
  );
}

export function getAuthSiteByRedirect(redirectTo: string): AuthSite | undefined {
  const url = redirectTo.toLowerCase();
  return getAuthSites().find((site) =>
    site.redirects.some((allowed) => url.startsWith(allowed.toLowerCase())),
  );
}

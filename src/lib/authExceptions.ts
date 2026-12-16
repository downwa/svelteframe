import type { User } from '$routes/svelteframe/lib/server/auth';
import { hasPermission } from '$routes/svelteframe/lib/client/access';

/**
 * Site-specific authentication exceptions.
 * Each entry specifies:
 *   - urlPrefix: the URL path prefix this exception applies to
 *   - granted: if any of these permission checks pass, access is allowed
 */
export interface AuthException {
    urlPrefix: string;
    granted: Array<{ path: string; permission: 'R' | 'E' | 'W' | 'A' }>;
}

export const AUTH_EXCEPTIONS: AuthException[] = [
    // Add site-specific auth exception rules here, e.g.:
    // {
    //   urlPrefix: '/portal/admin',
    //   granted: [
    //     { path: 'src/routes/portal/admin/', permission: 'A' },
    //     { path: 'src/routes/portal/admin', permission: 'A' }
    //   ]
    // }
];

/**
 * Returns true if the user is granted access to the given URL
 * via any matching auth exception.
 */
export function hasExceptionAccess(user: User, urlPathname: string): boolean {
    for (const exception of AUTH_EXCEPTIONS) {
        if (urlPathname.startsWith(exception.urlPrefix)) {
            if (exception.granted.some((g) => hasPermission(user as any, g.path, g.permission))) {
                return true;
            }
        }
    }
    return false;
}

// FILE: src/routes/svelteframe/lib/server/acl-utils.ts
import { promises as fs } from 'fs';
import fsSync from 'fs';
import path from 'path';
import { hasPermission } from '$routes/svelteframe/lib/client/access';

const protectedDir = path.resolve('data/protected_content');

export type Permission = 'R' | 'E' | 'W' | 'A' | 'D';

export interface ACL {
    inherit: boolean;
    users: Record<string, Permission>;
}

/**
 * Checks if a user is a Super Administrator.
 */
export function isSuperAdmin(user: any): boolean {
    // Check if user has 'A' permission on the framework route itself or is marked as super admin
    return hasPermission(user, 'src/routes/svelteframe/', 'A');
}

/**
 * Gets the effective permission for a user on a given path.
 * Path can be absolute or relative to protectedDir.
 */
export async function getEffectivePermission(user: any, targetPath: string): Promise<Permission> {
    if (!user) return 'D';
    if (isSuperAdmin(user)) return 'A';

    let resolvedPath = path.isAbsolute(targetPath) ? targetPath : path.join(protectedDir, targetPath);

    // Ensure we don't go outside protectedDir
    if (!path.resolve(resolvedPath).startsWith(path.resolve(protectedDir))) {
        return 'D';
    }

    // If it's a file, we check the parent directory's ACL
    try {
        const stats = await fs.stat(resolvedPath);
        if (!stats.isDirectory()) {
            resolvedPath = path.dirname(resolvedPath);
        }
    } catch (e) {
        // If it doesn't exist, check parent
        resolvedPath = path.dirname(resolvedPath);
    }

    const permissionHierarchy: Record<Permission, number> = {
        'D': 0,
        'R': 1,
        'E': 2,
        'W': 3,
        'A': 4
    };

    let currentPerm: Permission | null = null;
    let currentPath = resolvedPath;

    while (true) {
        const aclPath = path.join(currentPath, '.acl.json');
        if (fsSync.existsSync(aclPath)) {
            try {
                const acl: ACL = JSON.parse(fsSync.readFileSync(aclPath, 'utf8'));
                const userPerm = acl.users?.[user.username];

                if (userPerm) {
                    // Update currentPerm if not set or if child overrides (we're at child first)
                    if (currentPerm === null) {
                        currentPerm = userPerm;
                    }
                }

                if (!acl.inherit) {
                    // Stop climbing. If no specific user permission found in a non-inheriting ACL,
                    // they have no access unless it's the root default rule.
                    return currentPerm || 'D';
                }
            } catch (e) {
                console.error(`Error reading ACL at ${aclPath}:`, e);
            }
        }

        if (currentPath === protectedDir) break;
        const parentPath = path.dirname(currentPath);
        if (parentPath === currentPath) break; // Should not happen with protectedDir check
        currentPath = parentPath;
    }

    // Default rule: "if no .acl.json file exists in a folder all authenticated users have access."
    // We'll give Read/Write ('W') by default if authenticated, but not Admin ('A').
    return currentPerm || 'W';
}

/**
 * Checks if a user has at least the required permission.
 */
export async function checkAccess(user: any, targetPath: string, required: Permission): Promise<boolean> {
    const effective = await getEffectivePermission(user, targetPath);

    const permissionWeights: Record<Permission, number> = {
        'D': -1,
        'R': 0,
        'E': 1,
        'W': 2,
        'A': 3
    };

    if (effective === 'D') return false;
    return permissionWeights[effective] >= permissionWeights[required];
}

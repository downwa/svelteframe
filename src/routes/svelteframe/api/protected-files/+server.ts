// FILE: src/routes/svelteframe/api/protected-files/+server.ts
import { json } from '@sveltejs/kit';
import { promises as fs } from 'fs';
import path from 'path';
import { checkAccess } from '$routes/svelteframe/lib/server/acl-utils';

const protectedDir = path.resolve('data/protected_content');

// In-memory cache for text snippets: Map<filePath, { mtimeMs: number, snippet: string }>
const snippetCache = new Map<string, { mtimeMs: number; snippet: string }>();

export async function GET({ url, locals }) {
  const { user } = locals;
  const subPath = url.searchParams.get('path') || '';

  if (!await checkAccess(user, subPath, 'R')) {
    return json({ error: 'Access Denied' }, { status: 403 });
  }
  const targetDir = path.join(protectedDir, subPath);

  // Security: Ensure the resolved path is still within the protected directory
  if (!path.resolve(targetDir).startsWith(protectedDir)) {
    return json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const dirents = await fs.readdir(targetDir, { withFileTypes: true });

    const allItems = await Promise.all(
      dirents
        .filter((dirent) => !dirent.name.startsWith('.'))
        .map(async (dirent) => {
          const name = dirent.name;
          const isDirectory = dirent.isDirectory();
          let isImage = false;
          let snippet: string | null = null;

          // For subdirectories, check if the user has at least Read access
          if (isDirectory) {
            const childPath = subPath ? `${subPath}/${name}` : name;
            const hasAccess = await checkAccess(user, childPath, 'R');
            if (!hasAccess) return null; // Exclude inaccessible folders
          }

          if (!isDirectory) {
            const ext = path.extname(name).toLowerCase();
            isImage = ['.jpg', '.jpeg', '.png', '.gif', '.svg', '.webp'].includes(ext);

            // Read first ~250 chars of text files for snippets
            if (['.txt', '.md', '.json', '.html', '.css', '.js', '.ts'].includes(ext)) {
              try {
                const filePath = path.join(targetDir, name);
                const stats = await fs.stat(filePath);
                const cacheEntry = snippetCache.get(filePath);

                if (cacheEntry && cacheEntry.mtimeMs === stats.mtimeMs) {
                  snippet = cacheEntry.snippet;
                } else {
                  const content = await fs.readFile(filePath, 'utf8');
                  snippet = content.slice(0, 250).replace(/\r\n/g, '\n');
                  snippetCache.set(filePath, { mtimeMs: stats.mtimeMs, snippet });
                }
              } catch (e) {
                // Ignore snippet read errors
              }
            }
          }

          return {
            name,
            isDirectory,
            isImage,
            snippet
          };
        })
    );

    // Filter out null entries (inaccessible directories)
    const items = allItems.filter((item): item is NonNullable<typeof item> => item !== null);

    items.sort((a, b) => {
      // Directories first, then alphabetical
      if (a.isDirectory === b.isDirectory) return a.name.localeCompare(b.name);
      return a.isDirectory ? -1 : 1;
    });

    // Read ACL for this folder
    let folderACL = { inherit: false, users: {} as Record<string, string> };
    try {
      const aclPath = path.join(targetDir, '.acl.json');
      const content = await fs.readFile(aclPath, 'utf8');
      folderACL = JSON.parse(content);
    } catch (e) {
      // No ACL file: default
    }

    // Read available users
    let availableUsers: { id: string; displayName: string }[] = [];
    try {
      const { getAllUsers } = await import('$routes/svelteframe/lib/server/auth');
      const users = await getAllUsers();
      availableUsers = users.map((u) => ({
        id: u.username,
        displayName: u.displayName || u.username
      }));
    } catch (e) {
      // Ignore
    }

    return json({ items, folderACL, availableUsers });
  } catch (e) {
    // If the directory doesn't exist, return an empty array if it's the root, or error if not
    if (subPath === '') return json({ items: [], folderACL: { inherit: false, users: {} }, availableUsers: [] });
    return json({ error: 'Not Found' }, { status: 404 });
  }
}

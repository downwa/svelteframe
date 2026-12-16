// FILE: src/routes/svelteframe/api/files/+server.ts
import { json, error } from '@sveltejs/kit';
import { promises as fs } from 'fs';
import path from 'path';
import { hasPermission } from '$routes/svelteframe/lib/client/access';

type FileEntry = {
  path: string;
  name: string;
  type: 'page' | 'component';
  usedBy?: string[];
};

async function listFiles(dir: string, prefix = ''): Promise<string[]> {
  try {
    const dirents = await fs.readdir(dir, { withFileTypes: true });
    const files = await Promise.all(
      dirents.map((dirent) => {
        const res = path.resolve(dir, dirent.name);
        const resWithPrefix = prefix
          ? path.join(prefix, dirent.name)
          : dirent.name;
        return dirent.isDirectory()
          ? listFiles(res, resWithPrefix)
          : resWithPrefix;
      }),
    );
    return Array.prototype.concat(...files);
  } catch (e) {
    return [];
  }
}

async function analyzeComponentUsage(
  componentPaths: string[],
  pagePaths: string[],
): Promise<Map<string, string[]>> {
  const usageMap = new Map<string, string[]>();
  const pageContents = await Promise.all(
    pagePaths.map((p) => fs.readFile(p, 'utf-8')),
  );

  for (const componentPath of componentPaths) {
    const componentImportPath = componentPath
      .replace('src/lib/', '$lib/')
      .replace(/\\/g, '/');
    const pagesThatUseIt: string[] = [];

    pagePaths.forEach((pagePath, index) => {
      const content = pageContents[index];
      if (content.includes(componentImportPath)) {
        pagesThatUseIt.push(pagePath);
      }
    });

    if (pagesThatUseIt.length > 0) {
      usageMap.set(componentPath, pagesThatUseIt);
    }
  }
  return usageMap;
}

export async function GET({ locals }: any) {
  const pagesDir = path.resolve('src/routes');
  const componentsDir = path.resolve('src/lib/components');

  const allRouteFiles = await listFiles(pagesDir, 'src/routes');
  const allLibComponents = await listFiles(
    componentsDir,
    'src/lib/components',
  );

  // POINT 14: Discover local components (starting with _)
  const localComponents: string[] = [];
  const pages: string[] = [];

  allRouteFiles.forEach((p) => {
    const issvelteframeFile = p.replace(/\\/g, '/').startsWith('src/routes/svelteframe');
    const isBackupFile = path.basename(p).startsWith('backup-');
    const isLocalComponent = path.basename(p).startsWith('_') && p.endsWith('.svelte');

    if (issvelteframeFile || isBackupFile) {
      return;
    }

    // AUTH FILTERING: Check if user has read permission for this file
    const webPath = p.replace(/\\/g, '/');
    if (locals.user && !hasPermission(locals.user, webPath, 'R')) {
      return;
    }

    if (isLocalComponent) {
      localComponents.push(p);
    } else {
      pages.push(p);
    }
  });

  const filteredLibComponents = allLibComponents.filter(
    (p) => {
      if (path.basename(p).startsWith('backup-')) return false;
      // AUTH FILTERING
      const webPath = p.replace(/\\/g, '/');
      if (locals.user && !hasPermission(locals.user, webPath, 'R')) {
        return false;
      }
      return true;
    }
  );

  const allComponents = [...filteredLibComponents, ...localComponents];

  const usageMap = await analyzeComponentUsage(allComponents, pages);

  const formattedComponents = formatFileEntries(
    allComponents,
    'component',
    usageMap,
  );
  const formattedPages = formatFileEntries(pages, 'page');

  return json({
    pages: formattedPages,
    components: formattedComponents,
  });
}

function formatFileEntries(
  paths: string[],
  type: 'page' | 'component',
  usageMap?: Map<string, string[]>,
): FileEntry[] {
  return paths
    .filter((p) => p.endsWith('.svelte'))
    .map((p) => {
      const normalizedPath = p.replace(/\\/g, '/');
      const entry: FileEntry = {
        path: normalizedPath,
        name: path.basename(normalizedPath),
        type,
      };
      if (type === 'component' && usageMap?.has(normalizedPath)) {
        entry.usedBy = usageMap.get(normalizedPath);
      }
      return entry;
    })
    .sort((a, b) => a.path.localeCompare(b.path));
}

// POINT 11: Add a new POST handler for restoring backups
export async function POST({ request }: any) {
  const body = await request.json();
  const { action } = body;

  if (action === 'create') {
    const { type, routePath, template } = body;
    try {
      let relativePath = '';
      let fileContent = '<script lang="ts">\n\n</script>\n\n';

      if (type === 'page') {
        // Normalize routePath: remove leading/trailing slashes
        const cleanPath = routePath.replace(/^\/+|\/+$/g, '');
        relativePath = path.join('src/routes', cleanPath, '+page.svelte');
      } else {
        // Component
        const cleanPath = routePath.replace(/^\/+|\/+$/g, '');
        if (!cleanPath.endsWith('.svelte')) {
          relativePath = path.join('src/lib/components', cleanPath + '.svelte');
        } else {
          relativePath = path.join('src/lib/components', cleanPath);
        }
      }

      const fullPath = path.resolve(relativePath);
      const dir = path.dirname(fullPath);

      // Load template if provided
      if (template) {
        const templatePath = path.resolve('src/routes/svelteframe/templates', `${template}.svelte`);
        try {
          fileContent = await fs.readFile(templatePath, 'utf-8');
        } catch (e) {
          console.warn(`Template ${template} not found, using default.`);
        }
      }

      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(fullPath, fileContent);

      return json({ success: true, path: relativePath });
    } catch (e: any) {
      console.error('Create error:', e);
      throw error(500, `Failed to create file: ${e.message}`);
    }
  }

  if (action === 'delete') {
    const { filePath } = await request.json();
    try {
      const fullPath = path.resolve(filePath);
      await fs.unlink(fullPath);
      return json({ success: true });
    } catch (e: any) {
      console.error('Delete error:', e);
      throw error(500, `Failed to delete file: ${e.message}`);
    }
  }

  if (action === 'rename') {
    const { oldPath, newPath } = body;
    try {
      const oldFullPath = path.resolve(oldPath);
      const newFullPath = path.resolve(newPath);
      const dir = path.dirname(newFullPath);

      await fs.mkdir(dir, { recursive: true });
      await fs.rename(oldFullPath, newFullPath);
      return json({ success: true });
    } catch (e: any) {
      console.error('Rename error:', e);
      throw error(500, `Failed to rename file: ${e.message}`);
    }
  }

  if (action === 'restore') {
    const { filePath, backupFile } = body;
    try {
      const fullPath = path.resolve(filePath);
      const dir = path.dirname(fullPath);
      const backupPath = path.resolve(dir, backupFile);

      // 1. Create a new backup of the current file
      const now = new Date();
      const timestamp = now
        .toISOString()
        .slice(0, 19)
        .replace('T', '_')
        .replace(/:/g, '-');
      const newBackupName = `backup-${timestamp}_${path.basename(filePath)}`;
      const newBackupPath = path.resolve(dir, newBackupName);

      await fs.rename(fullPath, newBackupPath);

      // 2. Copy the selected backup to the original filename
      await fs.copyFile(backupPath, fullPath);

      return json({ success: true, message: `Restored ${filePath} from ${backupFile}.` });
    } catch (e: any) {
      console.error('Restore error:', e);
      throw error(500, `Failed to restore file: ${e.message}`);
    }
  }

  return json({ success: false, message: 'Invalid action.' }, { status: 400 });
}

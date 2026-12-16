// FILE: src/routes/svelteframe/api/files/backups/+server.ts
import { json, error } from '@sveltejs/kit';
import { promises as fs } from 'fs';
import path from 'path';

export async function GET({ url }: any) {
  const filePath = url.searchParams.get('path');
  if (!filePath) {
    throw error(400, 'File path is required');
  }

  try {
    const dir = path.dirname(path.resolve(filePath));
    const baseName = path.basename(filePath);
    const allFiles = await fs.readdir(dir);

    const backupFiles = allFiles
      .filter((f) => f.startsWith('backup-') && f.endsWith(baseName))
      .sort()
      .reverse(); // Show newest first

    return json(backupFiles);
  } catch (e: any) {
    if (e.code === 'ENOENT') {
      return json([]); // No backups found, which is not an error
    }
    console.error(`Error finding backups for ${filePath}:`, e);
    throw error(500, `Failed to find backups: ${e.message}`);
  }
}

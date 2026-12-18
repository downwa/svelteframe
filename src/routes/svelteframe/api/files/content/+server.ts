// FILE: src/routes/svelteframe/api/files/content/+server.ts
import { promises as fs } from 'fs';
import path from 'path';
import { json, error } from '@sveltejs/kit';
import { hasPermission } from '$routes/svelteframe/lib/client/access';
import { recordModifiedFile } from '$routes/svelteframe/lib/server/live-registry';

// GET /svelteframe/api/files/content?path=<filepath>
export async function GET({ url, locals }: any) {
  const filePath = url.searchParams.get('path');
  if (!filePath) {
    throw error(400, 'File path is required');
  }

  if (!locals.user) {
    throw error(401, 'You must be logged in to view files.');
  }

  if (!hasPermission(locals.user, filePath, 'R')) {
    throw error(403, 'You do not have permission to read this file.');
  }

  try {
    const content = await fs.readFile(path.resolve(filePath), 'utf-8');
    return new Response(content, {
      headers: { 'Content-Type': 'text/plain' },
    });
  } catch (e) {
    throw error(404, 'File not found');
  }
}

// POST /svelteframe/api/files/content
export async function POST({ request, locals }: any) {
  const { path: filePath, content } = await request.json();
  if (!filePath || content === undefined) {
    throw error(400, 'File path and content are required');
  }

  if (!locals.user) {
    throw error(401, 'You must be logged in to save files.');
  }

  if (!hasPermission(locals.user, filePath, 'W')) {
    throw error(403, 'You do not have permission to write to this file.');
  }

  try {
    const resolvedPath = path.resolve(filePath);

    // Use file lock to prevent concurrent edits and atomic write to prevent corruption
    const { writeFileAtomic, withFileLock, createBackup } = await import(
      '$routes/svelteframe/lib/server/file-utils'
    );
    await withFileLock(`file:${resolvedPath}`, async () => {
      // Create a backup using shared logic
      await createBackup(resolvedPath);

      await writeFileAtomic(resolvedPath, content, 'utf-8');
    });
    await recordModifiedFile(filePath, locals.user?.username || null).catch(() => {});

    // --- NEW: Multi-Stage PR Flow ---
    const DEPLOY_STAGE = process.env.DEPLOY_STAGE;
    if (DEPLOY_STAGE === 'pre-dev') {
      try {
        const { createPullRequest } = await import('$routes/svelteframe/lib/server/git-utils');
        // The filePath passed here is relative to the project root (e.g. src/routes/...)
        const pr = await createPullRequest(filePath, content, `Content update for ${filePath}`);
        return json({
          success: true,
          message: 'Saved to disk and created Pull Request.',
          prUrl: pr.html_url
        });
      } catch (gitErr: any) {
        console.error('[ContentAPI] Failed to create PR:', gitErr);
        // We still return success:true because it WAS saved to disk, but warn about the PR
        return json({
          success: true,
          message: 'Saved to disk, but failed to create PR: ' + gitErr.message
        });
      }
    }

    return json({ success: true, message: 'File saved successfully.' });
  } catch (e) {
    throw error(500, 'Failed to save file');
  }
}

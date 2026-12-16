// FILE: src/routes/svelteframe/api/protected-files/[...filepath]/+server.ts
import { error } from '@sveltejs/kit';
import { promises as fs, existsSync, mkdirSync } from 'fs';
import path from 'path';
import crypto from 'crypto';
import { Jimp } from 'jimp';
import { checkAccess } from '$routes/svelteframe/lib/server/acl-utils';
import type { RequestHandler } from './$types';

const protectedDir = path.resolve('data/protected_content');
const thumbnailDir = path.join(protectedDir, '.thumbnails');

// Ensure thumbnail directory exists
if (!existsSync(thumbnailDir)) {
  mkdirSync(thumbnailDir, { recursive: true });
}

// A simple map for common file types.
const MIME_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.zip': 'application/zip',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.txt': 'text/plain',
  '.md': 'text/plain',
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.ts': 'application/javascript',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

export const GET: RequestHandler = async ({ params, url, locals }) => {
  const { user } = locals;
  const filename = params.filepath;

  if (!await checkAccess(user, filename, 'R')) {
    throw error(403, 'Access Denied');
  }
  const fullPath = path.join(protectedDir, filename);

  // --- SECURITY CHECK: Prevent Path Traversal ---
  if (!path.resolve(fullPath).startsWith(protectedDir)) {
    throw error(403, 'Forbidden');
  }

  try {
    const stats = await fs.stat(fullPath);
    const fileExtension = path.extname(filename).toLowerCase();
    const isImage = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(fileExtension);
    const inline = url.searchParams.get('inline') === 'true';
    const thumb = url.searchParams.get('thumb') === 'true';

    let data: Buffer;
    let contentType = MIME_TYPES[fileExtension] || 'application/octet-stream';

    // Image Optimization / Thumbnail Generation
    if (thumb && isImage && !['.svg', '.gif'].includes(fileExtension)) {
      const hash = crypto.createHash('md5').update(`${filename}_${stats.mtimeMs}`).digest('hex');
      const thumbPath = path.join(thumbnailDir, `${hash}.jpg`);

      if (existsSync(thumbPath)) {
        data = await fs.readFile(thumbPath);
      } else {
        const image = await Jimp.read(fullPath);
        // Resize to 200px width, maintaining aspect ratio
        image.resize({ w: 200 });
        data = await image.getBuffer('image/jpeg', { quality: 80 });
        await fs.writeFile(thumbPath, data);
      }
      contentType = 'image/jpeg';
    } else {
      data = await fs.readFile(fullPath);
    }

    const contentDisposition = inline
      ? 'inline'
      : `attachment; filename="${path.basename(filename)}"`;

    return new Response(data as unknown as BodyInit, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Length': data.length.toString(),
        'Content-Disposition': contentDisposition,
        'Cache-Control': 'private, max-age=3600', // Cache for 1 hour on the client
        'Last-Modified': stats.mtime.toUTCString(),
      },
    });
  } catch (e) {
    throw error(404, 'File not found');
  }
};

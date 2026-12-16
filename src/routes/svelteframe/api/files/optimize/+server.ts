import { json } from '@sveltejs/kit';
import { promises as fs } from 'fs';
import path from 'path';
import { createRequire } from 'module';

import { Jimp } from 'jimp';
import type { RequestHandler } from './$types';
import { hasPermission } from '$routes/svelteframe/lib/client/access';
import { writeFileAtomic } from '$routes/svelteframe/lib/server/file-utils';

const MAX_WIDTH = 1600; // Reasonable default for web resolution
const QUALITY = 80;

export const POST: RequestHandler = async ({ request, locals }: any) => {
    const { user } = locals;
    const { filePath } = await request.json();

    if (!filePath) {
        return json({ error: 'File path is required.' }, { status: 400 });
    }

    // 1. Resolve path securely (relative to cwd)
    // filePath comes from the frontend, e.g. "static/images/foo.png"
    // Ensure it doesn't try to escape project root
    const relativePath = filePath.replace(/^\//, '').replace(/^\\/, '');
    const absolutePath = path.resolve(process.cwd(), relativePath);

    if (!absolutePath.startsWith(process.cwd())) {
        return json({ error: 'Invalid file path.' }, { status: 403 });
    }

    // 2. Permission Check
    // Access check should use the relative path logic expected by ACLs
    // which usually expects paths starting with src/routes or static... 
    // We'll normalize to ensure it matches the upload logic.
    const checkPath = relativePath.startsWith('static/') ? relativePath : `static/${relativePath}`;
    // We need Write permission to the folder containing the file
    const dirCheckPath = path.dirname(checkPath) + '/';

    const canWrite = hasPermission(user, dirCheckPath, 'W');
    if (!user || !canWrite) {
        return json({ error: 'Permission denied.' }, { status: 403 });
    }

    try {
        // 3. Process Image
        const image = await Jimp.read(absolutePath);
        const { width: originalWidth } = image.bitmap;

        if (!originalWidth) {
            return json({ error: 'Could not read image metadata.' }, { status: 500 });
        }

        const results: string[] = [];
        const widths = [1600, 1000, 800, 500];
        const dir = path.dirname(absolutePath);
        const ext = path.extname(absolutePath);
        const name = path.basename(absolutePath, ext);

        for (const width of widths) {
            // Resize if original is wider
            if (originalWidth > width) {
                const resized = image.clone().resize({ w: width });

                // Generate JPG (as a fallback since WebP JS encoding is slow/complex)
                const jpgFilename = `${name}-p-${width}.jpg`;
                const jpgPath = path.join(dir, jpgFilename);
                const jpgBuffer = await resized.getBuffer('image/jpeg', { quality: QUALITY });

                await writeFileAtomic(jpgPath, jpgBuffer);
                results.push(jpgFilename);

                // Note: We are skipping WebP generation for now as Jimp core 
                // doesn't support WebP encoding without additional native/slow plugins.
                // This ensures the build is unblocked and provides JPG fallbacks.
            }
        }

        return json({
            success: true,
            message: `Created optimized versions: ${results.join(', ')}`,
            files: results
        });

    } catch (e: any) {
        console.error('Image optimization failed:', e);
        return json({ error: `Optimization failed: ${e.message}` }, { status: 500 });
    }
};

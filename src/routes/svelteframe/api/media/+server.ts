import { json } from '@sveltejs/kit';
import { promises as fs } from 'fs';
import path from 'path';
import type { RequestHandler } from './$types';
import { hasPermission } from '$routes/svelteframe/lib/client/access';

interface MediaItem {
    name: string;
    url: string;
    type: 'image' | 'document' | 'other';
    size: number;
    mtime: string;
    versions: {
        ext: string;
        url: string;
        label?: string;
    }[];
}

export const GET: RequestHandler = async ({ locals }: any) => {
    const { user } = locals;

    // Permission check for static/ and documents/
    // We'll check if user has Read permission to at least one of the media dirs.
    const canReadImages = hasPermission(user, 'static/images/', 'R');
    const canReadDocs = hasPermission(user, 'static/documents/', 'R');

    if (!user || (!canReadImages && !canReadDocs)) {
        return json({ error: 'Permission denied.' }, { status: 403 });
    }

    const baseDirs = [
        { name: 'images', path: 'static/images', type: 'image' },
        { name: 'documents', path: 'static/documents', type: 'document' }
    ];

    const mediaMap = new Map<string, MediaItem>();

    for (const dirInfo of baseDirs) {
        try {
            const absoluteDir = path.resolve(process.cwd(), dirInfo.path);
            const files = await fs.readdir(absoluteDir, { withFileTypes: true });

            const fileInfos = [];
            const CHUNK_SIZE = 50;

            for (let i = 0; i < files.length; i += CHUNK_SIZE) {
                const chunk = files.slice(i, i + CHUNK_SIZE);
                const results = await Promise.all(chunk.map(async (file) => {
                    if (file.isDirectory() || file.name.startsWith('.')) return null;

                    const fullName = file.name;
                    const ext = path.extname(fullName).toLowerCase();
                    try {
                        const stats = await fs.stat(path.join(absoluteDir, fullName));
                        return {
                            file,
                            fullName,
                            ext,
                            stats
                        };
                    } catch (e) {
                        return null;
                    }
                }));
                fileInfos.push(...results.filter(r => r !== null));
            }

            for (const { file, fullName, ext, stats } of fileInfos) {
                // Grouping logic:
                // Strip extension and optimization suffix like "-p-1000"
                let baseName = path.basename(fullName, ext);
                const isVariant = baseName.match(/-p-\d+$/);
                if (isVariant) {
                    baseName = baseName.replace(/-p-\d+$/, '');
                }

                const webPath = `/${dirInfo.name}/${fullName}`;
                const key = `${dirInfo.name}/${baseName}`;

                if (!mediaMap.has(key)) {
                    mediaMap.set(key, {
                        name: baseName,
                        url: webPath, // Default version
                        type: dirInfo.type as any,
                        size: stats.size,
                        mtime: stats.mtime.toISOString(),
                        versions: []
                    });
                }

                const item = mediaMap.get(key)!;

                // Add as a version
                item.versions.push({
                    ext: ext.slice(1),
                    url: webPath,
                    label: isVariant ? isVariant[0].slice(3) + 'px' : 'Original'
                });

                // Primary version selection: Prefer original extension over .webp/.jpg variants
                // If this is the original (not a -p- variant), make it the primary URL
                if (!isVariant) {
                    if (!item.url || !item.url.match(/\.webp$/)) {
                        item.url = webPath;
                        item.size = stats.size;
                        item.mtime = stats.mtime.toISOString();
                    }
                }
            }
        } catch (e) {
            console.warn(`Could not read media directory ${dirInfo.path}:`, e);
        }
    }

    const start = Date.now();
    // Final sort and return
    const result = Array.from(mediaMap.values()).sort((a, b) =>
        new Date(b.mtime).getTime() - new Date(a.mtime).getTime()
    );
    console.log(`[Media API] GET listing took ${Date.now() - start}ms for ${result.length} items`);

    return json(result);
};

export const DELETE: RequestHandler = async ({ request, locals }: any) => {
    const { user } = locals;
    const body = await request.json();
    const { urls } = body;

    if (!urls || !Array.isArray(urls)) {
        return json({ error: 'URLs array is required.' }, { status: 400 });
    }

    try {
        for (const url of urls) {
            // Resolve web path to local path
            // e.g., /images/foo.jpg -> static/images/foo.jpg
            let relPath = '';
            if (url.startsWith('/images/')) {
                relPath = 'static/images/' + url.substring(8);
            } else if (url.startsWith('/documents/')) {
                relPath = 'static/documents/' + url.substring(11);
            }

            if (!relPath) continue;

            const absPath = path.resolve(process.cwd(), relPath);

            // Permission check for each file
            if (!user || !hasPermission(user, relPath, 'W')) {
                return json({ error: `Permission denied for ${url}` }, { status: 403 });
            }

            // Delete file if it exists
            try {
                await fs.unlink(absPath);
            } catch (unlinkErr: any) {
                if (unlinkErr.code !== 'ENOENT') {
                    throw unlinkErr;
                }
            }
        }

        return json({ success: true, message: 'Media deleted successfully.' });
    } catch (e: any) {
        console.error('Failed to delete media:', e);
        return json({ error: `Deletion failed: ${e.message}` }, { status: 500 });
    }
};

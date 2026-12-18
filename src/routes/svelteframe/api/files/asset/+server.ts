// FILE: src/routes/svelteframe/api/files/asset/+server.ts
// Serves a source-tree asset (image/font/media) to the editor preview,
// which in production builds cannot rely on Vite serving /src/... .
import { error } from '@sveltejs/kit';
import { promises as fs } from 'fs';
import path from 'path';
import { hasPermission } from '$routes/svelteframe/lib/client/access';
import { isPublicLiveAsset } from '$routes/svelteframe/lib/server/live-registry';

const MIME: Record<string, string> = {
	'.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml',
	'.avif': 'image/avif', '.ico': 'image/x-icon', '.mp4': 'video/mp4',
	'.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
	'.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
	'.otf': 'font/otf'
};

export async function GET({ url, locals }: any) {
	const filePath = url.searchParams.get('path');
	if (!filePath) throw error(400, 'File path is required');
	if (!isPublicLiveAsset(filePath)) {
		if (!locals.user) throw error(401, 'You must be logged in to view files.');
		if (!hasPermission(locals.user, filePath, 'R')) {
			throw error(403, 'You do not have permission to read this file.');
		}
	}
	const absolutePath = path.resolve(filePath);
	if (!absolutePath.startsWith(process.cwd() + path.sep)) {
		throw error(403, 'Path outside project');
	}
	const mime = MIME[path.extname(filePath).toLowerCase()];
	if (!mime) throw error(400, 'Unsupported asset type');
	try {
		const data = await fs.readFile(absolutePath);
		return new Response(data, {
			headers: { 'Content-Type': mime, 'Cache-Control': 'private, no-store' }
		});
	} catch {
		throw error(404, 'File not found');
	}
}

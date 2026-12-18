// FILE: src/routes/svelteframe/api/files/backups/+server.ts
// List timestamped backups for a source file (newest first). Backups
// live in the backups/ directory beside the file.
import { json, error } from '@sveltejs/kit';
import { listBackups } from '$routes/svelteframe/lib/server/live-revert';

export async function GET({ url, locals }: any) {
	if (!locals.user) throw error(401, 'You must be logged in.');
	const filePath = url.searchParams.get('path');
	if (!filePath) throw error(400, 'File path is required');
	return json(await listBackups(filePath));
}

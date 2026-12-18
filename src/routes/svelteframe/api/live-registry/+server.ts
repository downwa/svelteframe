// FILE: src/routes/svelteframe/api/live-registry/+server.ts
// List live-edit registry entries; DELETE ?path=<sourcePath> reverts a
// route/file to the compiled build version.
import { json, error } from '@sveltejs/kit';
import {
	readRegistry,
	removeRegistryEntry,
	isLiveEditEnabled
} from '$routes/svelteframe/lib/server/live-registry';
import { hasPermission } from '$routes/svelteframe/lib/client/access';
import { readGitStatus, isLiveGitPushEnabled } from '$routes/svelteframe/lib/server/live-git';

export async function GET({ locals }: any) {
	if (!locals.user) throw error(401, 'You must be logged in.');
	return json({ enabled: isLiveEditEnabled(), entries: await readRegistry(), gitPush: isLiveGitPushEnabled(), gitStatus: await readGitStatus() });
}

export async function DELETE({ url, locals }: any) {
	if (!locals.user) throw error(401, 'You must be logged in.');
	const sourcePath = url.searchParams.get('path');
	if (!sourcePath) throw error(400, 'path is required');
	if (!hasPermission(locals.user, sourcePath, 'W')) {
		throw error(403, 'You do not have permission to modify this file.');
	}
	const removed = await removeRegistryEntry(sourcePath);
	return json({ success: removed });
}

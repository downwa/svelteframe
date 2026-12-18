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
import { listBackups, undoLastEdit, revertToCompiled, restoreBackup } from '$routes/svelteframe/lib/server/live-revert';

export async function GET({ locals }: any) {
	if (!locals.user) throw error(401, 'You must be logged in.');
	const entries = await readRegistry();
	const backupCounts: Record<string, number> = {};
	for (const sourcePath of Object.keys(entries)) {
		backupCounts[sourcePath] = (await listBackups(sourcePath)).length;
	}
	return json({
		enabled: isLiveEditEnabled(),
		entries,
		backupCounts,
		gitPush: isLiveGitPushEnabled(),
		gitStatus: await readGitStatus()
	});
}

// POST { action: 'undo-last' | 'revert-compiled' | 'restore', path, backupFile? }
export async function POST({ request, locals }: any) {
	if (!locals.user) throw error(401, 'You must be logged in.');
	const body = await request.json().catch(() => ({}));
	const { action, path: sourcePath, backupFile } = body;
	if (!sourcePath) throw error(400, 'path is required');
	if (!hasPermission(locals.user, sourcePath, 'W')) {
		throw error(403, 'You do not have permission to modify this file.');
	}
	try {
		let result;
		if (action === 'undo-last') result = await undoLastEdit(sourcePath, locals.user.id);
		else if (action === 'revert-compiled') result = await revertToCompiled(sourcePath, locals.user.id);
		else if (action === 'restore' && backupFile) result = await restoreBackup(sourcePath, backupFile, locals.user.id);
		else throw error(400, 'Unknown action.');
		return json({ success: true, ...result, entries: await readRegistry() });
	} catch (e: any) {
		if (e?.status) throw e;
		throw error(500, e?.message || 'Revert failed.');
	}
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

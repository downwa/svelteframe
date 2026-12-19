// Selective revert of live edits: restore timestamped backups from the
// backups/ directory beside a source file, or revert to the compiled
// (git HEAD) version. After a restore the live registry is synced:
// content matching HEAD removes the entry (route serves compiled
// again); anything else updates the entry hash/timestamp.
import { promises as fs } from 'fs';
import path from 'path';
import { recordModifiedFile, removeRegistryEntry, compiledBaseline, contentHash } from './live-registry';
import { scheduleGitSync } from './live-git';

export function backupsDirFor(sourcePath: string): string {
	return path.join(path.dirname(path.resolve(sourcePath)), 'backups');
}

export async function listBackups(sourcePath: string): Promise<string[]> {
	const baseName = path.basename(sourcePath);
	try {
		const files = await fs.readdir(backupsDirFor(sourcePath));
		return files
			.filter((f) => f.startsWith('backup-') && f.endsWith(`_${baseName}`))
			.sort()
			.reverse(); // newest first
	} catch {
		return [];
	}
}

async function backupCurrent(sourcePath: string, prefix = 'backup'): Promise<string | null> {
	const fullPath = path.resolve(sourcePath);
	try {
		await fs.access(fullPath);
	} catch {
		return null;
	}
	const dir = backupsDirFor(sourcePath);
	await fs.mkdir(dir, { recursive: true });
	const now = new Date();
	const timestamp =
		now.toISOString().slice(0, 10) +
		'_' +
		now.toTimeString().slice(0, 8).replace(/:/g, '-') +
		'_' +
		String(now.getMilliseconds()).padStart(3, '0');
	const name = `${prefix}-${timestamp}_${path.basename(sourcePath)}`;
	await fs.copyFile(fullPath, path.join(dir, name));
	return name;
}

export interface RevertResult {
	sourcePath: string;
	restoredFrom: string;
	backedUpCurrentAs: string | null;
	registryRemoved: boolean;
	matchesCompiled: boolean;
}

async function syncRegistry(
	sourcePath: string,
	content: string,
	userId: string | null,
	restoredFrom: string,
	backedUpCurrentAs: string | null
): Promise<RevertResult> {
	const compiled = await compiledBaseline(sourcePath);
	const hash = contentHash;
	const matchesCompiled = compiled !== null && hash(compiled) === hash(content);
	let registryRemoved = false;
	if (matchesCompiled) {
		registryRemoved = await removeRegistryEntry(sourcePath);
		// Push the revert too, so CI rebuilds the reverted site.
		scheduleGitSync(sourcePath, userId);
	} else {
		await recordModifiedFile(sourcePath, userId);
	}
	console.log(
		`[live-edit] Reverted ${sourcePath} from ${restoredFrom}` +
			(matchesCompiled ? ' (matches compiled; registry entry removed)' : ' (still differs from compiled; registry updated)')
	);
	return { sourcePath, restoredFrom, backedUpCurrentAs, registryRemoved, matchesCompiled };
}

export async function restoreBackup(
	sourcePath: string,
	backupFile: string,
	userId: string | null
): Promise<RevertResult> {
	if (path.basename(backupFile) !== backupFile || !backupFile.startsWith('backup-')) {
		throw new Error('Invalid backup file name.');
	}
	const backupPath = path.join(backupsDirFor(sourcePath), backupFile);
	const content = await fs.readFile(backupPath, 'utf-8');
	const backedUpCurrentAs = await backupCurrent(sourcePath);
	await fs.writeFile(path.resolve(sourcePath), content, 'utf-8');
	return syncRegistry(sourcePath, content, userId, backupFile, backedUpCurrentAs);
}

export async function undoLastEdit(
	sourcePath: string,
	userId: string | null
): Promise<RevertResult> {
	const backups = await listBackups(sourcePath);
	if (!backups.length) throw new Error('No backups exist for this file.');
	// Step back through history: pick the newest backup that actually
	// differs from the current content. The safety copy of the current
	// version uses a redo- prefix so it does not become the next undo
	// target (which would toggle instead of stepping back).
	let current = '';
	try {
		current = await fs.readFile(path.resolve(sourcePath), 'utf-8');
	} catch { /* file may not exist */ }
	for (const backup of backups) {
		const content = await fs.readFile(path.join(backupsDirFor(sourcePath), backup), 'utf-8');
		if (contentHash(content) !== contentHash(current)) {
			const backedUpCurrentAs = await backupCurrent(sourcePath, 'redo');
			await fs.writeFile(path.resolve(sourcePath), content, 'utf-8');
			return syncRegistry(sourcePath, content, userId, backup, backedUpCurrentAs);
		}
	}
	throw new Error('No earlier version differs from the current file.');
}

export async function revertToCompiled(
	sourcePath: string,
	userId: string | null
): Promise<RevertResult> {
	const compiled = await compiledBaseline(sourcePath);
	if (compiled === null) {
		// No git history: oldest backup is the closest to the original.
		const backups = await listBackups(sourcePath);
		if (!backups.length) {
			throw new Error('No compiled version available (no baseline, git history, or backups).');
		}
		const result = await restoreBackup(sourcePath, backups[backups.length - 1], userId);
		// Last backup reverted: clear the registry entry as requested.
		result.registryRemoved = (await removeRegistryEntry(sourcePath)) || result.registryRemoved;
		scheduleGitSync(sourcePath, userId);
		return result;
	}
	const backedUpCurrentAs = await backupCurrent(sourcePath);
	await fs.writeFile(path.resolve(sourcePath), compiled, 'utf-8');
	return syncRegistry(sourcePath, compiled, userId, 'compiled version (baseline)', backedUpCurrentAs);
}

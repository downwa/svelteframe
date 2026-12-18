// FILE: src/routes/svelteframe/lib/server/live-git.ts
//
// Optional background git sync for live editing: after editor saves
// (debounced, so a burst of edits from several users becomes one
// commit), commit the modified src/ files and push, triggering the
// site's CI build (e.g. GitHub Actions) to update the compiled site.
// Enable with SVELTEFRAME_LIVE_GIT_PUSH=1; the working tree must be a
// git checkout with push credentials for its upstream. Only the
// edited source files are staged — never data/, .env, or backups.
// Failures are recorded in data/live-git-status.json and retried on
// the next save; live rendering is unaffected.
import { execFile } from 'child_process';
import { promises as fs } from 'fs';
import path from 'path';

const STATUS_PATH = path.resolve('data/live-git-status.json');
const pending = new Set<string>();
const editors = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;
let running = false;

export function isLiveGitPushEnabled(): boolean {
	return process.env.SVELTEFRAME_LIVE_GIT_PUSH === '1';
}

function git(args: string[]): Promise<string> {
	return new Promise((resolve, reject) => {
		execFile('git', args, { cwd: process.cwd(), timeout: 120_000 }, (err, stdout, stderr) => {
			if (err) reject(new Error(`git ${args[0]} failed: ${(stderr || stdout || err.message).trim()}`));
			else resolve(stdout.trim());
		});
	});
}

async function writeStatus(status: Record<string, any>): Promise<void> {
	try {
		await fs.mkdir(path.dirname(STATUS_PATH), { recursive: true });
		await fs.writeFile(STATUS_PATH, JSON.stringify(status, null, '\t'));
	} catch { /* status is best-effort */ }
}

export async function readGitStatus(): Promise<any> {
	try {
		return JSON.parse(await fs.readFile(STATUS_PATH, 'utf-8'));
	} catch {
		return null;
	}
}

export function scheduleGitSync(sourcePath: string, editor: string | null): void {
	if (!isLiveGitPushEnabled()) return;
	pending.add(sourcePath);
	if (editor) editors.add(editor);
	if (timer) clearTimeout(timer);
	const debounceMs = Number(process.env.SVELTEFRAME_LIVE_GIT_DEBOUNCE_MS || 15000);
	timer = setTimeout(() => void runGitSync(), debounceMs);
}

async function runGitSync(): Promise<void> {
	if (running || !pending.size) return;
	running = true;
	const files = [...pending];
	const by = [...editors];
	pending.clear();
	editors.clear();
	const attemptedAt = new Date().toISOString();
	try {
		await git(['add', '--', ...files]);
		const staged = await git(['diff', '--cached', '--name-only']);
		if (!staged) {
			await writeStatus({ attemptedAt, lastSuccess: attemptedAt, note: 'nothing to commit', files });
			return;
		}
		const message =
			`Live edit: ${files.join(', ')}` + (by.length ? `\n\nEdited by: ${by.join(', ')}` : '');
		await git([
			'-c', 'user.name=SvelteFrame Live Edit',
			'-c', 'user.email=live-edit@svelteframe.local',
			'commit', '-m', message
		]);
		const branch = await git(['rev-parse', '--abbrev-ref', 'HEAD']);
		try {
			await git(['push']);
		} catch (pushErr: any) {
			// Remote moved (another editor/site instance): rebase once.
			console.warn('[live-git] Push failed, rebasing:', pushErr.message);
			await git(['pull', '--rebase']);
			await git(['push']);
		}
		const head = await git(['rev-parse', '--short', 'HEAD']);
		console.log(`[live-git] Pushed ${head} on ${branch}: ${files.join(', ')}`);
		await writeStatus({ attemptedAt, lastSuccess: new Date().toISOString(), head, branch, files, editors: by });
	} catch (e: any) {
		console.error('[live-git] Sync failed:', e.message);
		// Re-queue so the next save retries these files too.
		for (const f of files) pending.add(f);
		await writeStatus({ attemptedAt, lastError: e.message, files, editors: by });
	} finally {
		running = false;
		if (pending.size && !timer) {
			timer = setTimeout(() => void runGitSync(), 1000);
		}
	}
}

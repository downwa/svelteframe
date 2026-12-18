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

// --- Setup helpers (first-save UI) ---

const KEY_DIR = path.resolve('data/ssh');
const KEY_PATH = path.join(KEY_DIR, 'id_ed25519');

export interface GitSetupStatus {
	enabled: boolean;
	isRepo: boolean;
	branch: string | null;
	remoteUrl: string | null;
	upstream: string | null;
	sshKeyExists: boolean;
	publicKey: string | null;
	githubRepo: string | null;
	needsSetup: boolean;
	lastStatus: any;
}

function githubRepoFromUrl(url: string | null): string | null {
	if (!url) return null;
	const match = url.match(/github\.com[:/]([^/]+\/[^/.]+)(?:\.git)?$/);
	return match ? match[1] : null;
}

async function existingPublicKey(): Promise<string | null> {
	const candidates = [
		KEY_PATH + '.pub',
		path.join(process.env.HOME || '', '.ssh/id_ed25519.pub'),
		path.join(process.env.HOME || '', '.ssh/id_rsa.pub')
	];
	for (const candidate of candidates) {
		try {
			return (await fs.readFile(candidate, 'utf-8')).trim();
		} catch { /* try next */ }
	}
	return null;
}

export async function gitSetupStatus(): Promise<GitSetupStatus> {
	const status: GitSetupStatus = {
		enabled: isLiveGitPushEnabled(),
		isRepo: false,
		branch: null,
		remoteUrl: null,
		upstream: null,
		sshKeyExists: false,
		publicKey: null,
		githubRepo: null,
		needsSetup: false,
		lastStatus: await readGitStatus()
	};
	try {
		await git(['rev-parse', '--git-dir']);
		status.isRepo = true;
	} catch {
		status.needsSetup = status.enabled;
		return status;
	}
	status.branch = await git(['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => null);
	status.remoteUrl = await git(['remote', 'get-url', 'origin']).catch(() => null);
	status.upstream = await git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']).catch(() => null);
	status.publicKey = await existingPublicKey();
	status.sshKeyExists = Boolean(status.publicKey);
	status.githubRepo = githubRepoFromUrl(status.remoteUrl);
	status.needsSetup =
		status.enabled && (!status.remoteUrl || !status.upstream || Boolean(status.lastStatus?.lastError));
	return status;
}

/** Generate a dedicated deploy key in data/ssh if none exists. */
export async function ensureSshKey(): Promise<string> {
	const existing = await existingPublicKey();
	if (existing) return existing;
	await fs.mkdir(KEY_DIR, { recursive: true, mode: 0o700 });
	await new Promise<void>((resolve, reject) => {
		execFile(
			'ssh-keygen',
			['-t', 'ed25519', '-N', '', '-C', 'svelteframe-live-edit', '-f', KEY_PATH],
			(err, _stdout, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve())
		);
	});
	await fs.chmod(KEY_PATH, 0o600).catch(() => {});
	// Point this repo's git at the dedicated key.
	await git([
		'config', 'core.sshCommand',
		`ssh -i ${KEY_PATH} -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new`
	]).catch(() => {});
	return (await fs.readFile(KEY_PATH + '.pub', 'utf-8')).trim();
}

export async function setRemote(url: string): Promise<GitSetupStatus> {
	const trimmed = url.trim();
	if (!/^(git@[\w.-]+:[\w./-]+|ssh:\/\/[\w@./-]+|https:\/\/[\w./-]+)$/.test(trimmed)) {
		throw new Error('That does not look like a git remote URL (expected git@github.com:owner/repo.git or https://github.com/owner/repo.git).');
	}
	const hasOrigin = await git(['remote', 'get-url', 'origin']).then(() => true).catch(() => false);
	await git(hasOrigin ? ['remote', 'set-url', 'origin', trimmed] : ['remote', 'add', 'origin', trimmed]);
	if (trimmed.startsWith('git@') || trimmed.startsWith('ssh://')) {
		await ensureSshKey();
	}
	return gitSetupStatus();
}

/** Dry-run push to verify upstream + credentials without publishing. */
export async function testPush(): Promise<{ ok: boolean; message: string }> {
	try {
		const branch = await git(['rev-parse', '--abbrev-ref', 'HEAD']);
		await git(['push', '--dry-run', '-u', 'origin', branch]);
		return { ok: true, message: 'Connection works — this server can push to the upstream repository.' };
	} catch (e: any) {
		return { ok: false, message: e.message };
	}
}

/** Push now (sets upstream), flushing any pending live edits first. */
export async function pushNow(): Promise<{ ok: boolean; message: string }> {
	try {
		if (pending.size) await runGitSync();
		const branch = await git(['rev-parse', '--abbrev-ref', 'HEAD']);
		await git(['push', '-u', 'origin', branch]);
		await writeStatus({ attemptedAt: new Date().toISOString(), lastSuccess: new Date().toISOString(), branch, note: 'manual push from setup' });
		return { ok: true, message: 'Pushed. Your site build should start shortly.' };
	} catch (e: any) {
		return { ok: false, message: e.message };
	}
}

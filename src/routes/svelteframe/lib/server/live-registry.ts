// FILE: src/routes/svelteframe/lib/server/live-registry.ts
//
// Live site editing (phase 1): when SVELTEFRAME_LIVE_EDIT=1 and the
// src/ tree is present alongside the production build, editor saves
// are recorded in data/modified-routes.json. Requests for a modified
// page (or any page, when a shared component/layout was modified) are
// rerouted by hooks.server.ts to /svelteframe/live/... which renders
// the page compiled from source; everything else is served by the
// compiled build as usual. Removing a registry entry reverts that
// route to the built version.
//
// Phase 1 limits: +page.server.ts / +layout.server.ts / actions are
// NOT executed live (recorded as needsRebuild); live pages render
// client-side with empty `data`.
import { promises as fs, existsSync } from 'fs';
import path from 'path';
import crypto from 'crypto';
import { scheduleGitSync } from './live-git';
import { patternMatches, setLiveManifest } from '../live-manifest';

export interface LiveEntry {
	sourcePath: string;
	route: string | null;
	kind: 'page' | 'layout' | 'component' | 'module' | 'server';
	hash: string;
	modifiedAt: string;
	modifiedBy: string | null;
	needsRebuild: boolean;
}

const REGISTRY_PATH = path.resolve('data/modified-routes.json');

export function isLiveEditEnabled(): boolean {
	return (
		process.env.SVELTEFRAME_LIVE_EDIT === '1' &&
		existsSync(path.resolve('src/routes'))
	);
}

export async function readRegistry(): Promise<Record<string, LiveEntry>> {
	try {
		const registry = JSON.parse(await fs.readFile(REGISTRY_PATH, 'utf-8'));
		setLiveManifest(Object.values(registry), isLiveEditEnabled());
		return registry;
	} catch {
		setLiveManifest([], isLiveEditEnabled());
		return {};
	}
}

export async function refreshLiveManifest(): Promise<void> {
	await readRegistry();
}

let registryChain: Promise<any> = Promise.resolve();
function withRegistryLock<T>(fn: () => Promise<T>): Promise<T> {
	const run = registryChain.then(fn, fn);
	registryChain = run.catch(() => {});
	return run;
}

async function writeRegistry(registry: Record<string, LiveEntry>): Promise<void> {
	await fs.mkdir(path.dirname(REGISTRY_PATH), { recursive: true });
	await fs.writeFile(REGISTRY_PATH, JSON.stringify(registry, null, '\t'));
	setLiveManifest(Object.values(registry), isLiveEditEnabled());
}

/** Route pattern for a src/routes page/layout file, e.g. /blog/[slug]. */
export function routeForSourceFile(sourcePath: string): string | null {
	const normalized = sourcePath.replace(/\\/g, '/');
	const match = normalized.match(/^src\/routes\/(.*)\/\+(page|layout)\.svelte$/);
	const rootMatch = normalized.match(/^src\/routes\/\+(page|layout)\.svelte$/);
	const dir = match ? match[1] : rootMatch ? '' : null;
	if (dir === null) return null;
	const segments = dir
		.split('/')
		.filter((s) => s && !/^\(.*\)$/.test(s)); // drop route groups
	return '/' + segments.join('/');
}

function classify(sourcePath: string): LiveEntry['kind'] {
	const base = path.posix.basename(sourcePath);
	if (/^\+(page|layout)\.server\.ts$/.test(base) || base === '+server.ts') return 'server';
	if (base === '+page.svelte') return 'page';
	if (base === '+layout.svelte') return 'layout';
	if (sourcePath.endsWith('.svelte')) return 'component';
	return 'module';
}

export async function recordModifiedFile(
	sourcePath: string,
	modifiedBy: string | null
): Promise<LiveEntry | null> {
	const normalized = sourcePath.replace(/\\/g, '/').replace(/^\.\//, '');
	if (!normalized.startsWith('src/') || normalized.includes('/backups/')) return null;
	if (!/\.(svelte|ts|js|mjs|css)$/.test(normalized)) return null;
	let content: string;
	try {
		content = await fs.readFile(path.resolve(normalized), 'utf-8');
	} catch {
		return null;
	}
	const kind = classify(normalized);
	const entry: LiveEntry = {
		sourcePath: normalized,
		route: routeForSourceFile(normalized),
		kind,
		hash: crypto.createHash('sha256').update(content).digest('hex').slice(0, 16),
		modifiedAt: new Date().toISOString(),
		modifiedBy,
		needsRebuild: kind === 'server'
	};
	await withRegistryLock(async () => {
		const registry = await readRegistry();
		registry[normalized] = entry;
		await writeRegistry(registry);
	});
	scheduleGitSync(normalized, modifiedBy);
	console.log(`[live-edit] Recorded modified ${kind}: ${normalized}${entry.route ? ` (route ${entry.route})` : ''}`);
	if (!isLiveEditEnabled()) {
		console.warn(
			'[live-edit] SVELTEFRAME_LIVE_EDIT is not set to 1, so edited pages will NOT be served live. ' +
				'Set SVELTEFRAME_LIVE_EDIT=1 in .env and restart the server.'
		);
	}
	return entry;
}

export async function removeRegistryEntry(sourcePath: string): Promise<boolean> {
	return withRegistryLock(async () => {
		const registry = await readRegistry();
		if (!(sourcePath in registry)) return false;
		delete registry[sourcePath];
		await writeRegistry(registry);
		return true;
	});
}

async function findSourcePage(pathname: string): Promise<string | null> {
	const staticPath = `src/routes${pathname === '/' ? '' : pathname}/+page.svelte`;
	try {
		await fs.access(path.resolve(staticPath));
		return staticPath;
	} catch { /* fall through to pattern scan */ }
	const found: string[] = [];
	async function walk(dir: string) {
		let entries;
		try {
			entries = await fs.readdir(path.resolve(dir), { withFileTypes: true });
		} catch {
			return;
		}
		for (const e of entries) {
			if (e.isDirectory()) await walk(`${dir}/${e.name}`);
			else if (e.name === '+page.svelte') found.push(`${dir}/${e.name}`);
		}
	}
	await walk('src/routes');
	for (const candidate of found) {
		const route = routeForSourceFile(candidate);
		if (route && patternMatches(route, pathname)) return candidate;
	}
	return null;
}

export interface LiveRoute {
	pathname: string;
	sourcePath: string;
	layouts: string[];
	needsRebuild: boolean;
}

/** If pathname should be rendered live from source, describe how. */
export async function liveRouteFor(pathname: string): Promise<LiveRoute | null> {
	if (!isLiveEditEnabled()) return null;
	if (pathname.startsWith('/svelteframe') || pathname.startsWith('/portal')) return null;
	const registry = await readRegistry();
	const entries = Object.values(registry);
	if (!entries.length) return null;

	const pageEntry = entries.find(
		(e) => e.kind === 'page' && e.route && patternMatches(e.route, pathname)
	);
	const sharedModified = entries.some((e) => e.kind === 'component' || e.kind === 'layout' || e.kind === 'module');
	if (!pageEntry && !sharedModified) return null;

	const sourcePath = pageEntry?.sourcePath || (await findSourcePage(pathname));
	if (!sourcePath) return null;

	// Layout chain: src/routes down to the page's directory.
	const layouts: string[] = [];
	const pageDir = path.posix.dirname(sourcePath);
	let dir = 'src/routes';
	const chain = [dir];
	if (pageDir !== dir) {
		for (const seg of pageDir.slice(dir.length + 1).split('/')) {
			dir = `${dir}/${seg}`;
			chain.push(dir);
		}
	}
	for (const d of chain) {
		const layout = `${d}/+layout.svelte`;
		try {
			await fs.access(path.resolve(layout));
			layouts.push(layout);
		} catch { /* no layout here */ }
	}

	const serverSibling = sourcePath.replace('+page.svelte', '+page.server.ts');
	let needsRebuild = entries.some((e) => e.needsRebuild && e.route && patternMatches(e.route, pathname));
	try {
		await fs.access(path.resolve(serverSibling));
		needsRebuild = true; // page expects load data phase 1 cannot supply
	} catch { /* no server load */ }

	return { pathname, sourcePath, layouts, needsRebuild };
}

/** May this source module be served compiled to an anonymous visitor? */
export function isPublicLiveModule(sourcePath: string): boolean {
	if (!isLiveEditEnabled()) return false;
	const normalized = sourcePath.replace(/\\/g, '/');
	if (!normalized.startsWith('src/')) return false;
	if (normalized.includes('/server/') || normalized.includes('/backups/')) return false;
	const base = path.posix.basename(normalized);
	if (/^\+.*\.server\.ts$/.test(base) || base === '+server.ts' || base === 'hooks.server.ts') return false;
	return /\.(svelte|ts|js|mjs|css)$/.test(normalized);
}

export function isPublicLiveAsset(sourcePath: string): boolean {
	if (!isLiveEditEnabled()) return false;
	const normalized = sourcePath.replace(/\\/g, '/');
	return normalized.startsWith('src/') && !normalized.includes('/server/');
}

// FILE: src/routes/svelteframe/lib/live-manifest.ts
// In-memory copy of the live-edit registry for the universal reroute
// hook, which must decide synchronously and also runs in the browser
// (where it stays empty: client-side navigation uses compiled routes,
// full page loads are rerouted on the server). The server registry
// module keeps this updated on startup, save, and revert.
export interface LiveManifestEntry {
	route: string | null;
	kind: string;
}

// Stored on globalThis: the production bundler can duplicate this
// module into separate chunks, and the reroute hook must see updates
// made by the server registry module.
const store: { entries: LiveManifestEntry[]; enabled: boolean } =
	((globalThis as any).__svelteframeLiveManifest ??= {
	entries: [] as LiveManifestEntry[],
	enabled: false
});

export function setLiveManifest(entries: LiveManifestEntry[], isEnabled: boolean): void {
	store.entries = entries;
	store.enabled = isEnabled;
}

export function patternMatches(pattern: string, pathname: string): boolean {
	const p = pattern.split('/').filter(Boolean);
	const u = pathname.split('/').filter(Boolean);
	for (let i = 0; i < p.length; i++) {
		if (/^\[\.\.\..+\]$/.test(p[i])) return true;
		if (i >= u.length) return false;
		if (/^\[.+\]$/.test(p[i])) continue;
		if (p[i] !== u[i]) return false;
	}
	return p.length === u.length || /^\[\[.*\]\]$/.test(p[p.length - 1] || '');
}

export function getLiveManifest(): { entries: LiveManifestEntry[]; enabled: boolean } {
	return { entries: store.entries, enabled: store.enabled };
}

// Client side: the server sets the manifest in a cookie (see
// hooks.server.ts) so the universal reroute hook makes the same
// decision in the browser as on the server; otherwise hydration
// matches the compiled route against the live shell and renders
// nothing.
let cookieLoaded = false;
function loadFromCookie(): void {
	if (cookieLoaded || typeof document === 'undefined') return;
	cookieLoaded = true;
	const match = document.cookie.match(/(?:^|; )sf-live-manifest=([^;]*)/);
	if (!match) return;
	try {
		const parsed = JSON.parse(decodeURIComponent(match[1]));
		store.entries = parsed.entries || [];
		store.enabled = Boolean(parsed.enabled);
	} catch { /* ignore malformed cookie */ }
}

export function shouldLiveRender(pathname: string): boolean {
	loadFromCookie();
	if (!store.enabled || !store.entries.length) return false;
	if (pathname.startsWith('/svelteframe') || pathname.startsWith('/portal')) return false;
	if (store.entries.some((e) => e.kind === 'page' && e.route && patternMatches(e.route, pathname))) {
		return true;
	}
	// Shared component/layout/module edit: any page may be affected;
	// the live route 404s if no source page exists for the path.
	return store.entries.some((e) => e.kind === 'component' || e.kind === 'layout' || e.kind === 'module');
}

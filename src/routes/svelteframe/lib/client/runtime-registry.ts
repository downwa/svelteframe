// FILE: src/routes/svelteframe/lib/client/runtime-registry.ts
// Populates window.__svelteframeRuntime with this app's bundled Svelte
// runtime instances. Components compiled on demand by
// /svelteframe/api/editor-component (editor preview in production,
// live-edited pages) bind their svelte/$app/$env imports from here so
// they share the host app's runtime.
import { dev } from '$app/environment';
import { env as publicEnv } from '$env/dynamic/public';
import * as SvelteRuntime from 'svelte';
// @ts-ignore - internal runtime, bound for compiled-from-source components
import * as SvelteInternalClient from 'svelte/internal/client';
import * as SvelteStore from 'svelte/store';
import * as SvelteTransition from 'svelte/transition';
import * as SvelteAnimate from 'svelte/animate';
import * as SvelteEasing from 'svelte/easing';
import * as SvelteMotion from 'svelte/motion';
import * as SvelteEvents from 'svelte/events';
import * as SvelteReactivity from 'svelte/reactivity';
import * as AppStores from '$app/stores';
import * as AppNavigation from '$app/navigation';
import * as AppState from '$app/state';

export function installRuntimeRegistry(): void {
	if (typeof window === 'undefined') return;
	(window as any).__svelteframeRuntime = {
		svelte: SvelteRuntime,
		'svelte/internal/client': SvelteInternalClient,
		'svelte/store': SvelteStore,
		'svelte/transition': SvelteTransition,
		'svelte/animate': SvelteAnimate,
		'svelte/easing': SvelteEasing,
		'svelte/motion': SvelteMotion,
		'svelte/events': SvelteEvents,
		'svelte/reactivity': SvelteReactivity,
		'$app/stores': AppStores,
		'$app/navigation': AppNavigation,
		'$app/state': AppState,
		'$app/environment': { browser: true, dev, building: false, version: '' },
		'$env/dynamic/public': { env: publicEnv }
	};
}

export async function loadCompiledComponent(sourcePath: string): Promise<any> {
	installRuntimeRegistry();
	const module = await import(
		/* @vite-ignore */ `/svelteframe/api/editor-component?path=${encodeURIComponent(sourcePath)}`
	);
	return module.default;
}

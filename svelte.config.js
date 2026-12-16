import adapter from 'svelte-adapter-bun';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { svelteframePreprocess } from './src/routes/svelteframe/lib/server/svelteframe-preprocessor.js';

// SvelteFrame's editor attributes (data-sp-id / data-sp-file) are injected at
// compile time so the visual editor can map DOM elements back to source.
// They are only needed while editing, which happens in a dev environment
// (vite dev / pre-dev, where the source tree is served). Production builds
// must not ship them: they add weight to every page and leak source paths.
// NODE_ENV is not reliably set yet when this config is loaded, so detect the
// Vite command from argv as well. Override with SVELTEFRAME_EDITOR_ATTRS=1|0.
function svelteframeEditorAttrsEnabled() {
	const override = process.env.SVELTEFRAME_EDITOR_ATTRS;
	if (override != null && override !== '') {
		return override !== '0' && override.toLowerCase() !== 'false';
	}
	const args = process.argv.slice(2);
	if (args.includes('build') || args.includes('preview')) return false;
	if (args.includes('dev') || args.includes('serve')) return true;
	return process.env.NODE_ENV !== 'production';
}

/** @type {import('@sveltejs/kit').Config} */
const config = {
	preprocess: [
		svelteframePreprocess({ enabled: svelteframeEditorAttrsEnabled() }),
		vitePreprocess()
	],
	kit: {
		adapter: adapter({
			protocolHeader: 'x-forwarded-proto',
			hostHeader: 'host'
		}),
		alias: {
			'$routes': 'src/routes'
		},
		// Updated CSRF configuration to address the deprecation warning.
		// SvelteKit automatically trusts your own app's origin,
		// so an empty array here is often sufficient unless you have
		// specific subdomains you need to allow POSTs from.
		csrf: {
			trustedOrigins: []
		}
	}
};

export default config;

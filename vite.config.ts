import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import devtoolsJson from 'vite-plugin-devtools-json';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Pings the app once the dev/preview server is listening so SvelteFrame's
// startup checks (setup redirect, admin bootstrap, cron jobs) run eagerly.
const svelteFrameStartup = {
	name: 'svelteframe-startup',
	configureServer(server: any) {
		server.httpServer?.once('listening', () => {
			const address = server.httpServer?.address();
			const port = typeof address === 'object' && address ? address.port : 5173;
			fetch(`http://localhost:${port}/`).catch(() => {});
		});
	}
};

export default defineConfig(({ command }) => ({
	plugins: [sveltekit(), devtoolsJson(), svelteFrameStartup],
	define: {
		__BUILD_INFO__: JSON.stringify({
			version: process.env.npm_package_version || '0.1.0',
			date: new Date().toISOString().slice(0, 10),
			time: new Date().toISOString().slice(11, 19)
		})
	},
	server: {
		fs: {
			allow: [__dirname]
		}
	},
	resolve: {
		alias: {
			'svelte-email': path.resolve(__dirname, './node_modules/svelte-email/index.js')
		}
	},
	ssr: {
		noExternal: [
			'node-html-parser',
			'@simplewebauthn/server',
			'nodemailer',
			'svelte-email',
			'html-to-text'
		]
	},
	optimizeDeps: {
		include: ['svelte-email']
	}
}));

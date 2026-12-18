// FILE: src/routes/svelteframe/api/editor-component/+server.ts
//
// Compiles a source component/module to a browser ES module on demand
// so the visual editor preview works in production builds, where no
// Vite dev server exists to serve /src/... modules (dynamic imports of
// source paths 404 there and components render as "Missing: <Name>").
//
// Runtime imports (svelte, svelte/*, $app/*, $env/*) are rewritten to
// read from window.__svelteframeRuntime, which the editor preview page
// populates with its own bundled instances, so compiled components
// share the app's Svelte runtime. Source imports recurse through this
// endpoint; asset imports become URLs served by the asset endpoint.
import { error } from '@sveltejs/kit';
import { promises as fs } from 'fs';
import path from 'path';
import { compile, preprocess } from 'svelte/compiler';
import { svelteframePreprocess } from '$routes/svelteframe/lib/server/svelteframe-preprocessor';
import { hasPermission } from '$routes/svelteframe/lib/client/access';
import { isPublicLiveModule } from '$routes/svelteframe/lib/server/live-registry';

const ASSET_EXTS = new Set([
	'.webp', '.png', '.jpg', '.jpeg', '.gif', '.svg', '.avif', '.ico',
	'.mp4', '.webm', '.mp3', '.wav', '.woff', '.woff2', '.ttf', '.otf'
]);
const MODULE_EXTS = ['.svelte', '.ts', '.js', '.mjs'];

function resolveSpecifier(spec: string, fromPath: string): string | null {
	let resolved: string | null = null;
	if (spec.startsWith('$lib/')) resolved = 'src/lib/' + spec.slice(5);
	else if (spec.startsWith('$routes/')) resolved = 'src/routes/' + spec.slice(8);
	else if (spec.startsWith('./') || spec.startsWith('../')) {
		resolved = path.posix.normalize(path.posix.join(path.posix.dirname(fromPath), spec));
	} else if (spec.startsWith('/src/')) resolved = spec.slice(1);
	else if (spec.startsWith('src/')) resolved = spec;
	return resolved;
}

async function withExtension(relPath: string): Promise<string | null> {
	const candidates = [relPath, ...MODULE_EXTS.map((e) => relPath + e),
		...MODULE_EXTS.map((e) => `${relPath}/index${e}`)];
	for (const candidate of candidates) {
		try {
			const stat = await fs.stat(path.resolve(candidate));
			if (stat.isFile()) return candidate;
		} catch { /* try next */ }
	}
	return null;
}

function runtimeRef(spec: string): string {
	return `(window.__svelteframeRuntime?.[${JSON.stringify(spec)}] || {})`;
}

async function rewriteImports(code: string, fromPath: string): Promise<string> {
	const importRe =
		/^[ \t]*import\s+(?:([^'";]+?)\s+from\s+)?['"]([^'"]+)['"];?[ \t]*$/gm;
	const replacements: { start: number; end: number; text: string }[] = [];

	for (const match of code.matchAll(importRe)) {
		const [whole, clause, spec] = match;
		const start = match.index!;
		let text = '';

		const isRuntime =
			spec === 'svelte' || spec.startsWith('svelte/') ||
			spec.startsWith('$app/') || spec.startsWith('$env/');
		const resolved = isRuntime ? null : resolveSpecifier(spec, fromPath);

		if (!clause) {
			// Side-effect import
			if (resolved && path.posix.extname(resolved) === '.css') {
				text = `import ${JSON.stringify(`/svelteframe/api/editor-component?path=${encodeURIComponent(resolved)}`)};`;
			}
			// Runtime side effects (disclose-version, legacy flags) are
			// already applied by the host bundle; drop them.
		} else if (isRuntime || !resolved) {
			// Runtime (or unknown bare) import: bind from the registry.
			const ref = runtimeRef(spec);
			const parts: string[] = [];
			const trimmed = clause.trim();
			const namedMatch = trimmed.match(/\{([^}]*)\}/);
			const namespaceMatch = trimmed.match(/\*\s+as\s+([A-Za-z_$][\w$]*)/);
			const defaultName = trimmed
				.replace(/\{[^}]*\}/, '')
				.replace(/\*\s+as\s+[A-Za-z_$][\w$]*/, '')
				.replace(/,/g, ' ')
				.trim()
				.split(/\s+/)[0];
			if (namespaceMatch) parts.push(`const ${namespaceMatch[1]} = ${ref};`);
			if (namedMatch) {
				const names = namedMatch[1]
					.split(',')
					.map((n) => n.trim())
					.filter(Boolean)
					.map((n) => n.replace(/\s+as\s+/, ': '));
				if (names.length) parts.push(`const { ${names.join(', ')} } = ${ref};`);
			}
			if (defaultName && /^[A-Za-z_$][\w$]*$/.test(defaultName)) {
				parts.push(`const ${defaultName} = ${ref}.default;`);
			}
			text = parts.join('\n');
		} else {
			const ext = path.posix.extname(resolved);
			if (ASSET_EXTS.has(ext)) {
				const defName = clause.trim().split(/\s+/)[0];
				text = `const ${defName} = ${JSON.stringify(`/svelteframe/api/files/asset?path=${encodeURIComponent(resolved)}`)};`;
			} else {
				const target = await withExtension(resolved);
				if (!target) {
					console.warn(`[editor-component] Cannot resolve ${spec} from ${fromPath}`);
					text = `const ${clause.trim().split(/\s+/)[0]} = undefined;`;
				} else {
					text = `import ${clause} from ${JSON.stringify(`/svelteframe/api/editor-component?path=${encodeURIComponent(target)}`)};`;
				}
			}
		}
		replacements.push({ start, end: start + whole.length, text });
	}

	let out = '';
	let last = 0;
	for (const r of replacements) {
		out += code.slice(last, r.start) + r.text;
		last = r.end;
	}
	return out + code.slice(last);
}


// Transpile a TS/JS module. Bundling the typescript package breaks it
// (its node system detection fails), so prefer Bun's transpiler and
// otherwise load typescript from node_modules outside the bundle.
async function transpileModule(source: string, filePath: string): Promise<string> {
	const BunGlobal = (globalThis as any).Bun;
	if (BunGlobal?.Transpiler) {
		const transpiler = new BunGlobal.Transpiler({
			loader: filePath.endsWith('.ts') ? 'ts' : 'js'
		});
		const result = transpiler.transformSync(source);
		return typeof result === 'string' ? result : result.code;
	}
	const { createRequire } = await import('module');
	const require = createRequire(path.resolve('package.json'));
	const ts = require('typescript');
	return ts.transpileModule(source, {
		compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 }
	}).outputText;
}

export async function GET({ url, locals }: any) {
	const filePath = url.searchParams.get('path');
	if (!filePath) throw error(400, 'File path is required');
	if (!isPublicLiveModule(filePath)) {
		if (!locals.user) throw error(401, 'You must be logged in to view files.');
		if (!hasPermission(locals.user, filePath, 'R')) {
			throw error(403, 'You do not have permission to read this file.');
		}
	}

	const absolutePath = path.resolve(filePath);
	if (!absolutePath.startsWith(process.cwd() + path.sep)) {
		throw error(403, 'Path outside project');
	}

	let source: string;
	try {
		source = await fs.readFile(absolutePath, 'utf-8');
	} catch {
		throw error(404, 'File not found');
	}

	const ext = path.extname(filePath);
	let code: string;
	try {
		if (ext === '.svelte') {
			const processed = await preprocess(source, svelteframePreprocess({ enabled: true }), {
				filename: filePath
			});
			code = compile(processed.code, {
				filename: filePath,
				generate: 'client',
				css: 'injected'
			}).js.code;
		} else if (ext === '.css') {
			code = `const s = document.createElement('style'); s.textContent = ${JSON.stringify(source)}; document.head.appendChild(s); export default {};`;
			return new Response(code, {
				headers: { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' }
			});
		} else if (ext === '.ts' || ext === '.js' || ext === '.mjs') {
			code = await transpileModule(source, filePath);
		} else {
			throw error(400, `Unsupported editor module type: ${ext}`);
		}
	} catch (e: any) {
		if (e?.status) throw e;
		console.error(`[editor-component] Failed to compile ${filePath}:`, e);
		throw error(500, `Failed to compile ${filePath}: ${e.message}`);
	}

	code = await rewriteImports(code, filePath);
	return new Response(code, {
		headers: { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' }
	});
}

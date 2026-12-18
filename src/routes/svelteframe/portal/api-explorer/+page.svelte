<script lang="ts">
	/**
	 * SvelteFrame API Explorer Page
	 */
	import ApiExplorer from '../../_components/ApiExplorer.svelte';
	import type { ApiCategory } from '../../_components/ApiExplorer.svelte';

	import type { HeroSlide } from '../../_pubcomponents/Hero.types';
	import HeroStatic from '../../_pubcomponents/HeroStatic.svelte';
	import headerImg1 from '../../lib/assets/images/portal-header.webp';
	import headerImg2 from '../../lib/assets/images/portal-header-p-2000.webp';
	import headerImg3 from '../../lib/assets/images/portal-header-p-1600.webp';
	import headerImg4 from '../../lib/assets/images/portal-header-p-1080.webp';
	import headerImg5 from '../../lib/assets/images/portal-header-p-800.webp';
	import headerImg6 from '../../lib/assets/images/portal-header-p-500.webp';

	const heroSlidesData: HeroSlide[] = [
		{
			bgImageSrc: headerImg1,
			bgImageSet: [
				{ src: headerImg1, minWidth: 2001 },
				{ src: headerImg2, minWidth: 1601 },
				{ src: headerImg3, minWidth: 1081 },
				{ src: headerImg4, minWidth: 801 },
				{ src: headerImg5, minWidth: 501 },
				{ src: headerImg6, minWidth: 0 }
			],
			bgImageAlt: 'Drone aerial view',
			headingPhrase: 'ㅤ',
			subText: 'ㅤㅤFramework API Explorer',
			theme: 'dark' // Force white logo/text
		}
	];

	const categories: ApiCategory[] = [
		{
			name: 'Identity & Security',
			endpoints: [
				{
					name: 'Preferences (GET)',
					path: '/svelteframe/api/user/preferences',
					method: 'GET',
					description: 'Retrieves current user persistent UI and system preferences.'
				},
				{
					name: 'Preferences (POST)',
					path: '/svelteframe/api/user/preferences',
					method: 'POST',
					description: 'Updates user preferences.',
					defaultPayload: { key: 'theme', value: 'dark' },
					testCases: [
						{ label: 'Set Dark Theme', payload: { key: 'theme', value: 'dark' } },
						{ label: 'Set Light Theme', payload: { key: 'theme', value: 'light' } },
						{ label: 'Invalid Key', payload: { key: 'invalid', value: 'foo' } }
					]
				},
				{
					name: 'Key Wrappers (GET)',
					path: '/svelteframe/api/user/key-wrappers',
					method: 'GET',
					description: 'Fetches all cryptographic key wrappers (MEK) for the account.'
				},
				{
					name: 'Key Wrappers (POST)',
					path: '/svelteframe/api/user/key-wrappers',
					method: 'POST',
					description: 'Updates or synchronizes a specific key wrapper (e.g. PASSTHROUGH).',
					defaultPayload: { type: 'PASSTHROUGH', wrappedKeyBytes: '...' }
				},
				{
					name: 'Encrypted Data',
					path: '/svelteframe/api/user/encrypted-data',
					method: 'GET',
					description: 'Retrieves user private encrypted metadata blocks.',
					docs: `
                        <p>This endpoint returns raw encrypted metadata blocks. Since SvelteFrame uses <strong>Zero-Knowledge</strong> encryption, you must decrypt this data client-side using your session keys.</p>
                        <h3>Functions to Import</h3>
                        <p>Import from <code>$routes/svelteframe/lib/client/crypto</code>:</p>
                        <pre><code>import { decryptData } from '$routes/svelteframe/lib/client/crypto';</code></pre>
                        <h3>Console Example</h3>
                         <pre><code>
// 1. Retrieve the Master Encryption Key (MEK) from the session
const activeMek = await SvelteFrame.getMek();

// 2. Fetch and decrypt the user metadata
const data = await fetch('/svelteframe/api/user/encrypted-data').then(r => r.json());
if (data.encryptedData && data.iv) {
    const decrypted = await SvelteFrame.crypto.decryptData(activeMek, data.encryptedData, data.iv);
    console.log('Decrypted User Metadata:', decrypted);
}
                        </code></pre>
                    `
				},
				{
					name: 'Device Token Management',
					path: '/svelteframe/api/user/device-token?token=SAMPLE-UUID-HERE',
					method: 'GET',
					description: 'Manages or retrieves device-specific access tokens.',
					docs: `
                        <h2>Device Migration Workflow</h2>
                        <p>Tokens allow a user to \"onboard\" a new device by securely passing the <strong>Wrapped MEK</strong> (Master Encryption Key) after a secondary re-authentication.</p>
                        <h3>Usage Instructions</h3>
                        <p>This <code>GET</code> endpoint requires a <code>token</code> parameter. In the browser console, you can retrieve the status of a pending migration:</p>
                        <pre><code>
const tokenData = await fetch('/svelteframe/api/user/device-token?token=TOKEN_ID').then(r => r.json());
console.log('Migration Status:', tokenData.status);
console.log('Wrapped Key:', tokenData.wrappedMEK);
                        </code></pre>
                        <h3>Security Note</h3>
                        <p>Tokens are short-lived (default 15 mins) and must be marked as <code>consumed</code> via <code>PATCH</code> once the new device successfully decrypts the MEK.</p>
                    `
				},
				{
					name: 'Check Device Token',
					path: '/svelteframe/api/user/check-device-token',
					method: 'POST',
					description: 'Verifies if a specific device token is still valid and unconsumed.',
					defaultPayload: { token: 'SAMPLE-UUID-HERE' },
					docs: `
                        <h2>Token Verification</h2>
                        <p>Used to poll the status of a migration token during the cross-device handshake.</p>
                        <h3>Payload</h3>
                        <pre><code>{ \"token\": \"UUID-HERE\" }</code></pre>
                        <h3>Returns</h3>
                        <p>Returns <code>{ \"status\": \"pending\" | \"consumed\" | \"expired\" | \"invalid\" }</code>.</p>
                    `
				}
			]
		},
		{
			name: 'IDE & File System',
			endpoints: [
				{
					name: 'Project Structure',
					path: '/svelteframe/api/project-structure',
					method: 'GET',
					description: 'Explores the physical file structure and module dependencies.',
					docs: `
                        <h2>Programmatic Exploration</h2>
                        <p>Returns a recursive tree of the project filesystem. This is used by the IDE to populate the file explorer.</p>
                        <h3>Console Example</h3>
                        <pre><code>
const tree = await fetch('/svelteframe/api/project-structure').then(r => r.json());
const listFiles = (node, path = '') => {
    if (node.type === 'file') console.log(path + node.name);
    if (node.children) node.children.forEach(c => listFiles(c, path + node.name + '/'));
};
listFiles(tree);
                        </code></pre>
                    `
				},
				{
					name: 'File Info',
					path: '/svelteframe/api/files?path=src/routes/%2Bpage.svelte',
					method: 'GET',
					description: 'Retrieves detailed metadata for a file (type, size, mtime).'
				},
				{
					name: 'File Content',
					path: '/svelteframe/api/files/content?path=src/routes/%2Bpage.svelte',
					method: 'GET',
					description: 'Reads or writes the raw content of a source file.',
					docs: `
                        <h2>Reading & Writing Files</h2>
                        <p>This API allows you to access and modify any file in the project (subject to permissions).</p>
                        <h3>GET: Reading</h3>
                        <p>Requires a <code>path</code> parameter. Returns the raw text content.</p>
                        <pre><code>fetch('/svelteframe/api/files/content?path=src/routes/%2Bpage.svelte')</code></pre>
                        <h3>POST: Saving</h3>
                        <p>Requires a JSON body with <code>path</code> and <code>content</code>. This handles atomic writes and automatic git backups (if configured).</p>
                        <pre><code>
await fetch('/svelteframe/api/files/content', {
    method: 'POST',
    body: JSON.stringify({ path: 'src/routes/+page.svelte', content: '...' })
});
                        </code></pre>
                    `
				},
				{
					name: 'Upload Asset',
					path: '/svelteframe/api/files/upload',
					method: 'POST',
					contentType: 'multipart/form-data',
					description: 'Uploads a static asset to the shared storage.',
					defaultPayload: { targetDir: 'src/lib/assets/images', file: 'Hello SvelteFrame Content' },
					docs: `
                        <h2>Multipart File Upload</h2>
                        <p>This endpoint requires <code>multipart/form-data</code>. It saves the uploaded file to the specified target directory.</p>
                        <h3>Payload Fields</h3>
                        <ul>
                            <li><strong>targetDir</strong>: Relative path from project root.</li>
                            <li><strong>file</strong>: The file blob.</li>
                        </ul>
                        <h3>Browser Implementation</h3>
                        <pre><code>
const formData = new FormData();
formData.append('targetDir', 'src/lib/assets');
formData.append('file', myFileInput.files[0]);
await fetch('/svelteframe/api/files/upload', { method: 'POST', body: formData });
                        </code></pre>
                    `
				},
				{
					name: 'Static Assets',
					path: '/svelteframe/api/files/static-assets',
					method: 'GET',
					description: 'Lists all available static assets in the framework.'
				},
				{
					name: 'Type Info',
					path: '/svelteframe/api/files/type-info?source=src/routes/svelteframe/_components/ApiExplorer.svelte&typeName=ApiEndpoint',
					method: 'GET',
					description: 'Analyzes TypeScript type signatures within a file.',
					docs: `
                        <h2>TypeScript Type Extraction</h2>
                        <p>This API parses a TypeScript or Svelte file and extracts field definitions for a specific exported interface or type.</p>
                        <h3>Required Parameters</h3>
                        <ul>
                            <li><strong>source</strong>: Relative path from project root (e.g., <code>src/lib/types.ts</code>).</li>
                            <li><strong>typeName</strong>: The name of the exported interface (e.g., <code>UserMetadata</code>).</li>
                        </ul>
                        <h3>Console Example</h3>
                        <pre><code>
const qs = 'source=src/routes/svelteframe/portal/api-explorer/%2Bpage.svelte&typeName=ApiCategory';
const info = await fetch('/svelteframe/api/files/type-info?' + qs).then(r => r.json());
console.log('Fields:', info.fields);
                        </code></pre>
                    `
				},
				{
					name: 'Get Backups',
					path: '/svelteframe/api/files/backups?path=src/routes/%2Bpage.svelte',
					method: 'GET',
					description: 'Lists historical backup versions of a specific file.',
					docs: `
                        <h2>Version Backups</h2>
                        <p>Retrieves a list of <code>backup-TIMESTAMP-filename</code> entries stored in the same directory as the target file.</p>
                        <pre><code>fetch('/svelteframe/api/files/backups?path=Relative/Path/To/File.svelte')</code></pre>
                    `
				},
				{
					name: 'Optimize Image',
					path: '/svelteframe/api/files/optimize',
					method: 'POST',
					description: 'Generates responsive, optimized variants of a source image.',
					defaultPayload: { filePath: 'static/favicon.png' },
					docs: `
                        <h2>Server-Side Image Optimization</h2>
                        <p>This API processes a static image and creates responsive JPG variants (e.g., 1600px, 1000px, 800px, 500px). Requires Write permissions to the containing directory.</p>
                        <h3>Payload</h3>
                        <pre><code>{ \"filePath\": \"static/...\" }</code></pre>
                        <h3>Console Example</h3>
                        <pre><code>
const res = await fetch('/svelteframe/api/files/optimize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filePath: 'static/favicon.png' })
});
console.log(await res.json());
                        </code></pre>
                    `
				}
			]
		},
		{
			name: 'SvelteKit Transformation',
			endpoints: [
				{
					name: 'Analyze Component',
					path: '/svelteframe/api/components/analyze',
					method: 'POST',
					description: 'Parses a Svelte component for props, state, and markup structure.',
					defaultPayload: { filePath: 'src/routes/svelteframe/portal/api-explorer/+page.svelte' },
					docs: `
                        <h2>Component AST Analysis</h2>
                        <p>This API parses a Svelte component and returns a structural summary including exported props, reactive state, and a recursive segment tree of the markup.</p>
                        <h3>Payload</h3>
                        <pre><code>{ \"filePath\": \"src/routes/...+page.svelte\" }</code></pre>
                        <h3>Example Console Usage</h3>
                        <pre><code>
const analysis = await fetch('/svelteframe/api/components/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filePath: 'src/routes/+page.svelte' })
}).then(r => r.json());
console.table(analysis.props);
                        </code></pre>
                    `
				},
				{
					name: 'Patch Component',
					path: '/svelteframe/api/components/patch',
					method: 'POST',
					description: 'Applies structural patches to a Svelte component file.'
				},
				{
					name: 'Parse Svelte Page',
					path: '/svelteframe/api/files/parse-page',
					method: 'POST',
					description: 'Deconstructs a Svelte page into editable chunks.'
				},
				{
					name: 'Reconstruct Page',
					path: '/svelteframe/api/files/reconstruct-page',
					method: 'POST',
					description: 'Rebuilds a Svelte page from modified structural chunks.'
				},
				{
					name: 'Optimize Source',
					path: '/svelteframe/api/files/optimize',
					method: 'POST',
					description: 'Runs optimization passes (minification, unused CSS removal).'
				},
				{
					name: 'Templates',
					path: '/svelteframe/api/templates',
					method: 'GET',
					description: 'Retrieves available component and page boilerplate templates.'
				}
			]
		},
		{
			name: 'Protected Content',
			endpoints: [
				{
					name: 'List Accessible Files',
					path: '/svelteframe/api/protected-files',
					method: 'GET',
					description: 'Lists all protected files the current user has access to.'
				},
				{
					name: 'Protected File Details',
					path: '/svelteframe/api/protected-files/',
					method: 'GET',
					isDynamic: true,
					description: 'Accesses a specific protected file or directory (path-based).'
				}
			]
		},
		{
			name: 'Utilities',
			endpoints: [
				{
					name: 'Visual Capture',
					path: '/svelteframe/api/capture/DEMO-CODE',
					method: 'GET',
					isDynamic: true,
					description: 'Retrieves or generates a visual capture of a component state.',
					docs: `
                        <h2>Mobile Visual Capture Sessions</h2>
                        <p>This endpoint manages dynamic capture sessions to offload visual rendering tasks (like taking screenshots of components) to a connected desktop or mobile client.</p>
                        <h3>Workflow</h3>
                        <ul>
                            <li><strong>POST</strong> <code>/svelteframe/api/capture/[code]</code>: Create a session (e.g. <code>{ "type": "screenshot", "html": "..." }</code>).</li>
                            <li><strong>PUT</strong> <code>/svelteframe/api/capture/[code]</code>: Submit the capture result (e.g. Base64 image).</li>
                            <li><strong>GET</strong> <code>/svelteframe/api/capture/[code]</code>: Poll for the result. Returns <code>{ waiting: true }</code> until completed.</li>
                        </ul>
                    `
				},
				{
					name: 'AI Voice Edit',
					path: '/svelteframe/api/ai/voice-edit',
					method: 'POST',
					description: 'Processes natural language voice commands to edit the workspace.',
					defaultPayload: {
						data: {
							path: 'src/routes/svelteframe/portal/api-explorer/+page.svelte',
							action: 'chat'
						},
						messages: [
							{
								role: 'user',
								parts: [{ type: 'text', text: 'How do I add a new endpoint to the API Explorer?' }]
							}
						]
					},
					docs: `
                        <h2>AI Context & Execution</h2>
                        <p>This endpoint communicates with the framework's AI to plan and execute code modifications. A target file path is <strong>strictly required</strong> to build the source code context map.</p>
                        <h3>Payload Structure</h3>
                        <ul>
                            <li><strong>data.path</strong>: Required. The relative path of the file being edited.</li>
                            <li><strong>data.action</strong>: Optional. <code>chat</code> (default, for planning) | <code>execute</code> (for making disk changes) | <code>undo</code>.</li>
                            <li><strong>messages</strong>: Array of Vercel AI SDK formatted messages. Omitted during standard 'undo'.</li>
                        </ul>
                        <h3>Console Example (Planning Mode)</h3>
                        <pre><code>
const res = await fetch('/svelteframe/api/ai/voice-edit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
        data: { path: 'src/routes/svelteframe/portal/api-explorer/+page.svelte', action: 'chat' },
        messages: [{ role: 'user', parts: [{ text: 'What does this file do?' }] }]
    })
});
// Using streamText response
const reader = res.body.getReader();
console.log('AI Response Started...');
                        </code></pre>
                    `
				}
			]
		}
	];
</script>

<svelte:head>
	<title>SvelteFrame | API Explorer</title>
</svelte:head>

<div class="hero-wrapper thin-hero">
	<HeroStatic slides={heroSlidesData} staticHeadingText="Framework" />
	<a href="/svelteframe/portal" class="portal-home-btn">← Back to Portal</a>
</div>

<div class="explorer-wrapper">
	<ApiExplorer {categories} />
</div>

<style>
	:global(body:has(.sp-layout)) {
		background-color: #0f172a !important; /* Eliminate white gap */
		margin: 0;
		padding: 0;
	}
	/* --- Hero Overrides --- */
	.hero-wrapper.thin-hero {
		position: relative;
		height: 200px;
		overflow: hidden;
		z-index: 1001; /* Above standard header if absolute */
	}
	.hero-wrapper :global(.hero-static-container) {
		min-height: 200px !important;
		height: 200px !important;
		padding-top: 0 !important;
		display: flex;
		align-items: center;
	}
	.hero-wrapper :global(.hero-heading) {
		font-size: 1.5rem !important;
		margin: 0 !important;
		text-shadow: 2px 2px 4px rgba(0, 0, 0, 0.7);
	}
	.explorer-wrapper {
		position: relative;
		z-index: 2000; /* Above hero (1001) for modals */
		margin-top: 0; /* Remove gap */
		background: #0f172a;
	}
	.portal-home-btn {
		position: absolute;
		bottom: 10px;
		right: 2rem;
		padding: 0.6rem 1.5rem;
		background: rgba(0, 0, 0, 0.45);
		backdrop-filter: blur(16px);
		border: 1px solid rgba(255, 255, 255, 0.2);
		border-radius: 99px;
		color: white;
		font-size: 0.8rem;
		font-weight: 900;
		box-shadow: 0 10px 30px rgba(0, 0, 0, 0.2);
		transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);
		z-index: 100;
		text-decoration: none;
	}

	.portal-home-btn:hover {
		background: rgba(0, 0, 0, 0.7);
		transform: scale(1.05);
		box-shadow: 0 15px 40px rgba(0, 0, 0, 0.3);
	}
</style>

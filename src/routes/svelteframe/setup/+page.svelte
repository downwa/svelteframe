<script lang="ts">
	import { onMount } from 'svelte';
	import type { PageData } from './$types';
	import { env } from '$env/dynamic/public';
	const appName = env?.PUBLIC_APP_NAME || 'SvelteFrame';
	import HeroStatic from '../_pubcomponents/HeroStatic.svelte';
	import FilePicker from '../_components/FilePicker.svelte';
	import FloatingToolWindow from '../_components/FloatingToolWindow.svelte';
	import headerImg1 from '../lib/assets/images/portal-header.webp';

	export let data: PageData;

	const heroSlidesData = [
		{
			bgImageSrc: headerImg1,
			bgImageAlt: 'Setup Header',
			headingPhrase: `${appName} Setup`,
			subText: 'Configuring your next-generation platform',
			buttonText: '',
			buttonLink: '',
			progressText: ''
		}
	];

	let isLocalAuth = data.isAuthenticated;
	let isConfigured = data.isConfigured;

	interface Field {
		key: string;
		label: string;
		type: string;
		hint?: string;
		options?: { label: string; value: string }[];
		action?: {
			label: string;
			id?: string;
			url?: string;
			external?: boolean;
		};
	}

	interface Section {
		id: string;
		title: string;
		desc: string;
		fields: Field[];
	}

	const sections: Section[] = [
		{
			id: 'general',
			title: 'General Settings',
			desc: 'Core identity and security parameters for your installation.',
			fields: [
				{
					key: 'ADMINUSER',
					label: 'Admin Email',
					type: 'email',
					hint: 'The primary account used for administration.'
				},
				{
					key: 'ADMIN_DISPLAY_NAME',
					label: 'Admin Name',
					type: 'text',
					hint: 'Optional display name for notifications.'
				},
				{
					key: 'RPID',
					label: 'Passkey RPID',
					type: 'text',
					hint: 'Your domain name (e.g. example.com) for authentication.'
				},
				{
					key: 'ORIGIN',
					label: 'Passkey Site Origin',
					type: 'url',
					hint: 'Full URL including https:// and any non-standard port (e.g. https://example.com:8443).'
				}
			]
		},
		{
			id: 'mail_identity',
			title: 'Email Configuration',
			desc: 'Sender identity and default application name.',
			fields: [
				{
					key: 'EMAIL_FROM_ADDRESS',
					label: 'From Address',
					type: 'email',
					hint: 'Default sender email address.'
				},
				{
					key: 'EMAIL_FROM_NAME',
					label: 'Sender Name',
					type: 'text',
					hint: 'Name shown in the "From" field of outgoing emails.'
				},
				{
					key: 'PUBLIC_APP_NAME',
					label: 'Application Name',
					type: 'text',
					hint: 'Used in welcome emails and system messages.'
				}
			]
		},
		{
			id: 'mail_delivery',
			title: 'Email Delivery Method',
			desc: 'Choose how outgoing emails are sent.',
			fields: [] // Rendered with custom accordion
		},
		{
			id: 'security',
			title: 'Security & Licensing',
			desc: 'API keys for third-party integrations and bot protection.',
			fields: [
				{
					key: 'PUBLIC_TURNSTILE_SITE_KEY',
					label: 'Turnstile Site Key',
					type: 'text',
					hint: 'Leave both Turnstile fields blank to disable bot protection (honeypot + rate limiting still apply). Recommended for public sites.',
					action: { label: 'How to setup?', id: 'turnstile-walkthrough' }
				},
				{ key: 'TURNSTILE_SECRET_KEY', label: 'Turnstile Secret', type: 'password' },
				{
					key: 'PUBLIC_CKEDITOR_LICENSE_KEY',
					label: 'CKEditor License',
					type: 'text',
					hint: 'Set to "GPL" unless you have a commercial key.',
					action: { label: 'Pricing', url: 'https://ckeditor.com/pricing/', external: true }
				}
			]
		},
		{
			id: 'advanced',
			title: 'Advanced & AI',
			desc: 'Logic and integration parameters for AI and Graph services.',
			fields: [
				{
					key: 'PUBLIC_SITE_URL',
					label: 'Site URL',
					type: 'url',
					hint: 'Used as the HTTP-Referer for AI chat.'
				},
				{
					key: 'PUBLIC_SITE_NAME',
					label: 'Site Name',
					type: 'text',
					hint: 'The name the AI uses to identify itself to OpenRouter.'
				},
				{
					key: 'OPENROUTER_API_KEY',
					label: 'OpenRouter API Key',
					type: 'password',
					hint: 'Required for Voice Editor features.'
				},
				{
					key: 'NODE_ENV',
					label: 'Environment',
					type: 'select',
					options: [
						{ label: 'Development', value: 'development' },
						{ label: 'Production', value: 'production' },
						{ label: 'Dev (Legacy)', value: 'dev' },
						{ label: 'Prod (Legacy)', value: 'prod' }
					],
					hint: 'Set to production for live sites. (Builds always use production, regardless of this setting.)'
				}
			]
		},
		{
			id: 'integration',
			title: 'Site Integration',
			desc: 'Connect SvelteFrame to an existing website or prepare a standalone instance.',
			fields: [
				{
					key: 'targetPath',
					label: 'Target Directory Path',
					type: 'text',
					hint: 'Absolute path to the root of the site to integrate into.'
				}
			]
		}
	];

	let step = isLocalAuth ? (isConfigured ? sections.length + 2 : 2) : 1;

	// Gating: Force back to Step 1 if not authenticated and trying to go further
	$: {
		if (step > 1 && !isLocalAuth && !data.isAuthenticated) {
			step = 1;
		}
	}

	let status = '';
	onMount(() => {
		if (isLocalAuth && !isConfigured) {
			showStatus('Authentication successful.', 5000);
		}
		// If the dev server restarted after save, Vite's HMR client
		// reloads this page before handleSave's own reconnect wait can
		// navigate to passkey creation, losing the in-memory passkey
		// URL. handleSave therefore stashes the target in
		// sessionStorage first; honor it here (briefly) so the reload
		// still lands the operator on passkey creation.
		try {
			const raw = sessionStorage.getItem('svelteframe-setup-target');
			if (raw) {
				const { target, ts } = JSON.parse(raw);
				if (isConfigured && target && Date.now() - ts < 10 * 60 * 1000) {
					adminPasskeyUrl = target;
					showStatus('Configuration saved! Taking you to create your admin passkey...', 0);
					waitForServer().then((ready) => {
						if (ready) {
							sessionStorage.removeItem('svelteframe-setup-target');
							window.location.href = target;
						}
					});
				} else if (Date.now() - ts >= 10 * 60 * 1000) {
					sessionStorage.removeItem('svelteframe-setup-target');
				}
			}
		} catch (_) {
			/* sessionStorage unavailable; the success step still shows */
		}
		// NOTE: do not mutate `config` properties here (or anywhere after
		// mount). Once the section fields have rendered, assigning a
		// config property synchronously flushes a stale each-block effect
		// from a previously shown section and throws
		// "ReferenceError: field is not defined" — which is exactly how
		// Apply & Continue used to die before the save POST was even
		// built. Passkey origin/RPID defaults are seeded in the config
		// initializer below from the request origin the server saw, and
		// handleSave sends a payload copy instead of mutating config.
	});
	let isLoading = false;

	let emailMethod: 'smtp' | 'brevo' | 'msgraph' | 'console' =
		data.env?.SVELTEFRAME_EMAIL_MODE === 'console'
			? 'console'
			: data.env?.MSGRAPH_SECRET || data.env?.MSGRAPH_TENID
			? 'msgraph'
			: data.env?.MAIL_SERVER && data.env?.MAIL_SERVER !== 'smtp.office365.com'
				? 'smtp'
				: data.env?.BREVO_API_KEY || data.env?.BREVO_SMTP_KEY
					? 'brevo'
					: 'msgraph';

	// Config Variables (Pre-filled from data.env)
	let config: Record<string, string> = {
		ADMINUSER: data.env?.ADMINUSER || '',
		ADMIN_DISPLAY_NAME: data.env?.ADMIN_DISPLAY_NAME || '',
		RPID: data.env?.RPID || data.requestHostname || 'localhost',
		ORIGINPORT: data.env?.ORIGINPORT || data.requestPort || '5173',
		ORIGIN: data.env?.ORIGIN || data.requestOrigin || 'http://localhost:5173',
		PUBLIC_SITE_NAME: data.env?.PUBLIC_SITE_NAME || 'SvelteFrame Site',
		PUBLIC_SITE_URL: data.env?.PUBLIC_SITE_URL || data.requestOrigin || 'http://localhost:5173',

		// Mail
		MAIL_SERVER: data.env?.MAIL_SERVER || 'smtp.office365.com',
		MAIL_PORT: data.env?.MAIL_PORT || '587',
		MAIL_USER: data.env?.MAIL_USER || '',
		MAIL_PASS: data.env?.MAIL_PASS || '',
		EMAIL_FROM_ADDRESS: data.env?.EMAIL_FROM_ADDRESS || '',
		EMAIL_FROM_NAME: data.env?.EMAIL_FROM_NAME || '',
		BREVO_API_KEY: data.env?.BREVO_API_KEY || '',
		BREVO_SMTP_KEY: data.env?.BREVO_SMTP_KEY || '',
		SVELTEFRAME_EMAIL_MODE: data.env?.SVELTEFRAME_EMAIL_MODE || '',

		// Keys/APIs
		PUBLIC_CKEDITOR_LICENSE_KEY: data.env?.PUBLIC_CKEDITOR_LICENSE_KEY || 'GPL',
		PUBLIC_TURNSTILE_SITE_KEY: data.env?.PUBLIC_TURNSTILE_SITE_KEY || '',
		PUBLIC_APP_NAME: data.env?.PUBLIC_APP_NAME || '',
		TURNSTILE_SECRET_KEY: data.env?.TURNSTILE_SECRET_KEY || '',
		OPENROUTER_API_KEY: data.env?.OPENROUTER_API_KEY || '',
		MSGRAPH_SECRET: data.env?.MSGRAPH_SECRET || '',
		MSGRAPH_APPID: data.env?.MSGRAPH_APPID || '',
		MSGRAPH_TENID: data.env?.MSGRAPH_TENID || '',
		NODE_ENV:
			data.env?.NODE_ENV === 'dev'
				? 'development'
				: data.env?.NODE_ENV === 'prod'
					? 'production'
					: data.env?.NODE_ENV || 'development'
	};

	let confirmationFile: File | null = null;
	let statusTimeout: any;

	function showStatus(msg: string, duration = 3000) {
		status = msg;
		if (statusTimeout) clearTimeout(statusTimeout);
		if (duration > 0) {
			statusTimeout = setTimeout(() => {
				status = '';
			}, duration);
		}
	}

	async function handleAuth() {
		if (isLoading || !confirmationFile) return;
		console.log('[Setup UI] Starting verification handleAuth...');

		isLoading = true;
		showStatus('', 0);
		const makeFormData = () => {
			const formData = new FormData();
			formData.append('action', 'auth');
			formData.append('file', confirmationFile as File);
			return formData;
		};

		try {
			console.log('[Setup UI] Sending POST to /svelteframe/setup/confirm...');
			const { res, result } = await postSetupForm(makeFormData);
			console.log('[Setup UI] Server response status:', res.status);
						console.log('[Setup UI] Server response body:', result);

			if (res.ok) {
				isLocalAuth = true;
				step = 2;
				showStatus('Authentication successful.', 5000);
			} else {
				showStatus(result.message || 'Authentication failed.');
				console.warn('[Setup UI] Verification failed:', status);
			}
		} catch (e) {
			console.error('[Setup UI] Network or parsing error:', e);
			showStatus('Error connecting to server.', 0);
		} finally {
			isLoading = false;
		}
	}

	// Helper to wait for a dev-server restart. Restarts are triggered by
	// the .env write after save and by the file writes during integration
	// apply (Vite restarts on config/route changes). Poll the setup
	// endpoint's tiny GET ping (and drain its body) many times over
	// about a minute: a single retry is not enough, since a restart can
	// take several seconds and the first polls land while the server is
	// still down or half-reloaded. Do not HEAD the setup page for this:
	// its HTML response declares a 40+ KB content-length that Chromium
	// aborts mid-body (ERR_ABORTED), so the poll looked like a failure
	// even when the server was up.
	async function waitForServer(maxAttempts = 60) {
		for (let i = 0; i < maxAttempts; i++) {
			try {
				const ctrl = new AbortController();
				const timer = setTimeout(() => ctrl.abort(), 3000);
				const res = await fetch('/svelteframe/setup/confirm?ping=' + Date.now(), {
					method: 'GET',
					cache: 'no-store',
					signal: ctrl.signal
				});
				clearTimeout(timer);
				await res.text().catch(() => '');
				if (res.ok) return true;
				console.log(`[Setup UI] Server ping HTTP ${res.status}, retrying...`);
			} catch (e) {
				console.log('[Setup UI] Server unreachable (restarting?), retrying...');
			}
			await new Promise((r) => setTimeout(r, 1000));
		}
		return false;
	}

	// POST to the setup endpoint, surviving dev-server restarts.
	// Integration writes and the .env write both restart Vite; a POST
	// caught in that window can fail four ways: the connection drops,
	// the request hangs, the half-restarted server returns an HTML
	// error page (JSON parse fails), or it returns a transient 5xx
	// while modules reload. All four are retried after waiting for the
	// server to respond again. Definitive answers (2xx, and 4xx JSON
	// errors like validation failures) return immediately. Setup
	// actions are safe to retry: auth re-uploads the same file, apply
	// re-copies the same files, save rewrites the same config and
	// re-issues the passkey ticket.
	async function postSetupForm(
		makeFormData: () => FormData
	): Promise<{ res: Response; result: any }> {
		let lastError: any = null;
		for (let attempt = 1; attempt <= 8; attempt++) {
			try {
				const ctrl = new AbortController();
				const timer = setTimeout(() => ctrl.abort(), 10000);
				const res = await fetch('/svelteframe/setup/confirm', {
					method: 'POST',
					// Fresh FormData per attempt: reusing a body whose
					// previous attempt was aborted mid-restart is not
					// reliable across browsers.
					body: makeFormData(),
					cache: 'no-store',
					signal: ctrl.signal
				});
				clearTimeout(timer);
				const text = await res.text();
				let result: any = null;
				try {
					result = JSON.parse(text);
				} catch (_) {
					result = null;
				}
				if (result !== null && res.status < 500) {
					return { res, result };
				}
				if (result !== null && attempt === 8) {
					return { res, result };
				}
				lastError = new Error(
					result === null
						? `Non-JSON response (HTTP ${res.status})`
						: `Transient HTTP ${res.status}`
				);
				console.warn(`[Setup UI] POST attempt ${attempt} transient:`, lastError.message);
			} catch (e) {
				lastError = e;
				console.warn(`[Setup UI] POST attempt ${attempt} failed (server restarting?)`, e);
			}
			showStatus('Server is restarting — waiting for it to come back...', 0);
			const ready = await waitForServer();
			if (!ready) break;
		}
		throw lastError || new Error('Server unreachable');
	}

	let adminPasskeyUrl = '';

	function validateSetup(): string | null {
		if (!config.ADMINUSER || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(config.ADMINUSER.trim())) {
			step = 2;
			return 'Admin Email must be a valid email address.';
		}
		const tsSite = config.PUBLIC_TURNSTILE_SITE_KEY.trim();
		const tsSecret = config.TURNSTILE_SECRET_KEY.trim();
		if (Boolean(tsSite) !== Boolean(tsSecret)) {
			step = sections.findIndex((s) => s.id === 'security') + 2;
			return 'Turnstile needs both the Site Key and the Secret Key — or leave both blank to disable bot protection.';
		}
		const providerChosen = Boolean(
			(config.MAIL_SERVER && config.MAIL_USER && config.MAIL_PASS) ||
				config.BREVO_API_KEY ||
				config.BREVO_SMTP_KEY ||
				(config.MSGRAPH_TENID && config.MSGRAPH_APPID && config.MSGRAPH_SECRET)
		);
		if (!providerChosen && emailMethod !== 'console') {
			step = sections.findIndex((s) => s.id === 'mail_delivery') + 2;
			return 'Choose an email delivery method, or select "No email provider" so verification links print to the server console.';
		}
		return null;
	}

	async function sendTestEmail() {
		isLoading = true;
		const makeFormData = () => {
			const formData = new FormData();
			formData.append('action', 'test-email');
			formData.append('SVELTEFRAME_EMAIL_MODE', emailMethod === 'console' ? 'console' : '');
			for (const [key, value] of Object.entries(config)) {
				formData.append(key, value);
			}
			return formData;
		};
		try {
			const { res, result } = await postSetupForm(makeFormData);
			showStatus(result.message || (res.ok ? 'Test email sent.' : 'Test email failed.'), 0);
		} catch (e) {
			showStatus('Error connecting to server while sending the test email.', 0);
		} finally {
			isLoading = false;
		}
	}

	async function handleSave() {
		isLoading = true;
		try {
			const validationError = validateSetup();
			if (validationError) {
				showStatus(validationError, 0);
				return;
			}
			// Send a payload copy; never mutate `config` itself here.
			// Assigning config.SVELTEFRAME_EMAIL_MODE after the section
			// fields have rendered throws "field is not defined" from a
			// stale each-block effect (see onMount note), which killed
			// Apply & Continue before the save POST was even built.
			const payload = {
				...config,
				SVELTEFRAME_EMAIL_MODE: emailMethod === 'console' ? 'console' : ''
			};
			const makeFormData = () => {
				const formData = new FormData();
				formData.append('action', 'save');
				for (const [key, value] of Object.entries(payload)) {
					formData.append(key, value);
				}
				return formData;
			};

			const { res, result } = await postSetupForm(makeFormData);
			if (res.ok) {
				showStatus('Configuration saved! Taking you to create your admin passkey...', 0);
				adminPasskeyUrl = result.passkeyUrl || '';
				const targetUrl = result.passkeyUrl || result.verifyUrl || '/svelteframe/portal';
				try {
					sessionStorage.setItem(
						'svelteframe-setup-target',
						JSON.stringify({ target: targetUrl, ts: Date.now() })
					);
				} catch (_) {
					/* reconnect wait below still navigates if no reload intervenes */
				}
				// The .env write is deferred server-side, then Vite
				// restarts. Settle so the restart has actually begun,
				// then poll the ping endpoint until the server is back
				// (many retries, not one) before navigating.
				await new Promise((r) => setTimeout(r, 3000));
				showStatus('Waiting for server restart...', 0);
				const ready = await waitForServer();
				if (ready) {
					showStatus('Reloading site...', 0);
					try {
						sessionStorage.removeItem('svelteframe-setup-target');
					} catch (_) {}
					window.location.href = targetUrl;
				} else {
					showStatus(
						`Server restart timed out. Open ${targetUrl} to continue.`,
						0
					);
				}
			} else {
				showStatus(result.message || 'Failed to save configuration.', 0);
			}
		} catch (e) {
			console.error('[Setup UI] Save failed:', e);
			showStatus('Error connecting to server. It may be restarting.', 0);
		} finally {
			isLoading = false;
		}
	}

	const nextStep = () => step++;
	const prevStep = () => step--;

	// Stable reactive reference to the current section, avoids
	// `field is not defined` when unrelated signals trigger re-evaluation.
	$: current = sections[step - 2] ?? sections[0];

	let targetPath = '';
	let mergeResults: any[] = [];
	let otherRoutes: string[] = [];
	let showPreview = false;
	let cleanInstall = false;

	async function runIntegrationPreview() {
		isLoading = true;
		const makeFormData = () => {
			const formData = new FormData();
			formData.append('action', 'integrate');
			formData.append('targetPath', targetPath);
			return formData;
		};

		try {
			const { res, result } = await postSetupForm(makeFormData);
			if (res.ok) {
				mergeResults = result.results;
				otherRoutes = result.otherRoutes || [];
				showPreview = true;
				showStatus('Merge preview generated.', 0);
			} else {
				showStatus(result.message || 'Failed to generate preview.', 0);
			}
		} catch (e) {
			showStatus('Error connecting to server.', 0);
		} finally {
			isLoading = false;
		}
	}

	async function applyIntegration() {
		if (
			cleanInstall &&
			!confirm(
				'WARNING: This will erase ALL other files and routes in the target directory (except .git). Are you absolutely sure?'
			)
		) {
			return;
		}

		isLoading = true;
		const makeFormData = () => {
			const formData = new FormData();
			formData.append('action', 'apply-integration');
			formData.append('targetPath', targetPath);
			formData.append('approvedFiles', JSON.stringify(mergeResults));
			formData.append('cleanInstall', cleanInstall.toString());
			return formData;
		};

		try {
			const { res, result } = await postSetupForm(makeFormData);
			if (res.ok) {
				showStatus('Integration applied. Waiting for server...', 0);
				// Integration writes trigger a dev-server restart, but the
				// restart starts a beat after the writes. Settle first
				// (the same trick handleSave uses after save), then wait
				// for the server to respond again; polling immediately
				// would succeed against the not-yet-restarted server and
				// the save POST would land mid-restart.
				await new Promise((r) => setTimeout(r, 2500));
				await waitForServer();
				await handleSave(); // Ensure configuration is saved and flag file created
			} else {
				showStatus(result.message || 'Failed to apply integration.', 0);
			}
		} catch (e) {
			console.error('[Setup UI] Apply failed:', e);
			showStatus('Error connecting to server.', 0);
		} finally {
			isLoading = false;
		}
	}

	function getPassTip(val: string) {
		if (!val) return '';
		return `Ends with: ...${val.slice(-4)}`;
	}

	let showDirectoryPicker = false;
	function handleDirectorySelect(event: CustomEvent<string>) {
		targetPath = event.detail;
		showDirectoryPicker = false;
	}

	let showTurnstileWalkthrough = false;
	function handleAction(action: any) {
		if (action.id === 'turnstile-walkthrough') {
			showTurnstileWalkthrough = true;
		} else if (action.url) {
			window.open(action.url, '_blank');
		}
	}
</script>

<div class="hero-wrapper thin-hero">
	<HeroStatic slides={heroSlidesData} />
	<a href="/svelteframe/portal" class="portal-home-btn">← Back to Portal</a>
</div>

<div class="setup-container">
	<div class="glass-pane">
		{#if step === 1}
			<div class="step auth-step">
				<div class="step-header">
					<span class="step-indicator">Step 1 of {sections.length + 1}</span>
					<h2>Admin Verification</h2>
				</div>
				<p class="intro">
					To begin setup, please upload the <strong>0-SvelteFrame-Admin.confirm</strong> file found in
					your project root. This ensures only a server administrator can modify settings.
				</p>

				<div class="upload-area">
					<input
						type="file"
						id="confirm-file"
						accept=".confirm"
						on:change={(e) => {
							const target = e.target as HTMLInputElement;
							if (target?.files) {
								confirmationFile = target.files[0];
								handleAuth(); // Re-enabled auto-verify
							}
						}}
					/>
					<label for="confirm-file">
						<span class="icon">{confirmationFile ? '📄' : '📤'}</span>
						<span class="text"
							>{confirmationFile ? confirmationFile.name : 'Choose confirmation file...'}</span
						>
					</label>
				</div>

				<button
					type="button"
					class="primary"
					on:click|preventDefault={handleAuth}
					disabled={isLoading || !confirmationFile}
				>
					{isLoading ? 'Verifying...' : 'Verify Admin Authority'}
				</button>
			</div>
		{:else if step <= sections.length + 1}
			<div class="step config-step">
				<div class="step-header">
					<span class="step-indicator">Step {step} of {sections.length + 1}</span>
					<h2>{current.title}</h2>
					<p>{current.desc}</p>
				</div>

				{#if current.id === 'integration'}
					<div class="field-group">
						<label for="targetPath">Target Directory Path</label>
						<div class="input-wrapper row">
							<input
								type="text"
								id="targetPath"
								bind:value={targetPath}
								placeholder="/path/to/existing/site"
							/>
							<button class="secondary" on:click={() => (showDirectoryPicker = true)}>
								Browse...
							</button>
							<button class="secondary" on:click={runIntegrationPreview} disabled={isLoading}>
								Preview Integration
							</button>
						</div>
						<span class="hint">
							<strong>Existing/Empty Site</strong>: Provide an absolute path to the target. <br />
							<strong>Current Site</strong>: Leave blank to integrate into this project directy.
						</span>
					</div>

					{#if showPreview}
						<div class="merge-results">
							{#if otherRoutes.length > 0}
								<div class="other-routes-warning">
									<h4>⚠️ Existing Routes Detected</h4>
									<p>The target directory already contains the following routes:</p>
									<ul class="route-list">
										{#each otherRoutes as r}
											<li><code>/src/routes/{r}</code></li>
										{/each}
									</ul>
									<p class="warning-text">
										These will be kept and merged unless you choose a <strong>Clean Install</strong
										>.
									</p>

									<label class="clean-install-toggle">
										<input type="checkbox" bind:checked={cleanInstall} />
										<span>Erase existing site (Clean Install) - <em>Protects .git</em></span>
									</label>
								</div>
							{/if}

							<h3>File Merge Preview</h3>
							<div class="results-list">
								{#each mergeResults as res}
									<div class="res-item" class:conflict={res.status === 'conflict'}>
										<span class="file-icon"
											>{res.status === 'new' ? '🆕' : res.status === 'merged' ? '✅' : '⚠️'}</span
										>
										<span class="file-name">{res.file}</span>
										<span class="file-status">{res.status}</span>
									</div>
								{/each}
							</div>
							<p class="warning">
								Some files (like hooks.server.ts) will be automatically merged. Conflicts must be
								resolved manually after setup.
							</p>
						</div>
					{/if}
				{:else if current.id === 'mail_delivery'}
					<!-- === Delivery Method Accordion === -->
					<div class="mail-delivery-label">
						<h3>Delivery Method</h3>
						<p class="hint">MS Graph is a modern alternative to SMTP. Choose one method.</p>
					</div>

					<div class="delivery-accordion">
						<!-- MS Graph -->
						<div class="delivery-panel msgraph-panel" class:open={emailMethod === 'msgraph'}>
							<button
								type="button"
								class="delivery-toggle"
								on:click={() => (emailMethod = 'msgraph')}
							>
								<span class="dtoggle-icon">{emailMethod === 'msgraph' ? '▼' : '▶'}</span>
								<span class="dtoggle-title">MS Graph</span>
								<span class="dtoggle-desc">Microsoft 365 / Azure</span>
							</button>
							{#if emailMethod === 'msgraph'}
								<div class="delivery-fields">
									<div class="field-group">
										<label for="MSGRAPH_SECRET">Graph Client Secret</label>
										<div class="input-wrapper">
											<input
												type="password"
												id="MSGRAPH_SECRET"
												bind:value={config.MSGRAPH_SECRET}
												placeholder="••••••••"
												autocomplete="new-password"
												title={getPassTip(config.MSGRAPH_SECRET)}
											/>
										</div>
										<span class="hint">Microsoft Graph: secret value from Azure Portal.</span
										>
									</div>
									<div class="field-group">
										<label for="MSGRAPH_TENID">Graph Tenant ID</label>
										<div class="input-wrapper">
											<input type="text" id="MSGRAPH_TENID" bind:value={config.MSGRAPH_TENID} />
										</div>
										<span class="hint"
											>Microsoft Graph: directory (tenant) ID from Azure Portal.</span
										>
									</div>
								</div>
							{/if}
						</div>

						<!-- SMTP -->
						<div class="delivery-panel smtp-panel" class:open={emailMethod === 'smtp'}>
							<button type="button" class="delivery-toggle" on:click={() => (emailMethod = 'smtp')}>
								<span class="dtoggle-icon">{emailMethod === 'smtp' ? '▼' : '▶'}</span>
								<span class="dtoggle-title">SMTP</span>
								<span class="dtoggle-desc">Standard mail server</span>
							</button>
							{#if emailMethod === 'smtp'}
								<div class="delivery-fields">
									<div class="form-grid">
										<div class="field-group">
											<label for="MAIL_SERVER">SMTP Server</label>
											<div class="input-wrapper">
												<input
													type="text"
													id="MAIL_SERVER"
													bind:value={config.MAIL_SERVER}
													placeholder="smtp.office365.com"
												/>
											</div>
										</div>
										<div class="field-group">
											<label for="MAIL_PORT">Port</label>
											<div class="input-wrapper">
												<input
													type="text"
													id="MAIL_PORT"
													bind:value={config.MAIL_PORT}
													placeholder="587"
												/>
											</div>
										</div>
										<div class="field-group">
											<label for="MAIL_USER">SMTP User</label>
											<div class="input-wrapper">
												<input type="text" id="MAIL_USER" bind:value={config.MAIL_USER} />
											</div>
										</div>
										<div class="field-group">
											<label for="MAIL_PASS">SMTP Password</label>
											<div class="input-wrapper">
												<input
													type="password"
													id="MAIL_PASS"
													bind:value={config.MAIL_PASS}
													placeholder="••••••••"
													autocomplete="new-password"
													title={getPassTip(config.MAIL_PASS)}
												/>
											</div>
										</div>
									</div>
								</div>
							{/if}
						</div>

						<!-- Brevo -->
						<div class="delivery-panel brevo-panel" class:open={emailMethod === 'brevo'}>
							<button
								type="button"
								class="delivery-toggle"
								on:click={() => (emailMethod = 'brevo')}
							>
								<span class="dtoggle-icon">{emailMethod === 'brevo' ? '▼' : '▶'}</span>
								<span class="dtoggle-title">Brevo</span>
								<span class="dtoggle-desc">High-volume transactional API</span>
							</button>
							{#if emailMethod === 'brevo'}
								<div class="delivery-fields">
									<div class="field-group">
										<label for="BREVO_API_KEY">Brevo API Key</label>
										<div class="input-wrapper">
											<input type="text" id="BREVO_API_KEY" bind:value={config.BREVO_API_KEY} />
										</div>
										<span class="hint">Your Brevo account API key for transactional emails.</span>
									</div>
									<div class="field-group">
										<label for="BREVO_SMTP_KEY">Brevo SMTP Key</label>
										<div class="input-wrapper">
											<input type="text" id="BREVO_SMTP_KEY" bind:value={config.BREVO_SMTP_KEY} />
										</div>
										<span class="hint">Optional SMTP relay key if using Brevo's SMTP gateway.</span>
									</div>
								</div>
							{/if}
						</div>

						<!-- No email provider (console links) -->
						<div class="delivery-panel console-panel" class:open={emailMethod === 'console'}>
							<button
								type="button"
								class="delivery-toggle"
								on:click={() => (emailMethod = 'console')}
							>
								<span class="dtoggle-icon">{emailMethod === 'console' ? '▼' : '▶'}</span>
								<span class="dtoggle-title">No email provider</span>
								<span class="dtoggle-desc">Verification links print to the server console</span>
							</button>
							{#if emailMethod === 'console'}
								<div class="delivery-fields">
									<p class="hint">
										Choose this for a first run or local evaluation: account verification links
										are printed to the server console instead of emailed. You can add a real
										provider later by re-running setup.
									</p>
								</div>
							{/if}
						</div>
					</div>

					<div class="test-email-row">
						<button type="button" class="secondary" on:click={sendTestEmail} disabled={isLoading}>
							{isLoading ? 'Sending...' : 'Send test email'}
						</button>
						<span class="hint">Sends a test message to the Admin Email using the settings above.</span>
					</div>
				{:else}
					<div class="form-grid">
						{#each current.fields as field (field.key)}
							<div class="field-group">
								<div class="label-row">
									<label for={field.key} title={field.key}>{field.label}</label>
									{#if field.action}
										<button class="text-link" on:click={() => handleAction(field.action)}>
											{field.action.label}
										</button>
									{/if}
								</div>
								<div class="input-wrapper">
									{#if field.type === 'select'}
										<select id={field.key} bind:value={config[field.key]} title={field.key}>
											{#each field.options || [] as opt}
												<option value={opt.value}>{opt.label}</option>
											{/each}
										</select>
									{:else if field.type === 'password'}
										<input
											type="password"
											id={field.key}
											bind:value={config[field.key]}
											placeholder="••••••••"
											autocomplete="new-password"
											title={getPassTip(config[field.key])}
										/>
									{:else if field.type === 'number'}
										<input
											type="text"
											id={field.key}
											bind:value={config[field.key]}
											title={config[field.key]}
										/>
									{:else if field.type === 'url'}
										<input
											type="url"
											id={field.key}
											bind:value={config[field.key]}
											placeholder="https://..."
											title={config[field.key]}
										/>
									{:else}
										<input
											type="text"
											id={field.key}
											bind:value={config[field.key]}
											title={config[field.key]}
										/>
									{/if}
								</div>
								{#if field.hint}
									<span class="hint">{field.hint}</span>
								{/if}
							</div>
						{/each}
					</div>
				{/if}

				<div class="wizard-nav">
					<button
						class="secondary"
						on:click={prevStep}
						disabled={step === 2 && !data.isAuthenticated}>Back</button
					>
					{#if step < sections.length + 1}
						<button class="primary" on:click={nextStep}>Continue</button>
					{:else if current.id === 'integration'}
						<button
							class="cta"
							on:click={applyIntegration}
							disabled={Boolean(isLoading || (targetPath && !showPreview))}
						>
							{isLoading ? 'Applying...' : 'Apply & Continue'}
						</button>
					{:else}
						<button class="cta" on:click={handleSave} disabled={isLoading}>
							{isLoading ? 'Saving...' : 'Finalize Configuration'}
						</button>
					{/if}
				</div>
			</div>
		{:else if step === sections.length + 2}
			<div class="step success-step">
				<h2>Installation Complete!</h2>
				<p class="intro">
					SvelteFrame has been successfully configured and integrated. You can now access your
					portal and start building.
				</p>

				<div class="next-steps">
					{#if adminPasskeyUrl}
						<a href={adminPasskeyUrl} class="card">
							<span class="icon">🔑</span>
							<div class="card-text">
								<h3>Create Your Admin Passkey</h3>
								<p>Finish setting up your admin account, then sign in to the portal.</p>
							</div>
						</a>
					{/if}
					<a href="/svelteframe/portal" class="card">
						<span class="icon">🚀</span>
						<div class="card-text">
							<h3>Go to Portal</h3>
							<p>{adminPasskeyUrl ? 'Available after you create your passkey.' : 'Access the management interface.'}</p>
						</div>
					</a>
					<button class="card" on:click={() => (step = 2)}>
						<span class="icon">⚙️</span>
						<div class="card-text">
							<h3>Reconfigure</h3>
							<p>Return to the setup wizard.</p>
						</div>
					</button>
				</div>
			</div>
		{/if}

		{#if showDirectoryPicker}
			<div
				class="modal-overlay"
				on:click={() => (showDirectoryPicker = false)}
				on:keydown={(e) => e.key === 'Escape' && (showDirectoryPicker = false)}
				role="button"
				tabindex="-1"
				aria-label="Close directory picker"
			>
				<div
					class="modal-content"
					on:click|stopPropagation
					on:keydown|stopPropagation
					role="presentation"
				>
					<div class="modal-header">
						<h3>Select Target Directory</h3>
						<button class="close-btn" on:click={() => (showDirectoryPicker = false)}>×</button>
					</div>
					<div class="picker-wrapper">
						<FilePicker
							absolutePath="~"
							allowFolderSelection={true}
							showFiles={false}
							confirmButtonLabel="Select Target"
							on:select={handleDirectorySelect}
							on:reauth={() => (step = 1)}
						/>
					</div>
				</div>
			</div>
		{/if}

		{#if showTurnstileWalkthrough}
			<FloatingToolWindow
				title="Cloudflare Turnstile Setup"
				visible={true}
				width={500}
				height={600}
				on:close={() => (showTurnstileWalkthrough = false)}
			>
				<div class="walkthrough-content">
					<p>
						Setting up Cloudflare Turnstile is a simple process that provides bot protection for
						your forms without forcing users to solve frustrating puzzles.
					</p>

					<h3>1. Create a Free Account</h3>
					<ul>
						<li>
							<strong>Sign Up:</strong> Visit the
							<a href="https://dash.cloudflare.com/sign-up" target="_blank"
								>Cloudflare Sign Up page</a
							> and enter your email.
						</li>
						<li><strong>Verify Email:</strong> Check your inbox for a verification link.</li>
						<li><strong>Select Plan:</strong> Choose the Free plan during onboarding.</li>
					</ul>

					<h3>2. Configure Your Turnstile Widget</h3>
					<ul>
						<li>Look for <strong>Turnstile</strong> in the left-hand sidebar menu.</li>
						<li>Click <strong>Add Widget</strong> or <strong>Create Site</strong>.</li>
						<li><strong>Name & Domain:</strong> Enter a name and your website's URL (Hostname).</li>
						<li>
							<strong>Choose Widget Mode:</strong>
							<ul>
								<li><em>Managed (Recommended):</em> Cloudflare handles interaction.</li>
								<li><em>Non-interactive:</em> Subtle loading bar only.</li>
								<li><em>Invisible:</em> Runs entirely in background.</li>
							</ul>
						</li>
						<li>Click <strong>Create</strong> to generate your keys.</li>
					</ul>

					<h3>3. Retrieve and Use Your API Keys</h3>
					<p>Copy and paste <strong>these keys</strong> into the setup form:</p>
					<ul>
						<li><strong>Site Key:</strong> Public key for frontend.</li>
						<li><strong>Secret Key:</strong> Private key for server validation.</li>
					</ul>

					<h3>4. Integration</h3>
					<p>
						SvelteFrame is already configured, but to use the feature in custom pages, you must
						embed the client-side JavaScript on your form and implement server-side validation to
						verify the tokens generated by the widget.
					</p>
					<p>Example references in codebase:</p>
					<ul>
						<li>Frontend: <code>src/routes/svelteframe/auth/register/+page.svelte</code></li>
						<li>
							Backend: <code>src/routes/svelteframe/auth/register/initiate/+server.ts</code>
						</li>
					</ul>
					<p>
						Test your setup by visiting your form in an incognito window to ensure the widget
						appears and allows submissions correctly.
					</p>
				</div>
			</FloatingToolWindow>
		{/if}
	</div>
</div>

{#if status}
	<div class="status-toast-internal" class:error={!status.includes('successful')}>
		{status}
	</div>
{/if}

<style>
	.hero-wrapper.thin-hero {
		position: relative;
		height: 200px;
		overflow: hidden;
		z-index: 1001;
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
		transform: scale(1.05); /* Standard expand animation */
		box-shadow: 0 15px 40px rgba(0, 0, 0, 0.3);
	}
	:global(.sp-theme-dark) .step-indicator {
		color: #93c5fd;
	}
	:global(.sp-theme-dark) .text-link {
		color: #93c5fd;
	}
	:global(.sp-theme-dark) .card h3 {
		color: #93c5fd;
	}
	:global(.sp-theme-dark) .card p {
		color: #cbd5e1;
	}

	.setup-container {
		display: flex;
		justify-content: center;
		padding: 4rem 1rem;
		min-height: 100vh;
	}

	.glass-pane {
		background: var(--sp-bg-modal, rgba(30, 41, 59, 0.9));
		backdrop-filter: blur(12px);
		border: 1px solid var(--sp-border-main, rgba(255, 255, 255, 0.1));
		border-radius: 1.5rem;
		width: 100%;
		max-width: 800px;
		padding: 3rem;
		box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5);
		position: relative;
	}

	h2 {
		font-size: 2rem;
		margin: 0 0 0.5rem 0;
		background: linear-gradient(to right, #60a5fa, #a78bfa);
		background-clip: text;
		-webkit-background-clip: text;
		-webkit-text-fill-color: transparent;
	}

	p.intro {
		color: var(--sp-text-muted, #94a3b8);
		line-height: 1.6;
		margin-bottom: 2rem;
	}

	/* Auth Step */
	.upload-area {
		margin-bottom: 2rem;
	}

	.upload-area input {
		display: none;
	}

	.upload-area label {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		padding: 3rem;
		border: 2px dashed var(--sp-border-main);
		border-radius: 1rem;
		cursor: pointer;
		transition: all 0.3s ease;
		color: var(--sp-text-muted);
	}

	.upload-area label:hover {
		border-color: #60a5fa;
		background: rgba(96, 165, 250, 0.05);
	}

	.upload-area .icon {
		font-size: 3rem;
		margin-bottom: 1rem;
	}

	/* Form Styling */
	.step-header {
		margin-bottom: 2.5rem;
	}
	.step-indicator {
		display: block;
		text-transform: uppercase;
		font-size: 0.75rem;
		letter-spacing: 0.1em;
		color: var(--sp-color-accent);
		margin-bottom: 0.5rem;
	}

	.form-grid {
		display: grid;
		grid-template-columns: 1fr;
		gap: 1.5rem;
		margin-bottom: 3rem;
	}

	@media (min-width: 640px) {
		.form-grid {
			grid-template-columns: 1fr 1fr;
		}
	}

	.field-group {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.label-row {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
	}
	.field-group label {
		font-size: 0.875rem;
		font-weight: 500;
		color: var(--sp-text-main);
		cursor: help;
	}
	.text-link {
		background: none;
		border: none;
		color: var(--sp-color-accent);
		font-size: 0.75rem;
		padding: 0;
		cursor: pointer;
		text-decoration: underline;
		font-weight: normal;
		width: auto;
	}
	.text-link:hover {
		color: var(--sp-text-main);
	}

	input {
		background: var(--sp-bg-input, rgba(15, 23, 42, 0.6));
		border: 1px solid var(--sp-border-main);
		border-radius: 0.5rem;
		padding: 0.75rem 1rem;
		color: var(--sp-text-main);
		width: 100%;
		box-sizing: border-box;
		transition: border-color 0.2s;
	}

	input:focus {
		outline: none;
		border-color: #60a5fa;
		box-shadow: 0 0 0 2px rgba(96, 165, 250, 0.2);
	}

	.hint {
		font-size: 0.75rem;
		color: var(--sp-text-muted);
		font-style: italic;
		background: var(--sp-bg-muted, rgba(0, 0, 0, 0.05));
		padding: 2px 6px;
		border-radius: 4px;
		display: inline-block;
	}

	/* Navigation */
	.wizard-nav {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
	}

	button {
		padding: 0.75rem 2rem;
		border-radius: 0.75rem;
		font-weight: 600;
		cursor: pointer;
		transition: all 0.2s;
		border: none;
	}

	button.primary {
		background: #2563eb;
		color: white;
		width: 100%;
	}

	button.primary:hover:not(:disabled) {
		background: #1d4ed8;
		transform: translateY(-1px);
	}

	button.secondary {
		background: transparent;
		color: var(--sp-text-main);
		border: 1px solid var(--sp-border-main, rgba(255, 255, 255, 0.1));
	}

	button.secondary:hover:not(:disabled) {
		background: var(--sp-bg-hover, rgba(255, 255, 255, 0.05));
		color: var(--sp-color-accent);
	}

	button.cta {
		background: linear-gradient(135deg, #2563eb, #7c3aed);
		color: white;
		box-shadow: 0 4px 15px rgba(37, 99, 235, 0.3);
	}

	button:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	.status-toast-internal {
		position: fixed;
		bottom: 4rem;
		left: 50%;
		transform: translateX(-50%);
		z-index: 2000;
		width: 90%;
		max-width: 500px;
		padding: 1.25rem;
		background: rgba(16, 185, 129, 0.2);
		backdrop-filter: blur(12px);
		-webkit-backdrop-filter: blur(12px);
		border: 1px solid rgba(16, 185, 129, 0.3);
		color: var(--sp-text-muted);
		border-radius: 1rem;
		text-align: center;
		font-weight: 600;
		box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.4);
		animation: slideUp 0.4s cubic-bezier(0.16, 1, 0.3, 1);
	}

	.status-toast-internal.error {
		background: rgba(239, 68, 68, 0.2);
		border: 1px solid rgba(239, 68, 68, 0.3);
		color: #f87171;
	}

	/* Integration Preview */
	.input-wrapper.row {
		display: flex;
		gap: 1rem;
	}
	.merge-results {
		margin-top: 2rem;
		padding: 1.5rem;
		background: rgba(15, 23, 42, 0.4);
		border-radius: 1rem;
		border: 1px solid rgba(255, 255, 255, 0.05);
	}
	.merge-results h3 {
		font-size: 1rem;
		margin-top: 0;
		color: var(--sp-text-muted);
	}
	.results-list {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		margin: 1rem 0;
	}
	.res-item {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.5rem 0.75rem;
		background: rgba(255, 255, 255, 0.03);
		border-radius: 0.5rem;
		font-size: 0.875rem;
	}
	.res-item.conflict {
		border-left: 3px solid #ef4444;
	}
	.file-status {
		margin-left: auto;
		text-transform: uppercase;
		font-size: 0.7rem;
		font-weight: 700;
		color: var(--sp-text-muted);
	}
	.warning {
		font-size: 0.75rem;
		color: #f59e0b;
		margin: 0;
	}

	.other-routes-warning {
		background: rgba(245, 158, 11, 0.1);
		border: 1px solid rgba(245, 158, 11, 0.3);
		padding: 1.25rem;
		border-radius: 0.75rem;
		margin-bottom: 2rem;
	}
	.other-routes-warning h4 {
		margin: 0 0 0.5rem 0;
		color: #f59e0b;
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
	.route-list {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin: 1rem 0;
		padding: 0;
		list-style: none;
	}
	.route-list code {
		background: rgba(0, 0, 0, 0.2);
		padding: 0.2rem 0.5rem;
		border-radius: 0.25rem;
		font-size: 0.8rem;
		color: var(--sp-text-muted);
	}
	.warning-text {
		font-size: 0.85rem;
		color: var(--sp-text-muted);
	}
	.clean-install-toggle {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		margin-top: 1.25rem;
		padding: 0.75rem;
		background: rgba(239, 68, 68, 0.15);
		border: 1px solid rgba(239, 68, 68, 0.3);
		border-radius: 0.5rem;
		cursor: pointer;
		color: #f87171;
		font-weight: 600;
		transition: all 0.2s;
	}
	.clean-install-toggle:hover {
		background: rgba(239, 68, 68, 0.25);
	}
	.clean-install-toggle input {
		width: 1.25rem;
		height: 1.25rem;
	}

	/* Success Step */
	.next-steps {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 1.5rem;
		margin-top: 2rem;
	}
	.card {
		display: flex;
		gap: 1.25rem;
		padding: 1.5rem;
		background: var(--sp-bg-input, rgba(255, 255, 255, 0.03));
		border: 1px solid var(--sp-border-main, rgba(255, 255, 255, 0.1));
		border-radius: 1rem;
		text-decoration: none;
		color: var(--sp-text-main);
		transition: all 0.2s;
	}
	.card:hover {
		background: var(--sp-bg-active, rgba(255, 255, 255, 0.06));
		transform: translateY(-2px);
		border-color: var(--sp-color-accent, #60a5fa);
	}
	.card .icon {
		font-size: 2rem;
	}
	.card h3 {
		margin: 0 0 0.25rem 0;
		font-size: 1.125rem;
	}
	.card p {
		margin: 0;
		font-size: 0.875rem;
		color: var(--sp-text-muted);
	}

	/* Modal Styling */
	.modal-overlay {
		position: fixed;
		top: 0;
		left: 0;
		right: 0;
		bottom: 0;
		background: rgba(0, 0, 0, 0.4);
		backdrop-filter: blur(4px);
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: 1000;
	}
	.modal-content {
		background: var(--sp-bg-modal, #1e293b);
		border: 1px solid var(--sp-border-main, rgba(255, 255, 255, 0.1));
		border-radius: 1rem;
		width: 90%;
		max-width: 600px;
		max-height: 80vh;
		display: flex;
		flex-direction: column;
		box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5);
	}
	.modal-header {
		padding: 1.5rem;
		border-bottom: 1px solid rgba(255, 255, 255, 0.1);
		display: flex;
		justify-content: space-between;
		align-items: center;
	}
	.modal-header h3 {
		margin: 0;
		color: var(--sp-color-accent);
	}
	.close-btn {
		background: none;
		border: none;
		color: var(--sp-text-muted);
		font-size: 1.5rem;
		cursor: pointer;
	}
	.picker-wrapper {
		flex: 1;
		min-height: 400px;
		overflow: hidden;
	}

	.walkthrough-content {
		padding: 1.5rem;
		color: var(--sp-text-muted);
		overflow-y: auto;
		height: 100%;
		font-size: 0.9rem;
		line-height: 1.6;
	}
	.walkthrough-content h3 {
		color: var(--sp-color-accent);
		margin: 1.5rem 0 0.5rem 0;
		font-size: 1.1rem;
	}
	.walkthrough-content ul {
		margin: 0.5rem 0;
		padding-left: 1.2rem;
	}
	.walkthrough-content li {
		margin-bottom: 0.4rem;
	}
	.walkthrough-content a {
		color: var(--sp-color-accent);
		text-decoration: underline;
	}

	/* === Email Accordion === */
	.mail-delivery-label {
		margin-bottom: 0.5rem;
	}
	.mail-delivery-label h3 {
		margin: 0 0 0.2rem;
	}
	.delivery-accordion {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}
	.delivery-panel {
		border-radius: 8px;
		border: 1px solid var(--sp-border-main);
		border-left: 4px solid transparent;
		overflow: hidden;
		transition: border-color 0.15s;
	}
	.delivery-panel.open {
		border-color: var(--sp-border-main);
	}
	.smtp-panel {
		border-left-color: #4a90e2;
	}
	.brevo-panel {
		border-left-color: #0b7d5c;
	}
	.msgraph-panel {
		border-left-color: #7b5cf6;
	}
	/*	.smtp-panel.open {
		background: var(--sp-bg-active);
	}
	.brevo-panel.open {
		background: var(--sp-bg-active);
	}
	.msgraph-panel.open {
		background: var(--sp-bg-active);
	}
*/
	.delivery-toggle {
		width: 100%;
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.8rem 1rem;
		background: none;
		border: none;
		cursor: pointer;
		text-align: left;
		font-size: 1rem;
		color: var(--sp-text-main);
	}
	.dtoggle-icon {
		font-size: 0.65rem;
		opacity: 0.6;
		width: 0.75rem;
	}
	.dtoggle-title {
		font-weight: 700;
		min-width: 6rem;
		color: var(--sp-text-main);
	}
	.dtoggle-desc {
		color: var(--sp-text-muted);
		font-size: 0.85rem;
	}
	.delivery-fields {
		padding: 0 1rem 1rem;
	}

	/* === Form Fields Contrast Override === */
	.field-group .hint {
		color: var(--sp-text-muted);
		font-size: 0.85rem;
	}
	.input-wrapper input {
		color: var(--sp-text-main);
		background: var(--sp-bg-modal);
		border-color: var(--sp-border-main);
	}
	.input-wrapper input::placeholder {
		color: var(--sp-text-muted);
		opacity: 0.6;
	}

	@keyframes slideUp {
		from {
			opacity: 0;
			transform: translateY(10px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}
</style>

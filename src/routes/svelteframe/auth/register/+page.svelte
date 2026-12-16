<!-- FILE: src/routes/svelteframe/auth/register/+page.svelte -->
<script lang="ts">
	import {
		startRegistration,
		base64URLStringToBuffer,
		bufferToBase64URLString
	} from '@simplewebauthn/browser';
	import { page } from '$app/stores';
	import { browser } from '$app/environment';
	import { onMount, onDestroy } from 'svelte';
	import { debugLog } from '$routes/svelteframe/lib/debug';
	import { env } from '$env/dynamic/public';
	import {
		deriveKey,
		encryptData,
		generateMasterKey,
		wrapKeyWithPRF,
		wrapKeyWithPassword,
		exportKeyAsBase64,
		base64ToBuffer
	} from '$routes/svelteframe/lib/client/crypto';
	import RecoveryPasswordModal from '../../_components/RecoveryPasswordModal.svelte';

	const appName = env?.PUBLIC_APP_NAME || 'SvelteFrame';

	let username = $state('');
	let displayEmail = $state('');
	let displayName = $state('');
	let errorMsg = $state('');
	let successMsg = $state('');
	let isLoading = $state(false);
	let isVerifiedFlow = $state(false);
	let emailSent = $state(false);
	let formElement = $state<HTMLFormElement>();
	let widgetId = $state<string | null>(null);

	let showRecoveryModal = $state(false);
	let pendingMek = $state<CryptoKey | null>(null);
	let resolveRecovery = $state<((val: any) => void) | null>(null);
	let rejectRecovery = $state<((reason?: any) => void) | null>(null);
	function waitForRecoveryPassword(mek: CryptoKey): Promise<any> {
		pendingMek = mek;
		showRecoveryModal = true;
		return new Promise((resolve, reject) => {
			resolveRecovery = resolve;
			rejectRecovery = reject;
		});
	}

	function handleRecoverySuccess(event: CustomEvent) {
		if (resolveRecovery) {
			resolveRecovery(event.detail);
			resolveRecovery = null;
			rejectRecovery = null;
		}
		showRecoveryModal = false;
	}

	function handleRecoveryClose() {
		// If we were waiting for a password and the user closed the modal, cancel registration
		if (rejectRecovery) {
			rejectRecovery(
				new Error('Registration cancelled: You must complete the recovery setup to continue.')
			);
			resolveRecovery = null;
			rejectRecovery = null;
		}
		showRecoveryModal = false;
	}

	/**
	 * Matches the server-side obfuscation logic in auth.ts
	 */
	async function obfuscateEmail(email: string): Promise<string> {
		const normalized = email.toLowerCase().trim();
		const parts = normalized.split('@');
		if (parts.length !== 2) return normalized;

		const [userPart, domainPart] = parts;
		const prefix = userPart.charAt(0) + userPart.charAt(userPart.length - 1) + domainPart.charAt(0);

		// Hash using Web Crypto API
		const msgUint8 = new TextEncoder().encode(normalized);
		const hashBuffer = await crypto.subtle.digest('SHA-256', msgUint8);
		const hashArray = Array.from(new Uint8Array(hashBuffer));
		const hashHex = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');

		return `${prefix}-${hashHex.substring(0, 16)}`;
	}

	onMount(async () => {
		const params = $page.url.searchParams;

		// --- NEW: Check for email in URL fragment (PII safe flow) ---
		const hashParams = new URLSearchParams(window.location.hash.substring(1));
		const fragmentEmail = hashParams.get('username');
		const fragmentDisplayName = hashParams.get('displayName');

		if (params.get('verified') === 'true') {
			isVerifiedFlow = true;
			username = params.get('username') || '';

			if (fragmentEmail) {
				// Safety Check: Verify the fragment email matches the server-provided hash
				const computedHash = await obfuscateEmail(fragmentEmail);
				if (computedHash === username) {
					displayEmail = fragmentEmail;
					// Use fragment name if available, otherwise fallback to email prefix
					displayName = fragmentDisplayName || fragmentEmail.split('@')[0] || 'New User';
					debugLog(`[Register] PII Verification Successful: ${fragmentEmail}`);
				} else {
					console.warn(
						`[Register] PII Mismatch! Fragment: ${fragmentEmail}, Server Hash: ${username}. Falling back to hash.`
					);
					displayEmail = username;
					displayName = 'New User';
					errorMsg =
						'Tampering detected: The provided email does not match the verification record.';
				}
			} else {
				// Fallback if no fragment (e.g. manual navigation)
				displayEmail = username;
				displayName = 'New User';
			}

			successMsg = 'Email verified! Now, create your passkey to finish setting up your account.';
		}

		// --- NEW: Manually trigger Turnstile render for SPA navigation ---
		renderTurnstile();
	});

	let turnstileLoading = $state(false);
	// Bot protection is optional until configured (see lib/server/turnstile.ts).
	const turnstileEnabled = Boolean(env.PUBLIC_TURNSTILE_SITE_KEY);
	const formRenderedAt = Date.now();

	onDestroy(() => {
		if (widgetId && (window as any).turnstile) {
			try {
				(window as any).turnstile.remove(widgetId);
				debugLog('Turnstile widget removed');
			} catch (e) {
				console.error('Failed to remove Turnstile widget:', e);
			}
		}
	});

	function renderTurnstile(): Promise<boolean> {
		if (!turnstileEnabled) return Promise.resolve(true);
		if (typeof window === 'undefined' || isVerifiedFlow) return Promise.resolve(true);

		return new Promise((resolve) => {
			const tryRender = () => {
				const container = document.querySelector('.cf-turnstile');
				const turnstile = (window as any).turnstile;

				if (container && turnstile) {
					try {
						// Check if already rendered to avoid duplicates
						if (container.innerHTML.trim() === '') {
							widgetId = turnstile.render(container, {
								sitekey: env.PUBLIC_TURNSTILE_SITE_KEY,
								theme: 'dark'
							});
							debugLog('Turnstile manually rendered: ' + widgetId);
						}
						resolve(true);
					} catch (e) {
						console.warn('Turnstile render attempt failed:', e);
						resolve(false);
					}
					return;
				}

				// Turnstile not ready yet — listen for the shared layout's event
				const onReady = () => {
					window.removeEventListener('turnstile:ready', onReady);
					window.removeEventListener('turnstile:failed', onFailed);
					tryRender();
				};
				const onFailed = () => {
					window.removeEventListener('turnstile:ready', onReady);
					window.removeEventListener('turnstile:failed', onFailed);
					console.error('Turnstile failed to load.');
					resolve(false);
				};
				window.addEventListener('turnstile:ready', onReady);
				window.addEventListener('turnstile:failed', onFailed);
			};

			tryRender();
		});
	}

	async function handleRegister() {
		errorMsg = '';
		isLoading = true;

		// --- Initiating Flow ---
		if (!isVerifiedFlow) {
			if (!username) {
				errorMsg = 'Please enter a valid email address.';
				isLoading = false;
				return;
			}
			if (!formElement) {
				errorMsg = 'Form loading error. Please refresh.';
				isLoading = false;
				return;
			}

			// Check Turnstile Token (only when bot protection is configured)
			let turnstileInput = formElement.querySelector(
				'[name="cf-turnstile-response"]'
			) as HTMLInputElement;
			let turnstileToken = turnstileInput?.value;

			if (turnstileEnabled && !turnstileToken) {
				debugLog('Turnstile token missing, attempting re-render/wait...');
				turnstileLoading = true;
				errorMsg = 'Waiting for verification widget...';

				// Attempt to render if it hasn't successfully yet
				await renderTurnstile();

				// Wait up to 2.5 more seconds for a token to appear
				for (let i = 0; i < 25; i++) {
					await new Promise((r) => setTimeout(r, 100));
					turnstileInput = formElement.querySelector(
						'[name="cf-turnstile-response"]'
					) as HTMLInputElement;
					turnstileToken = turnstileInput?.value;
					if (turnstileToken) break;
				}

				turnstileLoading = false;

				if (!turnstileToken) {
					errorMsg =
						'Please complete the human verification check. If the widget is missing, try refreshing the page.';
					isLoading = false;
					return;
				}
				errorMsg = ''; // Clear the "Waiting..." message
			}

			try {
				debugLog('Step 0: Initiating registration for', username);
				const honeypot =
					(formElement.querySelector('[name="company_website"]') as HTMLInputElement)?.value ||
					'';
				const res = await fetch(`/svelteframe/auth/register/initiate`, {
					method: 'POST',
					body: JSON.stringify({
						username,
						turnstileToken,
						company_website: honeypot,
						formRenderedAt
					})
				});
				const data = await res.json();
				if (!res.ok) throw new Error(data.message || 'Failed to initiate registration.');

				emailSent = true;
				successMsg =
					data.delivery === 'console'
						? 'No email provider is configured on this server, so your verification link was printed to the server console. If this is your server, open the link from the console; otherwise ask the administrator for it.'
						: `Verification email sent to ${username}. Please check your inbox.`;
				if (browser) {
					sessionStorage.setItem('pendingEmail', username);
				}
			} catch (err: any) {
				errorMsg = err.message;
				console.error(err);
			} finally {
				isLoading = false;
			}
			return;
		}

		try {
			debugLog('Step 1: Fetching registration options from server...');
			const resOptions = await fetch(`/svelteframe/auth/register/generate-options`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ displayName })
			});
			const options = await resOptions.json();
			if (!resOptions.ok) {
				// --- FIX: Surface actual error from server (e.g. "Registration session has expired") ---
				throw new Error(options.message || options.error || 'Could not get registration options.');
			}
			debugLog('Step 2: Received options. Now showing browser passkey prompt...');

			// --- FIX: Firefox requires PRF values to be Uint8Array, but JSON transport makes them strings ---
			// SimpleWebAuthn doesn't auto-convert nested extension fields deeply enough in all versions.
			if (
				options.extensions?.prf?.eval?.first &&
				typeof options.extensions.prf.eval.first === 'string'
			) {
				options.extensions.prf.eval.first = base64URLStringToBuffer(
					options.extensions.prf.eval.first
				);
			}

			const attestation = await startRegistration({ optionsJSON: options });
			debugLog('Step 3: Passkey created. Now generating MEK and encrypting data...');

			// === NEW MEK-BASED ENCRYPTION SYSTEM ===

			// Step 1: Always generate a Master Encryption Key (MEK)
			const mek = await generateMasterKey();
			debugLog('Generated MEK');

			// Step 2: Encrypt user data with MEK
			const userDataToEncrypt = {
				displayName: displayName,
				acl: [] // Start with empty ACLs
			};
			const encryptedDataString = await encryptData(mek, userDataToEncrypt);

			// Parse the encrypted data to separate IV (first 12 bytes) from ciphertext
			// encryptData returns base64(IV + ciphertext), we need to split them
			// encryptedDataString is Standard Base64 (from crypto.ts), so use base64ToBuffer
			const combined = base64ToBuffer(encryptedDataString);
			const iv = combined.slice(0, 12);
			const ciphertext = combined.slice(12);
			const encryptedDataBlob = bufferToBase64URLString(ciphertext.buffer as ArrayBuffer);
			const encryptedDataIV = bufferToBase64URLString(iv.buffer as ArrayBuffer);

			debugLog('Encrypted user data with MEK');

			// Step 3: Wrap the MEK based on PRF support
			const prfResults = (attestation.clientExtensionResults as any).prf;
			let wrappedMEK: string;
			let wrapperType: 'PRF' | 'RECOVERY_PASSWORD' | 'PASSTHROUGH';
			let salt: string | undefined;
			let credentialId: string | undefined;

			if (prfResults?.results?.first) {
				// PRF Supported: Wrap MEK with PRF output
				debugLog('PRF supported! Wrapping MEK with PRF...');

				let firstSalt = prfResults.results.first;
				if (typeof firstSalt === 'string') {
					firstSalt = base64URLStringToBuffer(firstSalt);
				}

				wrappedMEK = await wrapKeyWithPRF(mek, firstSalt);
				wrapperType = 'PRF';
				credentialId = attestation.id; // Link wrapper to this credential

				debugLog('MEK wrapped with PRF');
			} else {
				// PRF Not Supported: Wrap MEK with recovery password
				debugLog('PRF not supported. Prompting for recovery password...');

				// Use modal to get password and wrapped key
				const result = await waitForRecoveryPassword(mek);

				// Store MEK in sessionStorage for immediate use after registration
				sessionStorage.setItem('MEK', await exportKeyAsBase64(mek));

				wrappedMEK = result.wrappedKey;
				salt = result.salt || undefined;
				wrapperType = result.type as 'RECOVERY_PASSWORD' | 'PASSTHROUGH';

				debugLog(`MEK wrapped with ${wrapperType}`);
			}

			debugLog('Step 3.5: MEK wrapped. Now sending to server for verification...');

			const verificationPayload = {
				username,
				data: attestation,
				displayName, // Send plaintext for initial setup (will be encrypted on server)
				// MEK-based encryption data
				encryptedDataBlob,
				encryptedDataIV,
				// Key wrapper data
				keyWrapper: {
					type: wrapperType,
					wrappedKeyBytes: wrappedMEK,
					salt,
					credentialId
				}
			};

			const verificationRes = await fetch(`/svelteframe/auth/register/verify-registration`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(verificationPayload)
			});

			// SvelteKit's fetch will automatically follow the redirect from the server.
			// If the fetch completes without throwing an error, it means the redirect
			// was successful and the browser is already navigating.
			debugLog('Step 4: Verification sent. verificationRes:', verificationRes);
			if (!verificationRes.ok) {
				const errorData = await verificationRes.json();
				throw new Error(errorData.error || 'Could not verify registration.');
			}
			document.location.href =
				'/svelteframe/auth/login?username=' +
				encodeURIComponent(username) +
				'&verified=true' +
				window.location.hash;
		} catch (err: any) {
			isLoading = false;
			if (err.name === 'InvalidStateError') {
				errorMsg = 'This authenticator has likely already been registered. Try logging in.';
			} else {
				errorMsg = `Could not create passkey: ${err.message}`;
			}
			// debug error already logged
			console.error(err);
		} finally {
			// This will only run if an error occurs, re-enabling the button.
			isLoading = false;
		}
	}
</script>

<svelte:head>
	<title>Register | {appName}</title>
</svelte:head>

<div class="auth-container">
	<h1>
		{#if isVerifiedFlow}
			Create Your Passkey
		{:else}
			Register for {appName}
		{/if}
	</h1>
	{#if successMsg}
		<p class="success">{successMsg}</p>
	{/if}

	{#if !emailSent}
		<form
			onsubmit={(e) => {
				e.preventDefault();
				handleRegister();
			}}
			bind:this={formElement}
		>
			<label>
				Username (Email)
				<input
					type="text"
					value={isVerifiedFlow ? displayEmail : username}
					oninput={(e) => {
						if (!isVerifiedFlow) username = e.currentTarget.value;
					}}
					placeholder="Enter your email"
					disabled={isLoading}
					readonly={isVerifiedFlow}
				/>
			</label>

			<!-- --- NEW: Field for Display Name --- -->
			{#if isVerifiedFlow}
				<label>
					Display Name
					<input
						type="text"
						bind:value={displayName}
						placeholder="Your display name"
						disabled={isLoading}
					/>
				</label>
			{/if}

			{#if !isVerifiedFlow}
				<input
					type="text"
					name="company_website"
					class="hp-field"
					tabindex="-1"
					autocomplete="off"
					aria-hidden="true"
				/>
			{/if}

			{#if !isVerifiedFlow && turnstileEnabled}
				<div class="turnstile-container">
					<div
						class="cf-turnstile"
						data-sitekey={env.PUBLIC_TURNSTILE_SITE_KEY}
						data-theme="dark"
					></div>
				</div>
			{/if}

			<button type="submit" disabled={isLoading}>
				{#if isLoading}
					{#if isVerifiedFlow}Creating...{:else}Sending...{/if}
				{:else if isVerifiedFlow}
					Create Passkey
				{:else}
					Register
				{/if}
			</button>
		</form>
	{/if}

	{#if errorMsg}
		<p class="error">{errorMsg}</p>
	{/if}

	{#if !isVerifiedFlow}
		<a href="/svelteframe/auth/login">Already have an account? Login</a>
	{/if}
</div>

<RecoveryPasswordModal
	bind:show={showRecoveryModal}
	mode="create"
	mek={pendingMek}
	{username}
	allowOptOut={true}
	on:success={handleRecoverySuccess}
	on:close={handleRecoveryClose}
/>

<style>
	.auth-container {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		height: 100%;
		gap: 1.25rem;
		padding: 2rem;
		box-sizing: border-box;
	}
	h1 {
		color: #e0e0e0;
	}
	p {
		color: #a0a0a0;
		text-align: center;
		max-width: 350px;
	}
	form {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		width: min(100%, 300px);
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		text-align: left;
		font-size: 0.9rem;
		color: #ccc;
	}
	input {
		background-color: #3c3c3c;
		color: #f0f0f0;
		border: 1px solid #555;
		padding: 10px;
		border-radius: 4px;
		font-size: 1rem;
	}
	input[readonly] {
		background-color: #2a2a2a;
		color: #888;
		cursor: not-allowed;
	}
	input::placeholder {
		color: #888;
	}
	button {
		background-color: #0e639c;
		color: white;
		border: none;
		padding: 10px 15px;
		border-radius: 4px;
		font-size: 1rem;
		cursor: pointer;
		transition: background-color 0.2s;
	}
	button:hover {
		background-color: #157ac0;
	}
	.error,
	.success {
		padding: 10px;
		border-radius: 4px;
		width: min(100%, 300px);
		text-align: center;
	}
	.error {
		color: #ff6b6b;
		background-color: rgba(255, 107, 107, 0.1);
		border: 1px solid #ff6b6b;
	}
	.success {
		color: #a5d6a7;
		background-color: rgba(165, 214, 167, 0.1);
		border: 1px solid #a5d6a7;
	}
	a {
		color: #3794ff;
		text-decoration: none;
	}
	a:hover {
		text-decoration: underline;
	}
	.hp-field {
		position: absolute;
		left: -9999px;
		width: 1px;
		height: 1px;
		opacity: 0;
	}

	.turnstile-container {
		display: flex;
		justify-content: center;
		margin-bottom: 0.5rem;
	}
</style>

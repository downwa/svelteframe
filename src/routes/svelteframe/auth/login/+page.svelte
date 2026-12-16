<!-- FILE: src/routes/svelteframe/auth/login/+page.svelte -->
<script lang="ts">
	import {
		startAuthentication,
		base64URLStringToBuffer,
		bufferToBase64URLString
	} from '@simplewebauthn/browser';
	import {
		deriveKey,
		decryptData,
		unwrapKeyWithPRF,
		unwrapKeyWithPassword,
		importKeyFromBase64,
		exportKeyAsBase64
	} from '$routes/svelteframe/lib/client/crypto';
	import { page } from '$app/stores';
	import { onMount } from 'svelte';
	import { debugLog } from '$routes/svelteframe/lib/debug';
	import { env } from '$env/dynamic/public';
	const appName = env?.PUBLIC_APP_NAME || 'SvelteFrame';
	import UnlockVaultModal from '../../_components/UnlockVaultModal.svelte';

	export let data; // From +page.server.ts
	$: pageTitle = `${appName} Login (${data.siteName})`;

	let username = '';
	let errorMsg = '';
	let successMsg = '';
	let isLoading = false;
	let rememberMe = false;
	let showUnlockModal = false;
	// serverUsername always holds the obfuscated server-side hash (from ?username= url param).
	// It is the stable key used for MEK storage, regardless of whether we display the real email.
	let serverUsername = '';

	let rememberedUsernames: string[] = [];
	let selectedUser = '';
	let showDropdown = false;

	$: {
		if (selectedUser === 'NEW_USER') {
			username = '';
			showDropdown = false;
		} else if (selectedUser) {
			username = selectedUser;
		}
	}

	async function finalizeLogin(
		mek: CryptoKey | null,
		silent: boolean = false
	): Promise<{ success: boolean; error?: string }> {
		let decryptionSuccess = true;
		let decryptionError = '';

		// Step 4: If MEK available, fetch and decrypt user data
		if (mek) {
			try {
				const dataRes = await fetch('/svelteframe/api/user/encrypted-data');
				if (dataRes.ok) {
					const { encryptedData, iv } = await dataRes.json();

					if (encryptedData && iv) {
						// Reconstruct the encrypted blob (IV + ciphertext)
						const ivBuf = base64URLStringToBuffer(iv);
						const cipherBuf = base64URLStringToBuffer(encryptedData);

						const ivArr = new Uint8Array(ivBuf);
						const cipherArr = new Uint8Array(cipherBuf);

						const combined = new Uint8Array(ivArr.length + cipherArr.length);
						combined.set(ivArr, 0);
						combined.set(cipherArr, ivArr.length);

						// Decrypt directly with the buffer to avoid re-encoding issues
						const decrypted = await decryptData(mek, combined);
					}
				}
			} catch (e: any) {
				console.error('[Login] Failed to decrypt user data:', e);
				decryptionError = e.message;
				decryptionSuccess = false;

				// If we are in silent vetting mode, just return failure without side effects
				if (silent) return { success: false, error: decryptionError };

				errorMsg = `Decryption failed: ${e.message}. Your stored security key might be invalid.`;
				// If we have a MEK but decryption failed, it's likely a stale key.
				if (mek) return { success: false, error: decryptionError };
			}

			// Ensure MEK is stored even if data decryption fails or no data exists yet
			try {
				const mekStr = await exportKeyAsBase64(mek);
				// Always scope by the server-side obfuscated hash so the portal can find it.
				const storageKey = serverUsername || username;
				localStorage.setItem(`MEK_${storageKey}`, mekStr);
				sessionStorage.setItem(`MEK_${storageKey}`, mekStr);
				sessionStorage.setItem('MEK', mekStr); // Generic fallback
			} catch (e) {
				console.error('[Login] Failed to export MEK:', e);
			}
		} else {
			console.log('[Login] No MEK available, user data will not be decrypted');
			decryptionSuccess = false;
		}

		// If we are just vetting, don't redirect yet
		if (silent) return { success: decryptionSuccess, error: decryptionError };

		// Step 5: Handle remember me and reload
		if (rememberMe) {
			setCookie('svelteframe_username', username, 30);
			saveUsername(username);
		} else {
			// Set as session cookie (no days specified)
			setCookie('svelteframe_username', username, 0);
			removeUsername(username);
		}

		console.log('[Login] Authentication successful. Redirecting to portal...');
		const redirectUrl =
			$page.url.searchParams.get('redirect') ||
			$page.url.searchParams.get('redirectTo') ||
			'/svelteframe/portal';
		window.location.href = redirectUrl;
		return { success: decryptionSuccess };
	}

	function handleUnlockSuccess(event: CustomEvent) {
		const { mek } = event.detail;
		showUnlockModal = false;
		finalizeLogin(mek);
	}

	async function handleDiscardEncryption() {
		try {
			// 1. Clear all secure wrappers (PRF and RECOVERY_PASSWORD)
			console.log('[Login] Transitioning to Standard Security (clearing all secure wrappers)...');
			await fetch('/svelteframe/api/user/key-wrappers', {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ clearAllSecure: true })
			});

			// 2. Generate a NEW random MEK since the old one is lost
			console.log('[Login] Generating new MEK for Standard Security...');
			const newMek = await window.crypto.subtle.generateKey(
				{ name: 'AES-GCM', length: 256 },
				true,
				['encrypt', 'decrypt']
			);
			const newMekB64 = await exportKeyAsBase64(newMek);

			// 3. Save as PASSTHROUGH wrapper
			await fetch('/svelteframe/api/user/key-wrappers', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					type: 'PASSTHROUGH',
					wrappedKeyBytes: newMekB64
				})
			});

			// 4. Clear old encrypted data on the server (which can't be decrypted anyway)
			const formData = new FormData();
			formData.append('username', username);
			formData.append('clearEncryptedData', 'true');
			formData.append('displayName', username);

			const response = await fetch('/svelteframe/portal?/updateProfile', {
				method: 'POST',
				body: formData
			});

			if (response.ok) {
				const result = await response.json();
				// SvelteKit action results are objects: { type: 'success' | 'failure' | 'error', ... }
				if (result.type === 'success') {
					console.log('[Login] Encrypted data successfully cleared from server.');
				} else {
					console.warn('[Login] Server responded to data clear with non-success:', result);
				}
			} else {
				console.error('[Login] Network error or server crash while clearing encrypted data');
			}

			// 5. Clear local storage state and finalize with NEW MEK
			const storageKey = serverUsername || username;
			localStorage.removeItem(`MEK_${storageKey}`);
			localStorage.setItem(`MEK_${storageKey}`, newMekB64);
			sessionStorage.setItem(`MEK_${storageKey}`, newMekB64);
			sessionStorage.setItem('MEK', newMekB64);

			showUnlockModal = false;
			await finalizeLogin(newMek);
		} catch (e: any) {
			console.error('[Login] Discard encryption error:', e);
			alert(`Failed to remove encryption: ${e.message}`);
		}
	}

	function setCookie(name: string, value: string, days: number) {
		let expires = '';
		if (days) {
			const date = new Date();
			date.setTime(date.getTime() + days * 24 * 60 * 60 * 1000);
			expires = '; expires=' + date.toUTCString();
		}
		document.cookie = name + '=' + (value || '') + expires + '; path=/';
	}

	function getCookie(name: string): string | null {
		const nameEQ = name + '=';
		const ca = document.cookie.split(';');
		for (let i = 0; i < ca.length; i++) {
			let c = ca[i];
			while (c.charAt(0) == ' ') c = c.substring(1, c.length);
			if (c.indexOf(nameEQ) == 0) return c.substring(nameEQ.length, c.length);
		}
		return null;
	}

	function loadRememberedUsernames() {
		const stored = localStorage.getItem('svelteframe_remembered_usernames');
		if (stored) {
			try {
				rememberedUsernames = JSON.parse(stored);
			} catch (e) {
				console.error('[Login] Failed to parse remembered usernames:', e);
			}
		}
	}

	function saveUsername(user: string) {
		loadRememberedUsernames();
		const index = rememberedUsernames.indexOf(user);
		if (index !== -1) {
			rememberedUsernames.splice(index, 1);
		}
		rememberedUsernames.unshift(user);
		localStorage.setItem('svelteframe_remembered_usernames', JSON.stringify(rememberedUsernames));
	}

	function removeUsername(user: string) {
		loadRememberedUsernames();
		const index = rememberedUsernames.indexOf(user);
		if (index !== -1) {
			rememberedUsernames.splice(index, 1);
			localStorage.setItem('svelteframe_remembered_usernames', JSON.stringify(rememberedUsernames));
		}
	}

	function removeCurrentLogin() {
		if (!username) return;

		const toRemove = username;

		// 1. Remove from remembered list
		removeUsername(toRemove);
		rememberedUsernames = [...rememberedUsernames]; // trigger reactivity

		// 2. Clear associated keys/data from storage
		const storageKey = serverUsername || toRemove;
		localStorage.removeItem(`MEK_${storageKey}`);
		sessionStorage.removeItem(`MEK_${storageKey}`);
		// Also clear display-email-keyed entries that may exist from older code
		if (storageKey !== toRemove) {
			localStorage.removeItem(`MEK_${toRemove}`);
			sessionStorage.removeItem(`MEK_${toRemove}`);
		}
		// Clear cookies
		setCookie('svelteframe_username', '', -1);

		// 3. Re-select top item or reset
		if (rememberedUsernames.length > 0) {
			username = rememberedUsernames[0];
			selectedUser = username;
		} else {
			username = '';
			selectedUser = 'NEW_USER';
			showDropdown = false;
		}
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
		loadRememberedUsernames();
		const rememberedUser = getCookie('svelteframe_username');

		if (rememberedUser && !rememberedUsernames.includes(rememberedUser)) {
			rememberedUsernames.unshift(rememberedUser);
			localStorage.setItem('svelteframe_remembered_usernames', JSON.stringify(rememberedUsernames));
		}

		if (rememberedUsernames.length > 0) {
			username = rememberedUsernames[0];
			selectedUser = username;
			rememberMe = true;
			showDropdown = true;
		}

		const params = $page.url.searchParams;
		const urlUsername = params.get('username');

		// Always capture the server's obfuscated hash for storage keying
		if (urlUsername) serverUsername = urlUsername;

		// --- NEW: Check for email in URL fragment (PII safe flow) ---
		const hashParams = new URLSearchParams(window.location.hash.substring(1));
		const fragmentEmail = hashParams.get('username');

		if (fragmentEmail && urlUsername) {
			// Safety Check: Verify the fragment email matches the server-provided hash
			const computedHash = await obfuscateEmail(fragmentEmail);
			if (computedHash === urlUsername) {
				username = fragmentEmail; // Display the real email
				selectedUser = username;
				showDropdown = false; // Hide dropdown for verification flow to show cleartext email
				debugLog(`[Login] PII Verification Successful: ${fragmentEmail}`);
			} else {
				console.warn(
					`[Login] PII Mismatch! Fragment: ${fragmentEmail}, Server Hash: ${urlUsername}. Falling back to hash.`
				);
				username = urlUsername;
				selectedUser = username;
				showDropdown = true;
				errorMsg = 'Tampering detected: The provided email does not match the login record.';
			}
		} else if (urlUsername) {
			saveUsername(urlUsername);
			rememberedUsernames = [...rememberedUsernames]; // trigger reactivity
			username = urlUsername;
			selectedUser = username;
			showDropdown = true;
		}

		if (params.get('verified') === 'true') {
			successMsg = 'You have successfully created a Passkey and can login with it.';
			rememberMe = true;
		}
	});

	async function handleLogin() {
		errorMsg = '';
		isLoading = true;
		if (!username) {
			errorMsg = 'Username is required.';
			isLoading = false;
			return;
		}

		try {
			const resOptions = await fetch(`/svelteframe/auth/login/generate-options`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ username })
			});
			const options = await resOptions.json();

			if (!resOptions.ok) {
				throw new Error(options.error || 'Failed to get login options.');
			}

			// Convert PRF extension salt to Uint8Array (required for some browsers)
			if (
				options.extensions?.prf?.eval?.first &&
				typeof options.extensions.prf.eval.first === 'string'
			) {
				options.extensions.prf.eval.first = base64URLStringToBuffer(
					options.extensions.prf.eval.first
				);
			}

			const credId = options.allowCredentials?.[0]?.id || 'none';

			// Perform WebAuthn assertion
			let assertion;
			try {
				// Attempt 1: Full options
				assertion = await startAuthentication({ optionsJSON: options });
			} catch (err: any) {
				// 	if (err.name === 'NotReadableError') {
				// 		//alert(`DEBUG: Attempt 1 failed (NotReadableError). Retrying WITHOUT PRF...`);

				// 		// Attempt 2: No PRF
				// 		const optionsNoPrf = JSON.parse(JSON.stringify(options));
				// 		if (optionsNoPrf.extensions) delete optionsNoPrf.extensions.prf;

				// 		try {
				// 			assertion = await startAuthentication({ optionsJSON: optionsNoPrf });
				// 			//alert(`DEBUG: Attempt 2 (No PRF) SUCCESS!`);
				// 		} catch (err2: any) {
				// 			if (err2.name === 'NotReadableError') {
				// 				//alert(
				// 				//	`DEBUG: Attempt 2 failed. Final attempt: EMPTY allowCredentials (Discoverable)...`
				// 				//);

				// 				// Attempt 3: No PRF + Empty allowCredentials
				// 				const optionsDiscoverable = JSON.parse(JSON.stringify(optionsNoPrf));
				// 				optionsDiscoverable.allowCredentials = [];

				// 				try {
				// 					assertion = await startAuthentication({ optionsJSON: optionsDiscoverable });
				// 					//alert(`DEBUG: Attempt 3 (Discoverable) SUCCESS!`);
				// 				} catch (err3: any) {
				// 					//alert(`DEBUG: Attempt 3 also failed.\nName: ${err3.name}\nMsg: ${err3.message}`);
				// 					throw err3;
				// 				}
				// 			} else {
				// 				//alert(`DEBUG: Attempt 2 failed with ${err2.name}: ${err2.message}`);
				// 				throw err2;
				// 			}
				// 		}
				// 	} else {
				errorMsg = `Login session error: ${err.name} - ${err.message}`;
				throw err;
				// 	}
			}

			// === NEW MEK-BASED DECRYPTION SYSTEM ===

			// Step 1: Verify authentication with server
			const verificationRes = await fetch(`/svelteframe/auth/login/verify-authentication`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ username, data: assertion })
			});
			const verificationBody = await verificationRes.json();

			if (!verificationRes.ok) {
				throw new Error(verificationBody.message || 'Login verification failed.');
			}

			// Step 2: Fetch key wrappers
			const wrappersRes = await fetch('/svelteframe/api/user/key-wrappers');
			if (!wrappersRes.ok) {
				console.warn(
					`[Login] Could not fetch key wrappers. Status: ${wrappersRes.status} ${wrappersRes.statusText}`
				);
				try {
					const errBody = await wrappersRes.text();
					console.warn(`[Login] Error body: ${errBody}`);
				} catch (e) {
					/* ignore */
				}
				// Stop here if failed
				return;
			}
			const { wrappers } = await wrappersRes.json();

			// Step 3: Attempt to unwrap MEK
			let mek: CryptoKey | null = null;

			// Try 1: Unwrap with PRF (if available)
			const prfResults = (assertion.clientExtensionResults as any).prf;
			if (prfResults?.results?.first && wrappers) {
				console.log('[Login] PRF available, attempting to unwrap MEK...');

				// Find the PRF wrapper for this credential
				const prfWrapper = wrappers.find(
					(w: any) => w.type === 'PRF' && w.credentialId === assertion.id
				);

				if (prfWrapper) {
					try {
						let firstSalt = prfResults.results.first;
						if (typeof firstSalt === 'string') {
							firstSalt = base64URLStringToBuffer(firstSalt);
						}

						mek = await unwrapKeyWithPRF(prfWrapper.wrappedKeyBytes, firstSalt);
						console.log('[Login] MEK unwrapped with PRF');
					} catch (e) {
						console.error('[Login] Failed to unwrap MEK with PRF:', e);
					}
				} else {
					console.warn('[Login] No PRF wrapper found for this credential');
				}
			}

			// Try 2: Check localStorage (stale keys may exist here)
			if (!mek) {
				// Try both scoped keys: server hash and display email (for older stored entries)
				const storageKey = serverUsername || username;
				const storedMEKStr =
					localStorage.getItem(`MEK_${storageKey}`) ||
					(storageKey !== username ? localStorage.getItem(`MEK_${username}`) : null);
				if (storedMEKStr) {
					try {
						const tempMek = await importKeyFromBase64(storedMEKStr);
						console.log('[Login] Vetting MEK from localStorage...');
						const { success } = await finalizeLogin(tempMek, true); // Silent vetting
						if (success) {
							mek = tempMek;
							console.log('[Login] MEK from localStorage verified!');
						} else {
							console.warn('[Login] Stale/invalid MEK found in localStorage. Clearing it.');
							localStorage.removeItem(`MEK_${storageKey}`);
							localStorage.removeItem(`MEK_${username}`);
						}
					} catch (e) {
						console.error('[Login] Failed to import/vet MEK from localStorage:', e);
						localStorage.removeItem(`MEK_${storageKey}`);
						localStorage.removeItem(`MEK_${username}`);
					}
				}
			}

			// Try 3: Check for PASSTHROUGH wrapper (no password needed)
			if (!mek && wrappers) {
				const passthroughWrapper = wrappers.find((w: any) => w.type === 'PASSTHROUGH');
				if (passthroughWrapper) {
					try {
						const tempMek = await importKeyFromBase64(passthroughWrapper.wrappedKeyBytes);
						console.log('[Login] Vetting MEK from PASSTHROUGH wrapper...');
						const { success } = await finalizeLogin(tempMek, true); // Silent vetting
						if (success) {
							mek = tempMek;
							console.log('[Login] MEK from PASSTHROUGH wrapper verified!');
						} else {
							console.warn('[Login] MEK from PASSTHROUGH wrapper failed validation.');
						}
					} catch (e) {
						console.error('[Login] Failed to import/vet MEK from PASSTHROUGH:', e);
					}
				}
			}

			// Try 4: Prompt for recovery password
			if (!mek && wrappers) {
				const passwordWrapper = wrappers.find((w: any) => w.type === 'RECOVERY_PASSWORD');
				if (passwordWrapper) {
					showUnlockModal = true;
					isLoading = false;
					return; // Wait for modal interaction
				}
			}

			// Finalize: Redirect to portal regardless of decryption success (mirroring refresh behavior)
			await finalizeLogin(mek);
		} catch (err: any) {
			errorMsg = err.message;
			console.error(err);
			isLoading = false;
		}
	}
</script>

<div class="auth-container">
	<h1>{pageTitle}</h1>
	<form on:submit|preventDefault={handleLogin}>
		<div class="username-group">
			{#if showDropdown && rememberedUsernames.length > 1}
				<select bind:value={selectedUser} disabled={isLoading} class="user-select">
					{#each rememberedUsernames as user}
						<option value={user}>{user}</option>
					{/each}
					<option value="NEW_USER">(Enter User)</option>
				</select>
			{:else}
				<input
					type="text"
					bind:value={username}
					placeholder="Enter username (email)"
					disabled={isLoading}
				/>
			{/if}
		</div>
		<div class="options-row">
			<label class="remember-me">
				<input type="checkbox" bind:checked={rememberMe} />
				Remember me
			</label>
			<div class="options-actions">
				{#if showDropdown && selectedUser !== 'NEW_USER'}
					<button type="button" class="link-button danger" on:click={removeCurrentLogin}>
						Remove login
					</button>
				{/if}
				{#if !showDropdown && rememberedUsernames.length > 1}
					<button type="button" class="link-button" on:click={() => (showDropdown = true)}>
						Other User
					</button>
				{/if}
			</div>
		</div>
		<button type="submit" disabled={isLoading}>
			{#if isLoading}Logging in...{:else}Login with Passkey{/if}
		</button>
	</form>
	{#if successMsg}
		<p class="success">{successMsg}</p>
	{/if}
	{#if errorMsg}
		<p class="error">{errorMsg}</p>
	{/if}
	<a href="/svelteframe/auth/register">Create an account</a>
</div>

<UnlockVaultModal
	show={showUnlockModal}
	{username}
	on:close={() => {
		showUnlockModal = false;
		// If they close without unlocking, proceed with locked state
		finalizeLogin(null);
	}}
	on:unlocked={handleUnlockSuccess}
	on:discard-encryption={handleDiscardEncryption}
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
	}
	form {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		width: min(100%, 300px);
	}
	input[type='text'] {
		background-color: #3c3c3c;
		color: #f0f0f0;
		border: 1px solid #555;
		padding: 10px;
		border-radius: 4px;
		font-size: 1rem;
		width: 100%;
		box-sizing: border-box;
	}
	.username-group {
		width: 100%;
	}
	.user-select {
		background-color: #3c3c3c;
		color: #f0f0f0;
		border: 1px solid #555;
		padding: 10px;
		border-radius: 4px;
		font-size: 1rem;
		cursor: pointer;
		width: 100%;
		box-sizing: border-box;
	}
	input::placeholder {
		color: #888;
	}
	.remember-me {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.9rem;
		color: #ccc;
		cursor: pointer;
	}
	.remember-me input {
		margin: 0;
	}
	.options-row {
		display: flex;
		justify-content: space-between;
		align-items: center;
		width: 100%;
	}
	.link-button {
		background: none;
		border: none;
		color: #3794ff;
		padding: 0;
		font-size: 0.9rem;
		cursor: pointer;
		text-decoration: underline;
	}
	.link-button:hover {
		color: #5aa9ff;
	}
	.link-button.danger {
		color: #ff6b6b;
	}
	.link-button.danger:hover {
		color: #ff8787;
	}
	.options-actions {
		display: flex;
		gap: 1rem;
		align-items: center;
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
</style>

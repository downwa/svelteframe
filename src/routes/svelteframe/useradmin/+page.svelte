<!-- FILE: src/routes/svelteframe/useradmin/+page.svelte -->
<script lang="ts">
	import { enhance, deserialize } from '$app/forms';
	import { invalidate, invalidateAll } from '$app/navigation';
	import { browser } from '$app/environment';
	import { onMount } from 'svelte';
	import { fade } from 'svelte/transition';
	import type { ActionData, PageData } from './$types';
	import UserEditModal from '../_components/UserEditModal.svelte';
	import CredentialManagementModal from '../_components/CredentialManagementModal.svelte';
	import FloatingToolWindow from '../_components/FloatingToolWindow.svelte';
	import Onboarding from '../_components/Onboarding.svelte';
	import type { User } from '../lib/server/auth';
	import type { HeroSlide } from '../_pubcomponents/Hero.types';
	import HeroStatic from '../_pubcomponents/HeroStatic.svelte';
	import headerImg1 from '../lib/assets/images/portal-header.webp';
	import headerImg2 from '../lib/assets/images/portal-header-p-2000.webp';
	import headerImg3 from '../lib/assets/images/portal-header-p-1600.webp';
	import headerImg4 from '../lib/assets/images/portal-header-p-1080.webp';
	import headerImg5 from '../lib/assets/images/portal-header-p-800.webp';
	import headerImg6 from '../lib/assets/images/portal-header-p-500.webp';
	import { env } from '$env/dynamic/public';
	const appName = env?.PUBLIC_APP_NAME || 'SvelteFrame';

	import { getAdminId, getAdminPrivateKey } from '$lib/crypto/adminKey';
	import { base64ToBuffer } from '../lib/client/crypto';

	let { data, form = $bindable() }: { data: PageData; form: ActionData } = $props();
	let pageTitle = $derived(`${appName} Login`);

	let showEditModal = $state(false);
	let showCredentialModal = $state(false);
	let isSendingEmail = $state(false);
	let isSaving = $state(false);
	let editingUser: User | null = $state(null);
	let manageUser: User | null = $state(null);
	let showFingerprintModal = $state(false);
	let modalFingerprint = $state('');
	let modalAdminId = $state('');

	let toastMessage = $state<{ text: string; type: 'success' | 'error' } | null>(null);
	let toastTimer: any;

	function showToast(text: string, type: 'success' | 'error' = 'success') {
		if (toastTimer) clearTimeout(toastTimer);
		toastMessage = { text, type };
		toastTimer = setTimeout(() => {
			toastMessage = null;
		}, 5000);
	}

	let searchQuery = $state('');

	function getAclKey(user: User) {
		const acl = [...(user.acl || [])].sort((a, b) => a.path.localeCompare(b.path));
		return JSON.stringify(acl);
	}

	function sortAndGroupUsers(users: User[]) {
		const groups: Record<string, User[]> = {};
		for (const u of users) {
			const key = getAclKey(u);
			if (!groups[key]) groups[key] = [];
			groups[key].push(u);
		}

		// Sort keys by the length of the ACL (number of entries) descending
		const sortedKeys = Object.keys(groups).sort((a, b) => {
			const aclA = JSON.parse(a).length;
			const aclB = JSON.parse(b).length;
			return aclB - aclA;
		});

		const result: User[] = [];
		for (const key of sortedKeys) {
			// within group, sort by display name
			const group = groups[key].sort((a, b) =>
				(a.displayName || '').localeCompare(b.displayName || '')
			);
			result.push(...group);
		}
		return result;
	}

	let filteredUsers = $derived(
		(data.users || []).filter((u: User) => {
			const email = (decryptedEmails[u.username] || u.username).toLowerCase();
			const displayName = (u.displayName || '').toLowerCase();
			const query = searchQuery.toLowerCase();
			return email.includes(query) || displayName.includes(query);
		})
	);
	let sortedFilteredUsers = $derived(sortAndGroupUsers(filteredUsers));
	let activeUsers = $derived(
		(sortedFilteredUsers || []).filter((u: User) => u.status !== 'Disabled')
	);
	let disabledUsers = $derived(
		(sortedFilteredUsers || []).filter((u: User) => u.status === 'Disabled')
	);

	function openEditModal(user: User | null) {
		editingUser = user;
		showEditModal = true;
	}

	function openCredentialModal(user: User | null) {
		manageUser = user;
		showCredentialModal = true;
	}

	async function handleSave(event: CustomEvent) {
		const { user, originalUsername } = event.detail;

		if (isMissingAdminKey) {
			alert(
				'Administrator decryption key is not registered on this device. You must Register Admin Key before you can modify user email addresses.'
			);
			return;
		}

		isSaving = true;
		form = null;

		const formData = new FormData();
		formData.append('user', JSON.stringify(user));
		if (originalUsername) {
			formData.append('originalUsername', originalUsername);
		}

		try {
			const response = await fetch('?/saveUser', {
				method: 'POST',
				body: formData,
				headers: {
					'x-sveltekit-action': 'true'
				}
			});

			const result = deserialize(await response.text());

			if (result.type === 'success') {
				showToast((result.data as any)?.message || 'User data saved successfully.', 'success');
				showEditModal = false;
				setTimeout(async () => {
					await invalidateAll();
				}, 500);
			} else if (result.type === 'failure') {
				const errorMsg = result.data?.error || 'Validation failed.';
				alert(`Failed to save: ${errorMsg}`);
				form = { success: false, error: errorMsg } as any;
			} else if (result.type === 'error') {
				const errorMsg = result.error?.message || 'Server error occurred.';
				alert(`Server error: ${errorMsg}`);
				form = { success: false, error: errorMsg } as any;
			} else if (result.type === 'redirect') {
				// Handle unexpected redirect if any
				window.location.href = result.location;
			}
		} catch (e: any) {
			console.error('[UserAdmin] Error saving user:', e);
			form = { success: false, error: 'Network error or server unavailable.' } as any;
		} finally {
			isSaving = false;
		}
	}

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
			bgImageAlt: 'An overview of Lake Nunavaugaluk, with mountains in the background',
			headingPhrase: 'User Administration',
			subText: 'Manage user accounts, permissions, and roles within the system.',
			buttonText: '',
			buttonLink: '',
			progressText: ''
		}
	];

	const heroTitlePrefix = '';
	async function handleResend(event: CustomEvent) {
		const { username, email } = event.detail;

		if (isMissingAdminKey) {
			alert(
				'Administrator decryption key is not registered on this device. You must Register Admin Key before you can resend invitations.'
			);
			return;
		}

		isSendingEmail = true;
		form = null; // Clear old message

		const formData = new FormData();
		formData.append('username', username);
		if (email) formData.append('email', email);

		try {
			const response = await fetch('?/resendVerification', {
				method: 'POST',
				body: formData,
				headers: {
					'x-sveltekit-action': 'true'
				}
			});

			const result = deserialize(await response.text());

			if (result.type === 'success') {
				showToast((result.data as any)?.message || 'Verification email resent successfully.', 'success');
				showEditModal = false;
				await invalidateAll();
			} else if (result.type === 'failure') {
				const errorMsg = result.data?.error || 'Failed to resend verification email.';
				alert(`Error: ${errorMsg}`);
				form = { success: false, error: errorMsg } as any;
			} else if (result.type === 'error') {
				const errorMsg = result.error?.message || 'Server error occurred.';
				alert(`Server error: ${errorMsg}`);
				form = { success: false, error: errorMsg } as any;
			}
		} catch (e: any) {
			console.error('[UserAdmin] Error resending verification:', e);
			alert('Network error or server unavailable.');
			form = { success: false, error: 'Network error.' } as any;
		} finally {
			isSendingEmail = false;
		}
	}

	let tourActive = $state(false);
	let tourDismissedManual = $state(false);
	const tourSteps: {
		target: string;
		title: string;
		content: string;
		position?: 'top' | 'bottom' | 'left' | 'right';
		onEnter?: () => void;
	}[] = [
		{
			target: '#admin-header',
			title: 'Admin Dashboard',
			content: 'Manage all user accounts, permissions, and security from this dashboard.',
			position: 'bottom'
		},
		{
			target: '.header-actions button:first-child',
			title: 'Create New User',
			content: 'Invite new team members and set their initial access levels.',
			position: 'bottom'
		},
		{
			target: '.user-tables section:first-of-type h2',
			title: 'User Management',
			content:
				'View account status, verified emails, and perform administrative actions like disabling or deleting users.',
			position: 'bottom'
		},
		{
			target: '.user-tables section:first-of-type th:nth-child(4)',
			title: 'Security Indicators',
			content:
				'🔒 indicates high-security hardware-backed passkeys. 🗝️ indicates standard passkeys with recovery passwords. Finish this tour to open the editor!',
			position: 'left'
		}
	];

	$effect(() => {
		if (
			browser &&
			!data.user?.preferences?.hasSeenWalkthrough &&
			!tourActive &&
			!tourDismissedManual &&
			!sessionStorage.getItem('onboarding_admin_complete')
		) {
			setTimeout(() => (tourActive = true), 1000);
		}
	});

	async function handleTourDone() {
		tourActive = false;
		tourDismissedManual = true;
		sessionStorage.setItem('onboarding_admin_complete', 'true');
		// Navigate to editor for the final phase of the tour
		window.location.href = '/svelteframe';
	}

	async function handleTourSkip() {
		tourActive = false;
		tourDismissedManual = true;
		sessionStorage.setItem('onboarding_admin_complete', 'true');
		const formData = new FormData();
		formData.append('hasSeenWalkthrough', 'true');
		await fetch('/svelteframe/portal?/updatePreferences', { method: 'POST', body: formData });
	}

	// --- NEW: Admin PII Recovery (RSA Decryption & Background Indexing) ---
	let decryptedEmails = $state<Record<string, string>>({});
	let adminId = $state<string | null>(null);
	let myDeviceKeyHash = $state<string>('');

	// --- Debug Panel (#debug=true URL fragment) ---
	let debugMode = $state(false);
	let debugMessages = $state<{ level: 'log' | 'warn' | 'error'; text: string; time: string }[]>([]);
	let debugPanelMinimized = $state(false);

	function addDebugMessage(level: 'log' | 'warn' | 'error', args: any[]) {
		const text = args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ');
		const time = new Date().toLocaleTimeString();
		// Defer mutation — Svelte 5 forbids $state writes inside $derived/template contexts.
		queueMicrotask(() => {
			debugMessages = [{ level, text, time }, ...debugMessages].slice(0, 100);
		});
	}

	onMount(async () => {
		// Activate debug panel when #debug=true is in the URL
		if (browser && window.location.hash.includes('debug=true')) {
			debugMode = true;
			const origLog = console.log.bind(console);
			const origWarn = console.warn.bind(console);
			const origError = console.error.bind(console);
			console.log = (...args: any[]) => {
				origLog(...args);
				addDebugMessage('log', args);
			};
			console.warn = (...args: any[]) => {
				origWarn(...args);
				addDebugMessage('warn', args);
			};
			console.error = (...args: any[]) => {
				origError(...args);
				addDebugMessage('error', args);
			};
		}

		adminId = await getAdminId(data.user?.username);
		console.log(`[UserAdmin] Initialized Admin ID: ${adminId}`);
		// Now that adminId is set, check if we need to show the Register Admin Key button
		await checkAdminKey();
	});

	/**
	 * Decrypts an email from the user index using the admin's private key.
	 */
	async function decryptEmail(obfuscatedUsername: string, entries: any[]) {
		if (!browser || !adminId || !entries) return;

		try {
			const privKey = await getAdminPrivateKey(adminId);
			if (!privKey) return;

			// Use the PUBLIC key for fingerprint — consistent with registerMyKey() and checkAdminKey().
			// Using the private key can produce a different SPKI hash on some browsers (e.g. Edge).
			const { getAdminPublicKey: getPubKey } = await import('$lib/crypto/adminKey');
			const pubKeyForFingerprint = await getPubKey(adminId);

			const { computeFingerprint } = await import('$lib/crypto/verifyAdminKeys');
			const myFingerprint = pubKeyForFingerprint
				? await computeFingerprint(pubKeyForFingerprint)
				: null;

			// Prioritize entry matching this device's keyHash
			const sortedEntries = [...entries].sort((a, b) => {
				if (myDeviceKeyHash) {
					if (a.fingerprint === myDeviceKeyHash) return -1;
					if (b.fingerprint === myDeviceKeyHash) return 1;
				}
				if (myFingerprint) {
					if (a.fingerprint === myFingerprint) return -1;
					if (b.fingerprint === myFingerprint) return 1;
				}
				return 0;
			});

			for (const entry of sortedEntries) {
				// Only try entries for this admin
				if (entry.adminId !== adminId) continue;

				try {
					const encryptedBuffer = base64ToBuffer(entry.encryptedEmail);
					const decryptedBuffer = await window.crypto.subtle.decrypt(
						{ name: 'RSA-OAEP' },
						privKey,
						encryptedBuffer as any
					);

					const email = new TextDecoder().decode(decryptedBuffer);
					decryptedEmails[obfuscatedUsername] = email;
					repairUserIndex(obfuscatedUsername, email);
					return; // Success
				} catch (e) {
					// Fall through
				}
			}

			// If we get here, none of the entries worked for this admin
			const myEntriesCount = entries.filter((e) => e.adminId === adminId).length;
			const hasMatchingEntry = entries.some(
				(e) => e.adminId === adminId && e.fingerprint === myDeviceKeyHash
			);
			if (myEntriesCount > 0) {
				if (!hasMatchingEntry && myDeviceKeyHash) {
					console.warn(
						`[UserAdmin] Decryption failed. No index entry found encrypted for this device's key (${myDeviceKeyHash.substring(0, 8)}...) for user ${obfuscatedUsername}. Needs index repair from a working admin device.`
					);
				} else {
					console.warn(
						`[UserAdmin] Decryption failed for all ${myEntriesCount} entries for ${obfuscatedUsername} using admin ${adminId}.`
					);
				}
			}
		} catch (e) {
			console.error(`[UserAdmin] Decryption process error for ${obfuscatedUsername}:`, e);
		}
	}

	/**
	 * Background indexing and repair: If we can decrypt a user's email, ensure
	 * all currently registered admins have an encrypted entry in the index.
	 */
	const repairedUsers = new Set<string>();
	async function repairUserIndex(obfuscatedUsername: string, email: string) {
		if (!browser || !email || !data.adminKeys || data.adminKeys.length === 0) return;
		if (repairedUsers.has(obfuscatedUsername)) return;
		repairedUsers.add(obfuscatedUsername);

		console.log(`[UserAdmin] repairUserIndex called for ${obfuscatedUsername}`);
		const existingEntries = data.userIndex[obfuscatedUsername] || [];

		// Check if any registered key (device) is missing from the index for this user
		const missingKeys = data.adminKeys.filter(
			(k: any) => !existingEntries.some((e: any) => e.fingerprint === k.keyHash)
		);

		if (missingKeys.length > 0) {
			console.log(
				`[UserAdmin] Repairing index for ${obfuscatedUsername}. Missing key hashes: ${missingKeys.map((k: any) => k.keyHash).join(', ')}`
			);

			const formData = new FormData();
			formData.append('email', email);
			formData.append('obfuscatedUsername', obfuscatedUsername);

			// We use saveUserIndexEntry server action (to be added/linked) or reuse a generic one
			await fetch('?/updateIndexEntry', { method: 'POST', body: formData });
			// Don't invalidateAll here to avoid loop, just mark as repaired
		}
	}

	// Non-reactive tracking set: plain Set so writes don't re-trigger the $effect.
	const decryptionAttempted = new Set<string>();

	$effect(() => {
		if (browser && data.userIndex && adminId) {
			let newCount = 0;
			for (const username in data.userIndex) {
				if (!decryptionAttempted.has(username)) {
					decryptionAttempted.add(username);
					newCount++;
					decryptEmail(username, data.userIndex[username]);
				}
			}
			if (newCount > 0) {
				console.log(`[UserAdmin] Queued decryption for ${newCount} new user(s).`);
			}
		}
	});

	let isMissingAdminKey = $state(false);
	async function checkAdminKey() {
		if (!browser || !adminId) return;
		try {
			const { getVerifiedAdminKeys, computeFingerprint } =
				await import('$lib/crypto/verifyAdminKeys');
			const result = await getVerifiedAdminKeys();

			// Use the PUBLIC key for fingerprint — same path as registerMyKey().
			// Using the private key can produce a different SPKI hash on some browsers (e.g. Edge).
			const { getAdminPublicKey: getPubKey } = await import('$lib/crypto/adminKey');
			const pubKey = await getPubKey(adminId);

			if (!pubKey) {
				isMissingAdminKey = true;
				return;
			}

			const myFingerprint = await computeFingerprint(pubKey);
			const serverKeys = result.adminKeys.get(adminId) || [];

			// Check if THIS device's key is already registered on the server
			let foundOnServer = false;
			for (const key of serverKeys) {
				const serverFingerprint = await computeFingerprint(key);
				if (serverFingerprint === myFingerprint) {
					foundOnServer = true;
					break;
				}
			}

			if (!foundOnServer) {
				console.log(`[UserAdmin] Current device key (${myFingerprint}) not found on server.`);
				isMissingAdminKey = true;
			} else {
				console.log(`[UserAdmin] Current device key (${myFingerprint}) is registered.`);
				isMissingAdminKey = false;

				// Resolve our device's server keyHash by matching SPKI fingerprints of data.adminKeys
				if (data.adminKeys) {
					for (const k of data.adminKeys) {
						if (k.adminId !== adminId) continue;
						try {
							let key: CryptoKey;
							if (typeof k.publicKey === 'object') {
								key = await window.crypto.subtle.importKey(
									'jwk',
									k.publicKey,
									{ name: 'RSA-OAEP', hash: 'SHA-256' },
									true,
									['encrypt']
								);
							} else {
								const rawKey = base64ToBuffer(k.publicKey).buffer as ArrayBuffer;
								key = await window.crypto.subtle.importKey(
									'spki',
									rawKey,
									{ name: 'RSA-OAEP', hash: 'SHA-256' },
									true,
									['encrypt']
								);
							}
							const fp = await computeFingerprint(key);
							if (fp === myFingerprint) {
								myDeviceKeyHash = k.keyHash;
								console.log(
									`[UserAdmin] Found matching server keyHash for this device: ${myDeviceKeyHash}`
								);
								break;
							}
						} catch (e) {
							// Ignored
						}
					}
				}
			}
		} catch (e) {
			console.error('[UserAdmin] Error checking admin key:', e);
		}
	}

	async function registerMyKey() {
		if (!browser || !adminId) return;
		const { getAdminPublicKey, generateAdminKeyPair, storeAdminKeys } =
			await import('$lib/crypto/adminKey');
		let pubKey = await getAdminPublicKey(adminId);

		// If no keypair exists in this browser's IndexedDB, generate a fresh one
		if (!pubKey) {
			console.log(
				`[UserAdmin] No existing key found for ${adminId} on ${window.location.origin}. Generating new RSA-4096 keypair...`
			);
			try {
				const keyPair = await generateAdminKeyPair();
				await storeAdminKeys(adminId, keyPair.privateKey, keyPair.publicJwk);
				pubKey = keyPair.publicKey;
				console.log(`[UserAdmin] New admin keypair generated and stored in IndexedDB.`);
			} catch (e) {
				console.error('[UserAdmin] Failed to generate admin keypair:', e);
				alert('Failed to generate admin key pair. See console for details.');
				return;
			}
		}

		// Export to JWK for the registry
		const { getAdminPublicJwk } = await import('$lib/crypto/adminKey');
		const publicJwk = await getAdminPublicJwk(adminId);
		if (!publicJwk) {
			alert('Failed to retrieve public JWK from local database.');
			return;
		}

		console.log(`[UserAdmin] Registering public JWK for ${adminId}`);

		const formData = new FormData();
		formData.append('publicKey', JSON.stringify(publicJwk));

		const res = await fetch('?/registerAdminKey', {
			method: 'POST',
			body: formData
		});

		const result = await res.json();
		console.log('[UserAdmin] Register key result:', result);

		if (result.type === 'success') {
			isMissingAdminKey = false;

			// --- NEW: After registering a new key, re-wrap permit DEKs for all admin keys ---
			let rewrapMessage = '';
			try {
				const { rewrapAllPermits } = await import('$lib/crypto/dataLayer');
				const count = await rewrapAllPermits(data.user || null);
				if (count > 0) {
					rewrapMessage = ` Also re-wrapped ${count} permit(s) with the new key.`;
				}
			} catch (e) {
				console.warn('[UserAdmin] Re-wrap after key registration failed:', e);
			}

			await invalidateAll();
			form = {
				success: true,
				message:
					'This device is now registered on the server!' + rewrapMessage +
					' To restore visibility of email addresses, you must now visit this page from an existing authorized device (one where you can already see emails) to authorize this new key.'
			};

			// Compute fingerprint for DNS/GitHub registration using the same utility as VerifyAdminKeys
			const { computeFingerprint } = await import('$lib/crypto/verifyAdminKeys');
			const fingerprint = await computeFingerprint(pubKey);

			modalAdminId = adminId;
			modalFingerprint = fingerprint;
			showFingerprintModal = true;
		} else {
			const errorMsg = result.data?.error || result.type || 'Unknown error';
			alert(`Failed to register key: ${errorMsg}`);
		}
	}

	async function syncIndex() {
		const fd = new FormData();
		fd.append('sync', 'true');
		const res = await fetch('?/syncUserIndex', {
			method: 'POST',
			body: fd
		});
		if (res.ok) {
			alert('Index sync requested. This will ensure all admins can decrypt current entries.');
		}
	}

	$effect(() => {
		if (browser && data.users) {
			for (const user of data.users) {
				const cached = sessionStorage.getItem(`decryptedUserData_${user.username}`);
				if (cached) {
					try {
						const profile = JSON.parse(cached);
						if (profile.email && profile.email.includes('@')) {
							repairUserIndex(user.username, profile.email);
						}
					} catch (e) {}
				}
			}
		}
	});
</script>

<div class="hero-wrapper thin-hero">
	<HeroStatic slides={heroSlidesData} staticHeadingText={heroTitlePrefix} />
	<a href="/svelteframe/portal" data-sveltekit-reload class="portal-home-btn">← Back to Portal</a>
</div>

<div class="user-admin-container">
	<!-- --- FIX: Add the header with the title and "+ New User" button --- -->
	<header id="admin-header">
		<div class="header-actions">
			<button onclick={() => openEditModal(null)}>+ New User</button>
			{#if isMissingAdminKey}
				<button class="registration-btn" onclick={registerMyKey}>Register Admin Key</button>
			{/if}
			<button class="secondary-btn" onclick={syncIndex}>Sync Index</button>
			<form
				method="GET"
				action="/svelteframe/auth/logout"
				data-sveltekit-reload
				onsubmit={() => {
					// Clear sensitive decrypted data and encryption keys from storage
					Object.keys(sessionStorage).forEach((key) => {
						if (key.startsWith('decryptedUserData') || key.startsWith('MEK_') || key === 'MEK') {
							sessionStorage.removeItem(key);
						}
					});
					Object.keys(localStorage).forEach((key) => {
						if (key.startsWith('decryptedUserData') || key.startsWith('MEK_') || key === 'MEK') {
							localStorage.removeItem(key);
						}
					});
				}}
			>
				<button type="submit" class="logout-button">Logout</button>
			</form>
		</div>
	</header>

	<div class="user-tables">
		<section>
			<div class="table-header">
				<h2>Active Users</h2>
				<div class="search-input-wrapper">
					<span class="search-icon">🔍</span>
					<input
						type="text"
						bind:value={searchQuery}
						placeholder="Search for users..."
						class="search-input"
					/>
					{#if searchQuery}
						<button
							class="clear-search"
							onclick={() => (searchQuery = '')}
							aria-label="Clear search">&times;</button
						>
					{/if}
				</div>
			</div>
			<table class="responsive-table">
				<thead>
					<tr>
						<th>Display Name</th>
						<th>Email (Username)</th>
						<th>Source</th>
						<th>Status</th>
						<th>Privacy</th>
						<th>Actions</th>
					</tr>
				</thead>
				<tbody>
					{#each activeUsers as user (user.username)}
						<tr>
							<td data-label="Display Name">
								<button class="link-button" onclick={() => openEditModal(user)}>
									{user.displayName}
									{#if user.encryptedData}
										<span class="table-shield" title="Has Encrypted Data">🛡️</span>
									{/if}
								</button>
							</td>
							<td data-label="Email">
								{decryptedEmails[user.username] || user.username}
								{#if decryptedEmails[user.username]}
									<div class="obfuscated-hint">ID: {user.username}</div>
								{/if}
							</td>
							<td data-label="Source">
								<span class="source-badge {user.source === 'self' ? 'self' : 'invited'}">
									{user.source === 'self' ? 'Self' : 'Invited'}
								</span>
							</td>
							<td data-label="Status">
								<span class="status-badge {(user.status || '').toLowerCase()}">
									{user.status}
								</span>
							</td>
							<td
								data-label="Privacy"
								class="prf-status pointer"
								onclick={() => openCredentialModal(user)}
							>
								{#if user.credentials && user.credentials.length > 0}
									{#each user.credentials as credential}
										{#if (credential as any).usesPRF}
											<span title="This passkey is used for hardware-backed encryption (PRF)"
												>🔒</span
											>
										{:else if credential.supportsPRF}
											<span
												title="This passkey supports PRF (hardware-backed encryption) but it is not currently used."
												>✨</span
											>
										{:else if (user as any).hasRecoveryPassword}
											<span title="This credential uses a recovery password for encryption">🔐</span
											>
										{:else}
											<span
												title="This credential supports using a recovery password for encryption"
												>🗝️</span
											>
										{/if}
									{/each}
								{:else}
									&nbsp;
								{/if}
							</td>
							<td data-label="Actions" class="actions">
								{#if user.status === 'Unverified'}
									<form
										method="POST"
										action="?/resendVerification"
										use:enhance={() => {
											isSendingEmail = true;
											form = null;
											return async ({ result }) => {
												isSendingEmail = false;
												if (result.type === 'success') {
													showToast((result.data as any)?.message || 'Verification email sent.', 'success');
													await invalidateAll();
												} else if (result.type === 'failure') {
													const errorMsg =
														result.data?.error || 'Failed to send verification email.';
													alert(`Error: ${errorMsg}`);
													form = { success: false, error: errorMsg } as any;
												} else if (result.type === 'error') {
													const errorMsg = result.error?.message || 'Server error.';
													alert(`Server error: ${errorMsg}`);
												}
											};
										}}
									>
										<input type="hidden" name="username" value={user.username} />
										<input
											type="hidden"
											name="email"
											value={decryptedEmails[user.username] || ''}
										/>
										<button
											type="submit"
											class="action-btn"
											onclick={(e) => {
												if (isMissingAdminKey) {
													e.preventDefault();
													alert(
														'Administrator decryption key is not registered on this device. You must Register Admin Key before you can resend invitations.'
													);
													return;
												}
												const email = decryptedEmails[user.username] || '';
												const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
												if (email && !emailRegex.test(email)) {
													e.preventDefault();
													alert(`Error: Invalid email format: ${email}`);
												}
											}}>Resend</button
										>
									</form>
								{/if}
								<form method="POST" action="?/disableUser" use:enhance>
									<input type="hidden" name="username" value={user.username} />
									<button type="submit" class="action-btn secondary"> Disable </button>
								</form>
								<form
									method="POST"
									action="?/deleteUser"
									use:enhance={({ cancel }) => {
										if (
											!confirm(
												`Are you sure you want to permanently delete user ${user.username}? This action cannot be undone.`
											)
										)
											cancel();
									}}
								>
									<input type="hidden" name="username" value={user.username} />
									<button type="submit" class="action-btn danger">Delete</button>
								</form>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</section>

		<section>
			<h2>Disabled Users</h2>
			<table class="responsive-table">
				<thead>
					<tr>
						<th>Display Name</th>
						<th>Email (Username)</th>
						<th>Source</th>
						<th>Privacy</th>
						<th>Actions</th>
					</tr>
				</thead>
				<tbody>
					{#each disabledUsers as user (user.username)}
						<tr>
							<td data-label="Display Name">{user.displayName}</td>
							<td data-label="Email">
								{decryptedEmails[user.username] || user.username}
								{#if decryptedEmails[user.username]}
									<div class="obfuscated-hint">ID: {user.username}</div>
								{/if}
							</td>
							<td data-label="Source">
								<span class="source-badge {user.source === 'self' ? 'self' : 'invited'}">
									{user.source === 'self' ? 'Self' : 'Invited'}
								</span>
							</td>
							<td
								data-label="Privacy"
								class="prf-status pointer"
								onclick={() => openCredentialModal(user)}
							>
								{#if user.credentials && user.credentials.length > 0}
									{#each user.credentials as credential}
										{#if credential.supportsPRF}
											<span title="This passkey supports PRF (hardware-backed encryption)">🔒</span>
										{:else}
											<span title="This credential uses a recovery password for encryption">🗝️</span
											>
										{/if}
									{/each}
								{:else}
									&nbsp;
								{/if}
							</td>
							<td data-label="Actions" class="actions">
								<form method="POST" action="?/enableUser" use:enhance>
									<input type="hidden" name="username" value={user.username} />
									<button type="submit" class="action-btn">Enable</button>
								</form>
								<form
									method="POST"
									action="?/deleteUser"
									use:enhance={({ cancel }) => {
										if (
											!confirm(
												`Are you sure you want to permanently delete user ${user.username}? This action cannot be undone.`
											)
										)
											cancel();
									}}
								>
									<input type="hidden" name="username" value={user.username} />
									<button type="submit" class="action-btn danger">Delete</button>
								</form>
							</td>
						</tr>
					{:else}
						<tr>
							<td colspan="5" class="empty-cell">No disabled users found.</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</section>
	</div>
</div>

{#if toastMessage}
	<div transition:fade={{ duration: 200 }} class="toast-banner {toastMessage.type}">
		{toastMessage.text}
	</div>
{/if}

{#if debugMode}
	<div class="debug-panel" class:minimized={debugPanelMinimized}>
		<div class="debug-header">
			<span class="debug-title">🐛 Debug Log ({debugMessages.length})</span>
			<div class="debug-controls">
				<button
					class="debug-btn"
					onclick={() => {
						const text = debugMessages
							.map((m) => `[${m.time}] ${m.level.toUpperCase()}: ${m.text}`)
							.join('\n');
						navigator.clipboard.writeText(text).catch(() => {});
					}}>Copy</button
				>
				<button class="debug-btn" onclick={() => (debugMessages = [])}>Clear</button>
				<button class="debug-btn" onclick={() => (debugPanelMinimized = !debugPanelMinimized)}>
					{debugPanelMinimized ? '▲' : '▼'}
				</button>
			</div>
		</div>
		{#if !debugPanelMinimized}
			<div class="debug-messages">
				{#each debugMessages as msg}
					<div class="debug-msg {msg.level}">
						<span class="debug-time">{msg.time}</span>
						<span class="debug-text">{msg.text}</span>
					</div>
				{:else}
					<div class="debug-msg log"><em>No messages yet…</em></div>
				{/each}
			</div>
		{/if}
	</div>
{/if}

<UserEditModal
	bind:show={showEditModal}
	user={editingUser}
	{decryptedEmails}
	{isSaving}
	error={form?.error}
	on:close={() => (showEditModal = false)}
	on:save={handleSave}
	on:resend={handleResend}
/>

<CredentialManagementModal
	bind:show={showCredentialModal}
	user={manageUser}
	on:close={async (e) => {
		showCredentialModal = false;
		if (e.detail?.changed) {
			await invalidateAll();
		}
	}}
/>

<FloatingToolWindow
	title="Admin Key Registration Details"
	visible={showFingerprintModal}
	fitContent={true}
	on:close={() => (showFingerprintModal = false)}
>
	<div class="fingerprint-modal-content">
		<header class="modal-info">
			<h3>Key Registered Successfully!</h3>
			<p>
				To complete the trust chain, you must now add this fingerprint to your authoritative
				sources.
			</p>
		</header>

		<div class="info-group">
			<label for="modal-admin-id">Admin ID</label>
			<div class="copy-field">
				<input id="modal-admin-id" readonly value={modalAdminId} />
				<button onclick={() => navigator.clipboard.writeText(modalAdminId)}>Copy</button>
			</div>
		</div>

		<div class="info-group">
			<label for="modal-fp">Public Key Fingerprint (SHA-256)</label>
			<div class="copy-field">
				<input id="modal-fp" readonly value={modalFingerprint} />
				<button onclick={() => navigator.clipboard.writeText(modalFingerprint)}>Copy</button>
			</div>
		</div>

		<div class="info-group">
			<label for="modal-dns">DNS TXT Record Target</label>
			<div class="copy-field">
				<textarea id="modal-dns" readonly value="admin:{modalAdminId}:{modalFingerprint}"
				></textarea>
				<button
					onclick={() => navigator.clipboard.writeText(`admin:${modalAdminId}:${modalFingerprint}`)}
					>Copy</button
				>
			</div>
			<small>Host: <code>_adminkeys.{env.PUBLIC_APP_DOMAIN || 'example.com'}</code></small>
		</div>

		<footer class="modal-actions">
			<button class="primary-btn" onclick={() => (showFingerprintModal = false)}>Dismiss</button>
		</footer>
	</div>
</FloatingToolWindow>

<Onboarding
	bind:active={tourActive}
	steps={tourSteps}
	on:complete={handleTourDone}
	on:skip={handleTourSkip}
/>

<style>
	.fingerprint-modal-content {
		padding: 1.5rem;
		display: flex;
		flex-direction: column;
		gap: 1.25rem;
		color: #e5e7eb;
		background: #111827;
		height: 100%;
		overflow-y: auto;
	}
	.modal-info h3 {
		margin: 0;
		color: #10b981;
		font-size: 1.25rem;
	}
	.modal-info p {
		margin: 0.5rem 0 0;
		font-size: 0.9rem;
		color: #9ca3af;
	}
	.info-group {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.info-group label {
		font-size: 0.8rem;
		font-weight: 600;
		color: #9ca3af;
		text-transform: uppercase;
		letter-spacing: 0.05em;
	}
	.copy-field {
		display: flex;
		gap: 0.5rem;
	}
	.copy-field input,
	.copy-field textarea {
		flex: 1;
		background: #1f2937;
		border: 1px solid #374151;
		color: #f3f4f6;
		padding: 0.5rem 0.75rem;
		border-radius: 0.375rem;
		font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
		font-size: 0.875rem;
	}
	.copy-field textarea {
		height: 60px;
		resize: none;
	}
	.copy-field button {
		background: #374151;
		color: #f3f4f6;
		border: none;
		padding: 0.5rem 1rem;
		border-radius: 0.375rem;
		cursor: pointer;
		font-size: 0.875rem;
		transition: background 0.2s;
	}
	.copy-field button:hover {
		background: #4b5563;
	}
	.info-group small {
		font-size: 0.75rem;
		color: #6b7280;
	}
	.info-group code {
		background: #1f2937;
		padding: 0.1rem 0.3rem;
		border-radius: 0.2rem;
	}
	.modal-actions {
		margin-top: auto;
		padding-top: 1rem;
		display: flex;
		justify-content: flex-end;
	}

	.prf-status {
		text-align: center;
		font-size: 1.1rem;
	}
	.user-admin-container {
		padding: 2rem;
		max-width: 1000px;
		margin: 0 auto;
		background-color: #ffffff;
	}
	header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 2rem;
		border-bottom: 1px solid #dee2e6;
		padding-bottom: 1rem;
	}
	.header-actions {
		display: flex;
		align-items: center;
		gap: 1rem;
	}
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
	h2 {
		margin: 0;
		color: #343a40;
	}
	h2 {
		margin-top: 2rem;
		margin-bottom: 1rem;
	}
	button {
		background-color: #007bff;
		color: white;
		border: none;
		padding: 8px 16px;
		border-radius: 4px;
		cursor: pointer;
	}
	.link-button {
		background: none;
		border: none;
		padding: 0;
		color: #007bff;
		text-decoration: underline;
		cursor: pointer;
		text-align: left;
	}
	.responsive-table {
		width: 100%;
		border-collapse: collapse;
		margin-bottom: 2rem;
	}

	@media (max-width: 768px) {
		.responsive-table thead {
			display: none;
		}

		.responsive-table tr {
			display: block;
			margin-bottom: 1.5rem;
			border: 1px solid #e2e8f0;
			border-radius: 0.75rem;
			background: white;
			padding: 0.5rem;
			box-shadow: 0 1px 3px rgba(0, 0, 0, 0.1);
		}

		.responsive-table td {
			display: block;
			text-align: right;
			padding: 0.5rem 1rem;
			border-bottom: 1px solid #f1f5f9;
			position: relative;
			min-height: 2.5rem;
		}

		.responsive-table td:last-child {
			border-bottom: none;
		}

		.responsive-table td::before {
			content: attr(data-label);
			position: absolute;
			left: 1rem;
			width: 45%;
			text-align: left;
			font-weight: 700;
			font-size: 0.75rem;
			color: #64748b;
			text-transform: uppercase;
			letter-spacing: 0.05em;
		}

		.responsive-table td.actions {
			display: flex;
			flex-wrap: wrap;
			justify-content: flex-end;
			gap: 0.5rem;
			padding-top: 1rem;
		}

		.responsive-table td.actions::before {
			position: static;
			width: 100%;
			margin-bottom: 0.5rem;
		}

		.empty-cell {
			text-align: center !important;
			padding: 2rem !important;
			color: #64748b;
			font-style: italic;
		}
		.empty-cell::before {
			display: none;
		}
	}

	th,
	td {
		padding: 0.75rem;
		text-align: left;
		border-bottom: 1px solid #dee2e6;
		color: #495057;
	}
	th {
		color: #6c757d;
	}
	.actions {
		display: flex;
		gap: 0.5rem;
	}
	.actions form {
		margin: 0;
	}
	.action-btn {
		padding: 4px 8px;
		font-size: 0.8rem;
		background-color: #007bff;
		color: white;
		border: none;
		border-radius: 4px;
		cursor: pointer;
	}
	.action-btn.secondary {
		background-color: #6c757d;
	}
	.action-btn.danger {
		background-color: #dc3545;
	}
	.status-badge {
		padding: 2px 8px;
		border-radius: 12px;
		font-size: 0.8rem;
		font-weight: bold;
		color: white;
	}
	.status-badge.verified {
		background-color: #28a745;
	}
	.status-badge.unverified {
		background-color: #ffc107;
		color: #212529;
	}
	.form-message {
		padding: 1rem;
		margin-bottom: 1rem;
		border-radius: 4px;
		border: 1px solid;
	}
	.form-message.success {
		border-color: #28a745;
		background-color: #d4edda;
		color: #155724;
	}
	.form-message.error {
		border-color: #dc3545;
		background-color: #f8d7da;
		color: #721c24;
	}
	.form-message.info {
		border-color: #007bff;
		background-color: #cce5ff;
		color: #004085;
	}
	.logout-button {
		background-color: #6c757d;
	}
	.logout-button:hover {
		background-color: #5a6268;
	}
	.table-shield {
		margin-left: 0.5rem;
		cursor: help;
		font-size: 1rem;
	}
	.obfuscated-hint {
		font-size: 0.65rem;
		color: #999;
		margin-top: 2px;
	}
	.pointer {
		cursor: pointer;
	}
	td.prf-status:hover {
		background-color: #f8f9fa;
	}

	.registration-btn {
		background-color: #f59e0b;
		animation: pulse-gold 2s infinite;
	}
	@keyframes pulse-gold {
		0% {
			background-color: #f59e0b;
			box-shadow: 0 0 0 0 rgba(245, 158, 11, 0.4);
		}
		70% {
			background-color: #fbbf24;
			box-shadow: 0 0 0 10px rgba(245, 158, 11, 0);
		}
		100% {
			background-color: #f59e0b;
			box-shadow: 0 0 0 0 rgba(245, 158, 11, 0);
		}
	}
	.secondary-btn {
		background-color: #6366f1;
	}

	.table-header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		flex-wrap: wrap;
		gap: 1.5rem;
		margin-bottom: 1.5rem;
	}
	.table-header h2 {
		margin-bottom: 0;
	}

	.search-input-wrapper {
		position: relative;
		display: flex;
		align-items: center;
		width: 100%;
		max-width: 320px;
	}

	@media (max-width: 600px) {
		.table-header {
			flex-direction: column;
			align-items: stretch;
			gap: 0.75rem;
		}
		.search-input-wrapper {
			max-width: 100%;
		}
	}

	.search-icon {
		position: absolute;
		left: 0.75rem;
		color: #9ca3af;
		font-size: 0.9rem;
		z-index: 2;
	}

	.search-input {
		width: 100%;
		padding: 0.5rem 2.5rem 0.5rem 2.25rem !important;
		border: 1px solid #d1d5db !important;
		border-radius: 6px !important;
		font-size: 0.9rem !important;
		transition: all 0.2s !important;
		background-color: white !important;
		color: #111827 !important;
		outline: none !important;
		height: 36px !important;
	}

	.search-input:focus {
		border-color: #3b82f6 !important;
		box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.1) !important;
	}

	.clear-search {
		position: absolute;
		right: 0.75rem;
		top: 50%;
		transform: translateY(-50%);
		background: none;
		border: none;
		color: #9ca3af;
		font-size: 1.25rem;
		cursor: pointer;
		line-height: 1;
		padding: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: 2;
	}

	.toast-banner {
		position: fixed;
		bottom: 2rem;
		left: 50%;
		transform: translateX(-50%);
		padding: 1rem 2rem;
		border-radius: 8px;
		color: white;
		font-weight: bold;
		z-index: 9999;
		box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);
		text-align: center;
	}

	.toast-banner.success {
		background-color: #28a745;
	}

	.toast-banner.error {
		background-color: #dc3545;
	}

	.clear-search:hover {
		color: #4b5563;
	}

	.source-badge {
		padding: 4px 8px;
		border-radius: 12px;
		font-size: 0.75rem;
		font-weight: bold;
	}
	.source-badge.self {
		background-color: rgba(16, 185, 129, 0.1);
		color: #10b981;
		border: 1px solid rgba(16, 185, 129, 0.2);
	}
	.source-badge.invited {
		background-color: rgba(59, 130, 246, 0.1);
		color: #3b82f6;
		border: 1px solid rgba(59, 130, 246, 0.2);
	}

	/* --- Debug Panel --- */
	.debug-panel {
		position: fixed;
		bottom: 0;
		left: 0;
		right: 0;
		z-index: 99999;
		background: #0f172a;
		border-top: 2px solid #f59e0b;
		font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
		font-size: 0.75rem;
		max-height: 45vh;
		display: flex;
		flex-direction: column;
	}
	.debug-panel.minimized {
		max-height: none;
	}
	.debug-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 6px 12px;
		background: #1e293b;
		border-bottom: 1px solid #334155;
		flex-shrink: 0;
	}
	.debug-title {
		color: #f59e0b;
		font-weight: bold;
		font-size: 0.8rem;
	}
	.debug-controls {
		display: flex;
		gap: 6px;
	}
	.debug-btn {
		background: #334155;
		color: #94a3b8;
		border: none;
		padding: 2px 8px;
		border-radius: 3px;
		cursor: pointer;
		font-size: 0.7rem;
	}
	.debug-btn:hover {
		background: #475569;
		color: #f1f5f9;
	}
	.debug-messages {
		overflow-y: auto;
		flex: 1;
		padding: 4px 0;
	}
	.debug-msg {
		display: flex;
		gap: 8px;
		padding: 3px 12px;
		border-bottom: 1px solid #1e293b;
		word-break: break-all;
		line-height: 1.4;
	}
	.debug-msg.log {
		color: #94a3b8;
	}
	.debug-msg.warn {
		color: #fbbf24;
		background: rgba(251, 191, 36, 0.06);
	}
	.debug-msg.error {
		color: #f87171;
		background: rgba(248, 113, 113, 0.08);
	}
	.debug-time {
		color: #475569;
		flex-shrink: 0;
		white-space: nowrap;
	}
	.debug-text {
		flex: 1;
	}
</style>

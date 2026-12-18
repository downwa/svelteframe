<!-- FILE: src/routes/svelteframe/portal/+page.svelte -->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/stores';
	import { invalidate, invalidateAll, replaceState } from '$app/navigation';
	import { onMount, tick } from 'svelte';
	import { browser } from '$app/environment';
	import { env } from '$env/dynamic/public';
	const appName = env?.PUBLIC_APP_NAME || 'SvelteFrame';
	import type { ActionData, PageData } from './$types';
	import ProfileEditModal from '../_components/ProfileEditModal.svelte';
	import { hasPermission } from '$routes/svelteframe/lib/client/access';
	import {
		importKeyFromBase64,
		exportKeyAsBase64,
		encryptData,
		decryptData,
		base64ToBuffer
	} from '../lib/client/crypto';
	import RecoveryPasswordModal from '../_components/RecoveryPasswordModal.svelte';
	import QrCodeModal from '../_components/QrCodeModal.svelte';
	import UnlockVaultModal from '../_components/UnlockVaultModal.svelte';
	import Onboarding from '../_components/Onboarding.svelte';
	import FloatingToolWindow from '../_components/FloatingToolWindow.svelte';
	import PDFViewer from '../_components/PDFViewer.svelte';
	import AdminKeySetupModal from '$lib/components/AdminKeySetupModal.svelte';

	import type { HeroSlide } from '../_pubcomponents/Hero.types';
	import HeroStatic from '../_pubcomponents/HeroStatic.svelte';
	import {
		getAdminPrivateKey,
		getAdminPublicJwk,
		generateAdminKeyPair,
		storeAdminKeys
	} from '$lib/crypto/adminKey';
	import { computeFingerprint, verifySpecificAdminKey } from '$lib/crypto/verifyAdminKeys';
	import headerImg1 from '../lib/assets/images/portal-header.webp';
	import headerImg2 from '../lib/assets/images/portal-header-p-2000.webp';
	import headerImg3 from '../lib/assets/images/portal-header-p-1600.webp';
	import headerImg4 from '../lib/assets/images/portal-header-p-1080.webp';
	import headerImg5 from '../lib/assets/images/portal-header-p-800.webp';
	import headerImg6 from '../lib/assets/images/portal-header-p-500.webp';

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
			headingPhrase: 'User Portal',
			subText: 'View and manage company resources, user accounts, and more.',
			buttonText: '',
			buttonLink: '',
			progressText: ''
		}
	];

	const heroTitlePrefix = '';

	let showQrModal = false;
	let qrToken = '';
	let qrPath = '';
	let showUnlockModal = false;
	let pendingAction: (() => void) | null = null;

	let showAdminKeyModal = false;
	let newAdminJwk: JsonWebKey | null = null;
	let newAdminFingerprint = '';
	let adminMatchesDNS = false;
	let adminMatchesGitHub = false;

	async function handleRequestAddDevice() {
		showProfileModal = false;
		await tick();
		handleAddDevice();
	}

	async function handleAddDevice() {
		try {
			const mekKey = getScopedKey('MEK');
			const mekBase64 = sessionStorage.getItem(mekKey) || localStorage.getItem(mekKey);
			if (!mekBase64) {
				// Prompt to unlock instead of throwing error
				pendingAction = handleAddDevice;
				showUnlockModal = true;
				return;
			}
			const mek = await importKeyFromBase64(mekBase64);

			// --- NEW: Passkey Re-authentication Step ---
			// Before we generate a migration token (which contains the MEK),
			// we must re-verify the user with a passkey.
			const { startAuthentication, base64URLStringToBuffer } =
				await import('@simplewebauthn/browser');

			// 1. Get options
			const resOptions = await fetch(`/svelteframe/auth/login/generate-options`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ username: data.user.username })
			});
			if (!resOptions.ok) throw new Error('Failed to get re-auth options');
			const options = await resOptions.json();

			// --- FIX: Convert PRF salt to Buffer if it's a string (required for 'get') ---
			if (
				options.extensions?.prf?.eval?.first &&
				typeof options.extensions.prf.eval.first === 'string'
			) {
				options.extensions.prf.eval.first = base64URLStringToBuffer(
					options.extensions.prf.eval.first
				);
			}

			// 2. Perform assertion
			const assertion = await startAuthentication({ optionsJSON: options });

			// 3. Verify assertion with 'addDevice' purpose
			const resVerify = await fetch(`/svelteframe/auth/login/verify-authentication`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					username: data.user.username,
					data: assertion,
					purpose: 'addDevice'
				})
			});
			if (!resVerify.ok) throw new Error('Re-authentication failed');
			const verifyBody = await resVerify.json();
			const reauthToken = verifyBody.addDeviceToken; // Token proving recent re-auth

			// --- Continue with original migration token creation ---

			const migrationKey = await window.crypto.subtle.generateKey(
				{ name: 'AES-GCM', length: 256 },
				true,
				['wrapKey', 'encrypt']
			);

			const wrappedMekBuffer = await window.crypto.subtle.wrapKey('raw', mek, migrationKey, {
				name: 'AES-GCM',
				iv: new Uint8Array(12)
			});

			const bufferToBase64Local = (buf: ArrayBuffer) => {
				let binary = '';
				const bytes = new Uint8Array(buf);
				for (let i = 0; i < bytes.byteLength; i++) {
					binary += String.fromCharCode(bytes[i]);
				}
				return window.btoa(binary);
			};

			const wrappedMekBase64 = bufferToBase64Local(wrappedMekBuffer);
			const migrationKeyBase64 = await exportKeyAsBase64(migrationKey);

			const res = await fetch('/svelteframe/api/user/device-token', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					wrappedMEK: wrappedMekBase64,
					reauthToken, // PASS THE RE-AUTH PROOF TOKEN
					duration: 900
				})
			});

			if (!res.ok) {
				const error = await res.json();
				throw new Error(error.message || error.error || 'Failed to create device token.');
			}

			const body = await res.json();
			qrToken = body.token;
			qrPath = `/svelteframe/auth/add-device?key=${encodeURIComponent(migrationKeyBase64)}`;
			showQrModal = true;
		} catch (e: any) {
			// Always restore profile modal on failure/cancellation
			showProfileModal = true;

			if (e.name === 'NotAllowedError' || e.name === 'AbortError') {
				// User cancelled or timed out
				alert('Authentication timed out or cancelled');
				return;
			}

			// If it's a server error string from catch block above, use it
			console.error('Add device error:', e);
			alert(`Authentication Error: ${e.message}`);
		}
	}

	let localMessage = '';
	let localError = '';

	function setMessagesFromResult(result: any) {
		if (result && typeof result === 'object') {
			if (result.type === 'error') {
				localError =
					result.data?.message ??
					result.data?.error?.message ??
					'Form submission failed with an error.';
				localMessage = '';
			} else if (result.type === 'failure') {
				localError = result.data?.error || result.data?.message || 'Action failed.';
				localMessage = '';
			} else if (result.type === 'success') {
				localMessage = result.data?.message ?? 'Action completed successfully';
				localError = '';
			}
		}
	}

	function customEnhance(formElement: HTMLFormElement) {
		return enhance(formElement, () => {
			return async ({ result, update }) => {
				setMessagesFromResult(result);
				await update();

				const errorEl = document.querySelector('.form-message.error');
				if (errorEl) {
					errorEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
				}
			};
		});
	}

	export let data: PageData;
	// Removed unused let form export to clear build warning

	let currentUser = data.user;
	let isDecrypted = false;
	let decryptedData: import('../lib/server/auth').DecryptedUserData | null = null;
	let hasPrf = false;
	let hasRecoveryPassword = false;

	async function initSecurity() {
		// 1. Fetch key wrappers first to determine security state and auto-initialize if PASSTHROUGH
		try {
			const res = await fetch('/svelteframe/api/user/key-wrappers');
			if (res.ok) {
				const wrapperData = await res.json();
				const wrappers = wrapperData.wrappers || [];
				hasPrf = wrappers.some((w: any) => w.type === 'PRF');
				hasRecoveryPassword = wrappers.some((w: any) => w.type === 'RECOVERY_PASSWORD');

				if (wrappers && wrappers.length > 0) {
					console.log(`[Portal] initSecurity: Found ${wrappers.length} key wrappers.`);
					const mekKey = getScopedKey('MEK');
					if (!sessionStorage.getItem(mekKey) && !localStorage.getItem(mekKey)) {
						const passthrough = wrappers.find((w: any) => w.type === 'PASSTHROUGH');
						if (passthrough) {
							console.log(
								'[Portal] Standard Security (PASSTHROUGH) detected. Auto-initializing MEK...'
							);
							localStorage.setItem(mekKey, passthrough.wrappedKeyBytes);
							sessionStorage.setItem(mekKey, passthrough.wrappedKeyBytes);
						} else {
							console.log('[Portal] Enhanced Security detected. User must unlock vault manually.');
						}
					}
				}
			}
		} catch (e) {
			console.error('[Portal] Failed to fetch key wrappers:', e);
		}

		console.log('[Portal] initSecurity: Checking for MEK in storage...');
		// 3. Proceed with decryption if we have an MEK
		const mekKey = getScopedKey('MEK');
		let mekBase64 = sessionStorage.getItem(mekKey);
		let source = 'sessionStorage (scoped)';

		if (!mekBase64) {
			mekBase64 = localStorage.getItem(mekKey);
			source = 'localStorage (scoped)';
		}

		// Fallback for legacy sessions or inconsistent storage
		if (!mekBase64) {
			mekBase64 = sessionStorage.getItem('MEK');
			source = 'sessionStorage (global fallback)';
		}
		if (!mekBase64) {
			mekBase64 = localStorage.getItem('MEK');
			source = 'localStorage (global fallback)';
		}

		if (mekBase64) {
			console.log(`[Portal] initSecurity: MEK found via ${source}. Proceeding with decryption...`);
			try {
				const mek = await importKeyFromBase64(mekBase64);
				if (data.user.encryptedDataBlob && data.user.encryptedDataIV) {
					// Reconstruct combined buffer (IV + Ciphertext)
					const ivBuf = base64ToBuffer(data.user.encryptedDataIV);
					const cipherBuf = base64ToBuffer(data.user.encryptedDataBlob);

					// Check if IV is already prepended to the blob
					let alreadyPrepended = false;
					if (cipherBuf.length >= 12) {
						alreadyPrepended = true;
						for (let i = 0; i < 12; i++) {
							if (ivBuf[i] !== cipherBuf[i]) {
								alreadyPrepended = false;
								break;
							}
						}
					}

					let combined;
					if (alreadyPrepended) {
						console.log(
							'[Portal] Double IV detected (IV in blob matches record IV). Using blob directly.'
						);
						combined = cipherBuf;
					} else {
						combined = new Uint8Array(ivBuf.length + cipherBuf.length);
						combined.set(ivBuf, 0);
						combined.set(cipherBuf, ivBuf.length);
					}

					try {
						decryptedData = await decryptData(mek, combined);
						isDecrypted = true;
						console.log('[Portal] Decryption successful using record IV.');
					} catch (firstErr) {
						console.warn(
							'[Portal] Standard decryption failed. Attempting "Smart Recovery" (using blob prefix as IV)...'
						);

						// Smart Recovery: What if the blob already has an IV but the record IV is wrong?
						if (cipherBuf.length > 28) {
							// 12 (IV) + 16 (Tag) + 1 minimum byte
							try {
								decryptedData = await decryptData(mek, cipherBuf);
								isDecrypted = true;
								console.log('[Portal] Smart Recovery successful! Blob contained its own IV.');

								// AUTO-REPAIR: Update the record with the correct IV found in the blob
								const recoveredIv = cipherBuf.slice(0, 12);
								const recoveredCiphertext = cipherBuf.slice(12);

								const bufferToBase64Local = (buf: Uint8Array) => {
									let binary = '';
									for (let i = 0; i < buf.byteLength; i++) binary += String.fromCharCode(buf[i]);
									return window.btoa(binary);
								};

								const repairData = new FormData();
								repairData.append('displayName', data.user.displayName || 'User');
								repairData.append('username', data.user.username);
								repairData.append('encryptedDataBlob', bufferToBase64Local(recoveredCiphertext));
								repairData.append('encryptedDataIV', bufferToBase64Local(recoveredIv));

								fetch('?/updateProfile', { method: 'POST', body: repairData })
									.then(() =>
										console.log('[Portal] Auto-repair: IV synchronization fixed on server.')
									)
									.catch((e) => console.error('[Portal] Auto-repair failed:', e));
							} catch (secondErr) {
								console.error(
									'[Portal] Smart Recovery also failed. Data might be corrupted or key is wrong.'
								);
								throw firstErr; // Throw original error for better debugging
							}
						} else {
							throw firstErr;
						}
					}

					// Export decrypted profile data for other components
					const decryptedKey = getScopedKey('decryptedUserData');
					sessionStorage.setItem(decryptedKey, JSON.stringify(decryptedData));
				}

				// --- MIGRATION: Move legacy top-level contact fields into encrypted blob ---
				const legacyUser = data.user as any;
				const legacyFields = [
					'fullName',
					'email',
					'phone',
					'alternatePhone',
					'streetAddress',
					'zipCode',
					'city',
					'state'
				];
				const hasLegacyFields = legacyFields.some((f) => legacyUser[f]);
				const hasLegacySiteData = !!legacyUser.siteData;

				if (hasLegacyFields || hasLegacySiteData) {
					console.log('[Portal] Migrating legacy profile fields into encrypted blob...');

					// Merge legacy fields into decrypted data
					if (!decryptedData) {
						decryptedData = {
							displayName: legacyUser.fullName || data.user.displayName || '',
							acl: (data.user as any).acl || []
						};
					}

					legacyFields.forEach((f) => {
						if (legacyUser[f] && !(decryptedData as any)[f]) {
							(decryptedData as any)[f] = legacyUser[f];
						}
					});

					// Merge legacy siteData
					if (hasLegacySiteData) {
						(decryptedData as any).siteData = {
							...((decryptedData as any).siteData || {}),
							...legacyUser.siteData
						};
					}

					// Re-encrypt and save
					try {
						const encryptedBlob = await encryptData(mek, decryptedData);
						const decoded = window.atob(encryptedBlob);
						const buffer = new Uint8Array(decoded.length);
						for (let i = 0; i < decoded.length; i++) buffer[i] = decoded.charCodeAt(i);

						const iv = buffer.slice(0, 12);
						const ciphertext = buffer.slice(12);

						const bufToB64 = (buf: Uint8Array) => {
							let binary = '';
							for (let i = 0; i < buf.byteLength; i++) binary += String.fromCharCode(buf[i]);
							return window.btoa(binary);
						};

						const formData = new FormData();
						formData.append('displayName', data.user.displayName || '');
						formData.append('username', data.user.username);
						formData.append('encryptedDataBlob', bufToB64(ciphertext));
						formData.append('encryptedDataIV', bufToB64(iv));

						await fetch('?/updateProfile', { method: 'POST', body: formData });
						isDecrypted = true;
						console.log('[Portal] Migration complete — legacy fields moved into encrypted blob.');
					} catch (migErr) {
						console.error('[Portal] Migration encryption failed:', migErr);
					}
				}
			} catch (e) {
				console.error('[Portal] Failed to decrypt user data with MEK:', e);
				// If decryption failed and we were using a legacy "global" MEK, it might be stale/wrong.
				// Clear it so the user can re-initialize properly.
				if (source.includes('global fallback')) {
					console.warn('[Portal] Clearing stale global MEK fallback after decryption failure.');
					sessionStorage.removeItem('MEK');
					localStorage.removeItem('MEK');
				}
				isDecrypted = false;
			}
		}
	}

	onMount(() => {
		initSecurity();
	});

	$: {
		currentUser = { ...data.user };
		if (decryptedData) {
			// Merge all decrypted fields into the user object
			const fields = [
				'fullName',
				'email',
				'phone',
				'alternatePhone',
				'streetAddress',
				'zipCode',
				'city',
				'state',
				'siteData'
			] as const;
			fields.forEach((f) => {
				if ((decryptedData as any)[f] !== undefined) {
					(currentUser as any)[f] = (decryptedData as any)[f];
				}
			});

			// Sync to sessionStorage for cross-page access (storage app, etc.)
			if (typeof sessionStorage !== 'undefined') {
				const decryptedKey = getScopedKey('decryptedUserData');
				sessionStorage.setItem(decryptedKey, JSON.stringify(decryptedData));
			}
		}
	}

	$: if (data.user) console.log('[Portal Client] Logged in as:', data.user.username);

	const portalActionModules = import.meta.glob<any>('$lib/portal-actions/*.svelte', {
		eager: true
	});
	const portalActionKeys = Object.keys(portalActionModules).sort();
	let showProfileModal = false;

	$: if (browser && $page.url.searchParams.get('edit-profile') === 'true') {
		showProfileModal = true;
		// Clear the param so it doesn't reopen upon every refresh/invalidate
		const url = new URL(window.location.href);
		url.searchParams.delete('edit-profile');
		replaceState(url.pathname + url.search, {});
	}

	async function handleSaveProfile(event: CustomEvent) {
		const { publicName, updateEncrypted, siteData, ...profileFields } = event.detail;
		showProfileModal = false;

		const formData = new FormData();
		formData.append('displayName', publicName);
		formData.append('username', data.user.username);

		// All personal data is now always encrypted — no plaintext contact fields sent to server
		try {
			const mekKey = getScopedKey('MEK');
			console.log(`[Portal] handleSaveProfile: Looking for MEK with key: ${mekKey}`);
			let mekBase64 = sessionStorage.getItem(mekKey) || localStorage.getItem(mekKey);

			// Legcy/unscoped fallback
			if (!mekBase64) {
				console.warn('[Portal] Scoped MEK not found, trying legacy MEK...');
				mekBase64 = sessionStorage.getItem('MEK') || localStorage.getItem('MEK');
			}

			// Emergency re-initialization if still missing
			if (!mekBase64) {
				console.warn('[Portal] MEK still not found. Attempting emergency re-initialization...');
				await initSecurity();
				mekBase64 = sessionStorage.getItem(mekKey) || localStorage.getItem(mekKey);
			}

			if (!mekBase64) {
				console.error(
					'[Portal] MEK still not found in any storage location after emergency re-init.'
				);
				throw new Error('Encryption key not found. Please log in again.');
			}
			console.log('[Portal] MEK found, importing key...');
			const mek = await importKeyFromBase64(mekBase64);

			const userDataToEncrypt = {
				displayName: publicName,
				acl: currentUser.acl || [],
				...profileFields,
				siteData
			};
			const encryptedBlob = await encryptData(mek, userDataToEncrypt);

			const decoded = window.atob(encryptedBlob);
			const buffer = new Uint8Array(decoded.length);
			for (let i = 0; i < decoded.length; i++) buffer[i] = decoded.charCodeAt(i);

			const iv = buffer.slice(0, 12);
			const ciphertext = buffer.slice(12);

			const bufferToBase64Local = (buf: Uint8Array) => {
				let binary = '';
				for (let i = 0; i < buf.byteLength; i++) {
					binary += String.fromCharCode(buf[i]);
				}
				return window.btoa(binary);
			};

			formData.append('encryptedDataBlob', bufferToBase64Local(ciphertext));
			formData.append('encryptedDataIV', bufferToBase64Local(iv));

			localStorage.setItem(getScopedKey('MEK'), mekBase64);
		} catch (e: any) {
			console.error('[Portal] Profile encryption failed:', e);
			alert(`Failed to encrypt profile: ${e.message}`);
			return;
		}

		try {
			const response = await fetch('?/updateProfile', {
				method: 'POST',
				body: formData
			});

			if (!response.ok) {
				const result = await response.json();
				throw new Error(result?.error || 'Failed to update profile');
			}

			// Immediately update decryptedData and sessionStorage with the freshly-saved data
			// so that other pages (e.g. storage app) see the latest profile right away
			const userDataToEncryptCopy = {
				displayName: publicName,
				fullName: profileFields.fullName,
				acl: currentUser.acl || [],
				...profileFields,
				siteData
			};
			decryptedData = userDataToEncryptCopy as any;
			const decryptedKey = getScopedKey('decryptedUserData');
			sessionStorage.setItem(decryptedKey, JSON.stringify(decryptedData));

			await invalidateAll();
			await initSecurity();

			// Auto-generate RSA Key for multi-user encryption sharing if missing
			await checkUserKeyGeneration();
		} catch (e: any) {
			console.error('[Portal] Profile update failed:', e);
			alert(`Failed to update profile: ${e.message}`);
		}
	}

	async function checkUserKeyGeneration() {
		const adminId = data.user.username;
		const acls = (currentUser.acl || []) as Array<{ path: string; permission: string }>;

		const isSuper = acls.some((a) => a.path === '/');
		// Anyone holding an 'A' (admin) ACL entry is treated as an admin for
		// admin-key purposes; host sites can narrow this to specific roles.
		const isAdmin = isSuper || acls.some((a) => a.permission === 'A');

		const existingKey = await getAdminPrivateKey(adminId);
		const isAcknowledged =
			typeof localStorage !== 'undefined' &&
			localStorage.getItem(`adminKey_acknowledged_${adminId}`) === 'true';

		let publicJwk: JsonWebKey | null = null;
		let fingerprint = '';
		let pubKey: CryptoKey | null = null;

		if (!existingKey) {
			console.log('[Portal] No local RSA key found. Generating for all users...');
			try {
				const generated = await generateAdminKeyPair();
				await storeAdminKeys(adminId, generated.privateKey, generated.publicJwk);
				publicJwk = generated.publicJwk;
				pubKey = generated.publicKey;
				fingerprint = await computeFingerprint(generated.publicKey);

				// Upload to server Public Key Registry
				await fetch('/api/crypto/public-keys', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ adminId, publicKey: publicJwk })
				});
				console.log('[Portal] RSA Key generated and uploaded to public registry.');
			} catch (e) {
				console.error('[Portal] Failed to generate/store user key:', e);
			}
		} else {
			console.log('[Portal] Existing key found. Retrieving public JWK...');
			publicJwk = await getAdminPublicJwk(adminId);
			if (publicJwk) {
				try {
					pubKey = await window.crypto.subtle.importKey(
						'jwk',
						publicJwk,
						{ name: 'RSA-OAEP', hash: 'SHA-256' },
						true,
						['encrypt']
					);
					fingerprint = await computeFingerprint(pubKey);
				} catch (e) {
					console.error('[Portal] Failed to import existing public JWK:', e);
				}
			}
		}

		// --- ADMIN ONLY: Multi-Source Verification ---
		if (isAdmin && pubKey) {
			try {
				console.log('[Portal] Starting admin verification against DNS/GitHub...');
				const verification = await verifySpecificAdminKey(adminId, pubKey);
				const isVerified = verification.matchesDNS && verification.matchesGitHub;

				adminMatchesDNS = verification.matchesDNS;
				adminMatchesGitHub = verification.matchesGitHub;

				console.log('[Portal] Admin verification result:', {
					isVerified,
					isAcknowledged,
					matchesDNS: verification.matchesDNS,
					matchesGitHub: verification.matchesGitHub
				});

				if (!isVerified || !isAcknowledged) {
					newAdminJwk = publicJwk;
					newAdminFingerprint = fingerprint;
					showAdminKeyModal = true;
				} else {
					console.log('[Portal] Admin key already verified and acknowledged.');
				}
			} catch (ve) {
				console.error('[Portal] Admin verification failed:', ve);
				adminMatchesDNS = false;
				adminMatchesGitHub = false;
				newAdminJwk = publicJwk;
				newAdminFingerprint = fingerprint;
				showAdminKeyModal = true;
			}
		}
	}

	async function handleResetWalkthrough() {
		if (!confirm('Are you sure you want to reset the guided tour? This will reload the page.'))
			return;

		// Clear all session tracking flags
		sessionStorage.removeItem('onboarding_portal_complete');
		sessionStorage.removeItem('onboarding_admin_complete');
		sessionStorage.removeItem('onboarding_editor_complete');
		// Note: We don't wipe MEKs here unless explicitly requested via Logout UI

		const formData = new FormData();
		formData.append('hasSeenWalkthrough', 'false');
		await fetch('?/updatePreferences', { method: 'POST', body: formData });
		window.location.reload();
	}

	async function handleUpdateTheme(event: CustomEvent) {
		const newTheme = event.detail;
		try {
			const response = await fetch('/svelteframe/api/user/preferences', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ key: 'theme', value: newTheme })
			});

			if (response.ok) {
				await invalidateAll();
			}
		} catch (e) {
			console.error('Failed to update theme:', e);
		}
	}

	async function handleRefreshSecurity() {
		await invalidateAll();
		await initSecurity();
	}

	function handleUnlockSuccess(event: CustomEvent) {
		const { mek } = event.detail;
		showUnlockModal = false;

		// If we have a pending action, execute it
		if (pendingAction) {
			const action = pendingAction;
			pendingAction = null;
			action();
		} else {
			// If no specific action, just refresh state in-place to keep modals open
			initSecurity();
		}
	}

	let tourActive = false;
	let tourDismissedManual = false;
	const allSteps: {
		target: string;
		title: string;
		content: string;
		condition?: boolean;
		position?: 'top' | 'bottom' | 'left' | 'right';
		onEnter?: () => void;
	}[] = [
		{
			target: '.user-welcome',
			title: 'Welcome to the Portal',
			content: `This is your main dashboard for managing ${appName} and your site resources.`,
			position: 'bottom'
		},
		{
			target: '#content-editor-card',
			title: 'Content Editor',
			content: `Launch the ${appName} IDE to start editing your pages visually. Finish this tour to open the editor!`,
			position: 'bottom',
			condition: data.canAccessEditor
		},
		{
			target: '.modal-content',
			title: 'User Profile',
			content: 'Manage your public and private identity, and customize your preferences.',
			position: 'bottom',
			onEnter: () => (showProfileModal = true)
		},
		{
			target: '.preferences-section',
			title: 'Preferences',
			content:
				'Switch between light and dark modes, or reset the guided tour if you need a refresher.',
			position: 'bottom'
		}
	];

	$: tourSteps = allSteps.filter((s) => s.condition === undefined || s.condition === true);

	$: if (
		browser &&
		!data.user?.preferences?.hasSeenWalkthrough &&
		!tourActive &&
		!tourDismissedManual &&
		!sessionStorage.getItem('onboarding_portal_complete')
	) {
		setTimeout(() => (tourActive = true), 2000);
	}

	let pendingMek: CryptoKey | null = null;
	let showEnableRecoveryModal = false;
	let prfWrapperActive = false;

	function getScopedKey(baseKey: string) {
		const username = data.user?.username;
		return username ? `${baseKey}_${username}` : baseKey;
	}

	async function handleEnableEncryption() {
		try {
			// 0. Reset state
			prfWrapperActive = false;

			// 1. Generate new MEK
			const newMek = await window.crypto.subtle.generateKey(
				{ name: 'AES-GCM', length: 256 },
				true,
				['encrypt', 'decrypt', 'wrapKey', 'unwrapKey']
			);
			pendingMek = newMek;

			// 2. Try PRF first if supported
			let prfWrapperRes: any = null;
			const prfSupported =
				window.PublicKeyCredential &&
				(window.PublicKeyCredential as any).isExternalAuthenticatorArgumentSupported &&
				(await (window.PublicKeyCredential as any).isExternalAuthenticatorArgumentSupported('prf'));

			if (prfSupported) {
				const prfConfirm = confirm(
					"This device supports advanced passkey encryption. Would you like to enable security using your current passkey?\n\n(You'll still have the option to add a recovery password afterward)"
				);

				if (prfConfirm) {
					try {
						// Trigger a WebAuthn get() to get PRF results
						const { startAuthentication } = await import('@simplewebauthn/browser');
						const optionsRes = await fetch('/svelteframe/auth/login/options', {
							method: 'POST',
							headers: { 'Content-Type': 'application/json' },
							body: JSON.stringify({}) // Discovery mode to find any valid credential
						});
						const options = await optionsRes.json();

						// Add PRF extension request
						options.extensions = {
							...options.extensions,
							prf: { eval: { first: new Uint8Array(32).fill(1) } }
						};

						const assertion = await startAuthentication({ optionsJSON: options });
						const extensionResults = assertion.clientExtensionResults as any;

						if (extensionResults?.prf?.results?.first) {
							const prfSalt = base64ToBuffer(extensionResults.prf.results.first)
								.buffer as ArrayBuffer;
							const { wrapKeyWithPRF } = await import('../lib/client/crypto');
							const wrappedKey = await wrapKeyWithPRF(newMek, prfSalt);

							// Save PRF wrapper
							await fetch('/svelteframe/api/user/key-wrappers', {
								method: 'POST',
								headers: { 'Content-Type': 'application/json' },
								body: JSON.stringify({
									type: 'PRF',
									wrappedKeyBytes: wrappedKey,
									credentialId: assertion.id
								})
							});

							prfWrapperActive = true;
						}
					} catch (e: any) {
						console.warn('PRF enable attempt failed or canceled:', e);
					}
				}
			}

			// 3. Prompt for Recovery Password
			if (prfWrapperActive) {
				if (
					confirm(
						'Security enabled via passkey! Would you also like to set a recovery password? (Highly recommended in case you lose your passkey)'
					)
				) {
					showEnableRecoveryModal = true;
				} else {
					// Proceed with just PRF
					await finalizeEncryption(newMek);
				}
			} else {
				// PRF failed or not supported, MUST set recovery password to enable
				showEnableRecoveryModal = true;
			}
		} catch (e: any) {
			console.error('Failed to enable encryption:', e);
			alert(`Error enabling security: ${e.message}`);
		}
	}

	async function finalizeEncryption(mek: CryptoKey) {
		try {
			// Encrypt current profile data — include all personal fields
			const userDataToEncrypt: any = {
				displayName: data.user.displayName,
				acl: currentUser.acl || []
			};
			// Carry over any existing contact fields from decrypted data or legacy user
			const contactFields = [
				'fullName',
				'email',
				'phone',
				'streetAddress',
				'zipCode',
				'city',
				'state'
			];
			contactFields.forEach((f) => {
				const val = (decryptedData as any)?.[f] || (currentUser as any)?.[f];
				if (val) userDataToEncrypt[f] = val;
			});
			// Carry over siteData
			const existingSiteData = (decryptedData as any)?.siteData || (currentUser as any)?.siteData;
			if (existingSiteData) userDataToEncrypt.siteData = existingSiteData;

			const encryptedBlob = await encryptData(mek, userDataToEncrypt);

			const buffer = base64ToBuffer(encryptedBlob);

			const iv = buffer.slice(0, 12);
			const ciphertext = buffer.slice(12);

			const bufferToBase64Local = (buf: Uint8Array) => {
				let binary = '';
				for (let i = 0; i < buf.byteLength; i++) {
					binary += String.fromCharCode(buf[i]);
				}
				return window.btoa(binary);
			};

			const formData = new FormData();
			formData.append('username', data.user.username);
			formData.append('displayName', data.user.displayName || '');
			formData.append('encryptedDataBlob', bufferToBase64Local(ciphertext));
			formData.append('encryptedDataIV', bufferToBase64Local(iv));

			const response = await fetch('?/updateProfile', {
				method: 'POST',
				body: formData
			});

			if (response.ok) {
				const mekBase64 = await exportKeyAsBase64(mek);
				localStorage.setItem(getScopedKey('MEK'), mekBase64);
				decryptedData = userDataToEncrypt;
				await invalidateAll();
				await initSecurity();
				alert('Enhanced security enabled! Your profile is now encrypted.');
			} else {
				throw new Error('Failed to update profile on server');
			}
		} catch (e: any) {
			console.error('Finalize encryption failed:', e);
			alert(`Failed to finalize security: ${e.message}`);
		}
	}

	async function handleEnableSuccess(event: CustomEvent) {
		const { wrappedKey, salt, type } = event.detail;
		showEnableRecoveryModal = false;

		// Capture pendingMek locally to avoid race condition with the modal's on:close handler
		const mekToUse = pendingMek;
		pendingMek = null;

		if (mekToUse) {
			try {
				// Save the password wrapper
				const res = await fetch('/svelteframe/api/user/key-wrappers', {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({
						type,
						wrappedKeyBytes: wrappedKey,
						salt
					})
				});

				if (!res.ok) throw new Error('Failed to save recovery password wrapper');

				await finalizeEncryption(mekToUse);
			} catch (e: any) {
				console.error('Failed to save wrapper during enable:', e);
				alert(`Failed to save recovery password: ${e.message}`);
			}
		}
	}

	async function handleTourDone() {
		tourActive = false;
		tourDismissedManual = true;
		sessionStorage.setItem('onboarding_portal_complete', 'true');

		// Only redirect if they have permission, otherwise just stay on portal
		if (data.canAccessUserAdmin) {
			setTimeout(() => {
				window.location.href = '/svelteframe/useradmin';
			}, 500);
		} else if (data.canAccessEditor) {
			setTimeout(() => {
				window.location.href = '/svelteframe';
			}, 500);
		} else {
			// No further admin/editor permissions, mark tour as fully finished
			const formData = new FormData();
			formData.append('hasSeenWalkthrough', 'true');
			await fetch('?/updatePreferences', { method: 'POST', body: formData });
		}
	}

	async function handleTourSkip() {
		tourActive = false;
		tourDismissedManual = true;
		sessionStorage.setItem('onboarding_portal_complete', 'true');
		const formData = new FormData();
		formData.append('hasSeenWalkthrough', 'true');
		await fetch('?/updatePreferences', { method: 'POST', body: formData });
	}
</script>

<HeroStatic slides={heroSlidesData} staticHeadingText={heroTitlePrefix} />

<div class="portal-container">
	{#if data.canAccessEditor && (!data.turnstileConfigured || !data.emailConfigured)}
		<div class="setup-health-banner" role="status">
			<strong>Setup health:</strong>
			{#if !data.turnstileConfigured}
				Bot protection (Cloudflare Turnstile) is not configured — registration is protected by
				honeypot + rate limiting only. Add Turnstile keys in
				<a href="/svelteframe/setup">Setup → Security &amp; Licensing</a>.
			{/if}
			{#if !data.emailConfigured}
				No email provider is configured — verification links print to the server console. Add one
				in <a href="/svelteframe/setup">Setup → Email Delivery Method</a>.
			{/if}
		</div>
	{/if}
	<div class="portal-header">
		<div class="user-welcome">
			Welcome, <strong>{currentUser.fullName || currentUser.displayName}</strong>
			{#if isDecrypted}
				{#if hasPrf}
					<span
						class="lock-icon prf"
						title="Passkey Security (PRF) utilizes your device's hardware to generate unique encryption keys, ensuring your private data never leaves your physical device unencrypted."
						>✨</span
					>
				{:else if hasRecoveryPassword}
					<span
						class="lock-icon"
						title="Your profile is protected by Enhanced Security (secondary password).">🔒</span
					>
				{:else}
					<span
						class="lock-icon public"
						title="Your profile is protected by Standard Security (server-managed encryption at rest)."
						>🔓</span
					>
				{/if}
			{:else if hasRecoveryPassword || hasPrf}
				<span
					class="lock-icon"
					title="Your profile is encrypted but currently locked. Open Edit Profile to unlock your private data."
					>🔒</span
				>
			{:else}
				<span
					class="lock-icon public"
					title="Your profile is protected by Standard Security. Initializing...">🔓</span
				>
			{/if}
			<button
				class="edit-profile-btn"
				on:click={() => (showProfileModal = true)}
				title="Edit Profile"
			>
				✎
			</button>
		</div>
		<form
			method="POST"
			action="/svelteframe/auth/logout"
			data-sveltekit-reload
			on:submit={(e) => {
				const formData = new FormData(e.currentTarget);

				// Always clear decrypted user data on logout for security
				Object.keys(sessionStorage).forEach((key) => {
					if (key.startsWith('decryptedUserData')) {
						sessionStorage.removeItem(key);
					}
				});
				Object.keys(localStorage).forEach((key) => {
					if (key.startsWith('decryptedUserData')) {
						localStorage.removeItem(key);
					}
				});

				if (formData.get('wipeKeys') === 'true') {
					console.log('[Portal] Wiping all cached encryption keys...');
					Object.keys(localStorage).forEach((key) => {
						if (key.startsWith('MEK_') || key === 'MEK') {
							localStorage.removeItem(key);
						}
					});
					Object.keys(sessionStorage).forEach((key) => {
						if (key.startsWith('MEK_') || key === 'MEK') {
							sessionStorage.removeItem(key);
						}
					});
				}
			}}
		>
			<div class="logout-options">
				<label class="wipe-keys-label">
					<input type="checkbox" name="wipeKeys" value="true" />
					Wipe cached encryption keys -&gt;
				</label>
				<button type="submit" class="logout-button">Logout</button>
			</div>
		</form>
	</div>

	<style>
		.logout-options {
			display: flex;
			align-items: center;
			gap: 0.75rem;
			flex-wrap: wrap;
		}

		@media (max-width: 768px) {
			.logout-options {
				width: 100%;
				justify-content: space-between;
			}
			.logout-button {
				margin-left: auto; /* Push logout button to the right even when stacked */
			}
		}

		.wipe-keys-label {
			font-size: 0.75rem;
			color: #666;
			display: flex;
			align-items: center;
			gap: 0.25rem;
			cursor: pointer;
			white-space: nowrap;
		}
		.wipe-keys-label input {
			margin: 0;
		}
	</style>

	{#if browser && localMessage}
		<div class="form-message success">{localMessage}</div>
	{/if}
	{#if browser && localError}
		<div class="form-message error">{localError}</div>
	{/if}

	{#if data.canAccessEditor || data.canAccessUserAdmin || data.canUploadFiles || portalActionKeys.length > 0}
		<section class="portal-section" id="portal-actions">
			<h2>Available Actions</h2>
			<ul class="action-list">
				{#if data.canAccessEditor && data.isEditable}
					<li>
						<a
							href="/svelteframe"
							rel="external"
							data-sveltekit-reload
							class="action-card"
							id="content-editor-card"
						>
							<h3>Content Editor</h3>
							<p>
								Access the {appName} IDE to edit pages and components directly in the browser.
							</p>
						</a>
					</li>
				{/if}

				{#if data.canAccessUserAdmin}
					<li>
						<a
							href="/svelteframe/useradmin"
							rel="external"
							data-sveltekit-reload
							class="action-card"
						>
							<h3>User Administration</h3>
							<p>Manage user accounts, permissions, and email verification status.</p>
						</a>
					</li>
					<li>
						<a href="/svelteframe/emaillogs" rel="external" class="action-card dev-tool">
							<h3>Email Log Viewer</h3>
							<p>Monitor automated communications, delivery status, and redirections.</p>
						</a>
					</li>
				{/if}

				{#if !data.canAccessUserAdmin && !hasPermission(data.user, 'src/routes/portal/permits/', 'W')}
					<li>
						<a href="/portal/permits" rel="external" class="action-card" id="my-permits-card">
							<h3>Permits</h3>
							<p>View your active land use and woodcutting permits.</p>
						</a>
					</li>
				{/if}

				{#if hasPermission(data.user, '/', 'A')}
					<li>
						<a href="/svelteframe/setup" class="action-card dev-tool">
							<h3>Setup Wizard</h3>
							<p>Re-run the initial configuration or integration process for the site.</p>
						</a>
					</li>
					<li>
						<a href="/svelteframe/pushupdate" class="action-card dev-tool">
							<h3>Update {appName} Repository</h3>
							<p>Export core framework changes to the standalone developer repository.</p>
						</a>
					</li>
					<li>
						<a href="/svelteframe/portal/api-explorer" class="action-card dev-tool">
							<h3 style="color: #38bdf8;">API Explorer</h3>
							<p>Interactive documentation and boundary condition testing for SvelteFrame APIs.</p>
						</a>
					</li>
				{/if}

				{#if portalActionKeys.length > 0}
					{#each portalActionKeys as path}
						<svelte:component this={portalActionModules[path].default} user={currentUser} />
					{/each}
				{:else}
					<li>
						<div class="action-card disabled">
							<h3>No actions found</h3>
							<p>No portal plugins were found in lib/portal-actions.</p>
						</div>
					</li>
				{/if}
			</ul>
		</section>
	{/if}
</div>

{#if browser}
	<ProfileEditModal
		bind:show={showProfileModal}
		{isDecrypted}
		{hasRecoveryPassword}
		{hasPrf}
		user={{ ...currentUser, ...decryptedData }}
		publicDisplay={currentUser.displayName}
		on:close={() => (showProfileModal = false)}
		on:save={handleSaveProfile}
		on:unlock={() => (showUnlockModal = true)}
		on:enable-encryption={() => (showEnableRecoveryModal = true)}
		on:refresh-security={handleRefreshSecurity}
		on:update-theme={handleUpdateTheme}
		on:add-device={handleAddDevice}
	/>

	<RecoveryPasswordModal
		bind:show={showEnableRecoveryModal}
		mode="create"
		mek={pendingMek}
		username={data.user.username}
		on:close={async () => {
			showEnableRecoveryModal = false;
			// If they close without password, but we have a PRF wrapper, we still finish
			if (prfWrapperActive && pendingMek) {
				await finalizeEncryption(pendingMek);
			}
			pendingMek = null;
			prfWrapperActive = false;
		}}
		on:success={handleEnableSuccess}
	/>

	<QrCodeModal
		bind:show={showQrModal}
		token={qrToken}
		path={qrPath}
		on:close={() => (showQrModal = false)}
	/>

	<UnlockVaultModal
		bind:show={showUnlockModal}
		username={data.user?.username}
		on:close={() => {
			showUnlockModal = false;
			pendingAction = null;
		}}
		on:unlocked={handleUnlockSuccess}
		on:discard-encryption={async () => {
			showUnlockModal = false;
			pendingAction = null;
			await handleRefreshSecurity();
			window.location.reload();
		}}
	/>

	<AdminKeySetupModal
		bind:show={showAdminKeyModal}
		username={data.user.username}
		publicJwk={newAdminJwk}
		fingerprint={newAdminFingerprint}
		matchesDNS={adminMatchesDNS}
		matchesGitHub={adminMatchesGitHub}
		on:acknowledge={() => {
			if (typeof localStorage !== 'undefined') {
				localStorage.setItem(`adminKey_acknowledged_${data.user.username}`, 'true');
			}
		}}
		on:close={() => (showAdminKeyModal = false)}
	/>

	<Onboarding
		bind:active={tourActive}
		steps={tourSteps}
		on:complete={handleTourDone}
		on:skip={handleTourSkip}
	/>
{/if}

<style>
	/* Dev tools are defined below after action-card */

	:global(html:has(.sp-layout), body:has(.sp-layout)) {
		margin: 0;
		padding: 0;
		background-color: #f8f9fa; /* Light grey background */
		color: #212529; /* Dark text for readability */
		font-family:
			-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, 'Open Sans',
			'Helvetica Neue', sans-serif;
	}

	.form-message {
		padding: 1rem;
		margin-bottom: 2rem;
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

	.setup-health-banner {
		background: #fff7e6;
		border: 1px solid #e6a817;
		color: #6b4e00;
		border-radius: 10px;
		padding: 12px 16px;
		margin: 12px 16px 0;
		line-height: 1.5;
	}

	.portal-container {
		max-width: 960px;
		margin: 0 auto; /* Margin top is handled by section */
		padding: 2rem;
	}

	.portal-section {
		margin-top: 4rem;
	}

	.portal-section h2 {
		font-size: 1.8rem;
		color: #495057;
		margin-bottom: 1.5rem;
		text-align: center;
		border-bottom: 1px solid #dee2e6;
		padding-bottom: 1rem;
	}

	.portal-header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 0 0 2rem 0;
		gap: 1rem;
		flex-wrap: wrap; /* Allow wrapping as a first line of defense */
	}

	@media (max-width: 768px) {
		.portal-header {
			flex-direction: column;
			align-items: flex-start;
			gap: 1.5rem;
		}
	}

	.action-list {
		list-style: none;
		padding: 0;
		margin: 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
		gap: 1.5rem;
	}

	.action-list li {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	:global(.action-card) {
		display: block;
		background-color: #ffffff;
		border: 1px solid #dee2e6;
		border-radius: 8px;
		padding: 1.5rem;
		text-decoration: none;
		color: #495057;
		transition:
			transform 0.2s ease-in-out,
			box-shadow 0.2s ease-in-out;
		height: 100%;
		box-sizing: border-box;
	}

	:global(.action-card:hover) {
		transform: translateY(-5px);
		box-shadow: 0 8px 20px rgba(0, 0, 0, 0.1);
		border-color: #007bff;
	}

	:global(.action-card h3) {
		margin-top: 0;
		color: #007bff;
		font-size: 1.25rem;
	}

	:global(.action-card p) {
		color: #6c757d;
		line-height: 1.6;
		margin-bottom: 0;
	}

	.action-card.disabled {
		opacity: 0.6;
		cursor: not-allowed;
		pointer-events: none;
	}

	.action-card.dev-tool {
		border-color: #a78bfa;
		border-style: dashed;
		border-width: 1.5px;
		background-color: #f5f3ff; /* Very subtle lavender background */
	}

	.action-card.dev-tool h3 {
		color: #7c3aed; /* Slightly deeper purple for better contrast */
	}

	.action-card.dev-tool:hover {
		border-color: #7c3aed;
		background-color: #ede9fe;
	}

	.user-welcome {
		font-size: 1.2rem;
		color: #495057;
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.lock-icon {
		font-size: 1.1rem;
		cursor: help;
	}
	.lock-icon.prf {
		filter: drop-shadow(0 0 2px rgba(255, 215, 0, 0.5));
	}
	.lock-icon.public {
		opacity: 0.6;
	}

	.edit-profile-btn {
		background: none;
		border: none;
		cursor: pointer;
		font-size: 1.1rem;
		color: #6c757d;
		padding: 0 5px;
	}
	.edit-profile-btn:hover {
		color: #007bff;
	}

	.logout-button {
		background-color: #6c757d;
		color: white;
		border: none;
		padding: 8px 16px;
		border-radius: 4px;
		cursor: pointer;
	}

	.logout-button:hover {
		background-color: #5a6268;
	}

	button:focus {
		background-color: #bde4ff;
		outline: none;
	}
</style>

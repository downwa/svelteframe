<!-- FILE: src/routes/svelteframe/_components/ProfileEditModal.svelte -->
<script lang="ts">
	import { createEventDispatcher, onMount } from 'svelte';
	import type { User } from '../lib/server/auth';
	import RecoveryPasswordModal from './RecoveryPasswordModal.svelte';
	import { env } from '$env/dynamic/public';
	import { profileFields } from '../lib/profileFormData';
	import StateInput from '$lib/components/StateInput.svelte';
	import { lookupZipCode } from '$lib/utils/zip';
	import { formatPhoneNumber } from '$lib/actions/formActions';
	import { validateField } from '$lib/utils/validation';
	import SignaturePad from '../_components/SignaturePad.svelte';
	import { importKeyFromBase64, exportKeyAsBase64 } from '../lib/client/crypto';

	const appName = env?.PUBLIC_APP_NAME || 'SvelteFrame';

	export let user: User; // The currently logged-in user (with decrypted data if available)
	export let show = false;
	export let isDecrypted = false; // Whether the user currently has decrypted access
	export let publicDisplay = ''; // The original public display name (from server)

	const dispatch = createEventDispatcher<{
		close: void;
		save: any;
		'add-device': void;
		'refresh-security': void;
		'update-theme': 'light' | 'dark';
		'reset-walkthrough': void;
		unlock: void;
		'enable-encryption': void;
	}>();
	let isBackdropMouseDown = false;

	let publicName = '';

	// New profile fields
	let profileData: { [key: string]: string } = {};
	let validity: { [key: string]: boolean } = {};
	let signature = '';

	let showRecoveryModal = false;
	export let hasRecoveryPassword = false;
	export let hasPrf = false;

	let prfSupported = false;

	function phoneAction(node: HTMLInputElement, isPhone: boolean) {
		if (!isPhone) return;
		return formatPhoneNumber(node);
	}

	onMount(async () => {});

	// --- DEFINITIVE SCROLL FIX (JavaScript) ---
	// This reactive block directly applies the style to the <html> element,
	// bypassing any CSS selector or specificity issues. This is the exact
	// command that you verified in the console.
	$: if (typeof document !== 'undefined') {
		if (show) {
			document.documentElement.style.overflow = 'hidden';
		} else {
			// When the modal closes, remove the inline style to restore scrolling.
			document.documentElement.style.overflow = '';
		}
	}

	const PERMIT_STORAGE_KEY = 'permitContactInfo';

	let lastInitializedUser = '';

	// Initialize form when modal opens, user changes, or decryption status changes
	$: if (show && user) {
		const currentUserId = (user as any).id || (user as any).uid || '';
		// Re-initialize if user changed OR if we just gained decrypted access
		if (lastInitializedUser !== currentUserId || isDecrypted) {
			lastInitializedUser = currentUserId;

			// Use fullName as the internal display name if available
			// (Previously this was privateName)

			// Initialize profile fields from decrypted user data
			profileFields.forEach((field) => {
				profileData[field.id] = (user as any)[field.id] || '';
			});

			// Initialize signature from siteData if available
			if (user.siteData && (user.siteData as any).signature) {
				signature = (user.siteData as any).signature;
			} else {
				signature = '';
			}

			// Use the explicit publicDisplay prop if available, otherwise fallback to user.displayName
			publicName = publicDisplay || user.displayName || '';
		}
	}

	// Lock body scroll when modal is open
	$: if (typeof document !== 'undefined') {
		document.body.style.overflow = show ? 'hidden' : '';
	}

	// Reactive validity update
	$: {
		profileFields.forEach((field) => {
			validity[field.id] = validateField(profileData[field.id], field.validation);
		});
	}

	function handleSubmit() {
		// Include siteData
		let siteData = { ...(user.siteData || {}) };

		// Add/Update signature
		if (signature) {
			siteData.signature = signature;
		}

		dispatch('save', {
			publicName,
			...profileData,
			siteData,
			updateEncrypted: true // All personal data is always encrypted
		});
	}

	function requestAddDevice() {
		dispatch('add-device');
	}

	async function handleRemovePassword() {
		const warning =
			'Removing your secondary password will transition your profile to Standard Security.\n\nYour data will remain encrypted at rest using server-managed security, but will no longer require this specific password to unlock.\n\nAre you sure you want to proceed?';
		if (!confirm(warning)) return;

		try {
			// 1. Get current MEK
			const username = (user as any).username;
			const mekKey = username ? `MEK_${username}` : 'MEK';
			const mekBase64 =
				sessionStorage.getItem(mekKey) ||
				localStorage.getItem(mekKey) ||
				sessionStorage.getItem('MEK');

			if (!mekBase64) throw new Error('Encryption key not found. Please log in again.');

			// 2. Wrap it as PASSTHROUGH (server-managed)
			const resSave = await fetch('/svelteframe/api/user/key-wrappers', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					type: 'PASSTHROUGH',
					wrappedKeyBytes: mekBase64
				})
			});
			if (!resSave.ok) throw new Error('Failed to create standard security wrapper');

			// 3. Clear all secure wrappers (PRF and RECOVERY_PASSWORD)
			const delRes = await fetch('/svelteframe/api/user/key-wrappers', {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ clearAllSecure: true })
			});
			if (!delRes.ok) throw new Error('Failed to delete secure wrappers');

			// 5. Update UI status
			hasRecoveryPassword = false;
			dispatch('refresh-security');
			alert(
				'Transitioned to Standard Security. Your data remains protected by server-side encryption.'
			);
		} catch (e: any) {
			console.error('Remove password error:', e);
			alert(`Failed to remove password: ${e.message}`);
		}
	}

	function handleFieldInput(id: string, e: Event) {
		const target = e.target as HTMLInputElement;
		const value = target.value;

		if (id === 'zipCode') {
			// Permit ##### or #####-####
			let val = value.replace(/[^\d-]/g, '');
			if (val.length > 5 && val[5] !== '-') {
				val = val.slice(0, 5) + '-' + val.slice(5);
			}
			if (val.length > 10) val = val.slice(0, 10);
			profileData[id] = val;

			const zip = val.split('-')[0];
			if (zip.length === 5) {
				lookupZipCode(zip).then((result) => {
					if (result) {
						profileData = {
							...profileData,
							city: result.city,
							state: result.state
						};
					}
				});
			}
		} else {
			profileData[id] = value;
		}
	}

	$: currentTheme = (user?.preferences as any)?.theme || 'light';
</script>

{#if show}
	<div
		class="modal-backdrop"
		on:mousedown={(e) => e.target === e.currentTarget && (isBackdropMouseDown = true)}
		on:mouseup={(e) => {
			if (isBackdropMouseDown && e.target === e.currentTarget) dispatch('close');
			isBackdropMouseDown = false;
		}}
		on:keydown={(e) => e.key === 'Escape' && dispatch('close')}
		role="button"
		tabindex="-1"
		aria-label="Close profile modal"
	>
		<div
			class="modal-content"
			on:click|stopPropagation
			on:keydown|stopPropagation
			role="presentation"
		>
			<form on:submit|preventDefault={handleSubmit}>
				<header>
					<h2>Edit Profile</h2>
					<button
						type="button"
						class="close-btn"
						on:click={() => dispatch('close')}
						title="Close dialog without saving">×</button
					>
				</header>
				<div class="form-body">
					<!-- 1. Preferences at the top as requested -->
					<div class="section preferences-section">
						<h3>
							<span class="icon">⚙️</span> Preferences
						</h3>
						<p class="description">Customize your {appName} experience.</p>
						<div class="preferences-grid">
							<div class="pref-item">
								<span class="label">Theme Mode</span>
								<div class="theme-toggle">
									<button
										type="button"
										class:active={currentTheme === 'light'}
										on:click={() => dispatch('update-theme', 'light')}
										title="Switch to light theme"
									>
										☀️ Light
									</button>
									<button
										type="button"
										class:active={currentTheme === 'dark'}
										on:click={() => dispatch('update-theme', 'dark')}
										title="Switch to dark theme"
									>
										🌙 Dark
									</button>
								</div>
							</div>
						</div>
						<div class="pref-actions">
							<button
								type="button"
								class="tertiary small"
								on:click={() => dispatch('reset-walkthrough')}
								title="Reset the portal guided tour for your next visit"
							>
								Reset Guided Tour
							</button>
						</div>
					</div>

					<!-- 2. Public Profile (Display Name) -->
					<div class="section public-section">
						<h3>
							<span class="icon">👤</span> Public Profile
						</h3>
						<p class="description">This information is visible to all authenticated users.</p>
						<label>
							Display Name
							<input
								type="text"
								bind:value={publicName}
								placeholder="What should others call you?"
							/>
						</label>
					</div>

					<p class="info-text">Manage your public identity and your private encrypted data.</p>

					<!-- 3. Encrypted Data Section -->
					{#if isDecrypted}
						<!-- OPTION A: Decrypted / Unlocked State -->
						<div class="section private-section">
							{#if hasPrf}
								<h3
									title="Passkey Security (PRF) utilizes your device's hardware to generate unique encryption keys."
								>
									<span class="icon">✨</span> Passkey Security
								</h3>
							{:else if hasRecoveryPassword}
								<h3 title="Your profile is protected by a secondary password.">
									<span class="icon">🔒</span> Enhanced Security
								</h3>
							{:else}
								<h3
									title="Your profile is protected by standard server-managed security (like a latched door)."
								>
									<span class="icon">🔓</span> Standard Security
								</h3>
							{/if}
							<p class="description">
								Your private profile is decrypted and available for editing.
							</p>

							<div class="contact-section-inner">
								<h3>
									<span class="icon">📝</span> Contact Information
								</h3>
								<div class="profile-grid">
									{#each profileFields as field (field.id)}
										<label class="field-{field.id}">
											{field.label.replace('*', '')}
											{#if field.type === 'state'}
												<StateInput
													id={field.id}
													value={profileData[field.id] || ''}
													onupdate={(e) => {
														profileData = { ...profileData, [field.id]: e.value };
													}}
												/>
											{:else}
												<input
													id={field.id}
													name={field.id}
													use:phoneAction={field.id === 'phone' || field.id === 'alternatePhone'}
													type={field.type}
													value={profileData[field.id]}
													on:input={(e) => handleFieldInput(field.id, e)}
													placeholder={field.id === 'email'
														? (user as any).username
														: field.placeholder}
													title={field.id === 'email' ? (user as any).username : undefined}
													class:invalid={validity[field.id] === false &&
														profileData[field.id]?.length > 0}
												/>
											{/if}
										</label>
									{/each}
								</div>

								<div class="signature-section-inner">
									<h3>
										<span class="icon">✍️</span> Digital Signature
									</h3>
									<p class="description">
										Your signature will be used to automatically sign documents.
									</p>
									<SignaturePad
										label="Official Signature"
										value={signature}
										onupdate={(e) => (signature = e.value)}
									/>
								</div>
							</div>

							<div class="recovery-actions">
								<p class="description">
									Status: {hasRecoveryPassword
										? '✅ Recovery Password Set'
										: '⚠️ No Recovery Password'}
								</p>
								<div class="recovery-buttons">
									<button
										type="button"
										class="tertiary small"
										on:click={() => (showRecoveryModal = true)}
									>
										{hasRecoveryPassword ? 'Change Password' : 'Set Recovery Password'}
									</button>
									{#if hasRecoveryPassword}
										<button type="button" class="danger-link small" on:click={handleRemovePassword}>
											Remove Password
										</button>
									{/if}
								</div>
							</div>
						</div>
					{:else}
						<!-- OPTION B: Locked / Standard Security State -->
						<div class="section private-section disabled">
							<h3 title={hasRecoveryPassword || hasPrf ? 'Locked' : 'Standard Security'}>
								{#if hasRecoveryPassword || hasPrf}
									<span class="icon">🔒</span> Private Profile (Locked)
								{:else}
									<span class="icon">🔓</span> Private Profile (Standard Security)
								{/if}
							</h3>

							{#if hasRecoveryPassword || hasPrf}
								<p class="warning">Your private data is encrypted. Unlock your vault to edit.</p>
								<div class="enable-security-actions">
									<button type="button" class="tertiary small" on:click={() => dispatch('unlock')}>
										Unlock Vault to Edit
									</button>
								</div>
							{:else}
								<div class="header-row">
									<p class="description">
										Standard security uses server-managed encryption at rest.
									</p>
									<button
										type="button"
										class="action-btn"
										on:click={() => dispatch('enable-encryption')}
									>
										Enable Enhanced Security
									</button>
								</div>

								<div class="contact-section-inner">
									<h3>
										<span class="icon">📝</span> Contact Information
									</h3>
									<div class="profile-grid">
										{#each profileFields as field (field.id)}
											{#if field.id !== 'fullName'}
												<label class="field-{field.id}">
													{field.label.replace('*', '')}
													{#if field.type === 'state'}
														<StateInput
															id={field.id}
															value={profileData[field.id] || ''}
															onupdate={(e) => {
																profileData = { ...profileData, [field.id]: e.value };
															}}
														/>
													{:else}
														<input
															id={field.id + '_locked'}
															name={field.id}
															use:phoneAction={field.id === 'phone' ||
																field.id === 'alternatePhone'}
															type={field.type}
															value={profileData[field.id]}
															on:input={(e) => handleFieldInput(field.id, e)}
															placeholder={field.id === 'email'
																? (user as any).username
																: field.placeholder}
															title={field.id === 'email' ? (user as any).username : undefined}
															class:invalid={validity[field.id] === false &&
																profileData[field.id]?.length > 0}
														/>
													{/if}
												</label>
											{/if}
										{/each}
									</div>

									<div class="signature-section-inner">
										<h3>
											<span class="icon">✍️</span> Digital Signature
										</h3>
										<p class="description">
											Your signature will be used to automatically sign documents.
										</p>
										<SignaturePad
											label="Official Signature"
											value={signature}
											onupdate={(e) => (signature = e.value)}
										/>
									</div>
								</div>

								{#if prfSupported}
									<p class="opt-info">✨ This device supports advanced passkey encryption.</p>
								{/if}
							{/if}
						</div>
					{/if}
				</div>

				<footer>
					<button
						type="button"
						class="tertiary"
						on:click={requestAddDevice}
						title="Register another device or browser using a QR code"
					>
						Add New Device
					</button>

					<!-- Existing save/cancel buttons -->
					<div class="main-actions">
						<button
							type="button"
							class="secondary"
							on:click={() => dispatch('close')}
							title="Discard changes and close"
						>
							Cancel
						</button>
						<button
							type="submit"
							title={isDecrypted
								? hasRecoveryPassword || hasPrf
									? 'Save and re-encrypt your private profile data'
									: 'Save your profile and contact information'
								: 'Save your profile'}
						>
							{#if isDecrypted && (hasRecoveryPassword || hasPrf)}
								Save & Encrypt
							{:else}
								Save Profile
							{/if}
						</button>
					</div>
				</footer>
			</form>
		</div>
	</div>

	<RecoveryPasswordModal
		bind:show={showRecoveryModal}
		hasExistingPassword={hasRecoveryPassword}
		username={user.username}
		on:close={() => {
			showRecoveryModal = false;
			dispatch('refresh-security'); // Refresh parent status after close
		}}
	/>
{/if}

<style>
	/* The JavaScript now handles the background scroll lock, so no :global() rule is needed here. */

	footer .tertiary {
		background-color: transparent;
		color: #007bff;
		border: 1px solid #007bff;
	}
	footer .tertiary:hover {
		background-color: #e7f5ff;
	}

	footer button[type='submit'] {
		background-color: #007bff;
		color: white;
	}

	.modal-backdrop {
		position: fixed;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		background: rgba(0, 0, 0, 0.6);
		/* Use flexbox so child's width: X resolves against the real padding-box width */
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		z-index: 3000;
		padding: 0.5rem;
		box-sizing: border-box;
		overflow-y: auto;
	}

	.modal-content {
		background: var(--sp-bg-modal);
		color: var(--sp-text-main);
		padding: 0;
		border-radius: 8px;
		/* Use max-width with vw so it can never exceed the viewport width */
		width: 500px;
		max-width: calc(100vw - 1rem);
		border: 1px solid var(--sp-border-main);
		display: flex;
		flex-direction: column;
		box-shadow: 0 0.5rem 1rem rgba(0, 0, 0, 0.4);
		max-height: calc(100dvh - 1rem);
		overflow: hidden;
		box-sizing: border-box;
		flex-shrink: 0;
	}

	/* Make the <form> itself the flex container that fills the modal */
	.modal-content > form {
		display: flex;
		flex-direction: column;
		min-height: 0;
		flex: 1;
		overflow: hidden;
	}

	header,
	footer {
		padding: 1rem 1.5rem;
		flex-shrink: 0;
	}

	header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		border-bottom: 1px solid var(--sp-border-main);
		background-color: var(--sp-bg-header);
		border-top-left-radius: 8px;
		border-top-right-radius: 8px;
	}

	footer {
		border-top: 1px solid var(--sp-border-main);
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.5rem;
		flex-wrap: wrap;
		background-color: var(--sp-bg-header);
		border-bottom-left-radius: 8px;
		border-bottom-right-radius: 8px;
	}

	/* The scrollable content area */
	.form-body {
		padding: 1.5rem;
		overflow-y: auto;
		overflow-x: hidden;
		flex: 1;
		min-height: 0;
		box-sizing: border-box;
	}

	h2 {
		margin: 0;
		color: var(--sp-text-main);
		font-size: 1.25rem;
	}
	.close-btn {
		background: none;
		border: none;
		color: var(--sp-text-muted);
		font-size: 1.5rem;
		cursor: pointer;
		flex-shrink: 0;
	}
	.info-text {
		margin-top: 0;
		color: var(--sp-text-muted);
		font-size: 0.9rem;
		margin-bottom: 1.5rem;
	}
	.section {
		margin-bottom: 1.5rem;
		padding: 1rem;
		border-radius: 6px;
		border: 1px solid var(--sp-border-main);
		box-sizing: border-box;
		max-width: 100%;
	}
	.private-section {
		background-color: var(--sp-bg-active);
		border-color: var(--sp-border-main);
	}
	.public-section {
		background-color: var(--sp-bg-header);
	}
	.section.disabled {
		opacity: 0.7;
		background-color: var(--sp-bg-header);
	}
	.contact-section-inner {
		margin: 1rem 0;
		padding: 1rem;
		background: rgba(255, 255, 255, 0.05);
		border-radius: 6px;
		border: 1px dashed var(--sp-border-main);
		box-sizing: border-box;
		max-width: 100%;
	}
	h3 {
		margin: 0 0 0.5rem 0;
		font-size: 1rem;
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
	.signature-section-inner {
		margin-top: 1.5rem;
		padding-top: 1rem;
		border-top: 1px dotted var(--sp-border-main);
	}
	.description {
		margin: 0 0 1rem 0;
		font-size: 0.85rem;
		color: var(--sp-text-muted);
	}
	.warning {
		margin: 0;
		font-size: 0.85rem;
		color: #856404;
		font-style: italic;
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		font-weight: 500;
		font-size: 0.9rem;
		word-break: break-word;
		min-width: 0;
		box-sizing: border-box;
	}
	input {
		width: 100%;
		max-width: 100%;
		box-sizing: border-box;
		padding: 0.6rem;
		border: 1px solid var(--sp-border-main);
		background-color: var(--sp-bg-input);
		color: var(--sp-text-main);
		border-radius: 4px;
		font-size: 1rem;
	}
	input:focus {
		border-color: #80bdff;
		outline: none;
	}
	footer button {
		border: none;
		border-radius: 4px;
		cursor: pointer;
		font-weight: bold;
		padding: 10px 20px;
	}
	footer .secondary {
		background-color: var(--sp-color-secondary);
		color: white;
	}
	footer button[type='submit'] {
		background-color: var(--sp-color-accent);
		color: white;
	}
	.recovery-actions {
		margin-top: 1rem;
		padding-top: 1rem;
		border-top: 1px dashed var(--sp-border-main);
		display: flex;
		justify-content: space-between;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.tertiary.small {
		padding: 4px 10px;
		font-size: 0.85rem;
	}
	.danger-link {
		background: none;
		border: none;
		color: #dc3545;
		cursor: pointer;
		font-weight: 500;
		text-decoration: underline;
		padding: 4px 0;
	}
	.danger-link:hover {
		color: #bd2130;
		text-decoration: none;
	}
	.recovery-buttons {
		display: flex;
		gap: 1rem;
		align-items: center;
		flex-wrap: wrap;
	}

	.pref-item {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 1rem;
		gap: 0.5rem;
		flex-wrap: wrap;
	}

	.pref-item .label {
		font-weight: 500;
		font-size: 0.9rem;
	}

	.theme-toggle {
		display: flex;
		background-color: var(--sp-bg-header);
		padding: 2px;
		border-radius: 6px;
		border: 1px solid var(--sp-border-main);
		flex-shrink: 0;
	}

	.theme-toggle button {
		background: none;
		border: none;
		padding: 6px 12px;
		font-size: 0.8rem;
		border-radius: 4px;
		cursor: pointer;
		color: var(--sp-text-muted);
		transition: all 0.2s;
		white-space: nowrap;
	}

	.theme-toggle button.active {
		background-color: var(--sp-color-accent);
		color: white;
	}

	.pref-actions {
		border-top: 1px dashed var(--sp-border-main);
		padding-top: 1rem;
		margin-top: 0.5rem;
	}

	.enable-security-actions {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		align-items: flex-start;
		margin-top: 0.5rem;
	}
	.enable-security-actions button {
		margin-bottom: 0.25rem;
	}

	input.invalid {
		border-color: #dc3545 !important;
		background-color: #fff5f5;
	}

	.profile-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 1rem;
		margin-top: 1rem;
		max-width: 100%;
	}

	.profile-grid label {
		grid-column: span 1;
		min-width: 0;
	}

	.profile-grid label.field-streetAddress {
		grid-column: span 2;
	}

	.main-actions {
		display: flex;
		gap: 0.5rem;
	}

	/* ---- Mobile full-screen takeover (≤540px) ---- */
	@media (max-width: 540px) {
		/* Full-screen backdrop */
		.modal-backdrop {
			padding: 0;
		}

		/* Full-screen modal */
		.modal-content {
			width: 100%;
			max-width: 100%;
			height: 100dvh;
			max-height: 100dvh;
			border-radius: 0;
			border: none;
			box-shadow: none;
		}

		/* Header with subtle shadow to bound scroll area */
		header {
			padding: 0.75rem 1rem;
			box-shadow: 0 1px 3px rgba(0, 0, 0, 0.15);
			z-index: 1;
		}

		/* Close button: 44px minimum touch target */
		.close-btn {
			min-width: 44px;
			min-height: 44px;
			display: flex;
			align-items: center;
			justify-content: center;
			font-size: 1.75rem;
			margin: -0.5rem -0.25rem -0.5rem 0;
		}

		/* Scrollable content area */
		.form-body {
			padding: 0.75rem;
		}

		/* Sections: tight padding to maximize space */
		.section {
			padding: 0.5rem;
			margin-bottom: 0.75rem;
		}
		.contact-section-inner {
			padding: 0.5rem;
			margin: 0.5rem 0;
		}

		/* Single-column grid with better touch spacing */
		.profile-grid {
			grid-template-columns: 1fr;
			gap: 1.25rem;
		}
		.profile-grid label,
		.profile-grid label.field-streetAddress {
			grid-column: span 1;
		}

		/* Finger-friendly inputs */
		input {
			padding: 0.75rem;
			font-size: 1rem;
		}

		/* Footer with shadow and stacked buttons */
		footer {
			padding: 0.75rem;
			box-shadow: 0 -1px 3px rgba(0, 0, 0, 0.15);
			z-index: 1;
			flex-direction: column;
			gap: 0.5rem;
		}

		/* Cancel / Save side-by-side on top row */
		.main-actions {
			width: 100%;
			order: 1;
		}
		.main-actions button {
			flex: 1;
			min-height: 44px;
		}

		/* Add New Device full-width below */
		footer .tertiary {
			width: 100%;
			order: 2;
			text-align: center;
			min-height: 44px;
		}

		/* Recovery row stacks vertically */
		.recovery-actions {
			flex-direction: column;
			align-items: flex-start;
		}

		/* Preferences: label above toggle */
		.pref-item {
			flex-direction: column;
			align-items: flex-start;
		}
		.theme-toggle {
			width: 100%;
		}
		.theme-toggle button {
			flex: 1;
			text-align: center;
			min-height: 44px;
		}
	}

	.locked-profile {
		padding: 2rem;
		text-align: center;
		background: #f8f9fa;
		border-radius: 8px;
		border: 1px dashed #dee2e6;
		margin: 1rem 0;
	}
</style>

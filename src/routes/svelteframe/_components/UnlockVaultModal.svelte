<script lang="ts">
	import { createEventDispatcher } from 'svelte';
	import { unwrapKeyWithPassword, exportKeyAsBase64 } from '../lib/client/crypto';

	export let show = false;

	export let username = '';
	export let onclose: (() => void) | undefined = undefined;
	export let onunlocked: (() => void) | undefined = undefined;

	const dispatch = createEventDispatcher();

	let password = '';
	let error = '';
	let status = 'idle'; // idle, unlocking, success
	let showPassword = false;
	let isBackdropMouseDown = false;

	function getScopedKey(baseKey: string) {
		return username ? `${baseKey}_${username}` : baseKey;
	}

	async function handleSubmit() {
		error = '';
		status = 'unlocking';
		console.log(
			`[UnlockVaultModal] Attempting to unlock vault for user: ${username || 'anonymous'}`
		);

		try {
			// 1. Fetch key wrappers
			console.log('[UnlockVaultModal] Fetching key wrappers...');
			const res = await fetch('/svelteframe/api/user/key-wrappers');
			if (!res.ok) throw new Error('Failed to fetch key wrappers.');

			const data = await res.json();
			console.log(`[UnlockVaultModal] Found ${data.wrappers?.length || 0} wrappers.`);

			const recoveryWrapper = data.wrappers?.find((w: any) => w.type === 'RECOVERY_PASSWORD');

			if (!recoveryWrapper) {
				console.error('[UnlockVaultModal] No RECOVERY_PASSWORD wrapper found.');
				throw new Error('No recovery password has been set for this account.');
			}

			// 2. Unwrap MEK
			console.log('[UnlockVaultModal] Unwrapping MEK with password...');
			const mek = await unwrapKeyWithPassword(
				recoveryWrapper.wrappedKeyBytes,
				password,
				recoveryWrapper.salt
			);

			// 3. Save to session (use scoped key to ensure +page.svelte picks it up)
			const mekEx = await exportKeyAsBase64(mek);
			const mekKey = getScopedKey('MEK');
			console.log(`[UnlockVaultModal] Success! Saving MEK to sessionStorage key: ${mekKey}`);

			sessionStorage.setItem(mekKey, mekEx);
			// Also set global key for legacy compatibility during transition
			sessionStorage.setItem('MEK', mekEx);

			// 4. Auto-repair stale PASSTHROUGH wrapper if it exists
			const passthrough = data.wrappers?.find((w: any) => w.type === 'PASSTHROUGH');
			if (passthrough) {
				console.log('[UnlockVaultModal] Stale PASSTHROUGH wrapper detected. Synchronizing...');
				try {
					await fetch('/svelteframe/api/user/key-wrappers', {
						method: 'POST',
						headers: { 'Content-Type': 'application/json' },
						body: JSON.stringify({
							type: 'PASSTHROUGH',
							wrappedKeyBytes: mekEx
						})
					});
					console.log('[UnlockVaultModal] PASSTHROUGH wrapper synchronized successfully.');
				} catch (syncErr) {
					console.error('[UnlockVaultModal] Failed to synchronize PASSTHROUGH wrapper:', syncErr);
				}
			}

			status = 'success';
			dispatch('unlocked', { mek });
			onunlocked?.();

			setTimeout(() => {
				close();
			}, 1000);
		} catch (e: any) {
			console.error('[UnlockVaultModal] Unlock failed:', e);
			error =
				e.name === 'OperationError'
					? 'Incorrect password (decryption failed).'
					: `Unlock error: ${e.message || 'Unknown error'}`;
			status = 'idle';
		}
	}

	function close() {
		password = '';
		error = '';
		status = 'idle';
		dispatch('close');
		onclose?.();
	}

	function handleDiscardEncryption() {
		const confirmed = confirm(
			'⚠️ WARNING: This will permanently delete all encrypted private profile data (display name, contact info stored in the vault).\n\nYour public profile, login credentials, and passkeys will not be affected.\n\nThis action cannot be undone. Continue?'
		);
		if (confirmed) {
			dispatch('discard-encryption');
			close();
		}
	}
</script>

{#if show}
	<div
		class="modal-backdrop"
		onmousedown={(e) => e.target === e.currentTarget && (isBackdropMouseDown = true)}
		onmouseup={(e) => {
			if (isBackdropMouseDown && e.target === e.currentTarget) close();
			isBackdropMouseDown = false;
		}}
		onkeydown={(e) => e.key === 'Escape' && close()}
		role="button"
		tabindex="-1"
		aria-label="Close unlock vault modal"
	>
		<div class="modal-content">
			<header>
				<h2>Unlock Your Vault</h2>
				<button type="button" class="close-btn" onclick={close}>×</button>
			</header>

			<form
				onsubmit={(e) => {
					e.preventDefault();
					handleSubmit();
				}}
			>
				<div class="form-body">
					{#if status === 'success'}
						<div class="success-message">
							<span class="icon">🔓</span>
							<p>Vault unlocked successfully.</p>
						</div>
					{:else}
						<p class="description">Enter your recovery password to unlock your encrypted data.</p>

						<div class="input-group">
							<label for="unlock-password">Recovery Password</label>
							<div class="password-wrapper">
								<input
									type={showPassword ? 'text' : 'password'}
									id="unlock-password"
									bind:value={password}
									required
									placeholder="Enter password..."
								/>
								<button
									type="button"
									class="toggle-btn"
									onclick={() => (showPassword = !showPassword)}
								>
									{showPassword ? '👁️' : '🔒'}
								</button>
							</div>
						</div>

						{#if error}
							<div class="error-message">{error}</div>
						{/if}
					{/if}
				</div>

				<footer>
					{#if status !== 'success'}
						<div class="footer-left">
							<button type="button" class="danger-link" onclick={handleDiscardEncryption}>
								Remove Encryption
							</button>
						</div>
						<div class="footer-right">
							<button type="button" class="secondary" onclick={close}>Cancel</button>
							<button type="submit" disabled={status === 'unlocking'}>
								{status === 'unlocking' ? 'Unlocking...' : 'Unlock'}
							</button>
						</div>
					{/if}
				</footer>
			</form>
		</div>
	</div>
{/if}

<style>
	.modal-backdrop {
		position: fixed;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		background: rgba(0, 0, 0, 0.6);
		z-index: 4000;
		display: grid;
		place-items: center;
	}
	.modal-content {
		background: var(--sp-bg-modal, #ffffff);
		color: var(--sp-text-main, #1a1a1a);
		border-radius: 8px;
		width: min(90%, 400px);
		display: flex;
		flex-direction: column;
		border: 1px solid var(--sp-border-main, #d1d5db);
	}
	header {
		padding: 1rem 1.5rem;
		display: flex;
		justify-content: space-between;
		align-items: center;
		border-bottom: 1px solid var(--sp-border-main, #d1d5db);
	}
	h2 {
		margin: 0;
		font-size: 1.25rem;
	}
	.close-btn {
		background: none;
		border: none;
		font-size: 1.5rem;
		cursor: pointer;
		color: var(--sp-text-muted, #6b7280);
	}

	.form-body {
		padding: 1.5rem;
	}

	footer {
		padding: 1rem 1.5rem;
		border-top: 1px solid var(--sp-border-main, #d1d5db);
		display: flex;
		justify-content: flex-end;
		gap: 1rem;
		background: var(--sp-bg-header, #f9fafb);
		border-radius: 0 0 8px 8px;
	}

	.description {
		color: #6c757d;
		font-size: 0.9rem;
		margin-top: 0;
		margin-bottom: 1.5rem;
	}

	.input-group {
		margin-bottom: 1rem;
	}
	label {
		display: block;
		margin-bottom: 0.5rem;
		font-weight: 500;
		font-size: 0.9rem;
	}
	input {
		width: 100%;
		padding: 0.6rem;
		border: 1px solid var(--sp-border-main, #d1d5db);
		background-color: var(--sp-bg-input, #ffffff);
		color: var(--sp-text-main, #1a1a1a);
		border-radius: 4px;
		box-sizing: border-box;
	}

	.password-wrapper {
		position: relative;
		display: flex;
	}
	.password-wrapper input {
		padding-right: 2.5rem;
	}
	.toggle-btn {
		position: absolute;
		right: 0;
		top: 0;
		bottom: 0;
		background: none;
		border: none;
		cursor: pointer;
		padding: 0 0.5rem;
		font-size: 1.2rem;
		display: flex;
		align-items: center;
	}

	.error-message {
		color: #dc3545;
		font-size: 0.9rem;
		margin-top: 1rem;
	}
	.success-message {
		text-align: center;
		color: #28a745;
		padding: 1rem 0;
	}
	.success-message .icon {
		font-size: 2rem;
		display: block;
		margin-bottom: 0.5rem;
	}

	button {
		padding: 8px 16px;
		border-radius: 4px;
		border: none;
		font-weight: bold;
		cursor: pointer;
	}
	button[type='submit'] {
		background: var(--sp-color-accent, #2563eb);
		color: white;
	}
	button[type='submit']:disabled {
		background: #6c757d;
		cursor: not-allowed;
	}
	.secondary {
		background: var(--sp-color-secondary, #6b7280);
		color: white;
	}

	footer {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}
	.footer-left {
		display: flex;
		align-items: center;
	}
	.footer-right {
		display: flex;
		gap: 1rem;
	}
	.danger-link {
		background: none;
		border: none;
		color: #dc3545;
		cursor: pointer;
		font-size: 0.8rem;
		text-decoration: underline;
		padding: 0;
	}
	.danger-link:hover {
		color: #bd2130;
	}
</style>

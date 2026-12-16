<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { enhance, applyAction } from '$app/forms';
	import { env } from '$env/dynamic/public';
	const appName = env?.PUBLIC_APP_NAME || 'SvelteFrame';
	import { debugLog } from '$routes/svelteframe/lib/debug';

	let { data, form } = $props();
	let displayUsername = $state('');
	let displayRealName = $state('');
	let turnstileToken = $state('');
	let isSubmitting = $state(false);
	let turnstileError = $state(false);
	let widgetId = $state<string | null>(null);
	const turnstileEnabled = Boolean(env?.PUBLIC_TURNSTILE_SITE_KEY);

	function renderTurnstileWidget() {
		if (!turnstileEnabled) return true;
		const container = document.getElementById('turnstile-container');
		const turnstile = (window as any).turnstile;

		if (!container || !turnstile) return false;
		// Only render if empty to avoid duplicates
		if (container.innerHTML.trim() !== '') return true;
		try {
			widgetId = turnstile.render(container, {
				sitekey: env.PUBLIC_TURNSTILE_SITE_KEY || '',
				callback: (token: string) => {
					turnstileToken = token;
				},
				'error-callback': () => {
					turnstileError = true;
				}
			});
			debugLog('[Verify] Turnstile rendered: ' + widgetId);
			return true;
		} catch (e) {
			console.warn('[Verify] Turnstile render attempt failed:', e);
			return false;
		}
	}

	onMount(() => {
		displayUsername = data.username || '';
		// 1. Extract email from fragment if present (PII safety)
		if (window.location.hash) {
			const hashParams = new URLSearchParams(window.location.hash.substring(1));
			const fragmentUsername = hashParams.get('username');
			if (fragmentUsername) {
				displayUsername = fragmentUsername;
				debugLog(`[Verify] Using email from fragment: ${fragmentUsername}`);
			}
			const fragmentDisplayName = hashParams.get('displayName');
			if (fragmentDisplayName) {
				displayRealName = fragmentDisplayName;
				debugLog(`[Verify] Using displayName from fragment: ${fragmentDisplayName}`);
			}
		}

		// 2. Try to render immediately (layout may have loaded Turnstile already)
		if (!renderTurnstileWidget()) {
			// Not ready yet — listen for the shared layout's ready event
			const onReady = () => {
				renderTurnstileWidget();
				window.removeEventListener('turnstile:ready', onReady);
			};
			window.addEventListener('turnstile:ready', onReady);

			const onFailed = () => {
				console.error('[Verify] Turnstile failed to initialize.');
				turnstileError = true;
				window.removeEventListener('turnstile:failed', onFailed);
			};
			window.addEventListener('turnstile:failed', onFailed);
		}
	});

	onDestroy(() => {
		if (widgetId && (window as any).turnstile) {
			try {
				(window as any).turnstile.remove(widgetId);
				debugLog('[Verify] Turnstile widget removed');
			} catch (e) {
				console.error('[Verify] Failed to remove Turnstile widget:', e);
			}
		}
	});

	function handleSubmit() {
		isSubmitting = true;
	}
</script>

<svelte:head>
	<title>Verify Your Account | {appName}</title>
</svelte:head>

<div class="verify-container">
	<div class="verify-card">
		<h1>Verify Your Account</h1>

		{#if form?.error}
			<div class="error-msg">
				{form.error}
			</div>
		{/if}

		<p>
			Welcome, <strong>{displayRealName || displayUsername}</strong>!
			{#if data.email && data.email !== displayUsername}
				({data.email})
			{/if}
		</p>

		{#if turnstileError && turnstileEnabled}
			<div class="error-msg">Cloudflare verification failed to load. Reloading page...</div>
		{/if}

		<p class="instructions">
			Please click the button below to complete your account verification and proceed to set up your
			passkey.
		</p>

		<form
			method="POST"
			use:enhance={() => {
				handleSubmit();
				return async ({ result, update }) => {
					if (result.type === 'redirect') {
						// Persist the PII fragment to the next page
						const emailFragment = window.location.hash;
						if (emailFragment) {
							result.location += emailFragment;
						}
						applyAction(result);
					} else {
						// Handle errors or updates normally
						await update();
						isSubmitting = false;
					}
				};
			}}
		>
			<input type="hidden" name="token" value={data.token} />
			<input type="hidden" name="turnstileToken" value={turnstileToken} />

			{#if turnstileEnabled}
				<div id="turnstile-container" class="turnstile-wrapper"></div>
			{/if}

			<button
				type="submit"
				class="verify-btn"
				disabled={(turnstileEnabled && !turnstileToken) || isSubmitting}
			>
				{#if isSubmitting}
					Verifying...
				{:else}
					Verify My Account
				{/if}
			</button>
		</form>
	</div>
</div>

<style>
	.verify-container {
		display: flex;
		justify-content: center;
		align-items: center;
		min-height: 80vh;
		padding: 20px;
		background-color: #f8f9fa;
	}

	.verify-card {
		background: white;
		padding: 40px;
		border-radius: 12px;
		box-shadow: 0 4px 20px rgba(0, 0, 0, 0.1);
		max-width: 500px;
		width: 100%;
		text-align: center;
	}

	h1 {
		color: #1a1a1a;
		margin-bottom: 24px;
		font-size: 2rem;
	}

	p {
		color: #4a4a4a;
		line-height: 1.6;
		margin-bottom: 16px;
	}

	.instructions {
		background: #ebf5ff;
		padding: 16px;
		border-radius: 8px;
		color: #0056b3;
		font-size: 0.95rem;
		margin: 24px 0;
	}

	.turnstile-wrapper {
		display: flex;
		justify-content: center;
		margin-bottom: 24px;
	}

	.verify-btn {
		background-color: #007bff;
		color: white;
		border: none;
		padding: 14px 28px;
		font-size: 1.1rem;
		font-weight: 600;
		border-radius: 8px;
		cursor: pointer;
		transition:
			background-color 0.2s,
			transform 0.1s;
		width: 100%;
	}

	.verify-btn:hover:not(:disabled) {
		background-color: #0056b3;
	}

	.verify-btn:active:not(:disabled) {
		transform: scale(0.98);
	}

	.verify-btn:disabled {
		background-color: #ccc;
		cursor: not-allowed;
	}

	.error-msg {
		background-color: #fff5f5;
		color: #c53030;
		padding: 12px;
		border-radius: 6px;
		margin-bottom: 20px;
		border-left: 4px solid #c53030;
		text-align: left;
		font-size: 0.9rem;
	}
</style>

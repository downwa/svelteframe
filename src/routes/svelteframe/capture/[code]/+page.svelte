<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import DrawingCapture from '../../_components/DrawingCapture.svelte';
	import PhotoCapture from '../../_components/PhotoCapture.svelte';
	import { env } from '$env/dynamic/public';

	const appName = env?.PUBLIC_APP_NAME || 'SvelteFrame';

	let { data }: { data: { code: string; sessionConfig: any } } = $props();
	const config = $derived(data.sessionConfig);
	let result = $state<string | null>(null);
	let status = $state<'idle' | 'submitting' | 'success' | 'error'>('idle');
	let errorMessage = $state('');
	let captureRef: any = $state();

	// In case orientation changes, we might want to re-render the components slightly
	let orientationKey = $state(0);
	let lastWidth = 0;
	let lastHeight = 0;

	// Keepalive: ping the server every 2 minutes to prevent session expiry
	let keepaliveTimer: ReturnType<typeof setInterval> | null = null;

	onMount(() => {
		keepaliveTimer = setInterval(
			async () => {
				if (status === 'success') return;
				try {
					await fetch(`/svelteframe/api/capture/${data.code}`, { method: 'PATCH' });
				} catch {
					// suppress — network may be temporarily unavailable
				}
			},
			2 * 60 * 1000
		);
	});

	onDestroy(() => {
		if (keepaliveTimer) clearInterval(keepaliveTimer);
	});

	async function handleSubmit() {
		if (!result) return;

		status = 'submitting';
		errorMessage = '';

		try {
			// Notify server that upload has started so desktop UI updates status
			fetch(`/svelteframe/api/capture/${data.code}`, {
				method: 'PATCH',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ status: 'uploading' })
			}).catch(() => {});

			const response = await fetch(`/svelteframe/api/capture/${data.code}`, {
				method: 'PUT',
				headers: {
					'Content-Type': 'application/json'
				},
				body: JSON.stringify({ result })
			});

			const responseData = await response.json();

			if (!response.ok) {
				throw new Error(responseData.error || 'Failed to submit capture');
			}

			status = 'success';
		} catch (e: any) {
			console.error('Submit error:', e);
			status = 'error';
			errorMessage = e.message || 'An error occurred while communicating with the server.';
		}
	}

	function triggerFullscreen() {
		if (captureRef && typeof captureRef.openFullscreen === 'function') {
			captureRef.openFullscreen();
		}
	}
</script>

<svelte:head>
	<title>Capture - {appName}</title>
	<meta
		name="viewport"
		content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=0"
	/>
</svelte:head>

<div class="mobile-capture-page">
	<header class="header">
		<div class="header-left">
			<h2>{appName}</h2>
			<p class="subtitle">Secure Mobile Capture</p>
		</div>
		{#if config.type === 'drawing' && status !== 'success'}
			<button type="button" class="fs-trigger-btn" onclick={triggerFullscreen}>
				<span class="icon">⛶</span> Full Screen
			</button>
		{/if}
	</header>

	<main class="main-content">
		{#if status === 'success'}
			<div class="success-message">
				<div class="success-icon">✓</div>
				<h3>Capture Submitted!</h3>
				<p>Your data has been successfully sent to your computer.</p>
				<p class="sub-text">You can now close this window and return to your computer.</p>
			</div>
		{:else}
			{#if errorMessage}
				<div class="error-message">
					{errorMessage}
				</div>
			{/if}

			{#key orientationKey}
				<div class="capture-gutter">
					<div class="scroll-hint">↓ Drag outside the box to scroll ↓</div>
					<div class="capture-container">
						{#if config.type === 'drawing'}
							<DrawingCapture
								bind:this={captureRef}
								bind:value={result}
								fullHeight={true}
								{...config.props}
								onupdate={(e: { value: string }) => (result = e.value)}
							/>
						{:else if config.type === 'photo'}
							<PhotoCapture
								bind:this={captureRef}
								bind:value={result}
								fullHeight={true}
								{...config.props}
								onupdate={(e: { value: string }) => (result = e.value)}
							/>
						{:else if config.type === 'html'}
							<div class="html-container">
								{@html config.html}
							</div>
						{:else}
							<div class="error-message">Unknown capture type requested.</div>
						{/if}
					</div>
				</div>
			{/key}

			<div class="actions">
				<button
					class="submit-btn"
					onclick={handleSubmit}
					disabled={status === 'submitting' || !result}
				>
					{status === 'submitting' ? 'Sending...' : 'Submit'}
				</button>
			</div>
		{/if}
	</main>
</div>

<style>
	:global(html:has(.sp-layout), body:has(.sp-layout)) {
		margin: 0;
		padding: 0;
		width: 100%;
		min-height: 100dvh;
		overflow-x: hidden;
		overflow-y: auto;
		background-color: #f8fafc;
		-webkit-overflow-scrolling: touch;
	}

	.mobile-capture-page {
		display: flex;
		flex-direction: column;
		min-height: 100dvh;
		font-family:
			system-ui,
			-apple-system,
			BlinkMacSystemFont,
			'Segoe UI',
			Roboto,
			Oxygen,
			Ubuntu,
			Cantarell,
			'Open Sans',
			'Helvetica Neue',
			sans-serif;
	}

	.header {
		padding: 0.75rem 1rem;
		background: white;
		border-bottom: 1px solid #e2e8f0;
		display: flex;
		justify-content: space-between;
		align-items: center;
		flex-shrink: 0;
	}

	.header h2 {
		margin: 0;
		font-size: 1.1rem;
		color: #1e293b;
	}

	.subtitle {
		margin: 0;
		font-size: 0.75rem;
		color: #64748b;
	}

	.fs-trigger-btn {
		background: #f1f5f9;
		border: 1px solid #cbd5e0;
		color: #1e293b;
		padding: 8px 12px;
		border-radius: 6px;
		font-size: 0.85rem;
		font-weight: 600;
		display: flex;
		align-items: center;
		gap: 6px;
		cursor: pointer;
	}

	.main-content {
		flex: 1;
		display: flex;
		flex-direction: column;
		padding: 0; /* Removing padding here to let gutter handle it */
		overflow-y: auto;
		overflow-x: hidden;
		-webkit-overflow-scrolling: touch;
	}

	.capture-gutter {
		padding: 2.5rem 1.5rem; /* Large gutters for scrolling */
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.capture-container {
		min-height: 350px;
		display: flex;
		flex-direction: column;
		background: white;
		border-radius: 8px;
		box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
		overflow: visible;
		border: 1px solid #e2e8f0;
	}

	.scroll-hint {
		text-align: center;
		color: #94a3b8;
		font-size: 0.75rem;
		font-style: italic;
		margin-bottom: 0.5rem;
	}

	@media (orientation: landscape) {
		.capture-gutter {
			padding-left: 15vw;
			padding-right: 15vw;
		}
	}

	.html-container {
		padding: 1rem;
		overflow-y: auto;
	}

	.actions {
		padding: 1.5rem;
		padding-bottom: calc(1.5rem + env(safe-area-inset-bottom, 0px));
		flex-shrink: 0;
		background: #f8fafc;
		border-top: 1px solid #e2e8f0;
	}

	.submit-btn {
		width: 100%;
		padding: 1.1rem;
		background: #2563eb;
		color: white;
		border: none;
		border-radius: 12px;
		font-size: 1.1rem;
		font-weight: 600;
		cursor: pointer;
		box-shadow: 0 4px 6px -1px rgba(37, 99, 235, 0.2);
		transition: all 0.2s;
	}

	.submit-btn:disabled {
		background: #cbd5e0;
		color: #94a3b8;
		box-shadow: none;
		cursor: not-allowed;
	}

	.submit-btn:not(:disabled):active {
		background: #1d4ed8;
		transform: scale(0.98);
	}

	.error-message {
		background: #fee2e2;
		color: #991b1b;
		padding: 1rem;
		margin: 1rem;
		border-radius: 8px;
		font-size: 0.9rem;
		text-align: center;
	}

	.success-message {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		text-align: center;
		padding: 2rem;
	}

	.success-icon {
		width: 64px;
		height: 64px;
		background: #22c55e;
		color: white;
		border-radius: 50%;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 2rem;
		margin-bottom: 1.5rem;
	}

	.success-message h3 {
		margin: 0 0 0.5rem 0;
		color: #1e293b;
		font-size: 1.5rem;
	}

	.success-message p {
		margin: 0 0 1rem 0;
		color: #475569;
	}

	.sub-text {
		font-size: 0.9rem;
		color: #64748b !important;
	}
</style>

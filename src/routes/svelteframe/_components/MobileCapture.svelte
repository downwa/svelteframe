<script lang="ts">
	import { onDestroy } from 'svelte';
	import { fade } from 'svelte/transition';
	import QRCode from 'qrcode';

	let {
		type = 'drawing',
		props = {},
		html = '',
		qrLabel = 'Sign on your Mobile Device',
		qrInstruction = 'Scan the code below with your phone camera to sign.',
		oncapture,
		children
	} = $props<{
		type?: string;
		props?: Record<string, any>;
		html?: string;
		qrLabel?: string;
		qrInstruction?: string;
		oncapture?: (result: any) => void;
		children?: import('svelte').Snippet<[any]>;
	}>();

	let showQR = $state(false);
	let qrCodeDataUrl = $state('');
	let captureUrl = $state('');
	let sessionCode = $state('');
	let captureStage = $state<'waiting' | 'connected' | 'uploading' | 'completed'>('waiting');
	let bytesUploaded = $state(0);
	let pollInterval: any;
	let isPolling = false;

	function formatBytes(bytes: number): string {
		if (!bytes || bytes <= 0) return '0 B';
		const k = 1024;
		const sizes = ['B', 'KB', 'MB', 'GB'];
		const i = Math.floor(Math.log(bytes) / Math.log(k));
		return `${(bytes / Math.pow(k, i)).toFixed(1)} ${sizes[i]}`;
	}

	export async function startMobileCapture() {
		sessionCode = Math.random().toString(36).substring(2, 8).toUpperCase();
		captureUrl = `${window.location.origin}/svelteframe/capture/${sessionCode}`;

		try {
			captureStage = 'waiting';
			const res = await fetch(`/svelteframe/api/capture/${sessionCode}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ type, props, html })
			});
			if (!res.ok) throw new Error('Failed to create capture session');

			qrCodeDataUrl = await QRCode.toDataURL(captureUrl, {
				width: 256,
				margin: 2,
				color: { dark: '#000000', light: '#ffffff' }
			});

			showQR = true;
			startPolling();
		} catch (e) {
			console.error('Failed to initiate mobile capture:', e);
			alert('Could not start mobile capture. Please try again.');
		}
	}

	function startPolling() {
		if (isPolling) return;
		isPolling = true;
		pollInterval = setInterval(async () => {
			try {
				const res = await fetch(`/svelteframe/api/capture/${sessionCode}`);
				if (res.ok) {
					const data = await res.json();
					if (data.status) {
						captureStage = data.status;
					}
					if (data.bytesUploaded !== undefined) {
						bytesUploaded = data.bytesUploaded;
					}
					if (data.result !== undefined && data.result !== null) {
						captureStage = 'completed';
						stopPolling();
						showQR = false;
						const codeToDelete = sessionCode;
						oncapture?.(data.result);
						// Clean up server session explicitly after receiving and consuming result
						fetch(`/svelteframe/api/capture/${codeToDelete}`, { method: 'DELETE' }).catch(() => {});
					}
				} else if (res.status === 404 && captureStage !== 'completed') {
					stopPolling();
					showQR = false;
					alert('Mobile capture session expired. Please try again.');
				}
			} catch (e) {
				console.debug('Polling error (suppressed):', e);
			}
		}, 3000);
	}

	function stopPolling() {
		isPolling = false;
		if (pollInterval) clearInterval(pollInterval);
	}

	function closeQR() {
		showQR = false;
		stopPolling();
	}

	onDestroy(() => {
		stopPolling();
	});
</script>

{#if children}
	{@render children(startMobileCapture)}
{/if}

{#if showQR}
	<div
		class="qr-modal-overlay"
		transition:fade={{ duration: 200 }}
		onclick={closeQR}
		onkeydown={(e) => e.key === 'Escape' && closeQR()}
		role="button"
		tabindex="-1"
		aria-label="Close QR Modal"
	>
		<!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
		<div class="qr-modal-content" onclick={(e) => e.stopPropagation()} role="presentation">
			<h3>{qrLabel}</h3>
			<p>{qrInstruction}</p>

			<div class="qr-code-wrapper">
				{#if qrCodeDataUrl}
					<img src={qrCodeDataUrl} alt="QR Code" />
					<a href={captureUrl} target="_blank" rel="noopener" class="capture-url">{captureUrl}</a>
				{:else}
					<div class="qr-placeholder">Generating...</div>
				{/if}
			</div>

			<div class="qr-status {captureStage}">
				<span class="pulse {captureStage}"></span>
				{#if captureStage === 'waiting'}
					Waiting for mobile device...
				{:else if captureStage === 'connected'}
					Mobile device connected! Capturing...
				{:else if captureStage === 'uploading'}
					Sending capture data from mobile device... {bytesUploaded > 0
						? `(${formatBytes(bytesUploaded)})`
						: ''}
				{:else if captureStage === 'completed'}
					Data received! Processing...
				{/if}
			</div>

			<button type="button" class="close-modal-btn" onclick={closeQR}>Cancel</button>
		</div>
	</div>
{/if}

<style>
	.qr-modal-overlay {
		position: fixed;
		top: 0;
		left: 0;
		right: 0;
		bottom: 0;
		background: rgba(0, 0, 0, 0.7);
		z-index: 99999;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 1rem;
	}
	.qr-modal-content {
		background: #fff;
		padding: 2rem;
		border-radius: 12px;
		text-align: center;
		max-width: 400px;
		width: 100%;
		box-shadow:
			0 20px 25px -5px rgba(0, 0, 0, 0.1),
			0 10px 10px -5px rgba(0, 0, 0, 0.04);
	}
	.qr-modal-content h3 {
		margin: 0 0 0.5rem 0;
		font-size: 1.25rem;
		color: #1a202c;
	}
	.qr-modal-content p {
		margin: 0 0 1.5rem 0;
		color: #4a5568;
		font-size: 0.95rem;
	}
	.qr-code-wrapper {
		background: #f7fafc;
		border: 1px solid #e2e8f0;
		border-radius: 8px;
		padding: 1.5rem;
		display: inline-block;
		margin-bottom: 1.5rem;
		min-width: 256px;
		min-height: 256px;
	}
	.qr-code-wrapper img {
		max-width: 100%;
		display: block;
	}
	.capture-url {
		display: block;
		margin-top: 0.6rem;
		font-size: 0.7rem;
		color: #4a5568;
		word-break: break-all;
		text-decoration: underline;
		opacity: 0.75;
	}
	.qr-placeholder {
		height: 256px;
		display: flex;
		align-items: center;
		justify-content: center;
		color: #a0aec0;
	}
	.qr-status {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.5rem;
		color: #4a5568;
		font-size: 0.9rem;
		margin-bottom: 1.5rem;
	}
	.pulse {
		width: 10px;
		height: 10px;
		background: #3182ce;
		border-radius: 50%;
		animation: pulse 1.5s infinite;
		flex-shrink: 0;
	}
	.pulse.connected {
		background: #d97706; /* warm amber */
		box-shadow: 0 0 0 0 rgba(217, 119, 6, 0.7);
	}
	.pulse.uploading {
		background: #2563eb; /* vibrant blue */
		box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.7);
	}
	.pulse.completed {
		background: #16a34a; /* vibrant green */
		box-shadow: 0 0 0 0 rgba(22, 163, 74, 0.7);
	}
	.qr-status.connected {
		color: #b45309;
		font-weight: 600;
	}
	.qr-status.uploading {
		color: #1d4ed8;
		font-weight: 600;
	}
	.qr-status.completed {
		color: #15803d;
		font-weight: 600;
	}
	@keyframes pulse {
		0% {
			transform: scale(0.95);
			box-shadow: 0 0 0 0 rgba(49, 130, 206, 0.7);
		}
		70% {
			transform: scale(1);
			box-shadow: 0 0 0 6px rgba(49, 130, 206, 0);
		}
		100% {
			transform: scale(0.95);
			box-shadow: 0 0 0 0 rgba(49, 130, 206, 0);
		}
	}
	.close-modal-btn {
		width: 100%;
		padding: 0.75rem;
		background: #edf2f7;
		color: #4a5568;
		border: none;
		border-radius: 6px;
		font-weight: 500;
		font-size: 1rem;
		cursor: pointer;
		transition: background-color 0.2s;
	}
	.close-modal-btn:hover {
		background: #e2e8f0;
	}
</style>

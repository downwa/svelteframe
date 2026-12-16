<!-- src/routes/svelteframe/_components/PortalOverlay.svelte -->
<script lang="ts">
	import { portalOverlayUrl } from '../lib/portalOverlay';
	import { fade, scale } from 'svelte/transition';
	import { browser } from '$app/environment';
	import { onMount } from 'svelte';

	function closeOverlay() {
		portalOverlayUrl.set(null);
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			closeOverlay();
		}
	}

	$: if (browser) {
		if ($portalOverlayUrl) {
			document.body.classList.add('portal-overlay-open');
		} else {
			document.body.classList.remove('portal-overlay-open');
		}
	}
</script>

<svelte:window on:keydown={handleKeydown} />

{#if $portalOverlayUrl}
	<!-- svelte-ignore a11y-click-events-have-key-events -->
	<!-- svelte-ignore a11y-no-static-element-interactions -->
	<div
		class="portal-overlay-backdrop"
		transition:fade={{ duration: 200 }}
		on:click|self={closeOverlay}
	>
		<div class="portal-overlay-container" transition:scale={{ duration: 300, start: 0.95 }}>
			<div class="portal-overlay-header">
				<button class="portal-overlay-close" on:click={closeOverlay} aria-label="Close Portal">
					<svg
						xmlns="http://www.w3.org/2000/svg"
						width="24"
						height="24"
						fill="none"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
						stroke-linejoin="round"
					>
						<line x1="18" y1="6" x2="6" y2="18"></line>
						<line x1="6" y1="6" x2="18" y2="18"></line>
					</svg>
				</button>
			</div>
			<div class="portal-overlay-content">
				<iframe
					src={$portalOverlayUrl}
					title="Portal Dashboard"
					class="portal-overlay-iframe"
					frameborder="0"
				></iframe>
			</div>
		</div>
	</div>
{/if}

<style>
	:global(body.portal-overlay-open) {
		overflow: hidden;
	}

	.portal-overlay-backdrop {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.4);
		backdrop-filter: blur(8px);
		-webkit-backdrop-filter: blur(8px);
		z-index: 2000;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 2.5vh;
	}

	.portal-overlay-container {
		width: 95vw;
		height: 95vh;
		background: white;
		border-radius: 12px;
		box-shadow: 0 20px 50px rgba(0, 0, 0, 0.3);
		display: flex;
		flex-direction: column;
		overflow: hidden;
		position: relative;
	}

	.portal-overlay-header {
		position: absolute;
		top: 15px;
		right: 15px;
		z-index: 2001;
	}

	.portal-overlay-close {
		background: rgba(255, 255, 255, 0.8);
		border: 1px solid rgba(0, 0, 0, 0.1);
		color: #333;
		padding: 8px;
		border-radius: 50%;
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		transition: all 0.2s ease;
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
	}

	.portal-overlay-close:hover {
		background: white;
		transform: scale(1.1);
		box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
	}

	.portal-overlay-content {
		flex: 1;
		width: 100%;
		height: 100%;
	}

	.portal-overlay-iframe {
		width: 100%;
		height: 100%;
		border: none;
	}
</style>

<script lang="ts">
	import { onMount, createEventDispatcher } from 'svelte';

	export let title = 'Tool';
	export let initialX = 100;
	export let initialY = 100;
	export let width = 300;
	export let height = 400;
	export let visible = true;
	export let zIndex = 1100;
	export let fitContent = false;

	const dispatch = createEventDispatcher();

	let windowEl: HTMLElement;
	let isDragging = false;
	let isResizing = false;
	let startX = 0;
	let startY = 0;
	let startWidth = 0;
	let startHeight = 0;
	let currentX = initialX;
	let currentY = initialY;
	let currentWidth = width;
	let currentHeight = height;
	let isMobile = false;
	let isBackdropMouseDown = false;

	onMount(() => {
		checkMobile();
		window.addEventListener('resize', checkMobile);
		return () => window.removeEventListener('resize', checkMobile);
	});

	function checkMobile() {
		isMobile = window.innerWidth < 600;
		if (isMobile) {
			// Full-screen on mobile
			currentX = 0;
			currentY = 0;
			currentWidth = window.innerWidth;
			currentHeight = window.innerHeight;
		} else {
			// Center on desktop, clamped to viewport
			currentWidth = Math.min(width, window.innerWidth - 40);
			currentHeight = Math.min(height, window.innerHeight - 40);
			currentX = Math.max(0, Math.min(initialX, window.innerWidth - currentWidth - 20));
			currentY = Math.max(0, Math.min(initialY, window.innerHeight - currentHeight - 20));
		}
	}

	// --- Mouse dragging ---
	function handleMouseDown(e: MouseEvent) {
		if ((e.target as HTMLElement).closest('.window-controls')) return;
		if (isMobile) return; // No drag on mobile full-screen mode
		isDragging = true;
		startX = e.clientX - currentX;
		startY = e.clientY - currentY;
		window.addEventListener('mousemove', handleMouseMove);
		window.addEventListener('mouseup', handleMouseUp);
	}

	function handleMouseMove(e: MouseEvent) {
		if (isDragging) {
			currentX = Math.max(0, Math.min(e.clientX - startX, window.innerWidth - currentWidth));
			currentY = Math.max(0, Math.min(e.clientY - startY, window.innerHeight - 40));
		}
	}

	function handleMouseUp() {
		isDragging = false;
		window.removeEventListener('mousemove', handleMouseMove);
		window.removeEventListener('mouseup', handleMouseUp);
	}

	// --- Touch dragging ---
	function handleTouchStart(e: TouchEvent) {
		if ((e.target as HTMLElement).closest('.window-controls')) return;
		if (isMobile) return;
		const touch = e.touches[0];
		isDragging = true;
		startX = touch.clientX - currentX;
		startY = touch.clientY - currentY;
		window.addEventListener('touchmove', handleTouchMove, { passive: false });
		window.addEventListener('touchend', handleTouchEnd);
	}

	function handleTouchMove(e: TouchEvent) {
		if (isDragging) {
			e.preventDefault();
			const touch = e.touches[0];
			currentX = Math.max(0, Math.min(touch.clientX - startX, window.innerWidth - currentWidth));
			currentY = Math.max(0, Math.min(touch.clientY - startY, window.innerHeight - 40));
		}
	}

	function handleTouchEnd() {
		isDragging = false;
		window.removeEventListener('touchmove', handleTouchMove);
		window.removeEventListener('touchend', handleTouchEnd);
	}

	// --- Mouse resizing ---
	function handleResizeStart(e: MouseEvent) {
		if (isMobile) return;
		e.preventDefault();
		isResizing = true;
		startX = e.clientX;
		startY = e.clientY;
		startWidth = currentWidth;
		startHeight = currentHeight;
		window.addEventListener('mousemove', handleResizeMove);
		window.addEventListener('mouseup', handleResizeEnd);
	}

	function handleResizeMove(e: MouseEvent) {
		if (isResizing) {
			currentWidth = Math.max(200, startWidth + (e.clientX - startX));
			currentHeight = Math.max(100, startHeight + (e.clientY - startY));
		}
	}

	function handleResizeEnd() {
		isResizing = false;
		window.removeEventListener('mousemove', handleResizeMove);
		window.removeEventListener('mouseup', handleResizeEnd);
	}

	function close() {
		dispatch('close');
	}

	$: isInteracting = isDragging || isResizing;
</script>

{#if isInteracting}
	<div class="global-overlay"></div>
{/if}

{#if visible}
	<div
		class="backdrop"
		on:mousedown={(e) => e.target === e.currentTarget && (isBackdropMouseDown = true)}
		on:mouseup={(e) => {
			if (isBackdropMouseDown && e.target === e.currentTarget) close();
			isBackdropMouseDown = false;
		}}
		role="presentation"
	></div>
	<div
		class="floating-window"
		class:mobile={isMobile}
		class:fit-content={fitContent}
		bind:this={windowEl}
		style={isMobile
			? ''
			: fitContent
				? 'position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); width: fit-content; height: fit-content; max-width: 90vw; max-height: 90vh;'
				: `left: ${currentX}px; top: ${currentY}px; width: ${currentWidth}px; height: ${currentHeight}px;`}
		style:z-index={zIndex}
		on:mousedown={() => dispatch('focus')}
		role="dialog"
		tabindex="-1"
		aria-label={title}
	>
		<div
			class="window-header"
			on:mousedown={handleMouseDown}
			on:touchstart|passive={handleTouchStart}
			role="button"
			tabindex="-1"
			on:keydown={() => {}}
		>
			<span class="window-title">{title}</span>
			<div class="window-controls">
				<button on:click={close} title="Close">×</button>
			</div>
		</div>
		<div class="window-content">
			<slot />
		</div>
		{#if !isMobile}
			<div
				class="resize-handle"
				on:mousedown={handleResizeStart}
				role="button"
				tabindex="-1"
				on:keydown={() => {}}
				aria-label="Resize window"
			></div>
		{/if}
	</div>
{/if}

<style>
	.backdrop {
		position: fixed;
		top: 0;
		left: 0;
		width: 100vw;
		height: 100vh;
		background: rgba(0, 0, 0, 0.4);
		z-index: 1099;
	}
	.floating-window {
		position: fixed;
		background: var(--sp-bg-sidebar, #1e1e1e);
		border: 1px solid var(--sp-border-main, #333);
		box-shadow: 0 4px 15px rgba(0, 0, 0, 0.5);
		display: flex;
		flex-direction: column;
		border-radius: 6px;
		user-select: none;
	}
	.floating-window.mobile {
		border-radius: 0;
		border: none;
		top: 0 !important;
		left: 0 !important;
		width: 100% !important;
		height: 100% !important;
		inset: 0 !important;
	}
	.window-header {
		background: var(--sp-bg-header, #2a2d2e);
		padding: 8px 12px;
		cursor: move;
		display: flex;
		justify-content: space-between;
		align-items: center;
		border-bottom: 1px solid var(--sp-border-main, #333);
		color: var(--sp-text-main, #eee);
		flex-shrink: 0;
	}
	.mobile .window-header {
		cursor: default;
		padding: 10px 14px;
	}
	.window-title {
		font-weight: bold;
		font-size: 0.9rem;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		flex: 1;
		min-width: 0;
		margin-right: 8px;
	}
	.window-controls {
		flex-shrink: 0;
	}
	.window-controls button {
		background: none;
		border: none;
		color: #aaa;
		cursor: pointer;
		font-size: 1.4rem;
		line-height: 1;
		padding: 4px 8px;
	}
	.mobile .window-controls button {
		font-size: 1.6rem;
		padding: 6px 10px;
	}
	.window-controls button:hover {
		color: white;
	}
	.window-content {
		flex: 1;
		display: flex;
		flex-direction: column;
		overflow: hidden;
		background: var(--sp-bg-main, #1e1e1e);
		position: relative;
	}

	.resize-handle {
		position: absolute;
		right: 0;
		bottom: 0;
		width: 15px;
		height: 15px;
		cursor: nwse-resize;
		z-index: 10;
		background: linear-gradient(135deg, transparent 50%, #555 50%);
		border-radius: 0 0 6px 0;
	}
	.global-overlay {
		position: fixed;
		top: 0;
		left: 0;
		width: 100vw;
		height: 100vh;
		z-index: 9999;
		cursor: inherit;
		background: transparent;
	}
</style>

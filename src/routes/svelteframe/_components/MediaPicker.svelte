<script lang="ts">
	import { onMount, createEventDispatcher } from 'svelte';
	import MediaLibrary from './MediaLibrary.svelte';

	export let title = 'Media Library';
	export let initialX = 50;
	export let initialY = 50;
	export let width = 900;
	export let height = 800; // Increased from 600
	export let allowedTypes: 'image' | 'document' | 'any' = 'any';

	const dispatch = createEventDispatcher();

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

	onMount(() => {
		// Clamp to viewport
		currentWidth = Math.min(width, window.innerWidth - 40);
		currentHeight = Math.min(height, window.innerHeight - 40);
		currentX = Math.max(20, (window.innerWidth - currentWidth) / 2);
		currentY = Math.max(20, (window.innerHeight - currentHeight) / 2);
	});

	function handleMouseDown(e: MouseEvent) {
		if (
			(e.target as HTMLElement).closest('.window-content') ||
			(e.target as HTMLElement).closest('.btn-close')
		)
			return;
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

	function handleResizeStart(e: MouseEvent) {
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
			currentWidth = Math.max(400, startWidth + (e.clientX - startX));
			currentHeight = Math.max(300, startHeight + (e.clientY - startY));
		}
	}

	function handleResizeEnd() {
		isResizing = false;
		window.removeEventListener('mousemove', handleResizeMove);
		window.removeEventListener('mouseup', handleResizeEnd);
	}

	function handleSelect(e: CustomEvent) {
		dispatch('select', e.detail);
		dispatch('close');
	}
</script>

<div class="picker-overlay" on:mousedown={() => dispatch('close')} role="presentation">
	<div
		class="picker-dialog"
		style="left: {currentX}px; top: {currentY}px; width: {currentWidth}px; height: {currentHeight}px;"
		on:mousedown|stopPropagation
		role="dialog"
		aria-labelledby="picker-title"
		tabindex="-1"
	>
		<header
			class="picker-header"
			on:mousedown={handleMouseDown}
			role="button"
			tabindex="-1"
			id="picker-title"
		>
			<span class="title">{title}</span>
			<button class="btn-close" on:click={() => dispatch('close')} aria-label="Close">×</button>
		</header>

		<div class="window-content">
			<MediaLibrary selectMode={true} {allowedTypes} on:select={handleSelect} />
		</div>

		<div
			class="resize-handle"
			on:mousedown={handleResizeStart}
			role="button"
			aria-label="Resize"
			tabindex="-1"
		></div>
	</div>
</div>

<style>
	.picker-overlay {
		position: fixed;
		top: 0;
		left: 0;
		width: 100vw;
		height: 100vh;
		background: rgba(0, 0, 0, 0.4);
		z-index: 9000;
		backdrop-filter: blur(2px);
	}

	.picker-dialog {
		position: absolute;
		background: #fff;
		border-radius: 8px;
		box-shadow: 0 10px 30px rgba(0, 0, 0, 0.3);
		display: flex;
		flex-direction: column;
		overflow: hidden;
		border: 1px solid #ccc;
	}

	.picker-header {
		padding: 0.8rem 1rem;
		background: #2a2d2e;
		color: #fff;
		cursor: move;
		display: flex;
		justify-content: space-between;
		align-items: center;
		user-select: none;
	}

	.title {
		font-weight: bold;
		font-size: 0.9rem;
	}

	.btn-close {
		background: none;
		border: none;
		color: #aaa;
		font-size: 1.5rem;
		cursor: pointer;
		line-height: 1;
	}
	.btn-close:hover {
		color: #fff;
	}

	.window-content {
		flex: 1;
		overflow: hidden;
		background: #fff;
	}

	.resize-handle {
		position: absolute;
		right: 0;
		bottom: 0;
		width: 16px;
		height: 16px;
		cursor: nwse-resize;
		background: linear-gradient(135deg, transparent 50%, #888 50%);
	}
</style>

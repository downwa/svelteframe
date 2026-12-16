<script lang="ts">
	import { onMount, onDestroy, tick } from 'svelte';
	import { fade } from 'svelte/transition';
	import { fitSnapshotToContainer } from '../lib/client/signatureUtils';

	let {
		value = $bindable(''),
		thumbValue = $bindable(''),
		readonly = false,
		height = '200px',
		fullHeight = false,
		hideControls = false,
		onupdate
	} = $props<{
		value?: string;
		thumbValue?: string;
		readonly?: boolean;
		height?: string;
		fullHeight?: boolean;
		hideControls?: boolean;
		onupdate?: (e: { value: string; thumb?: string }) => void;
	}>();

	let container: HTMLElement | undefined = $state();
	let lc: any = $state();
	let canvasReady = $state(false);
	let isInternalUpdate = false;
	let lastLoadedValue = $state('');
	let uniqueId = 'sig-dc-' + Math.random().toString(36).substring(2, 11);
	let isSamsung = $state(false);

	let isDesktop = $state(true);
	let isPortrait = $state(false);

	// Fullscreen state
	let showFullscreen = $state(false);
	let fsContainer: HTMLElement | undefined = $state();
	let fsLc: any = $state();

	function checkOrientation() {
		if (typeof window === 'undefined') return;
		isPortrait = window.innerHeight > window.innerWidth;

		if (lc && typeof lc.respondToResize === 'function') {
			setTimeout(() => {
				lc.respondToResize();
				if (lc.repaint) lc.repaint();
			}, 200);
		}
	}

	onMount(async () => {
		if (typeof window === 'undefined') return;

		if (!(window as any).LC) {
			await new Promise((resolve, reject) => {
				const script = document.createElement('script');
				script.src = '/svelteframe/literallycanvas-bundle.js';
				script.onload = () => resolve(null);
				script.onerror = reject;
				document.head.appendChild(script);
			});
		}

		const tryInit = () => {
			const LC = (window as any).LC;
			if (container && LC) {
				lc = new LC.LiterallyCanvas(container, {
					imageSize: { width: 1200, height: 400 },
					backgroundColor: '#ffffff',
					primaryColor: '#000',
					tools: [LC.Pencil].filter(Boolean),
					defaultStrokeWidth: 5,
					strokeWidths: [3, 5, 7, 10],
					imageURLPrefix: '',
					toolbarPosition: 'hidden'
				});

				if (LC.Pencil) {
					const pencil = new LC.Pencil(lc);
					lc.setTool(pencil);
				}

				const removeSelectors = [
					'.lc-controls',
					'.lc-picker',
					'.lc-options',
					'.toolbar-at-top',
					'.toolbar-at-bottom'
				];
				removeSelectors.forEach((sel) => {
					container?.querySelectorAll(sel).forEach((el: Element) => el.remove());
				});

				setTimeout(() => {
					window.dispatchEvent(new Event('resize'));
					if (lc && typeof lc.respondToResize === 'function') {
						lc.respondToResize();
					}
				}, 200);

				function generateThumb() {
					if (!lc) return '';
					try {
						const canvas = lc.getCanvas();
						const thumbCanvas = document.createElement('canvas');
						// Larger thumbnail for better clarity: 400x133
						thumbCanvas.width = 400;
						thumbCanvas.height = 133;
						const ctx = thumbCanvas.getContext('2d');
						if (ctx) {
							ctx.fillStyle = '#ffffff';
							ctx.fillRect(0, 0, 400, 133);
							ctx.drawImage(canvas, 0, 0, 400, 133);
							return thumbCanvas.toDataURL('image/webp', 0.7); // Higher quality
						}
					} catch (e) {}
					return '';
				}

				lc.on('drawingChange', () => {
					if (!readonly && canvasReady && !isInternalUpdate) {
						try {
							const snapshot = lc.getSnapshot();
							const snapshotStr = JSON.stringify(snapshot);
							const thumb = generateThumb();

							if (snapshotStr !== value && snapshot.shapes && snapshot.shapes.length > 0) {
								lastLoadedValue = snapshotStr;
								thumbValue = thumb;
								onupdate?.({ value: snapshotStr, thumb });
							} else if (snapshotStr !== value && snapshot.shapes && snapshot.shapes.length === 0) {
								lastLoadedValue = '';
								thumbValue = '';
								onupdate?.({ value: '', thumb: '' });
							}
						} catch (e) {
							console.error('DrawingCapture: Failed to get snapshot:', e);
						}
					}
				});

				if (value && value.length > 10) {
					isInternalUpdate = true;
					try {
						if (value.startsWith('{')) {
							const tw = container?.clientWidth || 1200;
							const th = container?.clientHeight || 400;
							const snap = fitSnapshotToContainer(JSON.parse(value), tw, th);
							lc.loadSnapshot(snap);
						} else if (value.startsWith('data:image')) {
							lc.loadSnapshot({
								imageSize: { width: 1200, height: 400 },
								shapes: [
									{
										className: 'Image',
										data: { x: 0, y: 0, url: value, width: 1200, height: 400 },
										id: 'initial'
									}
								]
							});
						}
						if (lc.respondToResize) lc.respondToResize();
						if (lc.repaint) lc.repaint();
						lastLoadedValue = value;
					} catch (e) {
						console.error('DrawingCapture: Error loading signature:', e);
					}
					setTimeout(() => {
						isInternalUpdate = false;
					}, 500);
				}

				canvasReady = true;
			} else if (container) {
				setTimeout(tryInit, 100);
			}
		};

		tryInit();

		isSamsung = /SamsungBrowser/i.test(navigator.userAgent);
		isDesktop = !/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
			navigator.userAgent
		);

		checkOrientation();
		if (typeof window !== 'undefined') {
			window.addEventListener('resize', checkOrientation);
		}
	});

	onDestroy(() => {
		if (typeof window !== 'undefined') {
			window.removeEventListener('resize', checkOrientation);
		}
	});

	export function clear() {
		if (lc && !readonly) {
			lc.clear();
			value = '';
			lastLoadedValue = '';
			onupdate?.({ value: '' });
		}
	}

	export async function openFullscreen() {
		showFullscreen = true;
		await tick();
		setTimeout(initFullscreenLC, 150);
	}

	function initFullscreenLC() {
		const LC = (window as any).LC;
		if (fsContainer && LC) {
			fsLc = new LC.LiterallyCanvas(fsContainer, {
				imageSize: { width: 1200, height: 400 },
				backgroundColor: '#ffffff',
				primaryColor: '#000',
				tools: [LC.Pencil].filter(Boolean),
				defaultStrokeWidth: 4,
				strokeWidths: [2, 4, 6, 10],
				imageURLPrefix: ''
			});

			if (LC.Pencil) {
				const pencil = new LC.Pencil(fsLc);
				fsLc.setTool(pencil);
			}

			if (typeof fsLc.respondToSizeChange === 'function') {
				fsLc.respondToSizeChange();
			}

			if (value && value.length > 10) {
				try {
					if (value.startsWith('{')) {
						const tw = fsContainer?.clientWidth || 1000;
						const th = fsContainer?.clientHeight || 500;
						const snap = fitSnapshotToContainer(JSON.parse(value), tw, th);
						fsLc.loadSnapshot(snap);
					}
				} catch (e) {
					console.error('fsLc load error:', e);
				}
			}

			setTimeout(() => {
				if (typeof fsLc.respondToSizeChange === 'function') {
					fsLc.respondToSizeChange();
				}
				fsLc.repaintAllLayers();
			}, 200);
		}
	}

	function saveFullscreen() {
		if (fsLc) {
			const snapshot = fsLc.getSnapshot();
			if (snapshot && snapshot.shapes.length > 0) {
				const snapshotStr = JSON.stringify(snapshot);
				value = snapshotStr;
				onupdate?.({ value: snapshotStr });
			}
		}
		showFullscreen = false;

		setTimeout(() => {
			if (lc) {
				if (lc.respondToResize) lc.respondToResize();
				if (lc.repaint) lc.repaint();
			}
			if (typeof window !== 'undefined') {
				window.dispatchEvent(new Event('resize'));
			}
		}, 100);
	}

	$effect(() => {
		if (
			lc &&
			canvasReady &&
			value &&
			value.length > 10 &&
			!isInternalUpdate &&
			value !== lastLoadedValue
		) {
			isInternalUpdate = true;
			try {
				if (value.startsWith('{')) {
					const tw = container?.clientWidth || 600;
					const th = container?.clientHeight || 200;
					if (tw > 10 && th > 10) {
						const snap = fitSnapshotToContainer(JSON.parse(value), tw, th);
						lc.loadSnapshot(snap);
					}
				} else if (value.startsWith('data:image')) {
					lc.loadSnapshot({
						imageSize: { width: 1200, height: 400 },
						shapes: [
							{
								className: 'Image',
								data: { x: 0, y: 0, url: value, width: 1200, height: 400 },
								id: 'initial'
							}
						]
					});
				}
				if (lc.repaint) lc.repaint();
				if (lc.respondToResize) lc.respondToResize();
				lastLoadedValue = value;
			} catch (e) {
				console.error('DrawingCapture: Reactive load error:', e);
			}
			setTimeout(() => {
				isInternalUpdate = false;
			}, 500);
		}
	});
</script>

{#if isSamsung}
	<svg style="position: absolute; width: 0; height: 0;" aria-hidden="true">
		<filter id="re-invert">
			<feComponentTransfer>
				<feFuncR type="table" tableValues="1 0" />
				<feFuncG type="table" tableValues="1 0" />
				<feFuncB type="table" tableValues="1 0" />
			</feComponentTransfer>
		</filter>
	</svg>
{/if}

<div class="drawing-capture-container" class:readonly class:full-height={fullHeight}>
	{#if !canvasReady}
		<div class="loading">Loading Signature Pad...</div>
	{/if}
	<div class="signature-canvas-wrapper">
		{#if canvasReady}
			<div class="samsung-bg-workaround" class:samsung-invert={isSamsung}></div>
		{/if}
		<div
			id={uniqueId}
			bind:this={container}
			class="literally-container literally"
			class:full-width={!isDesktop}
			class:full-height={fullHeight}
			style="height: {fullHeight ? 'auto' : height}; z-index: 1;"
		></div>
	</div>

	{#if isPortrait}
		<div class="rotate-hint" transition:fade>
			<span class="icon">🔄</span> Please rotate your device for wider signing area.
		</div>
	{/if}

	{#if !readonly && !hideControls}
		<div class="controls">
			<div class="left-controls">
				<button type="button" class="link-btn" onclick={openFullscreen}> full screen </button>
			</div>
			<div class="right-controls">
				<button type="button" class="clear-btn" onclick={clear}>Clear Signature</button>
			</div>
		</div>
	{/if}

	{#if showFullscreen}
		<div class="fs-modal-overlay" transition:fade={{ duration: 200 }}>
			<div class="fs-modal-content">
				<header class="fs-header">
					<h3>Sign Full Screen</h3>
					<div class="header-btns">
						<button type="button" class="fs-clear-btn" onclick={() => fsLc && fsLc.clear()}
							>Clear</button
						>
						<button type="button" class="fs-cancel-btn" onclick={() => (showFullscreen = false)}
							>Cancel</button
						>
						<button type="button" class="fs-save-btn" onclick={saveFullscreen}
							>Save &amp; Close</button
						>
					</div>
				</header>
				<div class="signature-canvas-wrapper" style="flex: 1; display: flex;">
					{#if fsContainer}
						<div class="samsung-bg-workaround" class:samsung-invert={isSamsung}></div>
					{/if}
					<div
						class="fs-canvas-container literally"
						bind:this={fsContainer}
						style="z-index: 1;"
					></div>
				</div>
			</div>
		</div>
	{/if}
</div>

<style>
	.drawing-capture-container {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		width: 100% !important;
	}
	.drawing-capture-container.full-height {
		height: 100%;
		flex: 1;
	}
	.signature-canvas-wrapper {
		position: relative;
		width: 100%;
		display: flex;
		flex-direction: column;
	}
	.samsung-bg-workaround {
		position: absolute;
		inset: 0;
		background-color: #ffffff !important;
		z-index: 0;
		pointer-events: none;
	}
	.literally-container {
		width: 100% !important;
		max-width: none !important;
		margin: 0 !important;
		cursor: crosshair;
		position: relative;
		border: 1px solid #ccc;
		background: transparent !important;
	}
	.literally-container.full-height {
		flex: 1;
		min-height: 180px; /* Reduced slightly to fit other UI elements */
	}
	.literally-container.full-width {
		max-width: none !important;
	}
	:global(.literally canvas) {
		pointer-events: auto !important;
		position: absolute;
	}

	/* Force transparent background on LiterallyCanvas drawing layers. */
	:global(.literally) {
		background-color: transparent !important;
		background: transparent !important;
	}
	:global(.literally .lc-drawing) {
		background-color: transparent !important;
	}
	:global(.literally .lc-drawing.lc-cursor) {
		background-color: transparent !important;
	}

	.samsung-invert {
		filter: url(#re-invert) !important;
	}

	.controls {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 0.5rem 4px;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.left-controls {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		flex-wrap: wrap;
	}
	.right-controls {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		flex-wrap: wrap;
	}
	.link-btn {
		background: none;
		border: none;
		color: #3182ce;
		text-decoration: underline;
		cursor: pointer;
		font-size: 0.8rem;
		padding: 4px 0;
	}
	.clear-btn {
		background: #fff;
		border: 1px solid #cbd5e0;
		padding: 8px 16px;
		border-radius: 6px;
		cursor: pointer;
		font-size: 0.85rem;
		font-weight: 500;
		color: #4a5568;
		white-space: nowrap;
	}
	.loading {
		height: 200px;
		display: flex;
		align-items: center;
		justify-content: center;
		background: #f8f9fa;
		border: 1px solid #ccc;
		color: #666;
	}
	.rotate-hint {
		background: #fffbeb;
		border: 1px solid #fde68a;
		color: #92400e;
		padding: 0.75rem;
		border-radius: 8px;
		font-size: 0.85rem;
		text-align: center;
		margin-top: 0.5rem;
	}
	.fs-modal-overlay {
		position: fixed;
		top: 0;
		left: 0;
		right: 0;
		bottom: 0;
		background-color: #ffffff !important;
		z-index: 99999;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 0;
	}
	.fs-modal-content {
		background: #fff;
		width: 100%;
		height: 100dvh;
		display: flex;
		flex-direction: column;
		overflow: hidden;
	}
	.fs-header {
		background: #f8fafc;
		padding: 1rem;
		display: flex;
		justify-content: space-between;
		align-items: center;
		border-bottom: 1px solid #e2e8f0;
		flex-shrink: 0;
	}
	.fs-header h3 {
		margin: 0;
		font-size: 1rem;
		color: #1e293b;
	}
	.header-btns {
		display: flex;
		gap: 0.5rem;
	}
	.fs-clear-btn,
	.fs-cancel-btn,
	.fs-save-btn {
		padding: 10px 16px;
		border-radius: 8px;
		font-size: 0.9rem;
		font-weight: 600;
		cursor: pointer;
		border: 1px solid transparent;
	}
	.fs-save-btn {
		background: #2563eb;
		color: white;
		border-color: #1d4ed8;
	}
	.fs-cancel-btn {
		background: #fff;
		border-color: #cbd5e0;
		color: #4a5568;
	}
	.fs-clear-btn {
		background: #fff;
		border-color: #fee2e2;
		color: #e53e3e;
	}
	.fs-canvas-container {
		flex: 1;
		width: 100%;
		background: transparent !important;
		display: flex;
		justify-content: center;
		align-items: center;
		padding: 0;
		overflow: hidden;
	}

	:global(.fs-canvas-container.literally .lc-drawing) {
		background: transparent !important;
		cursor: crosshair !important;
	}
</style>

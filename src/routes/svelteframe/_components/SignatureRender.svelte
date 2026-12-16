<script context="module">
	// Module-level singleton script loader
	let lcLoadingPromise: Promise<any> | null = null;

	async function loadLiterallyCanvas() {
		if (typeof window === 'undefined') return null;
		if ((window as any).LC) return (window as any).LC;
		if (lcLoadingPromise) return lcLoadingPromise;

		lcLoadingPromise = new Promise((resolve, reject) => {
			console.log('SignatureRender: Actually loading LC bundle script...');
			const script = document.createElement('script');
			script.src = '/svelteframe/literallycanvas-bundle.js';
			script.onload = () => resolve((window as any).LC);
			script.onerror = reject;
			document.head.appendChild(script);
		});
		return lcLoadingPromise;
	}
</script>

<script lang="ts">
	import { onMount, createEventDispatcher } from 'svelte';
	import { fitSnapshotToContainer } from '../lib/client/signatureUtils';

	const dispatch = createEventDispatcher();

	export let value: any = ''; // JSON Snapshot string or object
	export let width: number = 600;
	export let height: number = 200;
	export let captureImage: boolean = false; // If true, will dispatch 'image' event with dataURL

	let container: HTMLElement;
	let lc: any;
	let canvasReady = false;
	let lastLoadedValue = '';
	let photoUrl = '';

	function extractPhotoUrl(val: any) {
		if (!val) return '';
		if (typeof val === 'string' && val.startsWith('data:image')) return val;
		if (
			typeof val === 'string' &&
			(val.startsWith('http://') ||
				val.startsWith('https://') ||
				val.startsWith('/') ||
				val.startsWith('blob:'))
		)
			return val;
		try {
			const snap =
				typeof val === 'object'
					? val
					: typeof val === 'string' && val.startsWith('{')
						? JSON.parse(val)
						: null;
			const photoShape = snap?.shapes?.find(
				(s: any) =>
					(s.className === 'Image' && s.id === 'photo') || (s.className === 'Image' && s.data?.url)
			);
			return photoShape ? photoShape.data.url : '';
		} catch (e) {
			return '';
		}
	}

	$: photoUrl = extractPhotoUrl(value);

	function parseSnapshot(val: any) {
		if (!val) return null;
		if (typeof val === 'object') return val;
		if (typeof val === 'string' && val.startsWith('{')) {
			try {
				return JSON.parse(val);
			} catch (e) {
				return null;
			}
		}
		return null;
	}

	onMount(async () => {
		if (typeof window === 'undefined') return;

		const LC = await loadLiterallyCanvas();

		if (container && LC) {
			const tw = container.clientWidth || width;
			const th = container.clientHeight || height;

			lc = new LC.LiterallyCanvas(container, {
				imageSize: { width: tw, height: th },
				backgroundColor: 'transparent',
				primaryColor: '#000',
				tools: [LC.Pencil],
				imageURLPrefix: ''
			});

			const snapObj = parseSnapshot(value);
			if (snapObj && !photoUrl) {
				try {
					const snap = fitSnapshotToContainer(snapObj, tw, th);
					lc.loadSnapshot(snap);
					lastLoadedValue = typeof value === 'string' ? value : JSON.stringify(value);

					if (captureImage) {
						setTimeout(() => {
							if (lc) {
								try {
									if (typeof lc.repaint === 'function') lc.repaint();

									let canvas = null;
									if (typeof lc.getCanvas === 'function') {
										canvas = lc.getCanvas();
									} else if (typeof lc.getImage === 'function') {
										canvas = lc.getImage();
									} else {
										canvas = lc.canvas;
									}

									if (canvas && canvas.toDataURL) {
										const dataUrl = canvas.toDataURL();
										if (dataUrl.length > 100) {
											dispatch('image', dataUrl);
										}
									}
								} catch (err) {
									console.error('SignatureRender: Capture failed:', err);
								}
							}
						}, 500);
					}
				} catch (e) {
					console.error('SignatureRender: Error loading signature:', e);
				}
			}
			canvasReady = true;
		}
	});

	$: if (lc && canvasReady && value && !photoUrl) {
		const valKey = typeof value === 'string' ? value : JSON.stringify(value);
		if (valKey !== lastLoadedValue) {
			const snapObj = parseSnapshot(value);
			if (snapObj) {
				try {
					const tw = container?.clientWidth || width;
					const th = container?.clientHeight || height;
					const snap = fitSnapshotToContainer(snapObj, tw, th);
					lc.loadSnapshot(snap);
					lastLoadedValue = valKey;

					if (captureImage) {
						setTimeout(() => {
							if (lc) {
								try {
									if (typeof lc.repaint === 'function') lc.repaint();

									let canvas = null;
									if (typeof lc.getCanvas === 'function') {
										canvas = lc.getCanvas();
									} else if (typeof lc.getImage === 'function') {
										canvas = lc.getImage();
									} else {
										canvas = lc.canvas;
									}

									if (canvas && canvas.toDataURL) {
										const dataUrl = canvas.toDataURL();
										if (dataUrl.length > 100) {
											dispatch('image', dataUrl);
										}
									}
								} catch (err) {
									console.error('SignatureRender: Reactive capture failed:', err);
								}
							}
						}, 500);
					}
				} catch (e) {
					console.error('SignatureRender: Reactive load error:', e);
				}
			}
		}
	}
</script>

<div
	class="signature-render-container"
	style="width: 100%; max-width: {width}px; height: {height}px;"
>
	{#if photoUrl}
		<img src={photoUrl} alt="Signature" class="photo-render" style="height: {height}px;" />
	{:else}
		{#if !canvasReady && value}
			<div class="loading">Loading Signature...</div>
		{/if}
		<div
			bind:this={container}
			class="literally-container literally"
			style="height: {height}px; background: transparent; position: relative;"
		></div>
	{/if}
</div>

<style>
	.photo-render {
		width: 100%;
		object-fit: contain;
		display: block;
	}
	.signature-render-container {
		position: relative;
		overflow: visible;
	}
	.literally-container {
		width: 100%;
	}
	.loading {
		position: absolute;
		inset: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 0.8rem;
		color: #999;
	}

	:global(.literally .lc-drawing) {
		background-color: transparent !important;
		pointer-events: none !important;
	}
	:global(.literally canvas) {
		pointer-events: none !important;
		position: absolute;
	}
	/* Hide LC UI elements */
	:global(.literally .lc-controls) {
		display: none !important;
	}
	:global(.literally .lc-picker) {
		display: none !important;
	}
</style>

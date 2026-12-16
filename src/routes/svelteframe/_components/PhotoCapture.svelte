<script lang="ts">
	import { onDestroy, tick } from 'svelte';
	import { browser } from '$app/environment';

	let {
		value = $bindable(''),
		thumbValue = $bindable(''),
		readonly = false,
		height = '200px',
		fullHeight = false,
		aspectRatio = 0,
		onupdate
	} = $props<{
		value?: string;
		thumbValue?: string;
		readonly?: boolean;
		height?: string;
		fullHeight?: boolean;
		aspectRatio?: number;
		onupdate?: (e: { value: string; thumb?: string }) => void;
	}>();

	let videoEl: HTMLVideoElement | undefined = $state();
	let cameraContainerEl: HTMLElement | undefined = $state();
	let stream: MediaStream | null = $state(null);
	let photoPreviewUrl = $state('');
	let rawPhotoUrl = $state('');
	let captureMode = $state<'photo' | 'preview'>('photo');

	let isCropping = $state(false);
	let cropBox = $state({ x: 25, y: 25, w: 50, h: 50 });
	let imgEl: HTMLImageElement | undefined = $state();
	let isInternalUpdate = false;

	$effect(() => {
		if (value) {
			if (!isInternalUpdate) {
				try {
					if (typeof value === 'string' && value.startsWith('data:image')) {
						photoPreviewUrl = value;
						captureMode = 'preview';
					} else {
						const snap =
							typeof value === 'object'
								? value
								: typeof value === 'string' && value.startsWith('{')
									? JSON.parse(value)
									: null;
						const photoShape = snap?.shapes?.find(
							(s: any) => s.className === 'Image' && s.id === 'photo'
						);
						photoPreviewUrl = photoShape
							? photoShape.data.url
							: typeof value === 'string' && (value.startsWith('http') || value.startsWith('/'))
								? value
								: '';
						if (photoPreviewUrl) {
							captureMode = 'preview';
						}
					}
				} catch (e) {
					photoPreviewUrl = '';
				}
			}
			isInternalUpdate = false;
		} else {
			if (!isInternalUpdate) {
				photoPreviewUrl = '';
				captureMode = 'photo';
			}
			isInternalUpdate = false;
		}
	});

	async function startCamera() {
		if (!browser) return;
		try {
			stopCamera();
			const constraints = {
				video: { facingMode: 'environment' }
			};
			stream = await navigator.mediaDevices.getUserMedia(constraints);
			await tick();
			if (videoEl) {
				videoEl.srcObject = stream;
			}
		} catch (e) {
			console.error('Camera access error:', e);
			alert('Could not access camera. Please check permissions.');
		}
	}

	function stopCamera() {
		if (!browser) return;
		if (stream) {
			stream.getTracks().forEach((track) => track.stop());
			stream = null;
		}
	}

	$effect(() => {
		if (browser && captureMode === 'photo' && !stream) {
			startCamera();
		} else if (browser && captureMode === 'preview' && stream) {
			stopCamera();
		}
	});

	onDestroy(() => {
		stopCamera();
	});

	function capturePhoto() {
		if (!videoEl) return;
		const videoW = videoEl.videoWidth;
		const videoH = videoEl.videoHeight;
		if (!videoW || !videoH) return;

		const contW = cameraContainerEl ? cameraContainerEl.clientWidth : videoW;
		const contH = cameraContainerEl ? cameraContainerEl.clientHeight : videoH;
		const coverScale = Math.max(contW / videoW, contH / videoH);
		const visW = contW / coverScale;
		const visH = contH / coverScale;
		const offX = (videoW - visW) / 2;
		const offY = (videoH - visH) / 2;
		// Capture at 2x resolution for better clarity
		const captureW = Math.round(visW * 2);
		const captureH = Math.round(visH * 2);

		const canvas = document.createElement('canvas');
		canvas.width = captureW;
		canvas.height = captureH;
		const ctx = canvas.getContext('2d');
		if (ctx) {
			ctx.drawImage(videoEl, offX, offY, visW, visH, 0, 0, captureW, captureH);
			const dataUrl = canvas.toDataURL('image/png');

			// High-res thumbnail
			const thumbCanvas = document.createElement('canvas');
			thumbCanvas.width = 400;
			thumbCanvas.height = 133;
			const tCtx = thumbCanvas.getContext('2d');
			let thumbUrl = '';
			if (tCtx) {
				tCtx.drawImage(canvas, 0, 0, 400, 133);
				thumbUrl = thumbCanvas.toDataURL('image/webp', 0.7);
			}

			const snapshot = {
				imageSize: { width: captureW, height: captureH },
				shapes: [
					{
						className: 'Image',
						data: { x: 0, y: 0, url: dataUrl, width: captureW, height: captureH },
						id: 'photo'
					}
				],
				position: { x: 0, y: 0 },
				scale: 1
			};
			const snapshotStr = JSON.stringify(snapshot);

			isInternalUpdate = true;
			value = snapshotStr;
			thumbValue = thumbUrl;
			photoPreviewUrl = dataUrl;
			rawPhotoUrl = dataUrl;
			onupdate?.({ value: snapshotStr, thumb: thumbUrl });

			setTimeout(() => {
				isInternalUpdate = false;
			}, 200);

			captureMode = 'preview';
		}
	}

	export function clear() {
		if (!readonly) {
			value = '';
			photoPreviewUrl = '';
			rawPhotoUrl = '';
			isCropping = false;
			captureMode = 'photo';
			onupdate?.({ value: '' });
		}
	}

	async function handleStartCrop() {
		if (!rawPhotoUrl) rawPhotoUrl = photoPreviewUrl;
		isCropping = true;
		await tick();

		if (aspectRatio > 0 && imgEl) {
			const rect = imgEl.getBoundingClientRect();
			if (rect.width && rect.height) {
				const imgAspect = rect.width / rect.height;
				if (imgAspect > aspectRatio) {
					cropBox.h = 40;
					cropBox.w = (aspectRatio / imgAspect) * 40;
					cropBox.x = (100 - cropBox.w) / 2;
					cropBox.y = (100 - cropBox.h) / 2;
				} else {
					cropBox.w = 40;
					cropBox.h = (imgAspect / aspectRatio) * 40;
					cropBox.x = (100 - cropBox.w) / 2;
					cropBox.y = (100 - cropBox.h) / 2;
				}
				return;
			}
		}
		cropBox = { x: 30, y: 30, w: 40, h: 40 };
	}

	function handleCancelCrop() {
		isCropping = false;
	}

	async function handleApplyCrop() {
		if (!imgEl) return;

		const naturalW = Math.round(imgEl.naturalWidth);
		const naturalH = Math.round(imgEl.naturalHeight);

		const cropX = Math.round((cropBox.x / 100) * naturalW);
		const cropY = Math.round((cropBox.y / 100) * naturalH);
		const cropW = Math.round((cropBox.w / 100) * naturalW);
		const cropH = Math.round((cropBox.h / 100) * naturalH);

		if (cropW < 5 || cropH < 5) return;

		const canvas = document.createElement('canvas');
		canvas.width = cropW * 2;
		canvas.height = cropH * 2;

		const ctx = canvas.getContext('2d');
		if (ctx) {
			ctx.drawImage(imgEl, cropX, cropY, cropW, cropH, 0, 0, cropW * 2, cropH * 2);
			const newUrl = canvas.toDataURL('image/png');

			// High-res thumbnail
			const thumbCanvas = document.createElement('canvas');
			thumbCanvas.width = 400;
			thumbCanvas.height = 133;
			const tCtx = thumbCanvas.getContext('2d');
			let thumbUrl = '';
			if (tCtx) {
				tCtx.drawImage(canvas, 0, 0, 400, 133);
				thumbUrl = thumbCanvas.toDataURL('image/webp', 0.7);
			}

			const snapshot = {
				imageSize: { width: cropW, height: cropH },
				shapes: [
					{
						className: 'Image',
						data: { x: 0, y: 0, url: newUrl, width: cropW, height: cropH },
						id: 'photo'
					}
				],
				position: { x: 0, y: 0 },
				scale: 1
			};

			const snapshotStr = JSON.stringify(snapshot);
			isInternalUpdate = true;
			value = snapshotStr;
			thumbValue = thumbUrl;
			photoPreviewUrl = newUrl;

			onupdate?.({ value: snapshotStr, thumb: thumbUrl });
			setTimeout(() => {
				isInternalUpdate = false;
			}, 200);

			isCropping = false;
		}
	}

	function getPos(e: MouseEvent | TouchEvent) {
		if ('touches' in e && (e as TouchEvent).touches.length > 0) {
			return { x: (e as TouchEvent).touches[0].clientX, y: (e as TouchEvent).touches[0].clientY };
		}
		return { x: (e as MouseEvent).clientX, y: (e as MouseEvent).clientY };
	}

	function startDrag(e: MouseEvent | TouchEvent) {
		const pos = getPos(e);
		if (!imgEl) return;
		const rect = imgEl.getBoundingClientRect();
		const initialCrop = { ...cropBox };
		const startX = pos.x;
		const startY = pos.y;

		const onMove = (moveEvent: MouseEvent | TouchEvent) => {
			const mPos = getPos(moveEvent);
			const dx = ((mPos.x - startX) / rect.width) * 100;
			const dy = ((mPos.y - startY) / rect.height) * 100;

			cropBox.x = Math.max(0, Math.min(100 - initialCrop.w, initialCrop.x + dx));
			cropBox.y = Math.max(0, Math.min(100 - initialCrop.h, initialCrop.y + dy));
		};

		window.addEventListener('mousemove', onMove);
		window.addEventListener('touchmove', onMove, { passive: false });
		window.addEventListener('mouseup', () => window.removeEventListener('mousemove', onMove), {
			once: true
		});
		window.addEventListener('touchend', () => window.removeEventListener('touchmove', onMove), {
			once: true
		});
	}

	function handleOverlayDown(e: MouseEvent | TouchEvent) {
		const pos = getPos(e);
		if (!imgEl) return;
		const rect = imgEl.getBoundingClientRect();
		const imgAspect = rect.width / rect.height;
		const startX = Math.max(0, Math.min(100, ((pos.x - rect.left) / rect.width) * 100));
		const startY = Math.max(0, Math.min(100, ((pos.y - rect.top) / rect.height) * 100));

		const onMove = (me: MouseEvent | TouchEvent) => {
			const p = getPos(me);
			let cX = Math.max(0, Math.min(100, ((p.x - rect.left) / rect.width) * 100));
			let cY = Math.max(0, Math.min(100, ((p.y - rect.top) / rect.height) * 100));

			if (aspectRatio > 0) {
				const dx = cX - startX;
				const dy = cY - startY;
				const targetH = (Math.abs(dx) * imgAspect) / aspectRatio;

				if (dy >= 0) {
					cY = Math.min(100, startY + targetH);
					const actualH = cY - startY;
					const actualW = (actualH * aspectRatio) / imgAspect;
					cX = dx >= 0 ? startX + actualW : startX - actualW;
				} else {
					cY = Math.max(0, startY - targetH);
					const actualH = startY - cY;
					const actualW = (actualH * aspectRatio) / imgAspect;
					cX = dx >= 0 ? startX + actualW : startX - actualW;
				}
			}

			cropBox.x = Math.min(startX, cX);
			cropBox.y = Math.min(startY, cY);
			cropBox.w = Math.abs(cX - startX);
			cropBox.h = Math.abs(cY - startY);
		};

		window.addEventListener('mousemove', onMove);
		window.addEventListener('touchmove', onMove, { passive: false });
		const cleanup = () => {
			window.removeEventListener('mousemove', onMove);
			window.removeEventListener('touchmove', onMove);
		};
		window.addEventListener('mouseup', cleanup, { once: true });
		window.addEventListener('touchend', cleanup, { once: true });
	}

	function startResize(e: MouseEvent | TouchEvent, handle: string) {
		e.stopPropagation();
		if (!imgEl) return;
		const rect = imgEl.getBoundingClientRect();
		const imgAspect = rect.width / rect.height;

		const onMove = (moveEvent: MouseEvent | TouchEvent) => {
			const mPos = getPos(moveEvent);
			const curX = ((mPos.x - rect.left) / rect.width) * 100;
			const curY = ((mPos.y - rect.top) / rect.height) * 100;

			if (aspectRatio > 0) {
				if (handle === 'bottom-right') {
					cropBox.w = Math.max(5, Math.min(100 - cropBox.x, curX - cropBox.x));
					cropBox.h = (cropBox.w * imgAspect) / aspectRatio;
					if (cropBox.y + cropBox.h > 100) {
						cropBox.h = 100 - cropBox.y;
						cropBox.w = (cropBox.h * aspectRatio) / imgAspect;
					}
				} else if (handle === 'bottom-left') {
					const oldR = cropBox.x + cropBox.w;
					cropBox.x = Math.max(0, Math.min(oldR - 5, curX));
					cropBox.w = oldR - cropBox.x;
					cropBox.h = (cropBox.w * imgAspect) / aspectRatio;
					if (cropBox.y + cropBox.h > 100) {
						cropBox.h = 100 - cropBox.y;
						cropBox.w = (cropBox.h * aspectRatio) / imgAspect;
						cropBox.x = oldR - cropBox.w;
					}
				} else if (handle === 'top-right') {
					const oldB = cropBox.y + cropBox.h;
					cropBox.w = Math.max(5, Math.min(100 - cropBox.x, curX - cropBox.x));
					cropBox.h = (cropBox.w * imgAspect) / aspectRatio;
					cropBox.y = oldB - cropBox.h;
					if (cropBox.y < 0) {
						cropBox.y = 0;
						cropBox.h = oldB;
						cropBox.w = (cropBox.h * aspectRatio) / imgAspect;
					}
				} else if (handle === 'top-left') {
					const oldR = cropBox.x + cropBox.w;
					const oldB = cropBox.y + cropBox.h;
					cropBox.x = Math.max(0, Math.min(oldR - 5, curX));
					cropBox.w = oldR - cropBox.x;
					cropBox.h = (cropBox.w * imgAspect) / aspectRatio;
					cropBox.y = oldB - cropBox.h;
					if (cropBox.y < 0) {
						cropBox.y = 0;
						cropBox.h = oldB;
						cropBox.w = (cropBox.h * aspectRatio) / imgAspect;
						cropBox.x = oldR - cropBox.w;
					}
				}
			} else {
				if (handle.includes('right')) {
					cropBox.w = Math.max(0, Math.min(100 - cropBox.x, curX - cropBox.x));
				}
				if (handle.includes('bottom')) {
					cropBox.h = Math.max(0, Math.min(100 - cropBox.y, curY - cropBox.y));
				}
				if (handle.includes('left')) {
					const oldR = cropBox.x + cropBox.w;
					cropBox.x = Math.max(0, Math.min(oldR, curX));
					cropBox.w = oldR - cropBox.x;
				}
				if (handle.includes('top')) {
					const oldB = cropBox.y + cropBox.h;
					cropBox.y = Math.max(0, Math.min(oldB, curY));
					cropBox.h = oldB - cropBox.y;
				}
			}
		};

		window.addEventListener('mousemove', onMove);
		window.addEventListener('touchmove', onMove, { passive: false });
		window.addEventListener('mouseup', () => window.removeEventListener('mousemove', onMove), {
			once: true
		});
		window.addEventListener('touchend', () => window.removeEventListener('touchmove', onMove), {
			once: true
		});
	}
</script>

<div class="photo-capture-container" class:readonly class:full-height={fullHeight}>
	{#if captureMode === 'photo'}
		<div
			class="camera-container"
			class:full-height={fullHeight}
			style={aspectRatio > 0
				? `aspect-ratio: ${aspectRatio}/1; height: auto;`
				: `height: ${fullHeight ? 'auto' : height};`}
			bind:this={cameraContainerEl}
		>
			<video bind:this={videoEl} autoplay playsinline class="video-feed"></video>
			<button
				type="button"
				class="capture-btn-inner"
				onclick={capturePhoto}
				aria-label="Capture Photo"
			>
				<span class="shutter"></span>
			</button>
		</div>
	{:else if photoPreviewUrl}
		<div
			class="photo-preview-container"
			class:full-height={fullHeight}
			style="{aspectRatio > 0
				? `aspect-ratio: ${aspectRatio}/1; height: auto;`
				: `height: ${fullHeight ? 'auto' : height};`} border: 1px solid #ccc; background: #fff;"
		>
			<div class="img-crop-wrapper">
				<img
					bind:this={imgEl}
					src={isCropping ? rawPhotoUrl : photoPreviewUrl}
					alt="Captured item"
					class="photo-preview-img"
					class:is-cropping={isCropping}
					draggable="false"
				/>

				{#if isCropping}
					<div
						class="crop-overlay"
						onmousedown={handleOverlayDown}
						ontouchstart={handleOverlayDown}
						role="button"
						tabindex="0"
						aria-label="Start crop at this point"
						onkeydown={(e) => e.key === 'Enter' && handleOverlayDown(e as any)}
					>
						<div
							class="crop-window"
							style="left: {cropBox.x}%; top: {cropBox.y}%; width: {cropBox.w}%; height: {cropBox.h}%;"
							role="button"
							tabindex="0"
							aria-label="Crop window. Drag to move."
							onmousedown={(e) => {
								e.stopPropagation();
								startDrag(e);
							}}
							ontouchstart={(e) => {
								e.stopPropagation();
								startDrag(e);
							}}
						>
							<div
								class="handle top-left"
								role="button"
								tabindex="0"
								aria-label="Resize top left"
								onmousedown={(e) => startResize(e, 'top-left')}
								ontouchstart={(e) => startResize(e, 'top-left')}
								onkeydown={(e) => e.key === 'Enter' && startResize(e as any, 'top-left')}
							></div>
							<div
								class="handle top-right"
								role="button"
								tabindex="0"
								aria-label="Resize top right"
								onmousedown={(e) => startResize(e, 'top-right')}
								ontouchstart={(e) => startResize(e, 'top-right')}
								onkeydown={(e) => e.key === 'Enter' && startResize(e as any, 'top-right')}
							></div>
							<div
								class="handle bottom-left"
								role="button"
								tabindex="0"
								aria-label="Resize bottom left"
								onmousedown={(e) => startResize(e, 'bottom-left')}
								ontouchstart={(e) => startResize(e, 'bottom-left')}
								onkeydown={(e) => e.key === 'Enter' && startResize(e as any, 'bottom-left')}
							></div>
							<div
								class="handle bottom-right"
								role="button"
								tabindex="0"
								aria-label="Resize bottom right"
								onmousedown={(e) => startResize(e, 'bottom-right')}
								ontouchstart={(e) => startResize(e, 'bottom-right')}
								onkeydown={(e) => e.key === 'Enter' && startResize(e as any, 'bottom-right')}
							></div>
						</div>
					</div>
				{/if}
			</div>

			<div class="photo-badge">
				{isCropping ? 'Adjust Crop' : 'Photo Captured'}
			</div>

			<div class="crop-controls">
				{#if isCropping}
					<button type="button" class="crop-apply-btn" onclick={handleApplyCrop}>Apply</button>
					<button type="button" class="crop-cancel-btn" onclick={handleCancelCrop}>Cancel</button>
				{:else if !readonly}
					<button type="button" class="crop-btn" onclick={handleStartCrop}>Crop</button>
				{/if}
			</div>
		</div>
	{/if}
</div>

<style>
	.photo-capture-container {
		display: flex;
		flex-direction: column;
		width: 100% !important;
	}
	.photo-capture-container.full-height {
		height: 100%;
		flex: 1;
	}
	.camera-container {
		position: relative;
		width: 100%;
		overflow: hidden;
		background: #000;
		border-radius: 4px;
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.camera-container.full-height {
		flex: 1;
		min-height: 150px;
	}
	.video-feed {
		width: 100%;
		height: 100%;
		object-fit: cover;
		background: #000;
	}
	.capture-btn-inner {
		position: absolute;
		bottom: 1.5rem;
		left: 50%;
		transform: translateX(-50%);
		width: 60px;
		height: 60px;
		background: rgba(255, 255, 255, 0.4);
		border: 4px solid #fff;
		border-radius: 50%;
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 0;
		z-index: 100;
	}
	.shutter {
		width: 38px;
		height: 38px;
		background: #fff;
		border-radius: 50%;
	}
	.photo-preview-container {
		position: relative;
		width: 100% !important;
		display: block;
		overflow: hidden;
		background: #000;
		border-radius: 4px;
	}
	.img-crop-wrapper {
		position: relative;
		display: block;
		width: 100%;
		height: 100%;
	}
	.photo-preview-img {
		width: 100%;
		height: 100%;
		display: block;
		background: #000;
		object-fit: contain;
	}
	.crop-overlay {
		position: absolute;
		inset: 0;
		background: rgba(0, 0, 0, 0.4);
		cursor: crosshair;
	}
	.crop-window {
		position: absolute;
		border: 2px solid #fff;
		box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0.4);
		cursor: move;
	}
	.handle {
		position: absolute;
		width: 14px;
		height: 14px;
		background: #fff;
		border: 2px solid #3182ce;
		border-radius: 50%;
	}
	.top-left {
		top: -7px;
		left: -7px;
		cursor: nw-resize;
	}
	.top-right {
		top: -7px;
		right: -7px;
		cursor: ne-resize;
	}
	.bottom-left {
		bottom: -7px;
		left: -7px;
		cursor: sw-resize;
	}
	.bottom-right {
		bottom: -7px;
		right: -7px;
		cursor: se-resize;
	}
	.photo-badge {
		position: absolute;
		top: 10px;
		left: 10px;
		background: rgba(0, 0, 0, 0.7);
		color: #fff;
		padding: 4px 8px;
		border-radius: 4px;
		font-size: 0.75rem;
		pointer-events: none;
	}
	.crop-controls {
		position: absolute;
		bottom: 0.5rem;
		right: 0.5rem;
		display: flex;
		gap: 0.5rem;
		z-index: 10;
	}
	.crop-btn,
	.crop-apply-btn,
	.crop-cancel-btn {
		padding: 4px 10px;
		border-radius: 4px;
		font-size: 0.75rem;
		cursor: pointer;
		border: 1px solid transparent;
		background: #fff;
		color: #2d3748;
		box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
	}
	.crop-apply-btn {
		background: #3182ce;
		color: white;
		border-color: #2b6cb0;
	}
	.crop-cancel-btn {
		color: #e53e3e;
	}
</style>

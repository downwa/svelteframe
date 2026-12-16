<script lang="ts">
	import DrawingCapture from './DrawingCapture.svelte';
	import PhotoCapture from './PhotoCapture.svelte';
	import MobileCapture from './MobileCapture.svelte';

	let {
		value = $bindable(''),
		thumbValue = $bindable(''),
		label = 'Signature',
		readonly = false,
		height = '200px',
		fullHeight = false,
		onupdate
	} = $props<{
		value?: string;
		thumbValue?: string;
		label?: string;
		readonly?: boolean;
		height?: string;
		fullHeight?: boolean;
		onupdate?: (e: { value: string; thumb?: string }) => void;
	}>();

	let captureMode = $state<'draw' | 'photo'>('draw');
	let drawingCaptureComponent: DrawingCapture | undefined = $state();
	let photoCaptureComponent: PhotoCapture | undefined = $state();
	let isManualToggle = false;

	let showOverlay = $state(false);
	$effect.pre(() => {
		showOverlay = !readonly;
	});
	let touchStartX = 0;
	let touchStartY = 0;

	function handleInteractionStart(x: number, y: number) {
		touchStartX = x;
		touchStartY = y;
	}

	function handleInteractionEnd(x: number, y: number) {
		const dx = Math.abs(x - touchStartX);
		const dy = Math.abs(y - touchStartY);
		// If moved less than 10px, consider it a tap/click to unlock
		if (dx < 10 && dy < 10) {
			showOverlay = false;
		}
	}

	function handleTouchStart(e: TouchEvent) {
		if (e.touches.length > 0) {
			handleInteractionStart(e.touches[0].clientX, e.touches[0].clientY);
		}
	}

	function handleTouchEnd(e: TouchEvent) {
		if (e.changedTouches.length > 0) {
			handleInteractionEnd(e.changedTouches[0].clientX, e.changedTouches[0].clientY);
		}
	}

	function handleMouseDown(e: MouseEvent) {
		handleInteractionStart(e.clientX, e.clientY);
	}

	function handleMouseUp(e: MouseEvent) {
		handleInteractionEnd(e.clientX, e.clientY);
	}

	$effect(() => {
		if (readonly) {
			showOverlay = false;
		}
	});

	$effect(() => {
		if (value && value.startsWith('{') && !isManualToggle) {
			try {
				const snap = JSON.parse(value);
				const hasPhoto = snap.shapes?.some((s: any) => s.className === 'Image' && s.id === 'photo');
				if (hasPhoto) captureMode = 'photo';
			} catch (e) {
				// ignore
			}
		}
	});

	function handleUpdate(e: { value: string; thumb?: string } | string) {
		const val = typeof e === 'string' ? e : e.value;
		const thumb = typeof e === 'string' ? '' : e.thumb;
		value = val;
		if (thumb) thumbValue = thumb;
		onupdate?.({ value: val, thumb: thumb || thumbValue });
	}

	function toggleMode() {
		isManualToggle = true;
		if (captureMode === 'draw') {
			captureMode = 'photo';
		} else {
			captureMode = 'draw';
			value = '';
			onupdate?.({ value: '' });
		}
		setTimeout(() => {
			isManualToggle = false;
		}, 500);
	}

	function clear() {
		isManualToggle = true;
		if (captureMode === 'draw' && drawingCaptureComponent) {
			drawingCaptureComponent.clear();
		} else if (captureMode === 'photo' && photoCaptureComponent) {
			photoCaptureComponent.clear();
		}
		value = '';
		onupdate?.({ value: '' });
		showOverlay = !readonly;
		setTimeout(() => {
			isManualToggle = false;
		}, 500);
	}
</script>

<MobileCapture
	type={captureMode === 'draw' ? 'drawing' : 'photo'}
	props={{ fullHeight: true }}
	qrLabel="Sign on your Mobile Device"
	qrInstruction="Scan the code below with your phone camera to sign."
	oncapture={handleUpdate}
>
	{#snippet children(startMobileCapture)}
		<div class="signature-pad-container" class:readonly class:full-height={fullHeight}>
			<div class="field-label">{label}</div>

			<div class="capture-zone">
				{#if !readonly && showOverlay && captureMode === 'draw'}
					<div
						class="touch-overlay"
						role="button"
						tabindex="0"
						ontouchstart={handleTouchStart}
						ontouchend={handleTouchEnd}
						onmousedown={handleMouseDown}
						onmouseup={handleMouseUp}
					>
						<div class="overlay-hint">Tap to sign</div>
					</div>
				{/if}
				{#if captureMode === 'draw'}
					<DrawingCapture
						bind:this={drawingCaptureComponent}
						bind:value
						bind:thumbValue
						{readonly}
						{height}
						{fullHeight}
						hideControls={true}
						onupdate={handleUpdate}
					/>
				{:else}
					<PhotoCapture
						bind:this={photoCaptureComponent}
						bind:value
						bind:thumbValue
						{readonly}
						{height}
						{fullHeight}
						onupdate={handleUpdate}
					/>
				{/if}
			</div>

			{#if !readonly}
				<div class="controls">
					<div class="left-controls">
						<button type="button" class="link-btn hidden-mobile" onclick={startMobileCapture}>
							Capture signature on mobile
						</button>
						<span class="divider hidden-mobile">|</span>
						{#if captureMode === 'draw'}
							<button
								type="button"
								class="link-btn hidden-mobile"
								onclick={() => drawingCaptureComponent?.openFullscreen()}
							>
								full screen
							</button>
						{/if}
					</div>
					<div class="right-controls">
						<button type="button" class="mode-btn" onclick={toggleMode}>
							{captureMode === 'draw' ? 'Photo Signature' : 'Draw Signature'}
						</button>
						<button type="button" class="clear-btn" onclick={clear}>
							{captureMode === 'draw' ? 'Clear Signature' : 'Clear Photo'}
						</button>
					</div>
				</div>
			{/if}
		</div>
	{/snippet}
</MobileCapture>

<style>
	.signature-pad-container {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		margin-bottom: 1rem;
		width: 100% !important;
	}
	.signature-pad-container.full-height {
		height: 100%;
		flex: 1;
		margin-bottom: 0;
	}
	.capture-zone {
		position: relative;
		flex: 1;
	}
	.touch-overlay {
		position: absolute;
		top: 0;
		left: 0;
		right: 0;
		bottom: 0;
		background: rgba(255, 255, 255, 0.01);
		z-index: 100;
		display: flex;
		align-items: center;
		justify-content: center;
		cursor: pointer;
		user-select: none;
		touch-action: auto; /* Allow browser to handle scrolling */
	}
	.overlay-hint {
		background: rgba(0, 0, 0, 0.6);
		color: white;
		padding: 6px 16px;
		border-radius: 20px;
		font-size: 0.85rem;
		font-weight: 500;
		opacity: 0;
		transition: opacity 0.3s;
		pointer-events: none;
	}
	.touch-overlay:active .overlay-hint {
		opacity: 1;
	}
	.field-label {
		font-weight: 500;
	}
	.controls {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 0 4px;
	}
	.left-controls {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
	.right-controls {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}
	.mode-btn {
		background: #f1f5f9;
		border: 1px solid #cbd5e0;
		padding: 6px 12px;
		border-radius: 6px;
		cursor: pointer;
		font-size: 0.85rem;
		font-weight: 500;
		color: #475569;
		transition: all 0.2s;
	}
	.mode-btn:hover {
		background: #e2e8f0;
		border-color: #94a3b8;
	}
	.divider {
		color: #cbd5e0;
		font-size: 0.8rem;
		user-select: none;
	}
	.link-btn {
		background: none;
		border: none;
		color: #3182ce;
		text-decoration: underline;
		cursor: pointer;
		font-size: 0.8rem;
		padding: 0;
	}
	.link-btn:hover {
		color: #2c5282;
	}
	.clear-btn {
		background: #fff;
		border: 1px solid #cbd5e0;
		padding: 6px 16px;
		border-radius: 6px;
		cursor: pointer;
		font-size: 0.85rem;
		font-weight: 500;
		color: #4a5568;
		box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
	}
	.clear-btn:hover {
		background: #f7fafc;
		border-color: #a0aec0;
	}
	@media (max-width: 768px) {
		.hidden-mobile {
			display: none !important;
		}
	}
</style>

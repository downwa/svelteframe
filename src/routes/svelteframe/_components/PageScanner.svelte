<script lang="ts">
	import PhotoCapture from './PhotoCapture.svelte';
	import MobileCapture from './MobileCapture.svelte';

	let {
		value = $bindable(''),
		label = 'Page Photo',
		readonly = false,
		height = '400px',
		fullHeight = false,
		aspectRatio = 0,
		onupdate
	} = $props<{
		value?: string;
		label?: string;
		readonly?: boolean;
		height?: string;
		fullHeight?: boolean;
		aspectRatio?: number;
		onupdate?: (e: { value: string }) => void;
	}>();

	function handleUpdate(e: { value: string }) {
		value = e.value;
		onupdate?.({ value });
	}

	function clear() {
		value = '';
		onupdate?.({ value: '' });
	}
</script>

<MobileCapture
	type="photo"
	props={{ fullHeight: true, aspectRatio }}
	qrLabel={`Capture ${label} on your Mobile Device`}
	qrInstruction="Scan the code below with your phone camera to capture."
	oncapture={handleUpdate}
>
	{#snippet children(startMobileCapture)}
		<div class="page-scanner-container" class:readonly class:full-height={fullHeight}>
			<div class="field-label">{label}</div>

			<PhotoCapture
				bind:value
				{readonly}
				{height}
				{fullHeight}
				{aspectRatio}
				onupdate={handleUpdate}
			/>

			{#if !readonly}
				<div class="controls">
					<div class="left-controls">
						<button
							type="button"
							class="link-btn hidden-mobile"
							onclick={() => startMobileCapture()}
						>
							Capture on mobile
						</button>
					</div>
					<div class="right-controls">
						<button type="button" class="clear-btn" onclick={clear}> Clear Photo </button>
					</div>
				</div>
			{/if}
		</div>
	{/snippet}
</MobileCapture>

<style>
	.page-scanner-container {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		margin-bottom: 1rem;
		width: 100% !important;
	}
	.page-scanner-container.full-height {
		height: 100%;
		flex: 1;
		margin-bottom: 0;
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

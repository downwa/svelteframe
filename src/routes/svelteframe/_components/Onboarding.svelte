<!-- src/routes/svelteframe/_components/Onboarding.svelte -->
<script lang="ts">
	import { createEventDispatcher, onMount, tick } from 'svelte';
	import { fade, fly } from 'svelte/transition';

	export let steps: {
		target: string; // CSS selector
		title: string;
		content: string;
		position?: 'top' | 'bottom' | 'left' | 'right' | 'center';
		hideArrow?: boolean;
		onEnter?: () => void;
	}[] = [];
	export let active = false;

	const dispatch = createEventDispatcher();
	let currentStep = 0;
	let targetRect: DOMRect | null = null;
	let popoverRect: DOMRect | null = null;
	let popoverElement: HTMLElement;
	let rafId: number;

	$: if (active && steps.length > 0) {
		startTracking();
		const step = steps[currentStep];
		if (step && typeof step.onEnter === 'function') {
			step.onEnter();
		}
	} else {
		stopTracking();
	}

	function updateTargetRect() {
		const target = document.querySelector(steps[currentStep].target);
		if (target) {
			const rect = target.getBoundingClientRect();
			// Only update if changed to avoid unnecessary re-renders
			if (
				!targetRect ||
				rect.top !== targetRect.top ||
				rect.left !== targetRect.left ||
				rect.width !== targetRect.width ||
				rect.height !== targetRect.height
			) {
				targetRect = rect;
			}
		} else {
			targetRect = null;
		}
	}

	function startTracking() {
		if (rafId) return;
		const track = () => {
			updateTargetRect();
			rafId = requestAnimationFrame(track);
		};
		rafId = requestAnimationFrame(track);
	}

	function stopTracking() {
		if (rafId) {
			cancelAnimationFrame(rafId);
			rafId = 0;
		}
	}

	async function back() {
		if (currentStep > 0) {
			currentStep--;
			const step = steps[currentStep];

			// Trigger onEnter and wait for any transitions
			if (step && typeof step.onEnter === 'function') {
				step.onEnter();
				await tick();
				await new Promise((resolve) => setTimeout(resolve, 300));
			}

			await tick();
			const target = document.querySelector(step.target);
			if (target) {
				target.scrollIntoView({ behavior: 'smooth', block: 'center' });
				updateTargetRect();
			} else {
				// If target missing when going back, go back one more (or skip)
				back();
			}
		}
	}

	async function next() {
		if (currentStep < steps.length - 1) {
			currentStep++;
			const step = steps[currentStep];

			// Trigger onEnter and wait for any transitions (like modals)
			if (step && typeof step.onEnter === 'function') {
				step.onEnter();
				await tick();
				// Small delay to allow for CSS transitions/animations
				await new Promise((resolve) => setTimeout(resolve, 300));
			}

			await tick();
			const target = document.querySelector(step.target);
			if (target) {
				target.scrollIntoView({ behavior: 'smooth', block: 'center' });
				// Force a rect update after transition
				updateTargetRect();
			} else {
				// If target is missing, try skipping to next step
				console.warn(`Onboarding target not found: ${step.target}. Skipping...`);
				next();
			}
		} else {
			complete();
		}
	}

	function complete() {
		active = false;
		dispatch('complete');
	}

	function skip() {
		active = false;
		dispatch('skip');
	}

	onMount(() => {
		return () => stopTracking();
	});

	function getPopoverState(tRect: DOMRect, stepPos: string = 'bottom') {
		if (!tRect) return { style: '', direction: stepPos };

		const gap = 15;
		const padding = 20;
		let top = 0;
		let left = 0;
		let transform = '';
		let direction = stepPos;

		const targetCenterX = tRect.left + tRect.width / 2;
		const targetCenterY = tRect.top + tRect.height / 2;

		const vw = window.innerWidth;
		const vh = window.innerHeight;
		const popWidth = 400; // Matches CSS
		const popHeight = 250;

		// Explicit center or target is huge
		if (stepPos === 'center' || tRect.height > vh * 0.7 || tRect.width > vw * 0.7) {
			return {
				style: `top: ${vh / 2}px; left: ${vw / 2}px; transform: translate(-50%, -50%);`,
				direction: 'center'
			};
		}

		if (stepPos === 'bottom') {
			top = tRect.bottom + gap;
			left = targetCenterX;
			transform = 'translateX(-50%)';
		} else if (stepPos === 'top') {
			top = tRect.top - gap;
			left = targetCenterX;
			transform = 'translate(-50%, -100%)';
		} else if (stepPos === 'left') {
			top = targetCenterY;
			left = tRect.left - gap;
			transform = 'translate(-100%, -50%)';
		} else if (stepPos === 'right') {
			top = targetCenterY;
			left = tRect.right + gap;
			transform = 'translateY(-50%)';
		}

		// Nudge horizontal
		if (left - popWidth / 2 < padding) left = padding + popWidth / 2;
		else if (left + popWidth / 2 > vw - padding) left = vw - padding - popWidth / 2;

		// Flip vertical if offscreen
		if (direction === 'bottom' && top + popHeight > vh - padding) {
			top = tRect.top - gap;
			transform = 'translate(-50%, -100%)';
			direction = 'top';
		} else if (direction === 'top' && top - popHeight < padding) {
			top = tRect.bottom + gap;
			transform = 'translateX(-50%)';
			direction = 'bottom';
		}

		// Final safety center
		if (top < padding || top > vh - padding) {
			return {
				style: `top: ${vh / 2}px; left: ${vw / 2}px; transform: translate(-50%, -50%);`,
				direction: 'center'
			};
		}

		return {
			style: `top: ${top}px; left: ${left}px; transform: ${transform};`,
			direction
		};
	}

	// Watch for popover rect to nudge if offscreen
	$: if (popoverElement && targetRect) {
		const rect = popoverElement.getBoundingClientRect();
		const padding = 20;
		let nudged = false;

		// This is a bit tricky with transform: translate,
		// so we mostly rely on CSS 'fixed' and the style helper above.
		// For true boundary protection, we'd need to measure popover size.
	}
</script>

{#if active && targetRect && steps[currentStep] && document.querySelector(steps[currentStep].target)}
	<div
		class="onboarding-overlay"
		transition:fade={{ duration: 200 }}
		on:click={skip}
		on:keydown={(e) => e.key === 'Escape' && skip()}
		role="button"
		tabindex="-1"
		aria-label="Skip walkthrough"
	>
		<!-- Spotlight -->
		<div
			class="spotlight"
			style="top: {targetRect.top}px; left: {targetRect.left}px; width: {targetRect.width}px; height: {targetRect.height}px;"
		></div>
	</div>

	<div
		bind:this={popoverElement}
		class="popover {getPopoverState(targetRect, steps[currentStep].position).direction}"
		style={getPopoverState(targetRect, steps[currentStep].position).style}
		transition:fly={{ y: 20, duration: 300 }}
	>
		<div class="popover-content">
			<h3>{steps[currentStep].title}</h3>
			<p>{steps[currentStep].content}</p>
		</div>
		<div class="popover-footer">
			<button class="skip-btn" on:click={skip} title="End the tour early">Skip</button>
			<div class="nav-controls">
				{#if currentStep > 0}
					<button class="nav-btn back-btn" on:click={back}>← Back</button>
				{/if}
				<div class="step-info">{currentStep + 1} / {steps.length}</div>
				<button class="nav-btn next-btn" on:click={next}>
					{currentStep === steps.length - 1 ? 'Finish' : 'Next →'}
				</button>
			</div>
		</div>
		{#if getPopoverState(targetRect, steps[currentStep].position).direction !== 'center' && !steps[currentStep].hideArrow}
			<div class="arrow"></div>
		{/if}
	</div>
{/if}

<style>
	.onboarding-overlay {
		position: fixed;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		background: rgba(0, 0, 0, 0.4);
		z-index: 9998;
		pointer-events: auto;
	}

	.spotlight {
		position: fixed;
		box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0.4);
		border-radius: 8px;
		pointer-events: none;
		z-index: 9999;
		border: 2px solid #3b82f6;
		transition: none; /* No transition for spotlight to avoid lag during scroll */
	}

	.popover {
		position: fixed;
		z-index: 10001; /* Layer above spotlight's z-index: 9999 */
		background: white;
		border-radius: 12px;
		width: 400px;
		max-width: calc(100vw - 40px);
		padding: 1.5rem;
		box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.5);
		color: #1e293b;
		pointer-events: auto;
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.popover h3 {
		margin: 0 0 0.5rem 0;
		font-size: 1.1rem;
		color: #3b82f6;
	}

	.popover p {
		margin: 0;
		font-size: 0.95rem;
		line-height: 1.5;
		color: #475569;
	}

	.popover-footer {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-top: 1.25rem;
		padding-top: 1rem;
		border-top: 1px solid #f1f5f9;
	}

	.popover-footer button {
		padding: 0.4rem 0.8rem;
		border-radius: 6px;
		font-size: 0.85rem;
		font-weight: 600;
		cursor: pointer;
		transition: all 0.2s;
		white-space: nowrap;
	}

	.nav-controls {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		white-space: nowrap;
	}

	.nav-btn {
		background: #3b82f6;
		color: white;
		border: none;
	}

	.nav-btn:hover {
		background: #2563eb;
	}

	.back-btn {
		background: #64748b;
	}

	.back-btn:hover {
		background: #475569;
	}

	.skip-btn {
		background: transparent;
		color: #94a3b8;
		border: 1px solid #e2e8f0;
		font-weight: 400 !important;
		margin-right: auto;
	}

	.skip-btn:hover {
		background: #f8fafc;
		color: #64748b;
	}

	.step-info {
		font-size: 0.75rem;
		color: #94a3b8;
		min-width: 3rem;
		text-align: center;
	}

	.arrow {
		position: absolute;
		width: 12px;
		height: 12px;
		background: white;
		transform: rotate(45deg);
	}

	.popover.bottom .arrow {
		top: -6px;
		left: 50%;
		margin-left: -6px;
	}
	.popover.top .arrow {
		bottom: -6px;
		left: 50%;
		margin-left: -6px;
	}
	.popover.left .arrow {
		right: -6px;
		top: 50%;
		margin-top: -6px;
	}
	.popover.right .arrow {
		left: -6px;
		top: 50%;
		margin-top: -6px;
	}
</style>

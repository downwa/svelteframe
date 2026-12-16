<!-- FILE: src/routes/svelteframe/_components/NewPageModal.svelte -->
<script lang="ts">
	import { createEventDispatcher, onMount } from 'svelte';

	const dispatch = createEventDispatcher();

	let type: 'page' | 'component' = 'page';
	let templates: string[] = [];
	let routePath = '';
	let selectedTemplate = '';
	let modalContentEl: HTMLElement;
	let isLoading = false;
	let errorMsg = '';
	let isBackdropMouseDown = false;

	onMount(() => {
		const loadTemplates = async () => {
			try {
				const res = await fetch('/svelteframe/api/templates');
				if (!res.ok) throw new Error('Failed to load templates');
				templates = await res.json();
			} catch (e) {
				console.error(e);
			}
		};
		loadTemplates();

		function handleKeydown(event: KeyboardEvent) {
			if (event.key === 'Escape') {
				dispatch('close');
			}
		}

		window.addEventListener('keydown', handleKeydown);
		modalContentEl?.focus();

		return () => {
			window.removeEventListener('keydown', handleKeydown);
		};
	});

	async function createFile() {
		if (!routePath) return;
		isLoading = true;
		errorMsg = '';

		try {
			const res = await fetch('/svelteframe/api/files', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					action: 'create',
					type,
					routePath,
					template: selectedTemplate
				})
			});

			const result = await res.json();

			if (res.ok && result.success) {
				dispatch('created', { path: result.path });
				dispatch('close');
			} else {
				errorMsg = result.message || 'Failed to create file.';
			}
		} catch (e: any) {
			errorMsg = 'Error connecting to server.';
		} finally {
			isLoading = false;
		}
	}

	function handleBackdropKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter' || event.key === ' ') {
			dispatch('close');
		}
	}
</script>

<div
	class="modal-backdrop"
	on:mousedown={(e) => e.target === e.currentTarget && (isBackdropMouseDown = true)}
	on:mouseup={(e) => {
		if (isBackdropMouseDown && e.target === e.currentTarget) dispatch('close');
		isBackdropMouseDown = false;
	}}
	on:keydown={handleBackdropKeydown}
	role="button"
	tabindex="0"
	aria-label="Close dialog"
>
	<div
		class="modal-content"
		on:click|stopPropagation
		on:keydown|stopPropagation={() => {}}
		bind:this={modalContentEl}
		role="dialog"
		aria-modal="true"
		aria-labelledby="modal-title"
		tabindex="-1"
	>
		<h2 id="modal-title">Create New {type === 'page' ? 'Page' : 'Component'}</h2>

		{#if errorMsg}
			<div class="error-banner">{errorMsg}</div>
		{/if}

		<form on:submit|preventDefault={createFile}>
			<div class="type-toggle">
				<button type="button" class:active={type === 'page'} on:click={() => (type = 'page')}>
					Page
				</button>
				<button
					type="button"
					class:active={type === 'component'}
					on:click={() => (type = 'component')}
				>
					Component
				</button>
			</div>

			<label>
				{type === 'page' ? "Route Path (e.g., 'about/team')" : "Name (e.g., 'HeroCard')"}
				<input
					type="text"
					bind:value={routePath}
					placeholder={type === 'page' ? 'products/details' : 'MyComponent'}
					required
				/>
			</label>

			<label>
				Template
				<select bind:value={selectedTemplate}>
					<option value="">No Template (Empty File)</option>
					{#each templates as template}
						<option value={template}>{template}</option>
					{/each}
				</select>
			</label>

			<div class="actions">
				<button type="button" on:click={() => dispatch('close')} disabled={isLoading}>
					Cancel
				</button>
				<button type="submit" class="primary" disabled={isLoading || !routePath}>
					{isLoading ? 'Creating...' : 'Create'}
				</button>
			</div>
		</form>
	</div>
</div>

<style>
	.modal-backdrop {
		position: fixed;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		background: rgba(0, 0, 0, 0.7);
		display: grid;
		place-items: center;
		z-index: 1000;
	}
	.modal-content {
		background: var(--sp-bg-modal);
		color: var(--sp-text-main);
		padding: 2rem;
		border-radius: 8px;
		width: min(90%, 500px);
		border: 1px solid var(--sp-border-main);
		box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
	}
	form {
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	input,
	select {
		width: 100%;
		padding: 8px;
		background: var(--sp-bg-input);
		border: 1px solid var(--sp-border-main);
		color: var(--sp-text-main);
		border-radius: 4px;
	}
	.actions {
		display: flex;
		justify-content: flex-end;
		gap: 1rem;
		margin-top: 1rem;
	}
	.error-banner {
		background: #fee2e2;
		color: #b91c1c;
		padding: 0.75rem;
		border-radius: 4px;
		margin-bottom: 1rem;
		font-size: 0.9rem;
		border: 1px solid #fecaca;
	}
	.type-toggle {
		display: flex;
		gap: 0.5rem;
		margin-bottom: 0.5rem;
	}
	.type-toggle button {
		flex: 1;
		padding: 0.5rem;
		background: var(--sp-bg-input);
		border: 1px solid var(--sp-border-main);
		color: var(--sp-text-muted);
		border-radius: 4px;
		cursor: pointer;
		font-size: 0.9rem;
	}
	.type-toggle button.active {
		background: var(--sp-color-accent);
		color: white !important;
		border-color: var(--sp-color-accent);
	}
	button.primary {
		background: var(--sp-color-accent);
		color: white !important;
		border: none;
	}
	button.primary:hover:not(:disabled) {
		filter: brightness(1.1);
	}
	button:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
</style>

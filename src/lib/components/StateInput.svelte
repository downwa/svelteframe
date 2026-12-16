<!-- src/lib/components/StateInput.svelte -->
<script lang="ts">
	import { states, stateMap, nameMap } from '$lib/stateData';

	let {
		value = '',
		id = '',
		onupdate
	} = $props<{
		value?: string;
		id?: string;
		onupdate?: (e: { id: string; value: string }) => void;
	}>();

	let inputValue = $state('');
	let selectedStateName = $state('');
	let isUserTyping = false;
	let isInitialized = false;

	// Sync from props (e.g. zip lookup update)
	$effect(() => {
		if ((value !== inputValue && !isUserTyping) || !isInitialized) {
			inputValue = value;
			selectedStateName = stateMap.get(value) || '';
			isInitialized = true;
		}
	});

	function handleInput(event: Event) {
		const input = event.target as HTMLInputElement;
		inputValue = input.value.toUpperCase().slice(0, 2);
		selectedStateName = stateMap.get(inputValue) || '';
		onupdate?.({ id: id || '', value: inputValue });
	}

	function handleKeyDown(event: KeyboardEvent) {
		const input = event.target as HTMLInputElement;
		if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
			if (inputValue.length >= 2 && input.selectionStart === input.selectionEnd) {
				inputValue = '';
			}
		}
	}

	function handleFocus() {
		isUserTyping = true;
	}

	function handleBlur() {
		isUserTyping = false;
	}

	function handleSelect(event: Event) {
		const select = event.target as HTMLSelectElement;
		isUserTyping = false;
		selectedStateName = select.value;
		inputValue = nameMap.get(selectedStateName) || '';
		onupdate?.({ id: id || '', value: inputValue });
	}
</script>

<div class="state-input-group">
	<input
		type="text"
		{id}
		value={inputValue}
		oninput={handleInput}
		onkeydown={handleKeyDown}
		onfocus={handleFocus}
		onblur={handleBlur}
		placeholder="AK"
		maxlength="2"
		class="state-code"
		class:invalid={inputValue.length > 0 && !stateMap.has(inputValue)}
	/>
	<select
		name="{id}-select"
		id="{id}-select"
		bind:value={selectedStateName}
		onchange={handleSelect}
		class="state-select"
	>
		<option value="" disabled>Select a state...</option>
		{#each states as state}
			<option value={state.name}>{state.name}</option>
		{/each}
	</select>
</div>

<style>
	.state-input-group {
		display: flex;
		gap: 0.5rem;
	}
	.state-code {
		width: 6ch;
		flex: 0 0 auto;
		text-align: center;
		padding: 10px;
		border: 1px solid #ced4da;
		border-radius: 4px;
		text-transform: uppercase;
	}
	.state-code.invalid {
		border-color: #dc3545;
		background-color: #fff5f5;
	}
	.state-select {
		flex: 1 1 auto; /* Grow and shrink */
		padding: 10px;
		border: 1px solid #ced4da;
		border-radius: 4px;
	}
</style>

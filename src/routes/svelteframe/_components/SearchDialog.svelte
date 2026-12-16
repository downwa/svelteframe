<script lang="ts">
	import { createEventDispatcher, tick } from 'svelte';
	import FloatingToolWindow from './FloatingToolWindow.svelte';

	export let apiEndpoint = '/api/search';
	export let visible = false;

	const dispatch = createEventDispatcher();

	let query = '';
	let results: any[] = [];
	let isSearching = false;
	let activeIndex = -1;
	let searchTimeout: any;
	let resultsContainer: HTMLElement;

	// Watch query changes and debounce
	$: {
		if (query !== undefined) {
			clearTimeout(searchTimeout);
			if (query.trim().length > 2) {
				searchTimeout = setTimeout(performSearch, 300);
			} else {
				results = [];
				activeIndex = -1;
			}
		}
	}

	async function performSearch() {
		isSearching = true;
		try {
			const res = await fetch(`${apiEndpoint}?q=${encodeURIComponent(query)}`);
			if (res.ok) {
				results = await res.json();
				activeIndex = results.length > 0 ? 0 : -1;
			}
		} catch (e) {
			console.error('[SearchDialog] Error fetching results:', e);
		} finally {
			isSearching = false;
		}
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'ArrowDown') {
			e.preventDefault();
			activeIndex = Math.min(activeIndex + 1, results.length - 1);
			scrollToActive();
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			activeIndex = Math.max(activeIndex - 1, 0);
			scrollToActive();
		} else if (e.key === 'Enter' && activeIndex >= 0) {
			e.preventDefault();
			selectResult(results[activeIndex]);
		}
	}

	function selectResult(result: any, index?: number) {
		if (index !== undefined) activeIndex = index;
		dispatch('select', result);
		// Auto-close on mobile full-screen so the user can see the loaded document
		if (window.innerWidth < 600) visible = false;
	}

	function nextResult() {
		if (activeIndex < results.length - 1) {
			activeIndex++;
			selectResult(results[activeIndex]);
			scrollToActive();
		}
	}

	function prevResult() {
		if (activeIndex > 0) {
			activeIndex--;
			selectResult(results[activeIndex]);
			scrollToActive();
		}
	}

	async function scrollToActive() {
		await tick();
		if (!resultsContainer) return;
		const activeEl = resultsContainer.querySelector('.result-item.active') as HTMLElement;
		if (activeEl) {
			const containerRect = resultsContainer.getBoundingClientRect();
			const elRect = activeEl.getBoundingClientRect();
			if (elRect.bottom > containerRect.bottom) {
				resultsContainer.scrollTop += elRect.bottom - containerRect.bottom + 10;
			} else if (elRect.top < containerRect.top) {
				resultsContainer.scrollTop -= containerRect.top - elRect.top + 10;
			}
		}
	}

	function focusOnMount(node: HTMLInputElement) {
		node.focus();
	}
</script>

<FloatingToolWindow
	title="Search Documents"
	{visible}
	width={450}
	height={550}
	on:close={() => (visible = false)}
>
	<div class="search-container">
		<div class="search-bar">
			<input
				type="text"
				bind:value={query}
				placeholder="Type to search..."
				on:keydown={handleKeydown}
				use:focusOnMount
			/>
			{#if query}
				<button class="clear-search" on:click={() => (query = '')} aria-label="Clear search"
					>&times;</button
				>
			{/if}
			{#if isSearching}
				<span class="spinner">⏳</span>
			{/if}
		</div>

		<!-- Navigation controls if we have results -->
		{#if results.length > 0}
			<div class="search-nav">
				<span>{activeIndex + 1} of {results.length} matches</span>
				<div class="nav-buttons">
					<button on:click={prevResult} disabled={activeIndex <= 0}>↑ Prev</button>
					<button on:click={nextResult} disabled={activeIndex >= results.length - 1}>Next ↓</button>
				</div>
			</div>
		{/if}

		<div class="results-list" bind:this={resultsContainer}>
			{#if query.length > 2 && results.length === 0 && !isSearching}
				<div class="no-results">No results found for "{query}"</div>
			{:else if results.length > 0}
				{#each results as result, i}
					<button
						type="button"
						class="result-item"
						class:active={i === activeIndex}
						on:click={() => selectResult(result, i)}
						on:keydown={(e) => e.key === 'Enter' && selectResult(result, i)}
					>
						<div class="result-title">{result.title || result.filename}</div>
						<div class="result-meta">Page {result.pageNumber}</div>
						{#if result.content}
							<div class="result-snippet">...{result.content.substring(0, 150)}...</div>
						{/if}
					</button>
				{/each}
			{/if}
		</div>
	</div>
</FloatingToolWindow>

<style>
	.search-container {
		display: flex;
		flex-direction: column;
		height: 100%;
		color: var(--sp-text-main, #eee);
	}
	.search-bar {
		padding: 10px;
		border-bottom: 1px solid var(--sp-border-divider, #444);
		display: flex;
		align-items: center;
		gap: 10px;
		background: var(--sp-bg-header, #2a2d2e);
	}
	.search-bar input {
		flex: 1;
		background: var(--sp-bg-input, #000);
		border: 1px solid var(--sp-border-input, #555);
		color: var(--sp-text-input, #fff);
		padding: 8px 12px;
		border-radius: 4px;
		outline: none;
		font-size: 1rem;
	}
	.search-bar input:focus {
		border-color: #3b82f6;
	}
	.search-bar {
		position: relative;
	}
	.clear-search {
		position: absolute;
		right: 40px;
		top: 50%;
		transform: translateY(-50%);
		background: none;
		border: none;
		color: #9ca3af;
		font-size: 1.25rem;
		cursor: pointer;
		line-height: 1;
		padding: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: 2;
	}
	.clear-search:hover {
		color: #fff;
	}
	.search-nav {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 8px 15px;
		background: var(--sp-bg-sidebar, #1e1e1e);
		border-bottom: 1px solid var(--sp-border-divider, #444);
		font-size: 0.85rem;
	}
	.nav-buttons button {
		background: #333;
		border: 1px solid #444;
		color: #ccc;
		padding: 4px 10px;
		margin-left: 5px;
		border-radius: 4px;
		cursor: pointer;
	}
	.nav-buttons button:hover:not(:disabled) {
		background: #444;
		color: #fff;
		border-color: #555;
	}
	.nav-buttons button:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
	.results-list {
		flex: 1;
		overflow-y: auto;
		padding: 10px;
		background: var(--sp-bg-main, #1e1e1e);
	}
	.result-item {
		width: 100%;
		text-align: left;
		background: none;
		padding: 12px;
		border: 1px solid transparent;
		border-bottom-color: var(--sp-border-divider, #333);
		cursor: pointer;
		border-radius: 4px;
		margin-bottom: 5px;
		transition: background-color 0.1s;
		display: block;
	}
	.result-item:hover {
		background: rgba(255, 255, 255, 0.05);
	}
	.result-item.active {
		background: rgba(59, 130, 246, 0.15);
		border-color: #3b82f6;
	}
	.result-title {
		font-weight: bold;
		font-size: 0.95rem;
		margin-bottom: 4px;
		word-break: break-word;
		color: #fff;
	}
	.result-meta {
		font-size: 0.8rem;
		color: #aaa;
		margin-bottom: 6px;
	}
	.result-snippet {
		font-size: 0.85rem;
		color: #aaa;
		line-height: 1.4;
		display: -webkit-box;
		-webkit-line-clamp: 3;
		-webkit-box-orient: vertical;
		line-clamp: 3;
		overflow: hidden;
	}
	.no-results {
		color: #888;
		text-align: center;
		padding: 30px 20px;
	}
	.spinner {
		font-size: 1.2rem;
		animation: spin 1s linear infinite;
	}
	@keyframes spin {
		100% {
			transform: rotate(360deg);
		}
	}
</style>

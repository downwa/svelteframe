<script lang="ts">
	/**
	 * Premium API Explorer Component
	 * Built for SvelteFrame
	 */
	import { onMount } from 'svelte';
	import { fade, slide } from 'svelte/transition';
	import * as cryptoUtils from '$routes/svelteframe/lib/client/crypto';

	export interface ApiTestCase {
		label: string;
		payload: any;
	}

	export interface ApiEndpoint {
		name: string;
		path: string;
		method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
		description?: string;
		docs?: string; // Markdown/HTML documentation content
		defaultPayload?: any;
		isDynamic?: boolean;
		contentType?: 'application/json' | 'multipart/form-data';
		testCases?: { label: string; payload: any }[];
	}

	export interface ApiCategory {
		name: string;
		endpoints: ApiEndpoint[];
	}

	let { categories }: { categories: ApiCategory[] } = $props();

	let selectedEndpoint: ApiEndpoint | null = $state(null);
	let currentPath = $state('');
	let currentPayload = $state('');
	let response: { status: number; data: any } | null = $state(null);
	let isLoading = $state(false);
	let error: string | null = $state(null);

	// Documentation Modal State
	let showDocs = $state(false);
	let docContent = $state('');
	let modalPos = $state({ x: 100, y: 100 });
	let modalSize = $state({ w: 550, h: 450 });
	let isDragging = false;
	let isResizing = false;
	let startPos = { x: 0, y: 0 };

	function selectEndpoint(endpoint: ApiEndpoint) {
		selectedEndpoint = endpoint;
		currentPath = endpoint.path;
		currentPayload = endpoint.defaultPayload
			? JSON.stringify(endpoint.defaultPayload, null, 2)
			: '{}';
		response = null;
		error = null;
	}

	function applyTestCase(testCase: ApiTestCase) {
		currentPayload = JSON.stringify(testCase.payload, null, 2);
	}

	function toggleDocs() {
		if (selectedEndpoint?.docs) {
			docContent = selectedEndpoint.docs;
			showDocs = !showDocs;
		}
	}

	async function testApi() {
		if (!selectedEndpoint) return;
		isLoading = true;
		error = null;
		response = null;

		try {
			const options: RequestInit = {
				method: selectedEndpoint.method
			};

			if (selectedEndpoint.method !== 'GET') {
				if (selectedEndpoint.contentType === 'multipart/form-data') {
					const formData = new FormData();
					try {
						const payload = JSON.parse(currentPayload);
						for (const key in payload) {
							if (key === 'file') {
								// Mock a file for the explorer
								const blob = new Blob([payload[key]], { type: 'text/plain' });
								formData.append('file', blob, 'test-upload.txt');
							} else {
								formData.append(key, payload[key]);
							}
						}
						options.body = formData;
					} catch (e) {
						throw new Error('Invalid JSON payload for multipart data');
					}
				} else {
					options.headers = {
						'Content-Type': 'application/json'
					};
					options.body = currentPayload;
				}
			}

			const res = await fetch(currentPath, options);

			// Safely handle different response types
			const contentType = res.headers.get('Content-Type');
			let data;

			if (contentType && contentType.includes('application/json')) {
				try {
					data = await res.json();
				} catch (e) {
					data = await res.text();
				}
			} else {
				data = await res.text();
			}

			response = {
				status: res.status,
				data
			};
		} catch (err: any) {
			error = err.message || 'Failed to execute request';
		} finally {
			isLoading = false;
		}
	}

	// Modal Interaction Handlers
	function handleMouseDown(e: MouseEvent) {
		if ((e.target as HTMLElement).closest('.modal-header')) {
			isDragging = true;
			startPos = { x: e.clientX - modalPos.x, y: e.clientY - modalPos.y };
		} else if ((e.target as HTMLElement).closest('.resize-handle')) {
			isResizing = true;
			startPos = { x: e.clientX, y: e.clientY };
		}
	}

	function handleMouseMove(e: MouseEvent) {
		if (isDragging) {
			modalPos = { x: e.clientX - startPos.x, y: e.clientY - startPos.y };
		} else if (isResizing) {
			const dx = e.clientX - startPos.x;
			const dy = e.clientY - startPos.y;
			modalSize = { w: modalSize.w + dx, h: modalSize.h + dy };
			startPos = { x: e.clientX, y: e.clientY };
		}
	}

	function handleMouseUp() {
		isDragging = false;
		isResizing = false;
	}

	// Auto-select first endpoint on mount if available
	onMount(() => {
		// Expose utilities for console debugging
		(window as any).SvelteFrame = {
			crypto: cryptoUtils,
			getMek: async () => {
				const b64 = sessionStorage.getItem('MEK');
				if (!b64) {
					console.error('[SvelteFrame] MEK not found in sessionStorage. Are you logged in?');
					return null;
				}
				return await cryptoUtils.importKeyFromBase64(b64);
			}
		};

		if (categories.length > 0 && categories[0].endpoints.length > 0) {
			selectEndpoint(categories[0].endpoints[0]);
		}

		window.addEventListener('mousemove', handleMouseMove);
		window.addEventListener('mouseup', handleMouseUp);
		return () => {
			window.removeEventListener('mousemove', handleMouseMove);
			window.removeEventListener('mouseup', handleMouseUp);
		};
	});
</script>

<div class="explorer-container">
	<!-- Sidebar -->
	<aside class="sidebar">
		<div class="sidebar-header">
			<h2>API Explorer</h2>
		</div>
		<div class="categories-list">
			{#each categories as category}
				<div class="category">
					<h3 class="category-name">{category.name}</h3>
					<div class="endpoints">
						{#each category.endpoints as endpoint}
							<button
								class="endpoint-btn"
								class:active={selectedEndpoint?.path === endpoint.path &&
									selectedEndpoint?.method === endpoint.method}
								onclick={() => selectEndpoint(endpoint)}
							>
								<span class="method" class:post={endpoint.method === 'POST'}>
									{endpoint.method}
								</span>
								<span class="path">
									{endpoint.name ||
										endpoint.path.split('?')[0].replace('/svelteframe/api', '').replace('/api', '')}
								</span>
							</button>
						{/each}
					</div>
				</div>
			{/each}
		</div>
	</aside>

	<!-- Main Content -->
	<main class="main-content">
		{#if selectedEndpoint}
			<div class="endpoint-detail" in:fade={{ duration: 200 }}>
				<header class="detail-header">
					<div class="title-row">
						<h1>{selectedEndpoint.name}</h1>
						<div class="badge-group">
							<span class="method-badge {selectedEndpoint.method.toLowerCase()}"
								>{selectedEndpoint.method}</span
							>
							{#if selectedEndpoint.docs}
								<button class="docs-trigger" onclick={toggleDocs} title="View Integration Docs">
									Docs & Console
								</button>
							{/if}
						</div>
					</div>
					<div class="path-editor">
						<span class="path-label">Endpoint URL:</span>
						<input
							type="text"
							bind:value={currentPath}
							class="path-input"
							placeholder="/svelteframe/api/..."
						/>
					</div>
					<p class="description">{selectedEndpoint.description}</p>
				</header>

				<section class="request-section">
					<div class="section-header">
						<h2>Request</h2>
						{#if selectedEndpoint.testCases && selectedEndpoint.testCases.length > 0}
							<div class="presets">
								<span class="presets-label">Presets:</span>
								{#each selectedEndpoint.testCases as tc}
									<button
										class="preset-btn"
										onclick={() => applyTestCase(tc)}
										title="Apply preset: {tc.label}"
									>
										{tc.label}
									</button>
								{/each}
							</div>
						{/if}
					</div>

					{#if selectedEndpoint.method !== 'GET'}
						<div class="payload-editor">
							<textarea
								bind:value={currentPayload}
								placeholder="Enter JSON payload..."
								spellcheck="false"
							></textarea>
						</div>
					{:else}
						<div class="get-message">
							<p>This is a GET request. No body is required.</p>
						</div>
					{/if}

					<div class="actions">
						<button class="test-btn" onclick={testApi} disabled={isLoading}>
							{isLoading ? 'Executing...' : 'Send Request'}
						</button>
					</div>
				</section>

				{#if response || error || isLoading}
					<section class="response-section" in:slide>
						<div class="section-header">
							<h2>Response</h2>
							{#if response}
								<span
									class="status-badge"
									class:success={response.status < 400}
									class:error={response.status >= 400}
								>
									Status: {response.status}
								</span>
							{/if}
						</div>

						<div class="response-viewer">
							{#if isLoading}
								<div class="loading-state">
									<div class="spinner"></div>
									<p>Waiting for response...</p>
								</div>
							{:else if error}
								<div class="error-state">
									<p>{error}</p>
								</div>
							{:else if response}
								<pre class="response-display"><code
										>{typeof response.data === 'string'
											? response.data
											: JSON.stringify(response.data, null, 2)}</code
									></pre>
							{/if}
						</div>
					</section>
				{/if}
			</div>
		{:else}
			<div class="empty-state">
				<p>Select an endpoint from the sidebar to begin.</p>
			</div>
		{/if}
	</main>

	<!-- Documentation Modal -->
	{#if showDocs}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="doc-modal"
			role="dialog"
			aria-label="Integration Guide"
			tabindex="-1"
			style="left: {modalPos.x}px; top: {modalPos.y}px; width: {modalSize.w}px; height: {modalSize.h}px;"
			onmousedown={handleMouseDown}
			transition:fade={{ duration: 150 }}
		>
			<div class="modal-header">
				<div class="modal-title">
					<span class="icon">📖</span>
					Integration Guide
				</div>
				<button class="close-btn" onclick={() => (showDocs = false)}>&times;</button>
			</div>
			<div class="modal-body">
				<div class="doc-content">
					{@html docContent}
				</div>
			</div>
			<div class="resize-handle"></div>
		</div>
	{/if}
</div>

<style>
	.explorer-container {
		display: grid;
		grid-template-columns: 320px 1fr;
		height: calc(100vh - 204px); /* Constrain to viewport minus hero */
		overflow: hidden;
		background: #0f172a;
		color: #f8fafc;
		font-family: 'Inter', system-ui, sans-serif;
	}

	/* Sidebar Styles */
	.sidebar {
		background: #1e293b;
		border-right: 1px solid #334155;
		display: flex;
		flex-direction: column;
		overflow-y: auto;
	}

	.sidebar-header {
		padding: 1.5rem;
		border-bottom: 1px solid #334155;
	}

	.sidebar-header h2 {
		margin: 0;
		font-size: 1.25rem;
		font-weight: 600;
		color: #38bdf8;
	}

	.categories-list {
		flex: 1;
		overflow-y: auto;
		padding: 1rem;
	}

	.category {
		margin-bottom: 1.5rem;
	}

	.category-name {
		font-size: 0.75rem;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #94a3b8;
		margin-bottom: 0.5rem;
		padding-left: 0.5rem;
	}

	.endpoints {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
	}

	.endpoint-btn {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.625rem 0.75rem;
		border: none;
		background: transparent;
		color: #cbd5e1;
		text-align: left;
		cursor: pointer;
		border-radius: 0.375rem;
		transition: all 0.2s;
		font-size: 0.875rem;
	}

	.endpoint-btn:hover {
		background: #334155;
		color: #f8fafc;
	}

	.endpoint-btn.active {
		background: #0ea5e9;
		color: #ffffff;
	}

	.method {
		font-size: 0.625rem;
		font-weight: 700;
		padding: 0.125rem 0.375rem;
		border-radius: 0.25rem;
		background: #475569;
		width: 40px;
		text-align: center;
	}

	.method.get {
		background: #10b981;
	}
	.method.post {
		background: #3b82f6;
	}
	.method.put {
		background: #f59e0b;
	}
	.method.delete {
		background: #ef4444;
	}

	.endpoint-btn.active .method {
		background: rgba(255, 255, 255, 0.2);
	}

	/* Main Content Styles */
	.main-content {
		overflow-y: auto;
		background: #0f172a;
	}

	.endpoint-detail {
		max-width: 900px;
		margin: 0 auto;
		padding: 3rem;
	}

	.detail-header {
		margin-bottom: 3rem;
	}

	.title-row {
		display: flex;
		align-items: center;
		gap: 1rem;
		margin-bottom: 1rem;
	}

	.title-row h1 {
		margin: 0;
		font-size: 2.25rem;
		font-weight: 700;
		color: #f8fafc; /* High contrast white */
	}

	.method-badge {
		padding: 0.25rem 0.75rem;
		border-radius: 1rem;
		font-size: 0.75rem;
		font-weight: 700;
		text-transform: uppercase;
	}

	.method-badge.get {
		background: rgba(16, 185, 129, 0.2);
		color: #10b981;
	}
	.method-badge.post {
		background: rgba(59, 130, 246, 0.2);
		color: #3b82f6;
	}
	.method-badge.put {
		background: rgba(245, 158, 11, 0.2);
		color: #f59e0b;
	}
	.method-badge.delete {
		background: rgba(239, 68, 68, 0.2);
		color: #ef4444;
	}

	.path-display {
		display: block;
		padding: 0.75rem 1rem;
		background: #1e293b;
		border: 1px solid #334155;
		border-radius: 0.5rem;
		color: #e2e8f0;
		font-size: 0.875rem;
		margin-bottom: 1rem;
	}

	.description {
		color: #94a3b8;
		font-size: 1.125rem;
		line-height: 1.6;
	}

	.badge-group {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}

	.docs-trigger {
		background: rgba(14, 165, 233, 0.1);
		border: 1px solid #0ea5e9;
		color: #0ea5e9;
		padding: 0.25rem 0.75rem;
		border-radius: 99px;
		font-size: 0.75rem;
		font-weight: 600;
		cursor: pointer;
		transition: all 0.2s;
	}

	.docs-trigger:hover {
		background: #0ea5e9;
		color: white;
	}

	section {
		margin-bottom: 2.5rem;
		background: #1e293b;
		border-radius: 1rem;
		border: 1px solid #334155;
		overflow: hidden;
	}

	.section-header {
		padding: 1rem 1.5rem;
		background: #334155;
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.section-header h2 {
		margin: 0;
		font-size: 0.875rem;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: #cbd5e1;
	}

	/* Presets */
	.presets {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.presets-label {
		font-size: 0.75rem;
		color: #94a3b8;
	}

	.preset-btn {
		padding: 0.25rem 0.5rem;
		background: #475569;
		border: none;
		border-radius: 0.25rem;
		color: #f8fafc;
		font-size: 0.7rem;
		cursor: pointer;
		transition: background 0.2s;
	}

	.preset-btn:hover {
		background: #64748b;
	}

	/* Editor */
	.payload-editor {
		padding: 1.5rem;
	}

	textarea {
		width: 100%;
		height: 250px;
		background: #0f172a;
		color: #e2e8f0;
		border: 1px solid #334155;
		border-radius: 0.5rem;
		padding: 1rem;
		font-family: 'Fira Code', monospace;
		font-size: 0.875rem;
		resize: vertical;
	}

	textarea:focus {
		outline: none;
		border-color: #0ea5e9;
		box-shadow: 0 0 0 1px #0ea5e9;
	}

	.get-message {
		padding: 2rem;
		text-align: center;
		color: #94a3b8;
	}

	.actions {
		padding: 1rem 1.5rem;
		background: #334155;
		display: flex;
		justify-content: flex-end;
	}

	.test-btn {
		padding: 0.625rem 1.25rem;
		background: #0ea5e9;
		color: white;
		border: none;
		border-radius: 0.5rem;
		font-weight: 600;
		cursor: pointer;
		transition: all 0.2s;
	}

	.test-btn:hover:not(:disabled) {
		background: #0284c7;
		transform: translateY(-1px);
	}

	.test-btn:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}

	/* Response Viewer */
	.response-viewer {
		padding: 1.5rem;
		min-height: 100px;
	}

	.status-badge {
		font-size: 0.75rem;
		font-weight: 700;
		padding: 0.25rem 0.5rem;
		border-radius: 0.25rem;
	}

	.status-badge.success {
		background: rgba(16, 185, 129, 0.2);
		color: #10b981;
	}
	.status-badge.error {
		background: rgba(239, 68, 68, 0.2);
		color: #ef4444;
	}

	.response-display {
		margin: 0;
		padding: 1rem;
		background: #0f172a;
		border-radius: 0.5rem;
		overflow-x: auto;
		max-height: 500px;
		overflow-y: auto;
		white-space: pre-wrap;
		word-break: break-all;
	}

	.response-display code {
		color: #38bdf8;
		font-family: 'Fira Code', monospace;
		font-size: 0.875rem;
	}

	.loading-state {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		height: 200px;
		color: #94a3b8;
	}

	.spinner {
		width: 2rem;
		height: 2rem;
		border: 3px solid #334155;
		border-top-color: #0ea5e9;
		border-radius: 50%;
		animation: spin 1s linear infinite;
		margin-bottom: 1rem;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	.error-state {
		padding: 1.5rem;
		background: rgba(239, 68, 68, 0.1);
		border-radius: 0.5rem;
		color: #ef4444;
		border: 1px solid rgba(239, 68, 68, 0.2);
	}

	.empty-state {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 100%;
		color: #94a3b8;
		font-size: 1.25rem;
	}

	/* Documentation Modal Styles */
	.doc-modal {
		position: fixed;
		z-index: 10000;
		background: #1e293b;
		border: 1px solid #334155;
		border-radius: 0.75rem;
		box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5);
		display: flex;
		flex-direction: column;
		overflow: hidden;
		user-select: none;
	}

	.path {
		flex: 1;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		font-family: 'Fira Code', monospace;
		font-size: 0.75rem;
	}

	.modal-header {
		background: #334155;
		padding: 0.75rem 1rem;
		display: flex;
		align-items: center;
		justify-content: space-between;
		cursor: move;
	}

	.modal-title {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.875rem;
		font-weight: 600;
		color: #f1f5f9;
	}

	.close-btn {
		background: transparent;
		border: none;
		color: #94a3b8;
		font-size: 1.25rem;
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 0.25rem;
		transition: color 0.2s;
	}

	.close-btn:hover {
		color: #f1f5f9;
	}

	.modal-body {
		flex: 1;
		padding: 1.5rem;
		overflow-y: auto;
		background: #0f172a;
		user-select: text;
	}

	.doc-content {
		color: #cbd5e1;
		font-size: 0.9375rem;
		line-height: 1.6;
	}

	.doc-content :global(h2) {
		color: #38bdf8;
		font-size: 1.125rem;
		margin: 1.5rem 0 0.75rem;
	}

	.doc-content :global(h3) {
		color: #94a3b8;
		font-size: 0.875rem;
		text-transform: uppercase;
		margin-top: 1.5rem;
	}

	.path-display {
		display: block;
		background: #0f172a;
		padding: 0.75rem 1rem;
		border-radius: 0.5rem;
		color: #38bdf8;
		font-family: 'Fira Code', monospace;
		margin: 1rem 0;
		border: 1px solid #334155;
	}

	.path-editor {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		margin: 1rem 0;
	}

	.path-label {
		font-size: 0.75rem;
		color: #94a3b8;
		font-weight: 600;
		text-transform: uppercase;
	}

	.path-input {
		background: #0f172a;
		border: 1px solid #334155;
		color: #38bdf8;
		padding: 0.75rem 1rem;
		border-radius: 0.5rem;
		font-family: 'Fira Code', monospace;
		font-size: 0.9375rem;
		width: 100%;
		transition: border-color 0.2s;
	}

	.path-input:focus {
		outline: none;
		border-color: #38bdf8;
		box-shadow: 0 0 0 2px rgba(56, 189, 248, 0.2);
	}

	.doc-content :global(code) {
		background: #1e293b;
		padding: 0.2rem 0.4rem;
		border-radius: 0.25rem;
		color: #fbbf24;
		font-family: 'Fira Code', monospace;
	}

	.doc-content :global(pre) {
		background: #1e293b;
		padding: 1rem;
		border-radius: 0.5rem;
		overflow-x: auto;
		margin: 1rem 0;
	}

	.doc-content :global(pre code) {
		background: transparent;
		padding: 0;
		color: #38bdf8;
	}

	.resize-handle {
		position: absolute;
		bottom: 0;
		right: 0;
		width: 15px;
		height: 15px;
		cursor: nwse-resize;
		background: linear-gradient(135deg, transparent 50%, #475569 50%);
	}
</style>

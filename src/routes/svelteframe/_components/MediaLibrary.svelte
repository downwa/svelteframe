<script lang="ts">
	import { onMount, createEventDispatcher } from 'svelte';
	import { fade, slide } from 'svelte/transition';
	import { hasPermission } from '$routes/svelteframe/lib/client/access';
	import PDFViewer from './PDFViewer.svelte';

	export let selectMode = false;
	export let allowedTypes: 'image' | 'document' | 'any' = 'any';

	const dispatch = createEventDispatcher();

	let mediaItems: any[] = [];
	let filteredItems: any[] = [];
	let isLoading = true;
	let searchQuery = '';
	let selectedItem: any = null;
	let viewMode: 'grid' | 'list' = 'grid';

	let fileInput: HTMLInputElement;
	let isUploading = false;
	let optimizeOnUpload = true;

	$: {
		let items = mediaItems;
		if (searchQuery) {
			const q = searchQuery.toLowerCase();
			items = items.filter(
				(item) => item.name.toLowerCase().includes(q) || item.url.toLowerCase().includes(q)
			);
		}
		if (allowedTypes !== 'any') {
			items = items.filter((item) => item.type === allowedTypes);
		}
		filteredItems = items;
	}

	onMount(async () => {
		await loadMedia();
	});

	let loadTimeout: any;

	async function loadMedia() {
		if (isLoading && mediaItems.length > 0) return; // Don't double-load if we have data
		isLoading = true;

		if (loadTimeout) clearTimeout(loadTimeout);
		loadTimeout = setTimeout(() => {
			if (isLoading) {
				console.warn('[MediaLibrary] loadMedia timed out');
				isLoading = false;
			}
		}, 10000);

		try {
			const res = await fetch('/svelteframe/api/media');
			if (res.ok) {
				mediaItems = await res.json();
			}
		} catch (e) {
			console.error('Failed to load media:', e);
		} finally {
			isLoading = false;
			if (loadTimeout) clearTimeout(loadTimeout);
		}
	}

	async function handleUpload(e: Event) {
		const files = (e.target as HTMLInputElement).files;
		if (!files || files.length === 0) return;

		isUploading = true;
		try {
			const formData = new FormData();
			for (let i = 0; i < files.length; i++) {
				formData.append('files', files[i]);
			}

			// Auto-select target dir based on first file type
			const firstExt = files[0].name.split('.').pop()?.toLowerCase();
			const isDoc = ['pdf', 'doc', 'docx'].includes(firstExt || '');
			formData.append('targetDir', isDoc ? 'static/documents' : 'static/images');
			formData.append('optimize', optimizeOnUpload.toString());

			const res = await fetch('/svelteframe/api/media/upload', {
				method: 'POST',
				body: formData
			});

			if (res.ok) {
				await loadMedia();
				if (fileInput) fileInput.value = '';
			} else {
				const err = await res.json();
				alert(`Upload failed: ${err.error}`);
			}
		} catch (err) {
			console.error(err);
			alert('Upload failed.');
		} finally {
			isUploading = false;
		}
	}

	function select() {
		if (selectedItem) {
			dispatch('select', selectedItem.url);
		}
	}

	function formatSize(bytes: number) {
		if (bytes === 0) return '0 B';
		const k = 1024;
		const sizes = ['B', 'KB', 'MB', 'GB'];
		const i = Math.floor(Math.log(bytes) / Math.log(k));
		return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
	}

	function getThumbnail(item: any) {
		if (item.type === 'image') return item.url;
		return ''; // Use icon
	}

	async function deleteMedia() {
		if (!selectedItem) return;
		if (
			!confirm(
				`Are you sure you want to PERMANENTLY delete "${selectedItem.name}" and all its versions from the server? This action cannot be undone.`
			)
		)
			return;

		try {
			const res = await fetch('/svelteframe/api/media', {
				method: 'DELETE',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ urls: selectedItem.versions.map((v: any) => v.url) })
			});

			if (res.ok) {
				selectedItem = null;
				await loadMedia();
			} else {
				const err = await res.json();
				alert(`Delete failed: ${err.error}`);
			}
		} catch (err) {
			console.error(err);
			alert('Delete failed.');
		}
	}
</script>

<div class="media-library-container">
	<header class="library-header">
		<div class="toolchain">
			<div class="search-box">
				<input type="text" bind:value={searchQuery} placeholder="Search media..." />
				{#if searchQuery}
					<button class="btn-clear" on:click={() => (searchQuery = '')} aria-label="Clear search"
						>×</button
					>
				{/if}
			</div>
			<div class="view-toggle">
				<button class:active={viewMode === 'grid'} on:click={() => (viewMode = 'grid')}>Grid</button
				>
				<button class:active={viewMode === 'list'} on:click={() => (viewMode = 'list')}>List</button
				>
			</div>
			<label class="optimize-toggle">
				<input type="checkbox" bind:checked={optimizeOnUpload} /> Optimize
			</label>
			<button class="btn-upload" disabled={isUploading} on:click={() => fileInput.click()}>
				{isUploading ? 'Uploading...' : 'Upload'}
			</button>
			<input
				type="file"
				multiple
				bind:this={fileInput}
				on:change={handleUpload}
				style="display:none"
			/>
		</div>
	</header>

	<div class="library-main">
		<div class="items-grid-container">
			{#if isLoading}
				<div class="loading">Loading media...</div>
			{:else if filteredItems.length === 0}
				<div class="empty">No media found.</div>
			{:else}
				<div class="media-grid" class:list-view={viewMode === 'list'}>
					{#each filteredItems as item}
						<div
							class="media-card"
							class:selected={selectedItem === item}
							on:click={() => (selectedItem = item)}
							on:keydown={(e) => e.key === 'Enter' && (selectedItem = item)}
							role="button"
							tabindex="0"
						>
							<div class="card-preview">
								{#if item.type === 'image'}
									<img src={item.url} alt={item.name} loading="lazy" />
								{:else if item.type === 'document'}
									<div class="doc-icon">PDF</div>
								{:else}
									<div class="other-icon">?</div>
								{/if}

								<div
									class="version-tooltip"
									title={item.versions
										.map((v: any) => `${v.ext} (${v.label || 'Original'})`)
										.join('\n')}
								>
									{item.versions.length}
									{viewMode === 'list' ? 'vers' : 'versions'}
								</div>
							</div>
							<div class="card-info">
								<span class="name">{item.name}</span>
							</div>
						</div>
					{/each}
				</div>
			{/if}
		</div>

		<aside class="library-sidebar">
			{#if selectedItem}
				<div class="sidebar-content" in:fade>
					<div class="sidebar-scroll-area">
						<h3>Details</h3>
						<div class="preview-large">
							{#if selectedItem.type === 'image'}
								<img src={selectedItem.url} alt={selectedItem.name} />
							{:else if selectedItem.type === 'document' || selectedItem.name
									.toLowerCase()
									.endsWith('.pdf')}
								<div class="pdf-mini-preview">
									<PDFViewer url={selectedItem.url} title={selectedItem.name} />
								</div>
							{:else}
								<div class="file-icon-large">📄</div>
							{/if}
						</div>
						<div class="metadata">
							<div class="meta-row">
								<span class="label">Name:</span> <span>{selectedItem.name}</span>
							</div>
							<div class="meta-row">
								<span class="label">Type:</span> <span>{selectedItem.type}</span>
							</div>
							<div class="meta-row">
								<span class="label">Size:</span> <span>{formatSize(selectedItem.size)}</span>
							</div>
							<div class="meta-row">
								<span class="label">Path:</span> <span class="path">{selectedItem.url}</span>
							</div>
						</div>

						<div class="versions-list">
							<h4>Available Versions</h4>
							{#each selectedItem.versions as version}
								<div class="version-item">
									<span class="v-label">{version.label || 'Original'} ({version.ext})</span>
									<a href={version.url} target="_blank">View</a>
								</div>
							{/each}
						</div>
					</div>

					<div class="sidebar-actions">
						{#if selectMode}
							<button class="btn-select" on:click={select}>Select File</button>
						{/if}
						<button
							class="btn-delete-media"
							title="Permanently delete this media (this will actually delete the file from the server)"
							on:click={deleteMedia}
						>
							Delete Media
						</button>
					</div>
				</div>
			{:else}
				<div class="sidebar-empty">Select an item to view details.</div>
			{/if}
		</aside>
	</div>
</div>

<style>
	.media-library-container {
		display: flex;
		flex-direction: column;
		height: 100%;
		background: #fff;
		color: #333;
		font-size: 0.9rem;
	}

	.library-header {
		padding: 1rem;
		border-bottom: 1px solid #eee;
		background: #f8f9fa;
	}

	.toolchain {
		display: flex;
		gap: 1rem;
		align-items: center;
		flex-wrap: wrap;
	}

	.search-box {
		position: relative;
		display: flex;
		align-items: center;
	}

	.search-box input {
		padding: 0.5rem 2.2rem 0.5rem 1rem;
		border: 1px solid #e1e4e8;
		border-radius: 8px;
		width: 240px;
		background: #fff;
		transition: all 0.2s;
		font-size: 0.9rem;
	}

	.btn-clear {
		position: absolute;
		right: 0.8rem;
		background: none;
		border: none;
		color: #999;
		font-size: 1.2rem;
		cursor: pointer;
		line-height: 1;
		padding: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		transition: color 0.15s;
	}

	.btn-clear:hover {
		color: #333;
	}

	.search-box input:focus {
		outline: none;
		border-color: #0076ff;
		box-shadow: 0 0 0 3px rgba(0, 118, 255, 0.1);
	}

	.view-toggle {
		display: flex;
		background: #f1f3f5;
		padding: 3px;
		border-radius: 8px;
		gap: 2px;
	}

	.view-toggle button {
		padding: 0.4rem 0.8rem;
		border: none;
		background: transparent;
		color: #666;
		cursor: pointer;
		border-radius: 6px;
		font-size: 0.85rem;
		font-weight: 500;
		transition: all 0.2s;
	}

	.view-toggle button.active {
		background: #fff;
		color: #0076ff;
		box-shadow: 0 2px 4px rgba(0, 0, 0, 0.05);
	}

	.optimize-toggle {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.85rem;
		color: #666;
		cursor: pointer;
	}

	.btn-upload {
		background: #0076ff;
		color: #fff;
		border: none;
		padding: 0.5rem 1.2rem;
		border-radius: 8px;
		cursor: pointer;
		font-weight: 600;
		transition: all 0.2s;
		margin-left: auto;
	}

	.btn-upload:hover:not(:disabled) {
		background: #0060d0;
		transform: translateY(-1px);
		box-shadow: 0 4px 12px rgba(0, 118, 255, 0.2);
	}

	.btn-upload:active {
		transform: translateY(0);
	}

	.btn-upload:disabled {
		opacity: 0.6;
	}

	.library-main {
		display: flex;
		flex: 1;
		overflow: hidden;
	}

	.items-grid-container {
		flex: 1;
		overflow-y: auto;
		padding: 1rem;
		background: #f1f3f5;
	}

	.media-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
		gap: 1rem;
	}

	.media-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
		gap: 1.2rem;
	}

	.media-grid.list-view {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.media-grid.list-view .media-card {
		flex-direction: row;
		height: 50px;
		align-items: center;
	}

	.media-grid.list-view .card-preview {
		width: 50px;
		height: 50px;
		aspect-ratio: auto;
	}

	.media-grid.list-view .card-info {
		text-align: left;
		padding-left: 1rem;
		flex: 1;
	}

	.media-card {
		background: #fff;
		border-radius: 10px;
		overflow: hidden;
		border: 2px solid transparent;
		cursor: pointer;
		position: relative;
		display: flex;
		flex-direction: column;
		box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
		transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
	}

	.media-card:hover {
		transform: translateY(-2px);
		box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
	}
	.media-card.selected {
		border-color: #007bff;
	}

	.card-preview {
		aspect-ratio: 1;
		background: #eee;
		display: flex;
		align-items: center;
		justify-content: center;
		position: relative;
	}

	.card-preview img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.version-tooltip {
		position: absolute;
		bottom: 4px;
		right: 4px;
		background: rgba(0, 0, 0, 0.6);
		color: #fff;
		font-size: 0.7rem;
		padding: 2px 4px;
		border-radius: 2px;
	}

	.doc-icon {
		font-weight: bold;
		color: #dc3545;
	}

	.card-info {
		padding: 0.5rem;
		font-size: 0.75rem;
		text-align: center;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.library-sidebar {
		width: 320px;
		background: #fff;
		border-left: 1px solid #eee;
		display: flex;
		flex-direction: column;
		overflow: hidden;
	}

	.sidebar-content {
		display: flex;
		flex-direction: column;
		height: 100%;
		overflow: hidden;
	}

	.sidebar-scroll-area {
		flex: 1;
		overflow-y: auto;
		padding: 1rem;
	}

	.sidebar-empty {
		padding: 1rem;
		text-align: center;
		color: #666;
	}

	.sidebar-actions {
		padding: 1rem;
		border-top: 1px solid #eee;
		background: #f8f9fa;
	}

	.preview-large {
		width: 100%;
		aspect-ratio: 1 / 1.29;
		background: #f8f9fa;
		display: flex;
		align-items: center;
		justify-content: center;
		border: 1px solid #eee;
		margin-bottom: 1rem;
		overflow: hidden;
	}

	.pdf-mini-preview {
		width: 100%;
		height: 100%;
	}

	.preview-large img {
		max-width: 100%;
		max-height: 100%;
		object-fit: contain;
	}

	.metadata {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.meta-row {
		display: flex;
		gap: 0.5rem;
		font-size: 0.8rem;
	}
	.meta-row .label {
		font-weight: bold;
		color: #666;
		width: 50px;
	}
	.meta-row .path {
		word-break: break-all;
		font-family: monospace;
		font-size: 0.7rem;
	}

	.versions-list {
		margin-top: 1.5rem;
	}
	.versions-list h4 {
		font-size: 0.85rem;
		margin-bottom: 0.5rem;
		border-bottom: 1px solid #eee;
		padding-bottom: 2px;
	}
	.version-item {
		display: flex;
		justify-content: space-between;
		font-size: 0.8rem;
		padding: 4px 0;
	}
	.version-item a {
		color: #007bff;
		text-decoration: none;
	}

	.btn-select {
		width: 100%;
		background: #28a745;
		color: #fff;
		border: none;
		padding: 0.8rem;
		border-radius: 8px;
		cursor: pointer;
		font-weight: bold;
		transition: all 0.2s;
	}

	.btn-select:hover {
		background: #218838;
		transform: translateY(-1px);
		box-shadow: 0 4px 12px rgba(40, 167, 69, 0.2);
	}

	.btn-delete-media {
		width: 100%;
		background: #fff;
		color: #dc3545;
		border: 1px solid #dc3545;
		padding: 0.8rem;
		border-radius: 8px;
		cursor: pointer;
		font-weight: bold;
		transition: all 0.2s;
		margin-top: 0.8rem;
	}

	.btn-delete-media:hover {
		background: #dc3545;
		color: #fff;
		transform: translateY(-1px);
		box-shadow: 0 4px 12px rgba(220, 53, 69, 0.2);
	}

	.loading,
	.empty {
		text-align: center;
		padding: 3rem;
		color: #666;
	}
</style>

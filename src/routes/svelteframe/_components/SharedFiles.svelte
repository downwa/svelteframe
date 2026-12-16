<!-- FILE: src/routes/svelteframe/_components/SharedFiles.svelte -->
<script lang="ts">
	import { enhance } from '$app/forms';
	import { onMount, tick, createEventDispatcher } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import FloatingToolWindow from './FloatingToolWindow.svelte';
	import PDFViewer from './PDFViewer.svelte';

	export let canUploadFiles: boolean = false;
	export let effectivePermission: 'R' | 'W' | 'A' | 'D' = 'R';
	export let currentACL: { inherit: boolean; users: Record<string, string> } | null = null;
	export let availableUsers: { id: string; displayName: string }[] = [];
	export let initialPath: string = '';

	const dispatch = createEventDispatcher();

	let currentPath = initialPath;
	let items: { name: string; isDirectory: boolean; isImage?: boolean; snippet?: string }[] = [];
	let isLoadingItems = false;
	let localMessage = '';
	let localError = '';

	let previewVisible = false;
	let previewUrl = '';
	let previewType: 'pdf' | 'image' | 'text' | 'unknown' = 'unknown';
	let previewName = '';
	let previewTextContent = '';
	let isTextLoading = false;

	let showContextMenu = false;
	let contextFile: string | null = null;
	let menuX = 0;
	let menuY = 0;

	let deleteForm: HTMLFormElement;
	let deleteFilenameInput: HTMLInputElement;
	let renameForm: HTMLFormElement;
	let renameFilenameInput: HTMLInputElement;
	let renameNewFilenameInput: HTMLInputElement;
	let draggedItem: { name: string; isDirectory: boolean } | null = null;
	let dragOverTarget: string | null = null;

	function handleDragStart(event: DragEvent, item: { name: string; isDirectory: boolean }) {
		if (!canUploadFiles) return;
		draggedItem = item;
		if (event.dataTransfer) {
			event.dataTransfer.effectAllowed = 'move';
			event.dataTransfer.setData('text/plain', item.name);
		}
	}

	function handleDragOver(event: DragEvent, target: string) {
		if (!canUploadFiles) return;

		// Internal item move
		if (draggedItem) {
			if (draggedItem.name === target) return;
			event.preventDefault();
			if (event.dataTransfer) {
				event.dataTransfer.dropEffect = 'move';
			}
			dragOverTarget = target;
		}
		// External file upload (drag from local machine)
		else if (event.dataTransfer?.types.includes('Files')) {
			event.preventDefault();
			if (event.dataTransfer) {
				event.dataTransfer.dropEffect = 'copy';
			}
			dragOverTarget = target;
		}
	}

	function handleDragLeave() {
		dragOverTarget = null;
	}

	async function performUpload(file: File, path: string) {
		const formData = new FormData();
		formData.append('file', file);
		formData.append('path', path);

		try {
			// Using fetch with the form action directly
			const res = await fetch('?/uploadFile', {
				method: 'POST',
				body: formData,
				headers: {
					'x-sveltekit-action': 'true'
				}
			});
			const result = await res.json();
			// result might be wrapped in another layout or just the action result
			// SvelteKit returns { type: 'success', status: 200, data: ... }
			setMessagesFromResult(result);
		} catch (e) {
			console.error('Upload error:', e);
			localError = `Failed to upload ${file.name}`;
		}
	}

	async function handleDrop(event: DragEvent, target: string) {
		if (!canUploadFiles) return;
		event.preventDefault();
		dragOverTarget = null;

		// Handle external file uploads
		if (event.dataTransfer?.files && event.dataTransfer.files.length > 0) {
			const files = Array.from(event.dataTransfer.files);
			let uploadSubPath = currentPath;

			if (target === 'root') {
				uploadSubPath = '';
			} else if (target.startsWith('breadcrumb:')) {
				const index = parseInt(target.split(':')[1]);
				const parts = currentPath.split('/');
				uploadSubPath = parts.slice(0, index + 1).join('/');
			} else if (target !== 'upload-area') {
				// target is a folder name in current directory
				uploadSubPath = currentPath ? `${currentPath}/${target}` : target;
			}
			// if target === 'upload-area', uploadSubPath is currentPath (default)

			for (const file of files) {
				await performUpload(file, uploadSubPath);
			}
			loadItems(currentPath);
			return;
		}

		// Handle internal moves
		if (draggedItem) {
			const sourceName = draggedItem.name;
			draggedItem = null;
			if (sourceName === target || target === 'upload-area') return;

			let newName = '';
			if (target === 'root') {
				const depth = currentPath ? currentPath.split('/').length : 0;
				if (depth === 0) return;
				newName = Array(depth).fill('..').join('/') + '/' + sourceName;
			} else if (target.startsWith('breadcrumb:')) {
				const index = parseInt(target.split(':')[1]);
				const parts = currentPath.split('/');
				const depth = parts.length - 1 - index;
				if (depth <= 0) return;
				newName = Array(depth).fill('..').join('/') + '/' + sourceName;
			} else {
				// target is a folder name in current directory
				newName = `${target}/${sourceName}`;
			}

			if (newName) {
				const formData = new FormData();
				formData.append('oldName', sourceName);
				formData.append('newName', newName);
				formData.append('path', currentPath);

				try {
					const res = await fetch('?/renameFile', {
						method: 'POST',
						body: formData,
						headers: {
							'x-sveltekit-action': 'true'
						}
					});
					const result = await res.json();
					setMessagesFromResult(result);
				} catch (e) {
					console.error('Move error:', e);
				}
			}
		}
	}

	let selectedItem: any = null;

	async function loadItems(pathStr = '') {
		isLoadingItems = true;
		try {
			const res = await fetch(
				`/svelteframe/api/protected-files?path=${encodeURIComponent(pathStr)}`
			);
			if (res.ok) {
				const data = await res.json();
				// API now returns { items, folderACL, availableUsers }
				if (data.items) {
					items = data.items;
					currentACL = data.folderACL || { inherit: false, users: {} };
					availableUsers = (data.availableUsers || []).map((u: any) =>
						typeof u === 'string' ? { id: u, displayName: u } : u
					);
					// Sync ACL editor state
					aclInherit = currentACL?.inherit ?? false;
					aclUsers = Object.entries(currentACL?.users || {}).map(([username, role]) => ({
						username,
						role
					}));
				} else {
					// Backwards compat: old format was just an array
					items = data;
				}
				currentPath = pathStr;
			}
		} catch (e) {
			console.error('Failed to load items:', e);
		} finally {
			isLoadingItems = false;
		}
	}

	function navigateToFolder(folderName: string) {
		const nextPath = currentPath ? `${currentPath}/${folderName}` : folderName;
		selectedItem = null; // Reset preview on navigation
		loadItems(nextPath);
	}

	function navigateUp() {
		if (!currentPath) return;
		const parts = currentPath.split('/');
		parts.pop();
		selectedItem = null;
		loadItems(parts.join('/'));
	}

	function navigateToBreadcrumb(index: number) {
		const parts = currentPath.split('/');
		const nextPath = parts.slice(0, index + 1).join('/');
		selectedItem = null;
		loadItems(nextPath);
	}

	async function handlePreview(item: { name: string; isImage?: boolean; snippet?: string }) {
		if (selectedItem?.name === item.name) {
			selectedItem = null; // Toggle off if already selected
			return;
		}

		selectedItem = item;
		const ext = item.name.split('.').pop()?.toLowerCase();
		previewName = item.name;
		previewUrl = `/svelteframe/api/protected-files/${currentPath ? currentPath + '/' : ''}${item.name}?inline=true`;
		previewTextContent = '';

		if (ext === 'pdf') {
			previewType = 'pdf';
		} else if (item.isImage) {
			previewType = 'image';
		} else if (item.snippet !== undefined) {
			previewType = 'text';
			isTextLoading = true;
			try {
				const res = await fetch(previewUrl);
				if (res.ok) {
					previewTextContent = await res.text();
				} else {
					previewTextContent = 'Error loading file content.';
				}
			} catch (e) {
				previewTextContent = 'Error fetching file content.';
			} finally {
				isTextLoading = false;
			}
		} else {
			previewType = 'unknown';
		}

		// Scroll to top of preview area on mobile
		if (window.innerWidth < 1024) {
			tick().then(() => {
				document.getElementById('preview-anchor')?.scrollIntoView({ behavior: 'smooth' });
			});
		}
	}

	function handleContextMenu(event: MouseEvent, file: string) {
		event.preventDefault();
		contextFile = file;
		menuX = event.clientX;
		menuY = event.clientY;
		showContextMenu = true;
		focusFirstItem();
	}

	function closeContextMenu() {
		showContextMenu = false;
		contextFile = null;
	}

	async function focusFirstItem() {
		await tick();
		const menu = document.querySelector('.context-menu');
		if (!menu) return;
		const items = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]'));
		if (items.length > 0) {
			items[0].focus();
			highlightItem(items, items[0]);
		}
	}

	function highlightItem(items: any[], item: HTMLElement) {
		if (items.length === 0) return;
		items.forEach((i) => i.classList.remove('highlighted'));
		item.classList.add('highlighted');
	}

	function handleKeyDown(event: KeyboardEvent) {
		const menu = event.currentTarget as HTMLElement;
		const items = Array.from(menu.querySelectorAll<HTMLElement>('[role="menuitem"]'));
		if (items.length === 0) return;

		const currentIndex = items.findIndex((item) => item === document.activeElement);

		switch (event.key) {
			case 'Escape':
				event.preventDefault();
				closeContextMenu();
				menuY = 0;
				break;
			case 'ArrowDown':
			case 'Tab':
				event.preventDefault();
				{
					let nextIndex = 0;
					if (currentIndex >= 0) {
						nextIndex = (currentIndex + 1) % items.length;
					}
					items[nextIndex].focus();
					highlightItem(items, items[nextIndex]);
				}
				break;
			case 'ArrowUp':
				event.preventDefault();
				{
					let prevIndex = items.length - 1;
					if (currentIndex > 0) {
						prevIndex = (currentIndex - 1 + items.length) % items.length;
					}
					items[prevIndex].focus();
					highlightItem(items, items[prevIndex]);
				}
				break;
			case 'Enter':
			case ' ':
				event.preventDefault();
				if (document.activeElement instanceof HTMLElement) {
					document.activeElement.click();
				}
				break;
		}
	}

	async function handleCreateFolder() {
		const folderName = prompt('Enter folder name:');
		if (!folderName || folderName.trim() === '') return;

		const formData = new FormData();
		folderName && formData.append('folderName', folderName);
		formData.append('path', currentPath);

		try {
			const res = await fetch('?/createFolder', { method: 'POST', body: formData });
			const result = await res.json();
			if (result.type === 'success') {
				loadItems(currentPath);
			} else {
				alert(result.data?.error || 'Failed to create folder');
			}
		} catch (e) {
			console.error('Create folder error:', e);
		}
	}

	function handleDelete(item?: { name: string; isDirectory: boolean }) {
		const target = item ? item.name : contextFile;
		if (!target) return;

		closeContextMenu();
		if (confirm(`Are you sure you want to permanently delete "${target}"?`)) {
			if (deleteForm && deleteFilenameInput) {
				deleteFilenameInput.value = target;
				deleteForm.requestSubmit();
			}
		}
	}

	function handleRename(item?: { name: string; isDirectory: boolean }) {
		const target = item ? item.name : contextFile;
		if (!target) return;

		closeContextMenu();
		const promptMsg = item?.isDirectory
			? `Enter a new name or path for folder "${target}":\n(Tip: use "folder/name" to move into a subfolder)`
			: `Enter a new name or path for "${target}":\n(Tip: use "folder/name" to move or "../name" to move up)`;

		const newName = prompt(promptMsg, target);
		if (newName && newName.trim() !== '') {
			if (renameForm && renameFilenameInput) {
				renameFilenameInput.value = target;
				renameNewFilenameInput.value = newName;
				renameForm.requestSubmit();
			}
		}
	}

	function setMessagesFromResult(result: any) {
		if (result && typeof result === 'object') {
			if (result.type === 'error') {
				localError =
					result.data?.message ??
					result.data?.error?.message ??
					'Form submission failed with an error.';
				localMessage = '';
			} else if (result.type === 'failure') {
				localError = result.data?.error || result.data?.message || 'Action failed.';
				localMessage = '';
			} else if (result.type === 'success') {
				localMessage = result.data?.message ?? 'Action completed successfully';
				localError = '';
				loadItems(currentPath);
			}
		}
	}

	let showACLEditor = false;
	let aclInherit = currentACL?.inherit ?? false;
	let aclUsers: { username: string; role: string }[] = Object.entries(currentACL?.users || {}).map(
		([username, role]) => ({ username, role })
	);

	function addUserToACL() {
		aclUsers = [...aclUsers, { username: '', role: 'R' }];
	}

	function removeUserFromACL(index: number) {
		aclUsers = aclUsers.filter((_, i) => i !== index);
	}

	let aclForm: HTMLFormElement;

	function customEnhance(formElement: HTMLFormElement) {
		return enhance(formElement, () => {
			return async ({ result, update }) => {
				setMessagesFromResult(result);
				await update();
				const errorEl = document.querySelector('.form-message.error');
				if (errorEl) {
					errorEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
				}
			};
		});
	}

	onMount(() => {
		const handleClickOutside = () => closeContextMenu();
		window.addEventListener('click', handleClickOutside);
		loadItems(currentPath);
		return () => {
			window.removeEventListener('click', handleClickOutside);
		};
	});
</script>

<form
	method="POST"
	action="?/deleteFile"
	use:customEnhance
	bind:this={deleteForm}
	style="display: none;"
>
	<input type="hidden" name="filename" bind:this={deleteFilenameInput} />
	<input type="hidden" name="path" value={currentPath} />
</form>

<form
	method="POST"
	action="?/renameFile"
	use:customEnhance
	bind:this={renameForm}
	style="display: none;"
>
	<input type="hidden" name="oldName" bind:this={renameFilenameInput} />
	<input type="hidden" name="newName" bind:this={renameNewFilenameInput} />
	<input type="hidden" name="path" value={currentPath} />
</form>

{#if showContextMenu}
	<div
		class="context-menu"
		role="menu"
		tabindex="-1"
		style="top: {menuY}px; left: {menuX}px;"
		on:click|stopPropagation
		on:keydown={handleKeyDown}
	>
		<button role="menuitem" on:click={() => handleDelete()}>Delete File</button>
		<button role="menuitem" on:click={() => handleRename()}>Rename File</button>
	</div>
{/if}

<div class="shared-files-container">
	{#if localMessage}
		<div class="form-message success">{localMessage}</div>
	{/if}
	{#if localError}
		<div class="form-message error">{localError}</div>
	{/if}

	<section class="portal-section" id="portal-files">
		<div class="section-header">
			<h2>Shared Files</h2>
			<div class="header-actions">
				{#if effectivePermission === 'A'}
					<button class="head-btn head-acl" on:click={() => (showACLEditor = true)}>
						Folder Permissions
					</button>
				{/if}
				{#if canUploadFiles}
					<button class="head-btn head-create" on:click={handleCreateFolder}>+ New Folder</button>
				{/if}
			</div>
		</div>

		<div class="layout-columns">
			<div class="files-column" class:preview-open={!!selectedItem}>
				<div class="breadcrumb-nav">
					<button
						class="breadcrumb-item"
						class:drag-over={dragOverTarget === 'root'}
						on:click={() => loadItems('')}
						on:dragover={(e) => handleDragOver(e, 'root')}
						on:dragleave={handleDragLeave}
						on:drop={(e) => handleDrop(e, 'root')}
					>
						Root
					</button>
					{#if currentPath}
						{#each currentPath.split('/') as part, i}
							<span class="breadcrumb-separator">/</span>
							<button
								class="breadcrumb-item"
								class:drag-over={dragOverTarget === `breadcrumb:${i}`}
								on:click={() => navigateToBreadcrumb(i)}
								on:dragover={(e) => handleDragOver(e, `breadcrumb:${i}`)}
								on:dragleave={handleDragLeave}
								on:drop={(e) => handleDrop(e, `breadcrumb:${i}`)}
							>
								{part}
							</button>
						{/each}
					{/if}
				</div>

				{#if isLoadingItems}
					<div class="loading-overlay">Loading items...</div>
				{:else if items.length > 0}
					<ul class="file-list" class:compact={!!selectedItem}>
						{#each items as item}
							<li class:dragging={draggedItem?.name === item.name}>
								{#if item.isDirectory}
									<!-- svelte-ignore a11y_no_static_element_interactions -->
									<div
										class="file-card folder-card"
										class:active={selectedItem?.name === item.name}
										class:drag-over={dragOverTarget === item.name}
										draggable={canUploadFiles}
										on:dragstart={(e) => handleDragStart(e, item)}
										on:dragover={(e) => handleDragOver(e, item.name)}
										on:dragleave={handleDragLeave}
										on:drop={(e) => handleDrop(e, item.name)}
									>
										<button class="folder-link" on:click={() => navigateToFolder(item.name)}>
											<span class="icon">📁</span>
											<span class="filename">{item.name}</span>
										</button>
										{#if canUploadFiles}
											<div class="item-actions">
												<button
													class="action-btn rename"
													on:click={() => handleRename(item)}
													title="Rename">✎</button
												>
												<button
													class="action-btn delete"
													on:click={() => handleDelete(item)}
													title="Delete">🗑</button
												>
											</div>
										{/if}
									</div>
								{:else}
									<!-- svelte-ignore a11y_no_static_element_interactions -->
									<div
										class="file-card"
										class:active={selectedItem?.name === item.name}
										draggable={canUploadFiles}
										on:dragstart={(e) => handleDragStart(e, item)}
									>
										<button
											class="file-link"
											on:click={() => handlePreview(item)}
											on:contextmenu={canUploadFiles
												? (event) => handleContextMenu(event, item.name)
												: null}
										>
											<div class="file-preview">
												{#if item.isImage}
													<img
														src={`/svelteframe/api/protected-files/${currentPath ? currentPath + '/' : ''}${item.name}?thumb=true&inline=true`}
														alt="File thumbnail"
														class="thumbnail"
													/>
												{:else if item.snippet}
													<div class="snippet">{item.snippet}</div>
												{:else}
													<span class="icon">📄</span>
												{/if}
											</div>
											<span class="filename">{item.name}</span>
										</button>
										{#if canUploadFiles}
											<div class="item-actions">
												<button
													class="action-btn rename"
													on:click={() => handleRename(item)}
													title="Rename">✎</button
												>
												<button
													class="action-btn delete"
													on:click={() => handleDelete(item)}
													title="Delete">🗑</button
												>
											</div>
										{/if}
									</div>
								{/if}
							</li>
						{/each}
					</ul>
				{:else}
					<div class="empty-state">
						<p>No files or folders found here.</p>
						{#if currentPath}
							<button class="secondary-btn" on:click={navigateUp}>Go Back</button>
						{/if}
					</div>
				{/if}

				{#if canUploadFiles}
					<div class="upload-section">
						<form
							method="POST"
							action="?/uploadFile"
							enctype="multipart/form-data"
							use:customEnhance
							class="action-card upload-form"
							class:drag-over={dragOverTarget === 'upload-area'}
							on:dragover={(e) => handleDragOver(e, 'upload-area')}
							on:dragleave={handleDragLeave}
							on:drop={(e) => handleDrop(e, 'upload-area')}
						>
							<h3>Upload New File</h3>
							<p>
								Add a new file to this section for all authenticated users or <strong
									>drag and drop</strong
								> files here.
							</p>
							<div class="form-controls">
								<input type="file" name="file" multiple required />
								<input type="hidden" name="path" value={currentPath} />
								<button type="submit">Upload</button>
							</div>
						</form>
					</div>
				{/if}
			</div>

			{#if selectedItem}
				<div class="preview-column" id="preview-anchor">
					<div class="preview-header">
						<h3>{previewName}</h3>
						<button class="close-preview" on:click={() => (selectedItem = null)}>✕</button>
					</div>
					<div class="preview-body">
						{#if previewType === 'pdf'}
							<PDFViewer url={previewUrl} title={previewName} />
						{:else if previewType === 'image'}
							<div class="image-preview">
								<img src={previewUrl} alt={previewName} />
							</div>
						{:else if previewType === 'text'}
							<div class="text-preview" class:json-mode={previewName.endsWith('.json')}>
								{#if isTextLoading}
									<div class="p-4">Loading content...</div>
								{:else}
									<pre>{(() => {
											if (previewName.endsWith('.json')) {
												try {
													return JSON.stringify(JSON.parse(previewTextContent), null, 2);
												} catch (e) {
													return previewTextContent;
												}
											}
											return previewTextContent;
										})()}</pre>
								{/if}
							</div>
						{:else}
							<div class="unknown-preview">
								<p>No preview available for this file type.</p>
							</div>
						{/if}
					</div>
					<div class="preview-footer">
						<a href={previewUrl} download={previewName} class="download-btn">
							Download {previewName}
						</a>
					</div>
				</div>
			{/if}
		</div>
	</section>
</div>

{#if showACLEditor}
	<div class="modal-overlay" on:click={() => (showACLEditor = false)} role="presentation">
		<div class="modal-content acl-editor" on:click|stopPropagation role="presentation">
			<div class="modal-header">
				<h3>Folder Access Permissions</h3>
				<button class="close-modal" on:click={() => (showACLEditor = false)}>✕</button>
			</div>
			<div class="modal-body">
				<form
					method="POST"
					action="?/updateACL"
					use:enhance={({ formData }) => {
						// Build the payload at submission time to ensure we capture all inline edits
						formData.set(
							'acl',
							JSON.stringify({
								inherit: aclInherit,
								users: Object.fromEntries(
									aclUsers.filter((u) => u.username.trim()).map((u) => [u.username.trim(), u.role])
								)
							})
						);
						return async ({ result, update }) => {
							setMessagesFromResult(result);
							if (result.type === 'success') showACLEditor = false;
							await update();
						};
					}}
				>
					<input type="hidden" name="path" value={currentPath} />

					{#if currentPath !== ''}
						<div class="acl-option">
							<label>
								<input type="checkbox" bind:checked={aclInherit} />
								Inherit access from parent folder
							</label>
							<p class="help-text">
								If enabled, users with access to the parent folder will also have access here unless
								overridden below.
							</p>
						</div>
					{/if}

					<div class="acl-user-list">
						<h4>User Access Rules</h4>
						{#each aclUsers as user, i}
							<div class="acl-user-row">
								<select bind:value={user.username} class="username-select">
									<option value="" disabled selected>Select a user...</option>
									{#each availableUsers.filter((u) => !aclUsers.some((au, idx) => au.username === u.id && idx !== i)) as au}
										<option value={au.id}>{au.displayName || au.id}</option>
									{/each}
									{#if user.username && !availableUsers.some((u) => u.id === user.username)}
										<!-- Preserve manually entered legacy users if they don't map to files -->
										<option value={user.username}>{user.username}</option>
									{/if}
								</select>
								<select bind:value={user.role}>
									<option value="R">Read</option>
									<option value="W">Write</option>
									<option value="A">Admin</option>
									<option value="D">Deny</option>
								</select>
								<button
									type="button"
									class="remove-user"
									on:click={() => removeUserFromACL(i)}
									title="Remove Rule">✕</button
								>
							</div>
						{/each}
						<button type="button" class="add-user-btn" on:click={addUserToACL}>
							+ Add User Rule
						</button>
					</div>

					<div class="modal-footer">
						<button type="button" class="m-btn m-cancel" on:click={() => (showACLEditor = false)}
							>Cancel</button
						>
						<button type="submit" class="m-btn m-save">Save Permissions</button>
					</div>
				</form>
			</div>
		</div>
	</div>
{/if}

<style>
	.shared-files-container {
		width: 100%;
	}

	.portal-section {
		margin-top: 1rem;
	}

	.section-header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 2rem;
		border-bottom: 2px solid #333;
		padding-bottom: 1rem;
	}

	.section-header h2 {
		font-size: 2rem;
		color: #333;
		margin: 0;
		font-family: Copperplate, sans-serif;
		letter-spacing: 0.05em;
	}

	.layout-columns {
		display: flex;
		gap: 2rem;
		align-items: flex-start;
		min-height: 600px;
	}

	.files-column {
		flex: 1;
		transition: all 0.3s ease;
	}

	.files-column.preview-open {
		flex: 0 0 320px;
	}

	.preview-column {
		flex: 1;
		background: #ffffff;
		border: 1px solid #dee2e6;
		border-radius: 8px;
		display: flex;
		flex-direction: column;
		height: calc(100vh - 350px);
		min-height: 500px;
		position: sticky;
		top: 2rem;
		box-shadow: 0 4px 12px rgba(0, 0, 0, 0.05);
		overflow: hidden;
	}

	.preview-header {
		padding: 1rem;
		border-bottom: 1px solid #eee;
		display: flex;
		justify-content: space-between;
		align-items: center;
		background: #f8f9fa;
	}

	.preview-header h3 {
		margin: 0;
		font-size: 1.1rem;
		color: #333;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.close-preview {
		background: none;
		border: none;
		font-size: 1.2rem;
		cursor: pointer;
		color: #999;
	}

	.close-preview:hover {
		color: #333;
	}

	.preview-body {
		flex: 1;
		background: #525659;
		overflow: hidden;
		display: flex;
		flex-direction: column;
	}

	.file-list {
		list-style: none;
		padding: 0;
		display: grid;
		gap: 1.5rem;
		grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
	}

	.file-list.compact {
		grid-template-columns: 1fr;
	}

	.file-card {
		display: flex;
		flex-direction: column;
		align-items: center;
		background-color: #ffffff;
		border: 1px solid #dee2e6;
		border-radius: 12px;
		padding: 1rem;
		position: relative;
		transition: all 0.2s ease-in-out;
		height: 100%;
		box-sizing: border-box;
		box-shadow: 0 4px 12px rgba(0, 0, 0, 0.05);
	}

	.file-card:hover,
	.file-card.active {
		transform: translateY(-2px);
		box-shadow: 0 8px 20px rgba(0, 0, 0, 0.1);
		border-color: #007bff;
	}

	.file-card.active {
		background-color: #f0f7ff;
	}

	.file-preview {
		width: 100%;
		height: 100px;
		background: #f0f0f0;
		border-radius: 4px;
		margin-bottom: 0.75rem;
		overflow: hidden;
		display: flex;
		align-items: center;
		justify-content: center;
		position: relative;
		border: 1px solid #eee;
	}

	.file-list.compact .file-preview {
		display: none;
	}

	.file-list.compact .file-card {
		flex-direction: row;
		padding: 0.75rem 1rem;
	}

	.file-list.compact .file-link {
		flex-direction: row;
		text-align: left;
		gap: 1rem;
	}

	.file-preview .thumbnail {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.file-preview .snippet {
		width: 100%;
		height: 100%;
		padding: 5px;
		font-family: monospace;
		font-size: 8px;
		line-height: 1.2;
		color: #666;
		text-align: left;
		white-space: pre-wrap;
		word-break: break-all;
		overflow: hidden;
		background: #fff;
	}

	.file-link,
	.folder-link {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.75rem;
		text-decoration: none;
		color: inherit;
		width: 100%;
		background: none;
		border: none;
		padding: 0;
		font-family: inherit;
		font-size: 0.95rem;
		font-weight: 500;
		text-align: center;
		cursor: pointer;
	}

	.filename {
		width: 100%;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		display: block;
		padding: 0 4px;
	}

	.icon {
		font-size: 2rem;
		display: block;
	}

	.folder-card .icon {
		color: #ffc107;
	}

	.item-actions {
		position: absolute;
		right: 0.5rem;
		top: 0.5rem;
		display: flex;
		gap: 0.25rem;
		opacity: 0;
		transition: opacity 0.2s;
		background: rgba(255, 255, 255, 0.9);
		padding: 2px;
		border-radius: 4px;
		box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
	}

	.file-card:hover .item-actions {
		opacity: 1;
	}

	.action-btn {
		background: none;
		border: 1px solid transparent;
		cursor: pointer;
		font-size: 1rem;
		padding: 4px;
		border-radius: 4px;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 28px;
		height: 28px;
	}

	.action-btn.delete {
		color: #dc3545;
	}
	.action-btn.rename {
		color: #6c757d;
	}

	.breadcrumb-nav {
		margin-bottom: 1.5rem;
		padding: 0.75rem 1rem;
		background: white;
		border-radius: 6px;
		border: 1px solid #eee;
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.95rem;
		box-shadow: 0 2px 5px rgba(0, 0, 0, 0.02);
	}

	.file-card.drag-over,
	.breadcrumb-item.drag-over {
		background-color: #e7f1ff;
		border-color: #007bff;
		box-shadow: 0 0 0 2px #007bff33;
	}

	.dragging {
		opacity: 0.5;
	}

	.breadcrumb-item {
		background: none;
		border: 1px solid transparent;
		padding: 4px 8px;
		color: #007bff;
		cursor: pointer;
		font-weight: 500;
		border-radius: 4px;
		transition: all 0.2s;
	}

	.breadcrumb-item:hover {
		background: #f8f9fa;
		color: #0056b3;
	}

	.breadcrumb-separator {
		color: #ccc;
	}

	.head-btn {
		border: 1px solid transparent;
		box-sizing: border-box;
		padding: 0 16px;
		height: 38px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border-radius: 4px;
		cursor: pointer;
		font-weight: 600;
		font-size: 0.9rem;
		transition: background 0.2s;
		line-height: normal; /* isolate from global lines */
		margin: 0;
	}

	.head-create {
		background-color: #333;
		color: white;
	}

	.head-create:hover {
		background-color: #555;
	}

	.upload-section {
		margin-top: 3rem;
		padding-top: 2rem;
		border-top: 1px solid #dee2e6;
	}

	.action-card {
		background-color: #ffffff;
		border: 1px solid #dee2e6;
		border-radius: 8px;
		padding: 1.5rem;
		color: #495057;
		box-sizing: border-box;
	}

	.upload-form h3 {
		margin-top: 0;
		font-size: 1.1rem;
		color: #333;
	}

	.upload-form .form-controls {
		margin-top: 1.5rem;
		display: flex;
		align-items: center;
		gap: 1rem;
		flex-wrap: wrap;
	}

	.upload-form input[type='file'] {
		flex: 1;
		min-width: 200px;
	}

	.upload-form button {
		background-color: #28a745;
		border: none;
		color: white;
		padding: 10px 24px;
		border-radius: 4px;
		cursor: pointer;
		font-weight: 700;
		transition: background 0.2s;
	}

	.upload-form button:hover {
		background-color: #218838;
	}

	.upload-form.drag-over {
		background-color: #e7f1ff;
		border: 2px dashed #007bff;
		box-shadow: 0 0 15px rgba(0, 123, 255, 0.2);
	}

	.form-message {
		padding: 1rem;
		margin-bottom: 2rem;
		border-radius: 4px;
		border: 1px solid;
	}
	.form-message.success {
		border-color: #28a745;
		background-color: #d4edda;
		color: #155724;
	}
	.form-message.error {
		border-color: #dc3545;
		background-color: #f8d7da;
		color: #721c24;
	}

	.loading-overlay {
		text-align: center;
		padding: 3rem;
		color: #007bff;
		font-weight: bold;
	}
	.empty-state {
		text-align: center;
		padding: 4rem;
		background: white;
		border-radius: 12px;
		border: 1px dashed #ced4da;
		color: #6c757d;
	}
	.secondary-btn {
		background: #6c757d;
		color: white;
		border: none;
		padding: 10px 20px;
		border-radius: 4px;
		cursor: pointer;
		margin-top: 1rem;
		font-weight: 600;
	}

	.context-menu {
		position: fixed;
		background-color: #ffffff;
		border: 1px solid #dee2e6;
		border-radius: 6px;
		padding: 4px;
		z-index: 1000;
		box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
	}

	.context-menu button {
		width: 100%;
		text-align: left;
		color: #dc3545;
		background: none;
		border: none;
		padding: 8px 16px;
		border-radius: 4px;
		cursor: pointer;
		font-weight: 500;
	}

	.context-menu button:hover {
		background-color: #dc3545;
		color: white;
	}

	.image-preview {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 100%;
		padding: 2rem;
		background: #333;
	}
	.image-preview img {
		max-width: 100%;
		max-height: 100%;
		object-fit: contain;
		box-shadow: 0 4px 20px rgba(0, 0, 0, 0.4);
	}
	.header-actions {
		display: flex;
		gap: 1rem;
		align-items: center;
	}

	.head-acl {
		background-color: #f1f1f1 !important;
		color: #333 !important;
		border: 1px solid #ccc !important;
	}

	.head-acl:hover {
		background-color: #e5e5e5 !important;
	}

	.text-preview.json-mode {
		background-color: #fcfcfc;
	}

	.text-preview.json-mode pre {
		color: #d11141; /* Reddish for JSON-like feeling */
	}

	/* Modal Styles */
	.modal-overlay {
		position: fixed;
		top: 0;
		left: 0;
		right: 0;
		bottom: 0;
		background: rgba(0, 0, 0, 0.6);
		backdrop-filter: blur(4px);
		display: flex;
		align-items: center;
		justify-content: center;
		z-index: 2000;
	}

	.modal-content {
		background: white;
		border-radius: 16px;
		box-shadow: 0 10px 40px rgba(0, 0, 0, 0.2);
		width: 90%;
		max-width: 500px;
		max-height: 90vh;
		display: flex;
		flex-direction: column;
		overflow: hidden;
	}

	.modal-header {
		padding: 1.5rem;
		border-bottom: 1px solid #eee;
		display: flex;
		justify-content: space-between;
		align-items: center;
	}

	.modal-header h3 {
		margin: 0;
		font-size: 1.25rem;
		color: #333;
	}

	.close-modal {
		background: none;
		border: none;
		font-size: 1.5rem;
		cursor: pointer;
		color: #999;
	}

	.modal-body {
		padding: 1.5rem;
		overflow-y: auto;
	}

	.acl-option {
		margin-bottom: 2rem;
		padding: 1rem;
		background: #f8f9fa;
		border-radius: 8px;
	}

	.acl-option label {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-weight: 600;
		cursor: pointer;
	}

	.help-text {
		margin: 0.5rem 0 0 1.5rem;
		font-size: 0.85rem;
		color: #666;
	}

	.acl-user-list h4 {
		margin-bottom: 1rem;
		font-size: 1rem;
		color: #333;
		border-bottom: 1px solid #eee;
		padding-bottom: 0.5rem;
	}

	.acl-user-row {
		display: flex;
		gap: 0.5rem;
		margin-bottom: 0.75rem;
		align-items: center;
	}

	.username-select {
		flex: 1;
		padding: 8px 12px;
		border: 1px solid #ddd;
		border-radius: 4px;
		background: white;
	}

	.acl-user-row select {
		padding: 8px;
		border: 1px solid #ddd;
		border-radius: 4px;
		background: white;
	}

	.remove-user {
		background: none;
		border: none;
		color: #dc3545;
		cursor: pointer;
		font-size: 1.2rem;
		padding: 4px 8px;
	}

	.add-user-btn {
		width: 100%;
		padding: 10px;
		background: #f8f9fa;
		border: 1px dashed #ccc;
		color: #666;
		border-radius: 4px;
		cursor: pointer;
		margin-top: 1rem;
		font-weight: 500;
		transition: all 0.2s;
	}

	.add-user-btn:hover {
		background: #eef2f7;
		border-color: #007bff;
		color: #007bff;
	}

	.modal-footer {
		padding: 1.5rem;
		border-top: 1px solid #eee;
		display: flex;
		justify-content: flex-end;
		gap: 1rem;
		background: #fcfcfc;
	}

	.m-btn {
		box-sizing: border-box;
		padding: 0 20px;
		height: 40px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		border-radius: 6px;
		font-size: 0.95rem;
		font-weight: 600;
		cursor: pointer;
		line-height: normal;
		margin: 0;
		font-family: inherit;
		letter-spacing: normal;
	}

	.m-save {
		background-color: #007bff !important;
		color: white !important;
		border: 1px solid transparent !important;
	}

	.m-save:hover {
		background-color: #0069d9 !important;
	}

	.m-cancel {
		background-color: white !important;
		border: 1px solid #ddd !important;
		color: #666 !important;
	}

	.m-cancel:hover {
		background-color: #f8f9fa !important;
	}
	.unknown-preview {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 100%;
		color: #fff;
		font-style: italic;
		background: #333;
	}
	.preview-footer {
		padding: 1rem;
		border-top: 1px solid #dee2e6;
		display: flex;
		justify-content: center;
		background: #f8f9fa;
		flex-shrink: 0;
	}
	.download-btn {
		background: linear-gradient(135deg, #28a745 0%, #218838 100%);
		color: white;
		padding: 12px 24px;
		border-radius: 9999px;
		text-decoration: none;
		font-weight: bold;
		font-size: 0.95rem;
		transition: background-color 0.2s;
		text-align: center;
	}
	.download-btn:hover {
		background-color: #218838;
	}

	@media (max-width: 1023px) {
		.layout-columns {
			flex-direction: column;
		}
		.files-column.preview-open {
			flex: 1;
		}
		.preview-column {
			height: 500px;
			width: 100%;
		}
	}
</style>

<!-- src/routes/svelteframe/_components/StructureSidebar.svelte -->
<script lang="ts">
	import { createEventDispatcher } from 'svelte';
	import { slide } from 'svelte/transition';

	export let filePath: string | null = null;
	export let segments: any[] = [];
	export let isRoot = true;
	export let activeComponentId: string | null = null;
	export let activeSegmentId: string | null = null;
	export let currentParentId: string | null = null;
	export let hasFooter: boolean = true;

	const dispatch = createEventDispatcher();
	let loading = false;
	let error = '';
	let highlightedSegment: any = null;
	let sidebarElement: HTMLElement;
	const ROW_HEIGHT = 28; // Estimated row height in pixels

	$: if (filePath && isRoot) {
		loadStructure(filePath);
	}

	async function loadStructure(path: string) {
		loading = true;
		error = '';
		try {
			const res = await fetch('/svelteframe/api/components/analyze', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ filePath: path })
			});
			if (res.ok) {
				const data = await res.json();
				if (data.reverted) dispatch('reverted', data.reverted);
				// Helper to recursively format (filter hidden, add UI state)
				const formatSegments = (list: any[]): any[] => {
					return list
						.filter((s) => !s.hidden)
						.map((s) => ({
							...s,
							expanded: false,
							children: s.children ? formatSegments(s.children) : null,
							isLoadingChildren: false
						}));
				};

				segments = formatSegments(data.segments);

				const pageHasFooter = segments.some(
					(s) => s.type === 'component' && s.tagName === 'Footer'
				);
				if (path.includes('+page.svelte') && hasFooter && !pageHasFooter) {
					// Manually fetch footer structure so its children are populated
					const footerPath = 'src/lib/components/Footer.svelte';
					try {
						const footerRes = await fetch('/svelteframe/api/components/analyze', {
							method: 'POST',
							headers: { 'Content-Type': 'application/json' },
							body: JSON.stringify({ filePath: footerPath })
						});
						let footerChildren = null;
						if (footerRes.ok) {
							const footerData = await footerRes.json();
							footerChildren = formatSegments(footerData.segments);
						}

						segments.push({
							id: 'global-footer',
							type: 'component',
							subtype: 'InlineComponent',
							tagName: 'Footer',
							start: -1,
							end: -1,
							depth: 0,
							preview: 'Footer',
							resolvedPath: footerPath,
							expanded: false,
							children: footerChildren,
							isLoadingChildren: false,
							isManuallyAdded: true
						});
					} catch (e) {
						console.error('Failed to load footer structure', e);
					}
				}

				// Auto-expand levels until it would trigger scrolling
				setTimeout(() => {
					autoExpandLevels();
				}, 100);
			} else {
				error = 'Failed to load structure';
			}
		} catch (e: any) {
			error = e.message;
		} finally {
			loading = false;
		}
	}

	function toggleExpand(segment: any) {
		// Pure UI toggle — children are already pre-resolved by the analyze API
		segment.expanded = !segment.expanded;
		segments = [...segments];
	}

	function handleEdit(segment: any) {
		if (segment.type === 'html') {
			dispatch('edit', { segment, parentId: currentParentId });
		}
	}

	function forwardEdit(event: CustomEvent) {
		dispatch('edit', event.detail);
	}

	function forwardSelect(event: CustomEvent) {
		dispatch('select', event.detail);
	}

	function getTooltip(segment: any): string {
		if (segment.preview && segment.preview.length > 20) {
			return segment.preview;
		}
		return '';
	}

	/**
	 * Simple recursive search by ID through the pre-resolved tree.
	 * No API calls needed — the full tree is already loaded.
	 */
	const findInList = (
		list: any[],
		targetId: string,
		currentParentId: string | null = null
	): { segment: any; parentId: string | null } | null => {
		for (const seg of list) {
			// Direct ID match
			if (seg.id === targetId) {
				return { segment: seg, parentId: currentParentId };
			}

			// Recurse into children
			if (seg.children) {
				const isComp =
					seg.type === 'component' ||
					(seg.type === 'logic' && seg.subtype === 'InlineComponent') ||
					seg.tagName === 'Footer';
				const nextParentId = isComp ? seg.id : currentParentId;
				const found = findInList(seg.children, targetId, nextParentId);
				if (found) {
					// Auto-expand parent so the found segment is visible
					seg.expanded = true;
					return found;
				}
			}
		}
		return null;
	};

	/**
	 * Previous/next editable HTML segment ("paragraph") in document
	 * order within the same source file as the current segment.
	 * Returns { segment, parentId } or null at either end.
	 */
	export function reload() {
		if (filePath) return loadStructure(filePath);
	}

	export function getAdjacentEditableSegment(segmentId: string, direction: 1 | -1) {
		const flat: { segment: any; parentId: string | null }[] = [];
		const walk = (list: any[], parentId: string | null) => {
			for (const seg of list) {
				flat.push({ segment: seg, parentId });
				if (seg.children) {
					const isComp =
						seg.type === 'component' ||
						(seg.type === 'logic' && seg.subtype === 'InlineComponent') ||
						seg.tagName === 'Footer';
					walk(seg.children, isComp ? seg.id : parentId);
				}
			}
		};
		walk(segments, null);

		const current = flat.find((e) => e.segment.id === segmentId);
		if (!current) return null;
		const editable = flat.filter(
			(e) =>
				e.segment.type === 'html' &&
				e.segment.subtype !== 'text' &&
				!e.segment.hidden &&
				!e.segment.isWrapper &&
				e.segment.sourceFile === current.segment.sourceFile &&
				(e.segment.content || '').trim().length > 0
		);
		const idx = editable.findIndex((e) => e.segment.id === segmentId);
		if (idx === -1) return null;
		return editable[idx + direction] || null;
	}

	export async function highlightSegment(componentPath: string, segmentId: string) {
		if (loading) {
			let attempts = 0;
			while (loading && attempts < 20) {
				await new Promise((r) => setTimeout(r, 100));
				attempts++;
			}
		}

		console.log('[StructureSidebar] highlightSegment:', segmentId);
		const result = findInList(segments, segmentId);
		if (result) {
			const { segment: found, parentId } = result;
			console.log(
				'[StructureSidebar] Found segment:',
				found.tagName || found.type,
				found.id,
				'Parent:',
				parentId
			);
			highlightedSegment = found;
			segments = [...segments]; // Trigger reactivity for auto-expanded parents

			if (found.type === 'html' && !found.isWrapper) {
				console.log('[StructureSidebar] Auto-editing HTML segment');
				dispatch('edit', { segment: found, parentId });
			}

			setTimeout(() => {
				const element = document.querySelector(`[data-segment-id="${found.id}"]`);
				if (element) {
					console.log('[StructureSidebar] Scrolling to segment');
					element.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
				}
			}, 150);
			return result;
		} else {
			console.warn('[StructureSidebar] Segment not found in structure:', segmentId);
		}
	}

	function autoExpandLevels() {
		if (!sidebarElement || segments.length === 0) return;

		const availableHeight = sidebarElement.clientHeight - 40; // Subtract header height
		let currentRows = segments.length;

		// Local recursive helper to expand a specific level
		const expandLevel = (list: any[]): number => {
			let addedRows = 0;
			for (const seg of list) {
				if (seg.children && seg.children.length > 0 && !seg.expanded) {
					// Check if adding these children would exceed the height
					if ((currentRows + seg.children.length) * ROW_HEIGHT < availableHeight) {
						seg.expanded = true;
						addedRows += seg.children.length;
						currentRows += seg.children.length;
					}
				}
			}

			// If we added rows at this level, try the next level deeper
			if (addedRows > 0) {
				for (const seg of list) {
					if (seg.expanded && seg.children) {
						expandLevel(seg.children);
					}
				}
			}
			return addedRows;
		};

		expandLevel(segments);
		segments = [...segments]; // Trigger reactivity
	}

	function handleRowClick(segment: any) {
		if (segment.type === 'html') {
			handleEdit(segment);
		} else {
			toggleExpand(segment);
		}
		dispatch('select', { segment, parentId: currentParentId });
	}
	function handleKeydown(event: KeyboardEvent, segment: any) {
		if (event.key === 'Enter' || event.key === ' ') {
			event.preventDefault();
			handleRowClick(segment);
		}
	}
</script>

<div class="structure-sidebar" class:root={isRoot} bind:this={sidebarElement}>
	{#if isRoot}
		<div class="header">Structure</div>
	{/if}

	{#if loading && isRoot}
		<div class="loading">Analyzing...</div>
	{:else if error && isRoot}
		<div class="error">{error}</div>
	{:else if segments.length === 0 && isRoot}
		<div class="empty">No structure found</div>
	{:else}
		<div class="tree" style={isRoot ? '' : 'padding-left: 10px; border-left: 1px solid #444;'}>
			{#each segments as segment}
				<div class="segment-wrapper">
					<div
						class="row"
						class:has-children={!!segment.children || !!segment.resolvedPath}
						class:editable={segment.type === 'html'}
						class:non-editable={segment.type !== 'html'}
						class:interactive={segment.isInteractive}
						class:highlighted={highlightedSegment === segment}
						class:component-active={segment.id === activeComponentId}
						class:segment-active={segment.id === activeSegmentId}
						data-segment-id={segment.id}
						title={getTooltip(segment)}
						on:click={() => handleRowClick(segment)}
						on:keydown={(e) => handleKeydown(e, segment)}
						role="button"
						tabindex="0"
					>
						<!-- Expander Arrow -->
						<span class="expander">
							{#if segment.children || segment.resolvedPath}
								<span
									on:click|stopPropagation={() => toggleExpand(segment)}
									on:keydown|stopPropagation={(e) => {
										if (e.key === 'Enter' || e.key === ' ') {
											e.preventDefault();
											toggleExpand(segment);
										}
									}}
									role="button"
									tabindex="0"
									aria-label={segment.expanded ? 'Collapse' : 'Expand'}
									>{segment.expanded ? '▼' : '▶'}</span
								>
							{:else}
								<span class="spacer"></span>
							{/if}
						</span>

						<span class="icon">
							{#if segment.type === 'html'}
								{#if segment.subtype === 'text'}
									📝
								{:else}
									📄
								{/if}
							{:else if segment.type === 'logic'}
								{#if segment.subtype === 'InlineComponent'}
									🧩
								{:else}
									⚙️
								{/if}
							{:else if segment.type === 'container'}
								{#if segment.isInteractive}
									🔘
								{:else}
									📦
								{/if}
							{/if}
						</span>
						<span class="label">
							{#if segment.type === 'html'}
								{segment.subtype === 'text' ? 'Text' : segment.tagName}
							{:else}
								{segment.tagName || 'Block'}
							{/if}
						</span>
					</div>

					<!-- Children (Recursive) -->
					{#if segment.expanded && segment.children}
						<div class="children" transition:slide|local>
							<svelte:self
								bind:segments={segment.children}
								isRoot={false}
								{activeComponentId}
								{activeSegmentId}
								currentParentId={segment.type === 'component' ? segment.id : currentParentId}
								on:edit={forwardEdit}
								on:select={forwardSelect}
							/>
						</div>
					{/if}
				</div>
			{/each}
		</div>
	{/if}
</div>

<style>
	.structure-sidebar.root {
		width: 100%;
		height: 100%;
		background: var(--sp-bg-sidebar, #252526);
		color: var(--sp-text-main, #ccc);
		font-family:
			-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, 'Open Sans',
			'Helvetica Neue', sans-serif;
		font-size: 13px;
		overflow-y: auto;
		border-right: 1px solid var(--sp-border-main, #333);
	}
	.header {
		padding: 8px 12px;
		font-weight: 600;
		text-transform: uppercase;
		font-size: 10px;
		letter-spacing: 0.05em;
		background: var(--sp-bg-header, #333);
		color: var(--sp-text-muted, #888);
		border-bottom: 1px solid var(--sp-border-main, #444);
	}
	.segment-wrapper {
		display: flex;
		flex-direction: column;
	}
	.row {
		padding: 4px 0;
		cursor: default;
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.row:hover {
		background: var(--sp-bg-hover, #2a2d2e);
	}
	.row.has-children {
		cursor: pointer;
	}
	.row.editable {
		cursor: pointer;
	}
	.row.editable:hover {
		background: var(--sp-bg-active, #37373d);
		color: var(--sp-text-main, white);
	}

	/* Grey out non-editable items */
	.row.non-editable {
		color: var(--sp-text-muted, #888);
	}
	.row.non-editable .icon {
		opacity: 0.6;
	}

	/* Highlight interactive elements */
	.row.interactive {
		color: var(--sp-text-accent, #9cdcfe);
	}

	/* Highlighted/selected row (transient/hover) */
	.row.highlighted {
		background: var(--sp-color-accent, #094771);
		color: white;
	}

	.row.component-active {
		background: rgba(255, 0, 0, 0.2) !important;
		border-left: 3px solid #ff0000 !important;
		color: white !important;
	}

	.row.segment-active {
		background: rgba(0, 123, 255, 0.2) !important;
		border-left: 3px solid #007bff !important;
		color: white !important;
	}

	.expander {
		width: 16px;
		text-align: center;
		font-size: 9px;
		color: var(--sp-text-muted, #888);
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.spacer {
		display: inline-block;
		width: 16px;
	}

	.label {
		font-weight: 500;
	}
</style>

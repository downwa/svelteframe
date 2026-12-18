<script lang="ts">
	import { onMount, tick, setContext } from 'svelte';
	import { page } from '$app/stores';
	import { dev } from '$app/environment';
	import { installRuntimeRegistry } from '$routes/svelteframe/lib/client/runtime-registry';
	import { debugLog, debugError } from '$routes/svelteframe/lib/debug';
	import ComponentWrapper from './ComponentWrapper.svelte';

	// Compiled-from-source components bind runtime imports from here.
	installRuntimeRegistry();

	let FooterComponent: any = null;
	// True when the page being edited already renders its own <Footer />,
	// in which case the manually appended global footer below would
	// duplicate it (the stock home page does this).
	let pageHasFooter = false;

	function blockTreeHasFooter(blocks: any[]): boolean {
		return (blocks || []).some(
			(b) =>
				(b.type === 'component' && (b.name === 'Footer' || b.tagName === 'Footer')) ||
				blockTreeHasFooter(b.children || [])
		);
	}

	export let data;

	let parsedData: any = null;
	let components: any[] = [];
	let isLoading = true;
	let errorMsg = '';
	let componentMap: Record<string, any> = {};

	// "Edit Mode" state is controlled by the PARENT (EditorPane) via postMessage
	// But since this +page.svelte IS the editor preview now, it's just a renderer.
	// The PARENT will decide when to overlay tools.
	// We just need to report what was clicked.

	async function loadComponent(importPath: string) {
		try {
			// Resolve the project's import aliases to filesystem paths for
			// dynamic import: $lib is SvelteKit's built-in alias for
			// src/lib, and $routes is defined in svelte.config.js as
			// src/routes. Without the $routes case, pages importing
			// components via $routes/... (e.g. the stock home page's
			// _pubcomponents) 404 here and render as "Missing: <Name>".
			let cleanPath = importPath
				.replace(/^\$lib\//, 'src/lib/')
				.replace(/^\$routes\//, 'src/routes/');

			// Handle relative imports, including multiple ../ levels
			if (importPath.startsWith('./') || importPath.startsWith('../')) {
				const segments = data.filePath
					.substring(0, data.filePath.lastIndexOf('/'))
					.split('/');
				for (const part of importPath.split('/')) {
					if (part === '..') segments.pop();
					else if (part !== '.' && part !== '') segments.push(part);
				}
				cleanPath = segments.join('/');
			}

			if (!cleanPath.startsWith('/')) cleanPath = '/' + cleanPath;
			cleanPath = cleanPath.replace(/\/{2,}/g, '/');

			if (dev) {
				// Vite dev server serves and compiles source modules.
				const module = await import(/* @vite-ignore */ cleanPath);
				return module.default;
			}
			// Production: compile from source on the server.
			const module = await import(
				/* @vite-ignore */ `/svelteframe/api/editor-component?path=${encodeURIComponent(cleanPath.slice(1))}`
			);
			return module.default;
		} catch (e) {
			console.error(`Failed to load component ${importPath}`, e);
			return null;
		}
	}

	// Map of variable names to their values (parsed from script)
	let pageVariables: Record<string, any> = {};

	async function init() {
		try {
			const res = await fetch('/svelteframe/api/files/parse-page', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ filePath: data.filePath })
			});
			if (!res.ok) throw new Error('Failed to parse page');
			const result = await res.json();
			if (result.reverted) {
				window.parent.postMessage(
					{ type: 'svelteframe_REVERTED', ...result.reverted },
					'*'
				);
			}
			parsedData = result.ast;

			// Load imports
			if (parsedData.imports) {
				for (const imp of parsedData.imports) {
					if (imp.source.endsWith('.svelte')) {
						const comp = await loadComponent(imp.source);
						if (comp) {
							// Map all specifiers
							imp.specifiers.forEach((spec: any) => {
								componentMap[spec.name] = comp;
							});
						}
					}
				}
			}

			// Load variables / props
			if (parsedData.props) {
				parsedData.props.forEach((p: any) => {
					try {
						pageVariables[p.name] = JSON.parse(p.value);
					} catch (e) {
						console.warn(`Failed to parse variable ${p.name}`, e);
					}
				});
			}

			// Capture imported objects (like newsData) so they can be resolved in props
			if (parsedData.importedObjects) {
				parsedData.importedObjects.forEach((obj: any) => {
					try {
						pageVariables[obj.name] = JSON.parse(obj.value);
					} catch (e) {
						console.warn(`Failed to parse imported object ${obj.name}`, e);
					}
				});
			}

			components = parsedData.template || [];
			pageHasFooter = blockTreeHasFooter(components);
		} catch (e: any) {
			errorMsg = e.message;
		} finally {
			isLoading = false;
		}

		// Dynamically load Footer if it exists and the page does not
		// already render its own
		if (!pageHasFooter) try {
			FooterComponent = await loadComponent('$lib/components/Footer.svelte');
		} catch (_) {
			/* Footer.svelte not present — skip */
		}

		// Tell the parent we are ready so it can (re)send the current
		// edit/browse mode; the iframe load event fires before init()
		// finishes, so a mode message sent then can be missed after
		// the post-save preview reload.
		window.parent.postMessage({ type: 'svelteframe_READY' }, '*');
	}

	function resolveProps(props: Record<string, string>) {
		const resolved: Record<string, any> = {};
		for (const [key, value] of Object.entries(props)) {
			// Check if value looks like {variableName}
			if (typeof value === 'string' && value.startsWith('{') && value.endsWith('}')) {
				const varName = value.substring(1, value.length - 1).trim();
				// Check if we have this variable in our parsed page scope
				if (pageVariables.hasOwnProperty(varName)) {
					resolved[key] = pageVariables[varName];
				} else {
					// Warn for unknown constants/variables
					if (varName !== 'true' && varName !== 'false') {
						// Fallback: keep original or try to evaluate?
						// For now keep original string if not found, usually better to pass undefined?
						// Or maybe it's a dynamic expression we can't handle.
						// If we leave it as string, it breaks types (HeroStatic expects Array).
						console.warn(`[FullPage] Could not resolve variable: ${varName} for prop ${key}`);
						// } else {
						// 	console.warn(`[FullPage] Resolved variable: ${varName} for prop ${key} to ${value}`);
					}
					resolved[key] = value;
				}
			} else {
				resolved[key] = value;
			}
		}
		return resolved;
	}

	function getPathForObject(obj: any, parentPath: string = ''): string {
		// Just use ID for now? Or construct a "path" like "0.1.2"?
		// We use IDs.
		return obj.id;
	}

	// --- Logic Block Simulation ---
	function canSimulateEach(content: string) {
		// Matches: {#each array as item} <Comp ... /> {/each}
		// Restricted to cases where it's a single component inside for now.
		return /\{#each\s+([\w.]+)\s+as\s+(\w+)\s*\}.*<(\w+).*\/>.*\{\/each\}/s.test(content);
	}

	function getSimulatedEach(content: string) {
		const match = content.match(
			/\{#each\s+([\w.]+)\s+as\s+(\w+)\s*\}(.*?)<(\w+)(.*?)\/>.*?\{\/each\}/s
		);
		if (!match) return {};
		const [_, arrayPath, varName, preComp, componentName, rawProps] = match;

		// Resolve array data
		let data = pageVariables;
		for (const segment of arrayPath.split('.')) {
			data = data?.[segment];
		}

		// Parse props: key={item.key} or key="val"
		const propsMap: Record<string, string> = {};
		const propRegex = /(\w+)=["{](.*?)["}]/g;
		let p;
		while ((p = propRegex.exec(rawProps)) !== null) {
			propsMap[p[1]] = p[2].replace(/^\{|\}$/g, '');
		}

		return { data, varName, componentName, propsMap };
	}

	function resolveSimProps(propsMap: Record<string, string>, item: any) {
		const resolved: Record<string, any> = {};
		for (const [key, expr] of Object.entries(propsMap)) {
			if (expr.startsWith('item.')) {
				const field = expr.substring(5);
				resolved[key] = item[field];
			} else if (expr === 'item') {
				resolved[key] = item;
			} else {
				resolved[key] = expr;
			}
		}
		return resolved;
	}

	let isEditMode = $page.url.searchParams.get('mode') === 'edit';
	let selectedId: string | null = null;
	let highlightRect: DOMRect | null = null;
	let secondaryId: string | null = null;
	let secondaryRect: DOMRect | null = null;

	function handleMessage(event: MessageEvent) {
		if (event.data.type === 'svelteframe_SET_MODE') {
			isEditMode = event.data.mode === 'edit';
			if (!isEditMode) {
				selectedId = null;
				highlightRect = null;
			}
		} else if (event.data.type === 'svelteframe_SELECT_OBJECT') {
			if (event.data.id === null && selectedId !== null) {
				console.log('[FullPage] Clearing selection (received null ID via SELECT_OBJECT)');
			}
			selectedId = event.data.id;
			secondaryId = event.data.parentId || null;
			updateHighlightRect();
		} else if (event.data.type === 'svelteframe_SCROLL_TO_SEGMENT') {
			// Highlight element based on start/end position
			// Note: Scrolling is disabled to prevent parent page from scrolling
			const { start, end } = event.data;

			// Find clickable/interactive elements first (these are more likely to have IDs)
			let targetElement: HTMLElement | null = null;

			// Try to find elements with IDs first (components usually have IDs)
			const elementsWithIds = document.querySelectorAll('[id]');
			if (elementsWithIds.length > 0) {
				// Pick the first one as a reasonable default
				targetElement = elementsWithIds[0] as HTMLElement;
				console.log('[Fullpage] Found element with ID:', targetElement.id);
			} else {
				// Fallback to any visible element
				const allElements = document.querySelectorAll('section, div, button, img, p, h1, h2, h3');
				for (const el of Array.from(allElements)) {
					if (el instanceof HTMLElement && el.offsetParent !== null) {
						targetElement = el;
						break;
					}
				}
			}

			if (targetElement) {
				// Update the highlight to show the selected element (red outline)
				selectedId = targetElement.id || null;
				console.log('[Fullpage] Setting selectedId to:', selectedId);
				updateHighlightRect();
			} else {
				console.log('[Fullpage] No target element found');
			}
		}
	}

	async function updateHighlightRect() {
		if (!selectedId && !secondaryId) {
			highlightRect = null;
			secondaryRect = null;
			return;
		}
		await tick(); // Wait for DOM

		const getRect = (id: string | null) => {
			if (!id) return null;
			const el = document.querySelector(
				`[data-sp-component="${id}"], [data-sp-id="${id}"], [data-sp-html-id="${id}"]`
			);
			if (!el) return null;

			const style = window.getComputedStyle(el);
			let rect: DOMRect | null = null;

			if (style.display === 'contents') {
				const rects = [];
				for (let i = 0; i < el.children.length; i++) {
					rects.push(el.children[i].getBoundingClientRect());
				}
				if (rects.length > 0) {
					const top = Math.min(...rects.map((r) => r.top));
					const left = Math.min(...rects.map((r) => r.left));
					const bottom = Math.max(...rects.map((r) => r.bottom));
					const right = Math.max(...rects.map((r) => r.right));
					rect = {
						top,
						left,
						width: right - left,
						height: bottom - top,
						bottom,
						right,
						x: left,
						y: top,
						toJSON: () => {}
					} as DOMRect;
				}
			} else {
				rect = el.getBoundingClientRect();
			}

			if (rect) {
				return {
					...rect,
					top: rect.top + window.scrollY,
					left: rect.left + window.scrollX
				} as DOMRect;
			}
			return null;
		};

		highlightRect = getRect(selectedId);
		secondaryRect = getRect(secondaryId);
	}

	let segmentsCache: Record<string, any[]> = {};
	async function getSegmentsFor(filePath: string) {
		if (segmentsCache[filePath]) return segmentsCache[filePath];
		try {
			const res = await fetch('/svelteframe/api/components/analyze', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ filePath })
			});
			if (res.ok) {
				const data = await res.json();
				segmentsCache[filePath] = data.segments;
				return data.segments;
			}
		} catch (e) {
			console.error('[FullPage] Failed to fetch segments for', filePath, e);
		}
		return [];
	}

	/**
	 * Simplified click handler: Walk up DOM from click target to find nearest data-sp-id.
	 * This works because the preprocessor injects data-sp-id on every HTML element at compile time.
	 */
	async function handleClick(event: MouseEvent) {
		if (!isEditMode) return;

		const target = event.target as HTMLElement;
		event.preventDefault();
		event.stopPropagation();

		// Strategy: Walk up from click target, find the nearest element with data-sp-id
		// This is the innermost tracked segment the user clicked on.
		const markedEl = target.closest('[data-sp-id]') as HTMLElement | null;

		if (!markedEl) {
			console.log('[FullPage] No data-sp-id marker found above click target');
			return;
		}

		const clickedId = markedEl.getAttribute('data-sp-id')!;
		const sourceFile = markedEl.getAttribute('data-sp-file') || data.filePath;

		// Never report the editor's own chrome as a selection: if the
		// nearest marker belongs to this editor page itself (e.g. the
		// html-block wrapper around raw {@html} content), there is no
		// corresponding segment in the structure sidebar.
		if (
			sourceFile.startsWith('src/routes/svelteframe/editor/') &&
			!markedEl.hasAttribute('data-sp-component')
		) {
			console.log('[FullPage] Ignoring click on editor-internal element');
			return;
		}

		// Also find the nearest ComponentWrapper (data-sp-component) for context
		const compEl = markedEl.closest('[data-sp-component]') as HTMLElement | null;
		const parentId = compEl?.getAttribute('data-sp-id') || null;
		const isComponent = markedEl.hasAttribute('data-sp-component');
		const type: 'html' | 'component' = isComponent ? 'component' : 'html';

		console.log('[FullPage] Click resolved:', {
			clickedId: clickedId.substring(0, 8),
			sourceFile,
			type,
			parentId: parentId?.substring(0, 8)
		});

		// Capture rect for highlight
		const targetRect = markedEl.getBoundingClientRect();

		// Update local highlight
		if (type === 'component') {
			selectedId = null;
			secondaryId = clickedId;
		} else {
			selectedId = clickedId;
			secondaryId = parentId;
		}
		updateHighlightRect();

		// Notify parent EditorPane
		window.parent.postMessage(
			{
				type: 'svelteframe_CLICK_TARGET',
				id: clickedId,
				rect: targetRect,
				category: type,
				path: sourceFile,
				parentId
			},
			'*'
		);
	}

	onMount(() => {
		init();
		window.addEventListener('message', handleMessage);
		// Update rect on resize/scroll?
		window.addEventListener('scroll', updateHighlightRect);
		window.addEventListener('resize', updateHighlightRect);
		window.addEventListener('click', handleClick, { capture: true });
		return () => {
			window.removeEventListener('message', handleMessage);
			window.removeEventListener('scroll', updateHighlightRect);
			window.removeEventListener('resize', updateHighlightRect);
			window.removeEventListener('click', handleClick, { capture: true });
		};
	});
</script>

<div class="full-page-editor" role="main">
	{#if isLoading}
		<div class="loading">Loading Editor...</div>
	{:else if errorMsg}
		<div class="error">{errorMsg}</div>
	{:else}
		<!-- Render Template -->
		<!-- Note: We are ignoring <style> tags here as they are injected globally or scoped? 
             Ideally, we put them in svelte:head or just let them be if valid. 
             If parsedData has style, we might need to inject it. -->

		{#if parsedData.style}
			<style>
                {@html parsedData.style}
			</style>
		{/if}

		{#each components as block (block.id)}
			{#if block.type === 'component'}
				{#if componentMap[block.name]}
					<ComponentWrapper
						path={block.path || block.sourceFile || ''}
						id={block.id}
						name={block.name}
					>
						<svelte:component
							this={componentMap[block.name]}
							{...resolveProps(block.props)}
							{...pageVariables}
						/>
					</ComponentWrapper>
				{:else}
					<div class="component-missing">
						Missing: {block.name}
					</div>
				{/if}
			{:else if block.type === 'html'}
				<div data-sp-html-id={block.id} class="html-block-wrapper">
					{@html block.content}
				</div>
			{:else if block.type === 'logic'}
				{#if canSimulateEach(block.content)}
					{@const sim = getSimulatedEach(block.content)}
					<div class="logic-block-wrapper" data-logic-type="each">
						<div class="logic-label-small">Simulated Each: {block.tagName || block.subtype}</div>
						<div class="simulated-list">
							{#if Array.isArray(sim.data)}
								{#each sim.data as item}
									{#if sim.componentName && componentMap[sim.componentName]}
										<svelte:component
											this={componentMap[sim.componentName]}
											{...resolveSimProps(sim.propsMap || {}, item)}
											{...pageVariables}
										/>
									{:else if sim.componentName}
										<div class="component-missing">Missing: {sim.componentName}</div>
									{/if}
								{/each}
							{:else}
								<div class="logic-placeholder-compact">
									<span class="logic-icon">⚙️</span>
									<span class="logic-label">Each: {sim.varName} (No Data)</span>
								</div>
							{/if}
						</div>
					</div>
				{:else}
					<div class="logic-block-placeholder">
						<span class="logic-icon">⚙️</span>
						<span class="logic-label">Svelte {block.subtype} Block</span>
						<div class="logic-source">{block.content}</div>
					</div>
				{/if}
			{:else if block.type === 'html'}
				{#if block.content.trim()}
					<!--
						Use a wrapper for HTML blocks to capture clicks.
						Using a class to allow styling if needed (e.g. min-height).
					-->
					<div
						class="sp-html-block"
						class:sp-highlight={isEditMode && selectedId === block.id}
						class:sp-hover-target={isEditMode}
						data-sp-html-id={block.id}
					>
						{@html block.content}
					</div>
				{:else}
					{@html block.content}
				{/if}
			{/if}
		{/each}

		<!-- Selection Hightlight Overlay -->
		{#if isEditMode && secondaryRect}
			<div
				class="sp-selection-overlay secondary"
				style="top: {secondaryRect.top}px; left: {secondaryRect.left}px; width: {secondaryRect.width}px; height: {secondaryRect.height}px;"
			></div>
		{/if}
		{#if isEditMode && highlightRect}
			<div
				class="sp-selection-overlay"
				style="top: {highlightRect.top}px; left: {highlightRect.left}px; width: {highlightRect.width}px; height: {highlightRect.height}px;"
			></div>
		{/if}

		<!-- 
            Manually add Footer for editing since we hid the Layout footer.
            We use a fixed ID for the global footer to allow state persistence if we implement global state saving later.
        -->
		{#if FooterComponent && !pageHasFooter}
			<ComponentWrapper path="src/lib/components/Footer.svelte" id="global-footer" name="Footer">
				<svelte:component this={FooterComponent} />
			</ComponentWrapper>
		{/if}
	{/if}
</div>

<style>
	.full-page-editor {
		min-height: 100vh;
		position: relative;
	}
	.loading,
	.error {
		padding: 2rem;
		text-align: center;
		font-family: sans-serif;
	}
	.error {
		color: red;
	}
	.component-missing {
		border: 2px dashed red;
		padding: 1rem;
		color: red;
		background: rgba(255, 0, 0, 0.1);
	}

	.sp-html-block {
		/* Ensure it has some form factor */
		min-height: 1px;
	}
	.sp-html-block.sp-hover-target:hover {
		outline: 1px dashed #ff0000aa;
	}

	.sp-selection-overlay {
		position: absolute;
		border: 2px solid #007bff; /* Blue for primary segment */
		pointer-events: none;
		z-index: 9999;
		transition: all 0.1s ease-out;
		box-shadow: 0 0 4px rgba(0, 123, 255, 0.5);
	}
	.sp-selection-overlay.secondary {
		border: 2px solid #ff0000; /* Red for parent component */
		box-shadow: 0 0 4px rgba(255, 0, 0, 0.3);
		z-index: 9998;
	}
	.logic-block-wrapper {
		margin: 1rem 0;
		border: 1px dashed transparent;
		transition: border-color 0.2s;
	}
	.logic-block-wrapper:hover {
		border-color: var(--sp-color-primary, #3b82f6);
	}

	.logic-label-small {
		font-size: 0.65rem;
		color: #888;
		text-transform: uppercase;
		margin-bottom: 4px;
	}

	.simulated-list {
		display: contents; /* Don't break layout */
	}

	.logic-placeholder-compact {
		background: #f8f9fa;
		border: 1px dashed #ced4da;
		padding: 8px;
		color: #6c757d;
		display: flex;
		align-items: center;
		gap: 8px;
		border-radius: 4px;
		font-size: 0.8rem;
	}

	.logic-block-placeholder {
		background: #f8f9fa;
		border: 1px dashed #ced4da;
		padding: 1rem;
		color: #6c757d;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.5rem;
		border-radius: 4px;
	}
	.logic-icon {
		font-size: 1.5rem;
	}
	.logic-label {
		font-weight: bold;
		text-transform: uppercase;
		font-size: 0.8rem;
	}
	.logic-source {
		font-family: monospace;
		font-size: 0.75rem;
		background: #e9ecef;
		padding: 4px 8px;
		border-radius: 3px;
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
</style>

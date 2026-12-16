<script lang="ts">
	import ComponentWrapper from './ComponentWrapper.svelte';

	// Recursive self-reference is handled by <svelte:self>
	// but imports are needed for types if we used them.

	export let block: any;
	export let componentMap: Record<string, any>;
	export let pageVariables: Record<string, any>;
	export let isEditMode: boolean;
	export let selectedId: string | null;

	function resolveProps(props: Record<string, string>) {
		const resolved: Record<string, any> = {};
		for (const [key, value] of Object.entries(props || {})) {
			if (typeof value === 'string' && value.startsWith('{') && value.endsWith('}')) {
				const varName = value.substring(1, value.length - 1).trim();
				if (pageVariables.hasOwnProperty(varName)) {
					resolved[key] = pageVariables[varName];
				} else {
					resolved[key] = value;
				}
			} else {
				resolved[key] = value;
			}
		}
		return resolved;
	}

	// Logic for simulated #each
	function canSimulateEach(content: string) {
		return /\{#each\s+([\w.]+)\s+as\s+(\w+)\s*\}.*<(\w+).*\/>.*\{\/each\}/s.test(content);
	}

	function getSimulatedEach(content: string) {
		const match = content.match(
			/\{#each\s+([\w.]+)\s+as\s+(\w+)\s*\}(.*?)<(\w+)(.*?)\/>.*?\{\/each\}/s
		);
		if (!match) return {};
		const [_, arrayPath, varName, preComp, componentName, rawProps] = match;

		let data = pageVariables;
		for (const segment of arrayPath.split('.')) {
			data = data?.[segment];
		}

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
</script>

{#if block.type === 'component'}
	{#if componentMap[block.tagName] || componentMap[block.name]}
		<ComponentWrapper
			path={block.resolvedPath || block.sourceFile || ''}
			id={block.id}
			name={block.tagName || block.name}
		>
			<svelte:component
				this={componentMap[block.tagName] || componentMap[block.name]}
				{...resolveProps(block.props)}
				{...pageVariables}
			/>
		</ComponentWrapper>
	{:else}
		<div class="component-missing">Missing: {block.tagName}</div>
	{/if}
{:else if block.type === 'container'}
	<!-- Element with children: Render tag and recurse -->
	<svelte:element
		this={block.tagName}
		{...block.props}
		data-sp-type="container"
		data-sp-id={block.id}
		class:sp-highlight={isEditMode && selectedId === block.id}
	>
		{#if block.children}
			{#each block.children as child (child.id)}
				<svelte:self block={child} {componentMap} {pageVariables} {isEditMode} {selectedId} />
			{/each}
		{/if}
	</svelte:element>
{:else if block.type === 'html'}
	{#if block.subtype === 'text'}
		{block.content}
	{:else}
		<!-- Raw HTML Block -->
		<div
			class="sp-html-block"
			class:sp-highlight={isEditMode && selectedId === block.id}
			class:sp-hover-target={isEditMode}
			data-sp-html-id={block.id}
		>
			{@html block.content}
		</div>
	{/if}
{:else if block.type === 'logic'}
	{#if canSimulateEach(block.content || block.preview)}
		{@const sim = getSimulatedEach(block.content || block.preview)}
		<div class="logic-block-wrapper" data-logic-type="each">
			<div class="logic-label-small">Simulated Each: {block.tagName}</div>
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
			<span class="logic-label">{block.tagName}</span>
			<div class="logic-source">{block.preview}</div>
			{#if block.children}
				<div class="logic-children">
					{#each block.children as child (child.id)}
						<svelte:self block={child} {componentMap} {pageVariables} {isEditMode} {selectedId} />
					{/each}
				</div>
			{/if}
		</div>
	{/if}
{/if}

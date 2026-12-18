<script lang="ts">
	import { onMount } from 'svelte';
	import { loadCompiledComponent } from '$routes/svelteframe/lib/client/runtime-registry';
	import LiveNest from './LiveNest.svelte';

	export let data: any;
	let components: any[] = [];
	let loadError = '';

	onMount(async () => {
		console.info('[live-edit] Rendering live page from source:', data.live);
		try {
			const paths = [...data.live.layouts, data.live.sourcePath];
			components = await Promise.all(paths.map((p: string) => loadCompiledComponent(p)));
		} catch (e: any) {
			console.error('[live-edit] Failed to load live page', e);
			loadError = e.message;
		}
	});
</script>

{#if loadError}
	<p style="padding:2rem;font-family:sans-serif">
		This page was edited live but failed to compile: {loadError}
	</p>
{:else if components.length}
	<LiveNest {components} data={{}} />
{/if}

<script lang="ts">
	import LiveNest from './LiveNest.svelte';
	let { components, index = 0, data = {} }: any = $props();
	const Current = $derived(components[index]);
</script>

{#if Current}
	{#if index < components.length - 1}
		<Current {data}>
			<LiveNest {components} index={index + 1} {data} />
		</Current>
	{:else}
		<Current {data} />
	{/if}
{/if}

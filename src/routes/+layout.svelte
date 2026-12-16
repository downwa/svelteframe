<script lang="ts">
	import AdminBar from '$routes/svelteframe/_components/AdminBar.svelte';

	let { children } = $props();
</script>

<AdminBar />
{@render children()}

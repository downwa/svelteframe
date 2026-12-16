<script lang="ts">
	// Example portal action. Files in src/lib/portal-actions/ are discovered
	// automatically and rendered as cards in the Portal's "Available Actions"
	// section. Replace this with actions for your own application routes.
	import { hasPermission } from '$routes/svelteframe/lib/client/access';

	let { user } = $props();
</script>

{#if hasPermission(user, 'src/routes/svelteframe/', 'W')}
	<a href="/svelteframe" rel="external" data-sveltekit-reload class="action-card">
		<h3>Example Action</h3>
		<p>
			This card comes from <code>src/lib/portal-actions/01-ExampleAction.svelte</code>.
			Point it at your own application route and gate it with
			<code>hasPermission(user, 'src/routes/your-feature/', 'W')</code>.
		</p>
	</a>
{/if}

<style>
	.action-card {
		display: block;
		padding: 1.25rem;
		border: 1px solid var(--sp-border, #334155);
		border-radius: 0.75rem;
		text-decoration: none;
		color: inherit;
	}
	.action-card:hover {
		border-color: var(--sp-accent, #2563eb);
	}
	.action-card h3 {
		margin: 0 0 0.5rem;
	}
	.action-card p {
		margin: 0;
		line-height: 1.5;
	}
</style>

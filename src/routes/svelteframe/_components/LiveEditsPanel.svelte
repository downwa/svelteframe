<!-- Live edits overview: every file recorded in data/modified-routes.json,
     with selective revert (undo last edit / revert to compiled). -->
<script lang="ts">
	import { createEventDispatcher, onMount } from 'svelte';

	const dispatch = createEventDispatcher();

	let loading = true;
	let error = '';
	let enabled = false;
	let entries: any[] = [];
	let backupCounts: Record<string, number> = {};
	let gitPush = false;
	let gitStatus: any = null;
	let busyPath = '';

	async function load() {
		loading = true;
		error = '';
		try {
			const res = await fetch('/svelteframe/api/live-registry');
			if (!res.ok) throw new Error(`HTTP ${res.status}`);
			const data = await res.json();
			enabled = data.enabled;
			entries = Object.values(data.entries || {}).sort((a: any, b: any) =>
				String(b.modifiedAt).localeCompare(String(a.modifiedAt))
			);
			backupCounts = data.backupCounts || {};
			gitPush = data.gitPush;
			gitStatus = data.gitStatus;
			dispatch('count', entries.length);
		} catch (e: any) {
			error = e?.message || 'Could not load live edits.';
		} finally {
			loading = false;
		}
	}

	onMount(load);

	async function act(action: 'undo-last' | 'revert-compiled', entry: any) {
		const label =
			action === 'undo-last'
				? `undo the last edit to ${entry.sourcePath}`
				: `revert ${entry.sourcePath} to the compiled version`;
		if (!confirm(`Are you sure you want to ${label}? The current version will be backed up first.`))
			return;
		busyPath = entry.sourcePath;
		error = '';
		try {
			const res = await fetch('/svelteframe/api/live-registry', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action, path: entry.sourcePath })
			});
			if (!res.ok) {
				const err = await res.json().catch(() => ({}));
				throw new Error(err.message || `HTTP ${res.status}`);
			}
			await load();
			dispatch('changed');
		} catch (e: any) {
			error = e?.message || 'Revert failed.';
		} finally {
			busyPath = '';
		}
	}

	function when(iso: string): string {
		const d = new Date(iso);
		return isNaN(d.getTime()) ? iso : d.toLocaleString();
	}
</script>

<div class="overlay" role="presentation" on:click|self={() => dispatch('close')}>
	<div class="panel" role="dialog" aria-modal="true" aria-label="Live edits">
		<header>
			<h2>Live edits</h2>
			<button class="close" on:click={() => dispatch('close')} aria-label="Close">×</button>
		</header>

		{#if !enabled}
			<p class="warn">
				Live editing is off: set <code>SVELTEFRAME_LIVE_EDIT=1</code> in <code>.env</code> and restart
				the server to serve these edits live. They are still recorded below.
			</p>
		{/if}
		{#if gitPush}
			<p class="git">
				Auto-publish to git is on.
				{#if gitStatus?.lastSuccess}Last published {when(gitStatus.lastSuccess)}.{/if}
				{#if gitStatus?.lastError}<span class="warn-inline">Last error: {gitStatus.lastError}</span>{/if}
			</p>
		{/if}
		{#if error}<p class="warn">{error}</p>{/if}

		{#if loading}
			<p>Loading…</p>
		{:else if entries.length === 0}
			<p>No live edits recorded. Edited pages and components will appear here.</p>
		{:else}
			<ul>
				{#each entries as entry (entry.sourcePath)}
					<li>
						<div class="meta">
							<strong>{entry.route || entry.sourcePath}</strong>
							<span class="kind">{entry.kind}</span>
							{#if entry.needsRebuild}<span class="badge">needs rebuild</span>{/if}
							<div class="sub">
								{entry.sourcePath} · edited {when(entry.modifiedAt)}
								{#if entry.modifiedBy}by {entry.modifiedBy}{/if}
								· {backupCounts[entry.sourcePath] || 0} backup(s)
							</div>
						</div>
						<div class="actions">
							<button
								disabled={busyPath === entry.sourcePath || !(backupCounts[entry.sourcePath] > 0)}
								title={backupCounts[entry.sourcePath] > 0
									? 'Restore the newest backup (current version is backed up first)'
									: 'No backups for this file'}
								on:click={() => act('undo-last', entry)}>Undo last edit</button
							>
							<button
								disabled={busyPath === entry.sourcePath}
								title="Restore the compiled (git HEAD) version and clear the live entry"
								on:click={() => act('revert-compiled', entry)}>Revert to compiled</button
							>
							{#if entry.route}
								<a href={entry.route} target="_blank" rel="external noopener" data-sveltekit-reload
									>View</a
								>
							{/if}
						</div>
					</li>
				{/each}
			</ul>
		{/if}
		<footer>
			<button on:click={load}>Refresh</button>
			<button on:click={() => dispatch('close')}>Close</button>
		</footer>
	</div>
</div>

<style>
	.overlay {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.55);
		z-index: 10010; /* above onboarding tour popover (10001) */
		display: flex;
		align-items: center;
		justify-content: center;
	}
	.panel {
		background: #1e1e1e;
		color: #eee;
		border: 1px solid #444;
		border-radius: 8px;
		width: min(760px, 94vw);
		max-height: 88vh;
		overflow: auto;
		padding: 18px 22px;
		font-size: 0.92rem;
	}
	header {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}
	h2 {
		margin: 0 0 8px;
		font-size: 1.15rem;
	}
	.close {
		background: none;
		border: none;
		color: #ccc;
		font-size: 1.4rem;
		cursor: pointer;
	}
	.warn {
		background: #4a3410;
		border: 1px solid #8a6420;
		border-radius: 6px;
		padding: 8px 10px;
	}
	.warn-inline {
		color: #ffb86b;
	}
	.git {
		color: #bbb;
	}
	ul {
		list-style: none;
		margin: 10px 0;
		padding: 0;
	}
	li {
		display: flex;
		justify-content: space-between;
		gap: 14px;
		padding: 10px 0;
		border-top: 1px solid #333;
	}
	.kind {
		color: #9cdcfe;
		margin-left: 6px;
		text-transform: capitalize;
	}
	.badge {
		background: #5a3d99;
		border-radius: 4px;
		padding: 1px 6px;
		margin-left: 6px;
		font-size: 0.78rem;
	}
	.sub {
		color: #aaa;
		font-size: 0.82rem;
		margin-top: 2px;
		word-break: break-all;
	}
	.actions {
		display: flex;
		gap: 6px;
		align-items: flex-start;
		flex-shrink: 0;
	}
	button,
	.actions a {
		background: #2d2d2d;
		color: #eee;
		border: 1px solid #555;
		border-radius: 4px;
		padding: 5px 10px;
		cursor: pointer;
		text-decoration: none;
		font-size: 0.85rem;
	}
	button:hover:not(:disabled),
	.actions a:hover {
		background: #3a3a3a;
	}
	button:disabled {
		opacity: 0.45;
		cursor: default;
	}
	footer {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
		margin-top: 12px;
	}
</style>

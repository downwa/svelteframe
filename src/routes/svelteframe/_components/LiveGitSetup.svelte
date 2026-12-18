<script lang="ts">
	// First-save setup offer for live-edit git push: shown when
	// SVELTEFRAME_LIVE_GIT_PUSH=1 but the checkout has no working
	// upstream/credentials yet. Walks a non-technical user through
	// setting the remote and adding this server's SSH public key to
	// GitHub as a deploy key.
	import { createEventDispatcher, onMount } from 'svelte';

	export let visible = false;
	const dispatch = createEventDispatcher();

	let status: any = null;
	let remoteUrl = '';
	let busy = '';
	let message = '';
	let messageOk = false;
	let copied = false;

	async function loadStatus() {
		try {
			const res = await fetch('/svelteframe/api/live-git');
			if (res.ok) {
				status = await res.json();
				remoteUrl = status.remoteUrl || '';
			}
		} catch { /* leave status null */ }
	}

	onMount(loadStatus);
	$: if (visible) loadStatus();

	async function act(action: string, extra: any = {}) {
		busy = action;
		message = '';
		try {
			const res = await fetch('/svelteframe/api/live-git', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action, ...extra })
			});
			const result = await res.json();
			if (result.status) status = result.status;
			if (result.publicKey && status) status.publicKey = result.publicKey;
			if (result.message) {
				message = result.message;
				messageOk = Boolean(result.ok);
			} else if (!res.ok) {
				message = result.message || 'Something went wrong.';
				messageOk = false;
			}
			if (action === 'push-now' && result.ok) {
				setTimeout(() => dispatch('close'), 2500);
			}
		} catch (e: any) {
			message = e.message;
			messageOk = false;
		} finally {
			busy = '';
			await loadStatus();
		}
	}

	async function copyKey() {
		if (!status?.publicKey) return;
		await navigator.clipboard.writeText(status.publicKey);
		copied = true;
		setTimeout(() => (copied = false), 2000);
	}

	$: deployKeyUrl = status?.githubRepo
		? `https://github.com/${status.githubRepo}/settings/keys`
		: 'https://github.com/settings/keys';
</script>

{#if visible}
	<div class="overlay" role="dialog" aria-modal="true" aria-label="Set up automatic publishing">
		<div class="modal">
			<h2>Publish edits automatically?</h2>
			<p>
				Your edit is live on this site already. This server is also set to send edits to
				GitHub so the compiled site rebuilds — but it isn't connected yet. Set that up
				once, here:
			</p>

			{#if status && !status.isRepo}
				<p class="warn">
					This site's files are not a git checkout, so automatic publishing can't work
					until a developer deploys it from a git repository.
				</p>
			{:else}
				<ol>
					<li>
						<label for="remote-url"><strong>Repository address</strong> (from GitHub's green “Code” button, SSH tab):</label>
						<div class="row">
							<input id="remote-url" bind:value={remoteUrl} placeholder="git@github.com:your-name/your-site.git" />
							<button disabled={busy !== '' || !remoteUrl} on:click={() => act('set-remote', { url: remoteUrl })}>
								{busy === 'set-remote' ? 'Saving…' : 'Save'}
							</button>
						</div>
					</li>
					<li>
						<strong>Give this server permission to publish.</strong>
						{#if status?.publicKey}
							<p>Copy this key:</p>
							<div class="row">
								<textarea readonly rows="3" value={status.publicKey}></textarea>
								<button on:click={copyKey}>{copied ? 'Copied!' : 'Copy key'}</button>
							</div>
							<p>
								Then open
								<a href={deployKeyUrl} target="_blank" rel="noreferrer">your repository's Deploy keys page on GitHub</a>,
								click “Add deploy key”, paste the key, tick <strong>“Allow write access”</strong>,
								and click “Add key”.
								<a href="https://docs.github.com/en/authentication/connecting-to-github-with-ssh/managing-deploy-keys" target="_blank" rel="noreferrer">
									GitHub's step-by-step guide
								</a>
							</p>
						{:else}
							<p>This server doesn't have an SSH key yet.</p>
							<button disabled={busy !== ''} on:click={() => act('generate-key')}>
								{busy === 'generate-key' ? 'Creating…' : 'Create a key for this server'}
							</button>
						{/if}
					</li>
					<li>
						<div class="row">
							<button disabled={busy !== '' || !status?.remoteUrl} on:click={() => act('test-push')}>
								{busy === 'test-push' ? 'Testing…' : 'Test connection'}
							</button>
							<button class="primary" disabled={busy !== '' || !status?.remoteUrl} on:click={() => act('push-now')}>
								{busy === 'push-now' ? 'Publishing…' : 'Publish now'}
							</button>
						</div>
					</li>
				</ol>
			{/if}

			{#if message}
				<p class={messageOk ? 'ok' : 'warn'}>{message}</p>
			{/if}

			<div class="footer">
				<button on:click={() => dispatch('close')}>Not now</button>
			</div>
		</div>
	</div>
{/if}

<style>
	.overlay {
		position: fixed; inset: 0; z-index: 10010; /* above onboarding tour popover (10001) */
		background: rgba(0, 0, 0, 0.55);
		display: flex; align-items: center; justify-content: center;
	}
	.modal {
		background: var(--sp-bg-main, #fff); color: var(--sp-text-main, #222);
		max-width: min(640px, 92vw); max-height: 90vh; overflow: auto;
		border-radius: 12px; padding: 24px 28px;
		box-shadow: 0 18px 60px rgba(0, 0, 0, 0.5);
		font-size: 0.95rem; line-height: 1.5;
	}
	.modal h2 { margin-top: 0; }
	.modal ol { padding-left: 1.2rem; }
	.modal li { margin-bottom: 1.1rem; }
	.row { display: flex; gap: 8px; margin-top: 6px; align-items: flex-start; }
	.row input, .row textarea {
		flex: 1; padding: 8px; border-radius: 6px;
		border: 1px solid var(--sp-border-main, #ccc);
		background: var(--sp-bg-input, #fff); color: inherit;
		font-family: monospace; font-size: 0.82rem;
	}
	button {
		padding: 8px 14px; border-radius: 6px; cursor: pointer;
		border: 1px solid var(--sp-border-main, #ccc);
		background: var(--sp-bg-hover, #eee); color: inherit;
	}
	button.primary { background: var(--sp-color-accent, #007acc); color: #fff; border: none; }
	button:disabled { opacity: 0.5; cursor: default; }
	.ok { color: #2e7d32; }
	.warn { color: #b3261e; }
	.footer { display: flex; justify-content: flex-end; margin-top: 8px; }
</style>

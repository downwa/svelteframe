<!-- FILE: src/lib/components/AdminKeySetupModal.svelte -->
<script lang="ts">
	import { createEventDispatcher } from 'svelte';
	import { env } from '$env/dynamic/public';
	import { getObfuscatedId } from '$lib/crypto/adminKey';

	let {
		show = $bindable(false),
		username = '',
		publicJwk = null,
		fingerprint = '',
		matchesDNS = false,
		matchesGitHub = false
	}: {
		show: boolean;
		username: string;
		publicJwk: JsonWebKey | null;
		fingerprint: string;
		matchesDNS: boolean;
		matchesGitHub: boolean;
	} = $props();

	const dispatch = createEventDispatcher();
	const domain = env.PUBLIC_APP_DOMAIN || 'example.com';
	const dnsName = `_adminkeys.${domain}`;

	let canonicalId = $state('');

	$effect(() => {
		const raw = username;
		if (raw && raw.includes('@')) {
			getObfuscatedId(raw).then((id) => {
				canonicalId = id;
			});
		} else {
			canonicalId = raw;
		}
	});

	// Display fingerprint for DNS TXT record format
	let txtRecordValue = $derived(`admin:${canonicalId}:${fingerprint}`);

	function handleDownload() {
		if (!publicJwk || !username) return;

		// The github json file format
		// { "adminId": { JWK_OBJECT } }
		// Wait, the Github JSON is expected to be { "adminId": fingerprint } or { "adminId": JWK }?
		// According to the original plan: The Git repo holds fingerprints `Record<string, string>`.
		const gitObj: Record<string, string> = {};
		gitObj[canonicalId] = fingerprint;

		const dataStr =
			'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(gitObj, null, 2));
		const downloadAnchorNode = document.createElement('a');
		downloadAnchorNode.setAttribute('href', dataStr);
		downloadAnchorNode.setAttribute('download', `${canonicalId}_key-fingerprint.json`);
		document.body.appendChild(downloadAnchorNode); // required for firefox
		downloadAnchorNode.click();
		downloadAnchorNode.remove();
	}

	function handleClose() {
		dispatch('acknowledge');
		dispatch('close');
	}
</script>

{#if show}
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<div
		class="modal-backdrop"
		onclick={(e) => e.target === e.currentTarget && handleClose()}
		onkeydown={(e) => e.key === 'Escape' && handleClose()}
		role="button"
		tabindex="-1"
	>
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<!-- svelte-ignore a11y_click_events_have_key_events -->
		<div
			class="modal-content"
			onclick={(e) => e.stopPropagation()}
			onkeydown={(e) => e.stopPropagation()}
			role="presentation"
		>
			<header>
				<h2>🔒 Encryption Key Generated Successfully!</h2>
				<button type="button" class="close-btn" onclick={handleClose}>×</button>
			</header>

			<div class="modal-body">
				<p>
					Your local device has been provisioned with a personal <strong>Encryption Key</strong>.
				</p>
				<p>
					This allows you to decrypt sensitive PII data fields (if you have the correct
					permissions).
				</p>

				<div
					class="instructions-section"
					class:verified={matchesDNS}
					title={matchesDNS
						? 'DNS TXT record found and matches your key fingerprint.'
						: `Waiting for DNS TXT record for ${dnsName} to propagate...`}
				>
					<h3>
						Phase 1: Update DNS Records
						<span class="status-icon">{matchesDNS ? '✅' : '⏳'}</span>
					</h3>
					<p>
						To prevent key-substitution attacks, our app verifies your public key against the DNS
						TXT records. Please add this TXT record to the DNS for <strong>{domain}</strong>:
					</p>

					<div class="code-box">
						<div class="code-label">Name (Host)</div>
						<code>{dnsName}</code>
					</div>

					<div class="code-box">
						<div class="code-label">Content (TXT value)</div>
						<code class="selectable">{txtRecordValue}</code>
					</div>
				</div>

				<div
					class="instructions-section"
					class:verified={matchesGitHub}
					title={matchesGitHub
						? 'GitHub fingerprint file found and matches your key fingerprint.'
						: `Waiting for ${canonicalId}_key-fingerprint.json to be committed to the pubkeys repository...`}
				>
					<h3>
						Phase 2: Update GitHub Keystore
						<span class="status-icon">{matchesGitHub ? '✅' : '⏳'}</span>
					</h3>
					<p>
						We also double-check this fingerprint against our public GitHub repository. Please
						download your fingerprint file and commit its contents to the keystore repository.
					</p>

					<button type="button" class="secondary" onclick={handleDownload}>
						⬇️ Download Fingerprint JSON
					</button>
				</div>

				<p class="warning-text">
					⚠️ Warning: If the DNS and GitHub records are not updated, the application will refuse to
					trust your new public key and you won't be able to access newly encrypted data.
				</p>
			</div>

			<footer>
				<button type="button" class="primary" onclick={handleClose}>
					I Have Updated the Records
				</button>
			</footer>
		</div>
	</div>
{/if}

<style>
	.modal-backdrop {
		position: fixed;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		background: rgba(0, 0, 0, 0.7);
		display: grid;
		place-items: center;
		z-index: 4000; /* Higher than Profile Edit Modal */
	}

	.modal-content {
		background: #1e1e1e;
		color: #e0e0e0;
		border-radius: 8px;
		width: min(95%, 650px);
		border: 1px solid #333;
		display: flex;
		flex-direction: column;
		max-height: 90vh;
		box-shadow: 0 10px 30px rgba(0, 0, 0, 0.5);
	}

	header {
		padding: 1.25rem 1.5rem;
		display: flex;
		justify-content: space-between;
		align-items: center;
		border-bottom: 1px solid #333;
		background: #252525;
		border-radius: 8px 8px 0 0;
	}

	h2 {
		margin: 0;
		font-size: 1.3rem;
		color: #a5d6a7;
	}

	.close-btn {
		background: none;
		border: none;
		color: #888;
		font-size: 1.5rem;
		cursor: pointer;
	}

	.close-btn:hover {
		color: #fff;
	}

	.modal-body {
		padding: 1.5rem;
		overflow-y: auto;
		flex-grow: 1;
	}

	.instructions-section {
		margin: 1.5rem 0;
		padding: 1.25rem;
		background: #2a2a2a;
		border: 1px dashed #444;
		border-radius: 6px;
	}

	h3 {
		margin-top: 0;
		margin-bottom: 0.75rem;
		color: #80bdff;
		display: flex;
		justify-content: space-between;
		align-items: center;
	}

	.instructions-section.verified {
		border-color: #4caf50;
		background: rgba(76, 175, 80, 0.05);
	}

	.status-icon {
		font-size: 1.1rem;
	}

	.code-box {
		margin-bottom: 1rem;
		background: #111;
		border: 1px solid #444;
		border-radius: 4px;
		padding: 0.5rem;
	}

	.code-label {
		font-size: 0.75rem;
		color: #aaa;
		margin-bottom: 0.25rem;
		text-transform: uppercase;
		letter-spacing: 0.5px;
	}

	code {
		display: block;
		font-family: monospace;
		color: #e6db74;
		word-break: break-all;
	}

	.selectable {
		user-select: all;
	}

	.warning-text {
		color: #ffb86c;
		font-size: 0.9rem;
		font-style: italic;
		background: rgba(255, 184, 108, 0.1);
		padding: 0.75rem;
		border-radius: 4px;
	}

	footer {
		padding: 1.25rem 1.5rem;
		border-top: 1px solid #333;
		background: #252525;
		display: flex;
		justify-content: flex-end;
		border-radius: 0 0 8px 8px;
	}

	button {
		padding: 0.6rem 1.2rem;
		border-radius: 4px;
		font-weight: 600;
		cursor: pointer;
		border: none;
	}

	button.primary {
		background: #0e639c;
		color: white;
	}

	button.primary:hover {
		background: #157ac0;
	}

	button.secondary {
		background: #444;
		color: white;
		border: 1px solid #666;
	}

	button.secondary:hover {
		background: #555;
	}
</style>

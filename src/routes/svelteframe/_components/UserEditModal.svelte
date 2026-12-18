<!-- FILE: src/routes/svelteframe/_components/UserEditModal.svelte -->
<script lang="ts">
	import { createEventDispatcher, onMount } from 'svelte';
	import type { User } from '../lib/server/auth';
	import { env } from '$env/dynamic/public';
	const appName = env?.PUBLIC_APP_NAME || 'SvelteFrame';
	import FilePicker from './FilePicker.svelte';

	export let user: User | null;
	export let show = false;
	export let decryptedEmails: Record<string, string> = {};
	export let isSaving = false;
	export let error: string | null = null;

	const dispatch = createEventDispatcher();

	let editableUser: User;
	let originalUsername: string | null;
	let showFilePicker = false;
	let isInitialized = false; // The flag to break the reactive loop.
	let selectedPresetIndex = -1;
	let isBackdropMouseDown = false;

	// --- NEW: Define the Special Roles Configuration ---
	interface PresetRole {
		label: string;
		path: string;
		permission: 'R' | 'E' | 'W' | 'A' | 'D';
		description: string;
		group: string;
	}

	const PRESET_ROLES_BASE: PresetRole[] = [
		{
			label: 'Super Administrator',
			path: '/',
			permission: 'A',
			description: 'Full administrative access to the entire project',
			group: 'Administrative'
		},
		{
			label: 'User Manager',
			path: 'src/routes/svelteframe/useradmin/',
			permission: 'W',
			description: 'Can view and modify users',
			group: 'Administrative'
		},
		{
			label: `${appName} Editor`,
			path: 'src/routes/svelteframe/',
			permission: 'W',
			description: `Can access the ${appName} editor interface`,
			group: 'Editors'
		},
		{
			label: 'HTML Only Editor',
			path: 'virtual:svelteframe/edit/html',
			permission: 'W',
			description: 'Can edit page text and structure but cannot modify scripts or styles.',
			group: 'Editors'
		},
		{
			label: 'Script Property Editor',
			path: 'virtual:svelteframe/edit/script-props',
			permission: 'W',
			description: 'Can change component properties (images, titles) but not logic.',
			group: 'Editors'
		},
		{
			label: 'Style Editor',
			path: 'virtual:svelteframe/edit/style',
			permission: 'W',
			description: 'Can access and modify CSS style blocks.',
			group: 'Editors'
		},
		{
			label: 'Site Manager',
			path: 'static/',
			permission: 'W',
			description: 'Can upload, delete, and rename public site assets',
			group: 'Asset Management'
		},
		{
			label: 'Documents Manager',
			path: 'static/documents/',
			permission: 'W',
			description: 'Can upload, delete, and rename public documents',
			group: 'Asset Management'
		},
		{
			label: 'Image Manager',
			path: 'static/images/',
			permission: 'W',
			description: 'Can upload, delete, and rename public images',
			group: 'Asset Management'
		},
		{
			label: 'Portal Manager',
			path: 'src/routes/svelteframe/portal/',
			permission: 'W',
			description: 'Can upload, delete, and rename files in restricted user Portal',
			group: 'Portal'
		},
		{
			label: 'Portal Restricted',
			path: 'src/routes/svelteframe/portal/',
			permission: 'D',
			description: 'Deny access to the restricted user portal',
			group: 'Portal'
		},
		{
			label: 'MUDs Tracking',
			path: 'src/routes/portal/muds/',
			permission: 'W',
			description: 'Access MUDs tracking and reporting',
			group: 'Portal Add-ons'
		}
	];

	let PRESET_ROLES: PresetRole[] = [];

	// --- NEW: Dynamic Component Editor Discovery ---
	const componentModules = import.meta.glob<string>('../../../lib/components/*.svelte', {
		eager: true,
		query: '?raw',
		import: 'default'
	});

	const COMPONENT_ROLES: PresetRole[] = Object.entries(componentModules)
		.map(([filePath, source]) => {
			// Regex to find hasPermission(user, 'path', 'E')
			const permMatch = source.match(
				/hasPermission\s*\(\s*user\s*,\s*['"]([^'"]+)['"]\s*,\s*['"]E['"]\s*\)/
			);
			if (!permMatch) return null;

			const rolePath = permMatch[1];
			const fileName = filePath.split('/').pop()?.replace('.svelte', '') || 'Unknown';

			const adminLabelMatch = source.match(/data-admin-label="([^"]+)"/);
			const label = adminLabelMatch ? adminLabelMatch[1] : `${fileName} Editor`;

			const pMatch = source.match(/<p[^>]*>(.*?)<\/p>/);
			const description = pMatch ? pMatch[1] : `Edit data utilized by the ${fileName} component.`;

			return {
				label,
				path: rolePath,
				permission: 'E' as const,
				description,
				group: 'Editors'
			};
		})
		.filter((r): r is NonNullable<typeof r> => r !== null) as PresetRole[];

	// --- NEW: Dynamic Portal Action Discovery ---

	const dynamicModules = import.meta.glob<string>('$lib/portal-actions/*.svelte', {
		eager: true,
		query: '?raw',
		import: 'default'
	});

	const DYNAMIC_ROLES: PresetRole[] = Object.entries(dynamicModules).map(([path, source]) => {
		const adminLabelMatch = source.match(/data-admin-label="([^"]+)"/);
		const adminPathMatch = source.match(/data-admin-path="([^"]+)"/);
		const adminPermMatch = source.match(/data-admin-permission="([^"]+)"/);
		const h3Match = source.match(/<h3[^>]*>(.*?)<\/h3>/);
		const pMatch = source.match(/<p[^>]*>(.*?)<\/p>/);
		const permMatch = source.match(
			/hasPermission\s*\(\s*user\s*,\s*['"]([^'"]+)['"]\s*,\s*['"]([RWADE])['"]\s*\)/
		);

		const label = adminLabelMatch ? adminLabelMatch[1] : h3Match ? h3Match[1] : 'Unknown Action';
		const description = pMatch ? pMatch[1] : '';

		let rolePath = '';
		let permission: 'R' | 'E' | 'W' | 'A' | 'D' = 'W';

		if (adminPathMatch) {
			rolePath = adminPathMatch[1];
			permission = (adminPermMatch ? adminPermMatch[1] : 'W') as any;
		} else if (permMatch) {
			rolePath = permMatch[1];
			permission = permMatch[2] as 'R' | 'E' | 'W' | 'A' | 'D';
		} else {
			const hrefMatch = source.match(/href="([^"]+)"/);
			let href = hrefMatch ? hrefMatch[1] : '';
			if (href.startsWith('/')) href = href.slice(1);
			rolePath = `src/routes/${href}${href.endsWith('/') ? '' : '/'}`;
		}

		return {
			label,
			path: rolePath,
			permission,
			description,
			group: 'Portal Add-ons'
		};
	});

	// --- Auth Sites: loaded from API on mount ---
	let AUTH_SITE_ROLES: PresetRole[] = [];

	async function loadAuthSites() {
		try {
			const resp = await fetch('/svelteframe/api/sso/sites');
			if (resp.ok) {
				const data = await resp.json();
				AUTH_SITE_ROLES = (data.sites || []).map((site: any) => ({
					label: site.name || site.id,
					path: `site:${site.id}`,
					permission: 'R',
					description: `Grants access to ${site.name || site.id} (${site.domain})`,
					group: 'External Sites'
				}));
				rebuildPresetRoles();
			}
		} catch (e) {
			console.warn('[UserEditModal] Failed to load auth sites:', e);
		}
	}

	function rebuildPresetRoles() {
		const combinedRoles = [...PRESET_ROLES_BASE, ...COMPONENT_ROLES, ...DYNAMIC_ROLES, ...AUTH_SITE_ROLES];
		const seenRoleKeys = new Set<string>();
		PRESET_ROLES = combinedRoles.filter((role) => {
			const key = `${role.label}:${role.path}:${role.permission}`;
			if (seenRoleKeys.has(key)) return false;
			seenRoleKeys.add(key);
			return true;
		});
	}

	// Initial build of PRESET_ROLES from base + discovered roles
	rebuildPresetRoles();

	// Load external auth site presets after mount
	onMount(() => {
		loadAuthSites();
	});

	// Display order for preset-role groups in the dropdown. This
	// definition was accidentally deleted in the host SSO commit that
	// added the 'External Sites' group, leaving groupedRoles referencing
	// an undefined groupOrder and 500-ing /svelteframe/useradmin on
	// first login. Any group not listed here is appended in discovery
	// order so new role sources cannot silently disappear.
	const groupOrder = [
		'Administrative',
		'Editors',
		'Asset Management',
		'Portal',
		'Portal Add-ons',
		'External Sites'
	];

	$: groupedRoles = [
		...groupOrder,
		...new Set(PRESET_ROLES.map((role) => role.group).filter((g) => !groupOrder.includes(g)))
	].map((group) => ({
		group,
		roles: PRESET_ROLES.map((role, index) => ({ role, index })).filter(
			(r) => r.role.group === group
		)
	}));

	// --- NEW: Helper to identify if a path/permission combo matches a known role ---
	function getRoleMatch(path: string, permission: string): PresetRole | undefined {
		return PRESET_ROLES.find((r) => r.path === path && r.permission === permission);
	}

	// Helper to find a descriptive label for a path, regardless of permission level
	function getRoleLabel(path: string, currentPermission: string): string {
		const exactMatch = getRoleMatch(path, currentPermission);
		if (exactMatch) return exactMatch.label;

		// Try to find any preset that matches this path to get its friendly name
		const pathMatch = PRESET_ROLES.find((r) => r.path === path);
		if (pathMatch) return pathMatch.label;

		return path;
	}

	// --- NEW: Helper to get the tooltip text ---
	function getRoleTooltip(path: string, currentPermission: string): string {
		const exactMatch = getRoleMatch(path, currentPermission);
		if (exactMatch) return `${exactMatch.label} (${path}): ${exactMatch.description}`;

		// Try to find any preset that matches this path to get its friendly name and description
		const pathMatch = PRESET_ROLES.find((r) => r.path === path);
		if (pathMatch) return `${pathMatch.label} (${path}): ${pathMatch.description}`;

		return path;
	}

	// --- NEW: Add Preset Logic ---
	function handleAddPreset() {
		if (selectedPresetIndex === -1) return;

		const role = PRESET_ROLES[selectedPresetIndex];

		// Check if path already exists
		const existingIndex = editableUser.acl!.findIndex((a) => a.path === role.path);

		if (existingIndex >= 0) {
			// Update permission if path exists
			editableUser.acl![existingIndex].permission = role.permission;
		} else {
			// Add new entry
			editableUser.acl = [...editableUser.acl!, { path: role.path, permission: role.permission }];
		}

		// Reset selection
		selectedPresetIndex = -1;
	}

	// This reactive block locks and unlocks body scroll
	$: if (typeof document !== 'undefined') {
		if (show) {
			document.documentElement.style.overflow = 'hidden';
		} else {
			// When the modal closes, remove the inline style to restore scrolling.
			document.documentElement.style.overflow = '';
		}
	}

	// --- DEFINITIVE FIX for Uneditable Inputs ---
	// This reactive block now correctly handles the state initialization.
	$: {
		if (show && !isInitialized) {
			if (user) {
				// Editing an existing user: Deep clone for safe editing.
				editableUser = JSON.parse(JSON.stringify(user));
				// If we have a decrypted email, show that instead of the hash
				if (decryptedEmails[user.username]) {
					editableUser.username = decryptedEmails[user.username];
				}
				if (!editableUser.acl) editableUser.acl = [];
				originalUsername = user.username;
			} else {
				// Creating a new user.
				editableUser = {
					username: '',
					displayName: '',
					acl: [],
					credentials: []
				};
				originalUsername = '';
			}
			// Set the flag to true to prevent this block from ever running again
			// until the modal is closed and re-opened.
			isInitialized = true;
		} else if (!show) {
			// When the modal is closed (`show` is false), reset the flag.
			// This prepares the component for the next time it is opened.
			isInitialized = false;
		}
	}

	function addAclEntry(path: string) {
		if (!editableUser.acl) editableUser.acl = [];
		if (!editableUser.acl.some((a) => a.path === path)) {
			editableUser.acl.push({ path, permission: 'R' });
			editableUser.acl = editableUser.acl; // Trigger reactivity
		}
	}

	function removeAclEntry(index: number) {
		if (editableUser.acl) {
			editableUser.acl.splice(index, 1);
			editableUser.acl = editableUser.acl; // Trigger reactivity
		}
	}

	function handleFileSelect(event: CustomEvent) {
		let selectedPath = event.detail;
		if (!selectedPath.split('/').pop().includes('.')) {
			selectedPath += '/';
		}
		addAclEntry(selectedPath);
		showFilePicker = false;
	}

	let showNoPermsWarning = false;

	function handleSubmit() {
		// For new users only: warn if no permissions have been added
		if (!originalUsername && (!editableUser.acl || editableUser.acl.length === 0)) {
			showNoPermsWarning = true;
			return;
		}
		dispatch('save', { user: editableUser, originalUsername });
	}

	function confirmSaveWithNoPerms() {
		showNoPermsWarning = false;
		dispatch('save', { user: editableUser, originalUsername });
	}

	$: isEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(editableUser?.username || '');

	function handleResendInvitation() {
		if (!isEmailValid) {
			alert(`Error: Invalid email format: ${editableUser.username}`);
			return;
		}
		dispatch('resend', {
			username: originalUsername,
			email: editableUser.username // Use the potentially modified email in the modal
		});
	}
</script>

{#if show}
	<div
		class="modal-backdrop"
		on:mousedown={(e) => e.target === e.currentTarget && (isBackdropMouseDown = true)}
		on:mouseup={(e) => {
			if (isBackdropMouseDown && e.target === e.currentTarget) dispatch('close');
			isBackdropMouseDown = false;
		}}
		on:keydown={(e) => e.key === 'Escape' && dispatch('close')}
		role="dialog"
		aria-modal="true"
		tabindex="-1"
	>
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
		<!-- svelte-ignore a11y_click_events_have_key_events -->
		<div class="modal-content" on:click|stopPropagation role="document">
			<form on:submit|preventDefault={handleSubmit}>
				<header>
					<h2>{originalUsername ? 'Edit User' : 'Create New User'}</h2>
					<button type="button" class="close-btn" on:click={() => dispatch('close')}>×</button>
				</header>

				<div class="form-body">
					{#if error}
						<div class="error-alert">
							<strong>Error:</strong>
							{error}
						</div>
					{/if}

					<section class="user-details">
						<h3>Details</h3>
						{#if editableUser?.encryptedData}
							<div class="encryption-notice">
								<span class="shield-icon">🛡️</span>
								<div class="notice-content">
									<strong>Zero-Knowledge Encryption Active</strong>
									<p>
										This user possesses a private, encrypted data blob. The <strong
											>Display Name</strong
										>
										and <strong>ACLs</strong> shown below are <em>plaintext fallbacks</em>
										visible to administrators. Modifying them will update the public fallback but
										<strong>will not</strong> change the user's private encrypted data.
									</p>
								</div>
							</div>
						{/if}

						<label>
							Display Name
							<input
								type="text"
								bind:value={editableUser.displayName}
								required
								disabled={isSaving}
							/>
						</label>
						<label>
							Email (Username)
							<input type="email" bind:value={editableUser.username} required disabled={isSaving} />
						</label>
					</section>

					<section class="user-permissions">
						<h3>Permissions</h3>
						<div class="acl-list">
							{#if editableUser?.acl}
								{#each editableUser.acl as acl, i (i + '-' + acl.path)}
									<div class="acl-entry">
										<span class="acl-path" title={getRoleTooltip(acl.path, acl.permission)}>
											{getRoleLabel(acl.path, acl.permission)}
										</span>
										<div class="acl-perms">
											<select bind:value={acl.permission}>
												<option value="R">Read</option>
												<option value="E">Editor</option>
												<option value="W">Write</option>
												<option value="A">Administrator</option>
												<option value="D">Deny</option>
											</select>
										</div>
										<button type="button" class="remove-btn" on:click={() => removeAclEntry(i)}>
											-
										</button>
									</div>
								{/each}
							{/if}
						</div>

						<div class="preset-section">
							<select bind:value={selectedPresetIndex} class="role-preset-select">
								<option value={-1}>Select a Role...</option>
								{#each groupedRoles as group}
									{#if group.roles.length > 0}
										<optgroup
											label={group.group}
											class="group-{group.group.toLowerCase().replace(/\s+/g, '-')}"
										>
											{#each group.roles as { role, index }}
												<option value={index}>{role.label}</option>
											{/each}
										</optgroup>
									{/if}
								{/each}
							</select>
							<button
								type="button"
								class="preset-add-btn"
								on:click={handleAddPreset}
								disabled={selectedPresetIndex === -1}
							>
								Add Role
							</button>
						</div>

						<button type="button" class="add-btn" on:click={() => (showFilePicker = true)}>
							+ Add Custom Path
						</button>
					</section>
				</div>

				<footer>
					{#if showNoPermsWarning}
						<div class="no-perms-warning">
							<p>
								⚠️ <strong>No permissions assigned.</strong> Are you sure you wish to create a user
								with no permissions? Make sure to click <em>Add Role</em> if you wish to add permissions.
							</p>
							<div class="no-perms-actions">
								<button
									type="button"
									class="secondary"
									on:click={() => (showNoPermsWarning = false)}>No, Add Permissions</button
								>
								<button type="button" class="confirm-anyway-btn" on:click={confirmSaveWithNoPerms}
									>Yes, Save Anyway</button
								>
							</div>
						</div>
					{:else}
						{#if originalUsername}
							<button
								type="button"
								class="resend-invitation-btn"
								on:click={handleResendInvitation}
								disabled={isSaving || !isEmailValid}
								title={isEmailValid ? '' : 'Invalid email format'}
							>
								Resend Invitation
							</button>
							<span class="flex-spacer"></span>
						{/if}
						<button
							type="button"
							class="secondary"
							on:click={() => dispatch('close')}
							disabled={isSaving}
						>
							Cancel
						</button>
						<button type="submit" disabled={isSaving}>
							{#if isSaving}
								Saving...
							{:else}
								Save Changes
							{/if}
						</button>
					{/if}
				</footer>
			</form>
		</div>
	</div>
{/if}

{#if showFilePicker}
	<FilePicker {user} on:close={() => (showFilePicker = false)} on:select={handleFileSelect} />
{/if}

<style>
	.error-alert {
		grid-column: 1 / -1;
		background-color: #fff5f5;
		color: #c53030;
		padding: 1rem;
		border-radius: 6px;
		border-left: 5px solid #c53030;
		font-size: 0.95rem;
		margin-bottom: 0.5rem;
	}

	.modal-backdrop {
		position: fixed;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		background: rgba(0, 0, 0, 0.6);
		display: grid;
		place-items: center;
		z-index: 3000;
	}
	.modal-content {
		background: var(--sp-bg-modal);
		color: var(--sp-text-main);
		padding: 0;
		border-radius: 8px;
		width: min(95%, 800px);
		border: 1px solid var(--sp-border-main);
		display: flex;
		flex-direction: column;
		max-height: 90vh;
		box-shadow: 0 0.5rem 1rem rgba(0, 0, 0, 0.4);
	}

	/* --- DEFINITIVE INTERNAL SCROLL FIX (Part 1) --- */
	/* Make the form a flex container that fills the modal content */
	.modal-content > form {
		display: flex;
		flex-direction: column;
		height: 100%;
		min-height: 0; /* Prevents flexbox overflow issues */
	}

	header,
	footer {
		padding: 1rem 1.5rem;
		flex-shrink: 0;
	}
	header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		border-bottom: 1px solid var(--sp-border-main);
		background-color: var(--sp-bg-header);
		border-top-left-radius: 8px;
		border-top-right-radius: 8px;
	}
	h2 {
		margin: 0;
		color: var(--sp-text-main);
	}
	.close-btn {
		background: none;
		border: none;
		color: #6c757d;
		font-size: 1.5rem;
		cursor: pointer;
	}
	.form-body {
		padding: 1.5rem;
		overflow-y: auto;
		display: grid;
		grid-template-columns: 1fr;
		gap: 2rem;
	}
	@media (min-width: 768px) {
		.form-body {
			grid-template-columns: 1fr 1fr;
		}
	}
	h3 {
		margin-top: 0;
		border-bottom: 1px solid var(--sp-border-main);
		padding-bottom: 0.5rem;
		color: var(--sp-text-accent);
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		margin-bottom: 1rem;
	}
	input,
	select {
		background-color: var(--sp-bg-input);
		color: var(--sp-text-main);
		border: 1px solid var(--sp-border-main);
		padding: 10px;
		border-radius: 4px;
	}
	input:disabled,
	select:disabled {
		opacity: 0.6;
		cursor: not-allowed;
	}
	input:focus,
	select:focus {
		border-color: #80bdff;
		outline: 0;
		box-shadow: 0 0 0 0.2rem rgba(0, 123, 255, 0.25);
	}
	.acl-list {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		margin-bottom: 1rem;
	}
	.acl-entry {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
	.acl-path {
		flex-grow: 1;
		background: var(--sp-bg-active);
		padding: 8px;
		border-radius: 3px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		font-family: monospace;
		border: 1px solid var(--sp-border-main);
	}
	.acl-perms select {
		padding: 8px;
	}
	.remove-btn,
	.add-btn {
		border: none;
		border-radius: 4px;
		cursor: pointer;
		font-weight: bold;
		padding: 8px 12px;
		color: white;
	}
	.remove-btn {
		background-color: #dc3545;
	}
	.add-btn {
		background-color: #28a745;
	}
	.add-btn:disabled,
	.remove-btn:disabled {
		opacity: 0.5;
		cursor: not-allowed;
	}
	.preset-section {
		display: flex;
		gap: 0.5rem;
		margin-bottom: 1rem;
		padding-top: 1rem;
		border-top: 1px solid var(--sp-border-main);
	}
	.preset-section select {
		flex-grow: 1;
	}
	.preset-add-btn {
		background-color: #007bff;
		color: white;
		border: none;
		border-radius: 4px;
		padding: 8px 16px;
		cursor: pointer;
		font-weight: bold;
		white-space: nowrap;
	}

	@media (max-width: 600px) {
		.acl-entry {
			flex-direction: column;
			align-items: stretch;
			gap: 0.25rem;
			padding: 0.5rem;
			background: var(--sp-bg-header);
			border-radius: 8px;
		}
		.acl-path {
			font-size: 0.7rem;
			padding: 6px;
		}
		.acl-perms select {
			font-size: 0.8rem;
			padding: 6px;
			width: 100%;
		}
		.preset-section {
			flex-direction: column;
		}
		.preset-add-btn {
			width: 100%;
		}
	}
	.preset-add-btn:disabled {
		background-color: #ccc;
		cursor: not-allowed;
	}

	/* Group Color Coding */
	.role-preset-select optgroup {
		font-weight: bold;
		font-style: italic;
	}

	.role-preset-select .group-administrative {
		background-color: #f8d7da; /* Light Red */
		color: #721c24;
	}
	.role-preset-select .group-editors {
		background-color: #fff3cd; /* Light Yellow */
		color: #856404;
	}
	.role-preset-select .group-asset-management {
		background-color: #d1ecf1; /* Light Blue */
		color: #0c5460;
	}
	.role-preset-select .group-portal {
		background-color: #d4edda; /* Light Green */
		color: #155724;
	}
	.role-preset-select .group-portal-add-ons {
		background-color: #e2e3e5; /* Light Grey/Lavender */
		color: #383d41;
	}

	/* Reset option colors within groups for readability if needed */
	.role-preset-select option {
		background-color: var(--sp-bg-input);
		color: var(--sp-text-main);
	}
	footer {
		border-top: 1px solid var(--sp-border-main);
		display: flex;
		justify-content: flex-end;
		gap: 1rem;
		background-color: var(--sp-bg-header);
		border-bottom-left-radius: 8px;
		border-bottom-right-radius: 8px;
	}
	footer button {
		border: none;
		border-radius: 4px;
		cursor: pointer;
		font-weight: bold;
		padding: 10px 20px;
	}
	footer .secondary {
		background-color: var(--sp-color-secondary);
		color: white;
	}
	footer button[type='submit'] {
		background-color: var(--sp-color-accent);
		color: white;
	}
	footer button[type='submit']:disabled {
		background-color: #6b7280;
		opacity: 0.6;
		cursor: not-allowed;
	}
	.encryption-notice {
		background-color: #e7f5ff;
		border: 1px solid #b3d7ff;
		color: #004085;
		padding: 1rem;
		border-radius: 4px;
		margin-bottom: 1.5rem;
		display: flex;
		gap: 1rem;
		align-items: flex-start;
	}
	.shield-icon {
		font-size: 1.5rem;
	}
	.notice-content strong {
		display: block;
		margin-bottom: 0.5rem;
	}
	.notice-content p {
		margin: 0;
		font-size: 0.9rem;
		line-height: 1.4;
	}
	.resend-invitation-btn {
		background-color: #ffc107;
		color: #212529;
		border: 1px solid #ffbc00;
	}
	.resend-invitation-btn:hover {
		background-color: #e0a800;
		border-color: #d39e00;
	}
	.flex-spacer {
		flex-grow: 1;
	}
	.no-perms-warning {
		width: 100%;
		background-color: #fff3cd;
		border: 1px solid #ffc107;
		color: #664d03;
		padding: 0.75rem 1rem;
		border-radius: 4px;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.no-perms-warning p {
		margin: 0;
		line-height: 1.4;
	}
	.no-perms-actions {
		display: flex;
		gap: 0.5rem;
		justify-content: flex-end;
	}
	.confirm-anyway-btn {
		background-color: #dc3545;
		color: white;
		border: none;
		border-radius: 4px;
		padding: 8px 16px;
		cursor: pointer;
		font-weight: bold;
	}
</style>

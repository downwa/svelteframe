<script lang="ts">
	import { enhance } from '$app/forms';
	import type { ActionData, PageData } from './$types';
	import HeroStatic from '../_pubcomponents/HeroStatic.svelte';
	import type { HeroSlide } from '../_pubcomponents/Hero.types';
	import headerImg from '../lib/assets/images/portal-header.webp';

	let { data, form } = $props<{ data: PageData; form: ActionData }>();

	const heroSlidesData: HeroSlide[] = [
		{
			bgImageSrc: headerImg,
			bgImageAlt: 'Email Communications',
			headingPhrase: 'Email Communications',
			subText: 'Monitor and manage automated system emails.',
			theme: 'dark'
		}
	];

	const heroTitlePrefix = 'Communications Center';

	function formatDate(iso: string) {
		return new Date(iso).toLocaleString();
	}

	function getStatusClass(status: string) {
		switch (status.toLowerCase()) {
			case 'sent':
				return 'status-sent';
			case 'redirected':
				return 'status-redirected';
			case 'skipped':
				return 'status-skipped';
			case 'failed':
				return 'status-failed';
			default:
				return '';
		}
	}
</script>

<div class="hero-wrapper thin-hero">
	<HeroStatic slides={heroSlidesData} staticHeadingText={heroTitlePrefix} />
	<a href="/svelteframe/portal" class="portal-home-btn">← Back to Portal</a>
</div>

<div class="email-logs-container">
	<div class="header">
		<h2>System Email Logs</h2>
		<form method="POST" action="?/clearLogs" use:enhance>
			<button class="clear-btn" type="submit">Clear All Logs</button>
		</form>
	</div>

	{#if form?.error}
		<p class="error">{form.error}</p>
	{/if}

	{#if data.logs.length === 0}
		<div class="empty-state">
			<p>No email logs found. Automated emails have not been triggered yet.</p>
		</div>
	{:else}
		<div class="table-wrapper">
			<table>
				<thead>
					<tr>
						<th>Timestamp</th>
						<th>Recipient</th>
						<th>Subject</th>
						<th>Status</th>
						<th>Environment</th>
					</tr>
				</thead>
				<tbody>
					{#each data.logs as log}
						<tr>
							<td class="timestamp">{formatDate(log.timestamp)}</td>
							<td class="recipient">{log.recipient}</td>
							<td class="subject">{log.subject}</td>
							<td>
								<span class="status-badge {getStatusClass(log.status)}">
									{log.status.toUpperCase()}
								</span>
							</td>
							<td class="env">{log.environment}</td>
						</tr>
						{#if log.error}
							<tr class="error-row">
								<td colspan="5">
									<div class="error-detail">
										<strong>Error:</strong>
										{log.error}
									</div>
								</td>
							</tr>
						{/if}
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</div>

<style>
	.hero-wrapper.thin-hero {
		position: relative;
		height: 200px;
		overflow: hidden;
		z-index: 1001;
	}
	.hero-wrapper :global(.hero-static-container) {
		min-height: 200px !important;
		height: 200px !important;
		padding-top: 0 !important;
		display: flex;
		align-items: center;
	}
	.hero-wrapper :global(.hero-heading) {
		font-size: 1.5rem !important;
		margin: 0 !important;
		text-shadow: 2px 2px 4px rgba(0, 0, 0, 0.7);
	}
	.portal-home-btn {
		position: absolute;
		bottom: 10px;
		right: 2rem;
		padding: 0.6rem 1.5rem;
		background: rgba(0, 0, 0, 0.45);
		backdrop-filter: blur(16px);
		border: 1px solid rgba(255, 255, 255, 0.2);
		border-radius: 99px;
		color: white;
		font-size: 0.8rem;
		font-weight: 900;
		box-shadow: 0 10px 30px rgba(0, 0, 0, 0.2);
		transition: all 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275);
		z-index: 100;
		text-decoration: none;
	}
	.portal-home-btn:hover {
		background: rgba(0, 0, 0, 0.7);
		transform: scale(1.05); /* Standard expand animation */
		box-shadow: 0 15px 40px rgba(0, 0, 0, 0.3);
	}

	.email-logs-container {
		max-width: 1200px;
		margin: 40px auto;
		padding: 0 20px;
	}

	.header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 30px;
		padding-bottom: 15px;
		border-bottom: 2px solid #f0f0f0;
	}

	h2 {
		margin: 0;
		font-size: 1.8rem;
		color: #1f2937;
	}

	.clear-btn {
		background-color: #ef4444;
		color: white;
		border: none;
		padding: 8px 16px;
		border-radius: 6px;
		cursor: pointer;
		font-weight: 600;
		transition: background-color 0.2s;
	}

	.clear-btn:hover {
		background-color: #dc2626;
	}

	.table-wrapper {
		background: white;
		border-radius: 12px;
		box-shadow:
			0 4px 6px -1px rgba(0, 0, 0, 0.1),
			0 2px 4px -1px rgba(0, 0, 0, 0.06);
		overflow: hidden;
	}

	table {
		width: 100%;
		border-collapse: collapse;
		text-align: left;
	}

	th {
		background-color: #f9fafb;
		padding: 16px;
		font-weight: 600;
		color: #4b5563;
		border-bottom: 1px solid #e5e7eb;
	}

	td {
		padding: 16px;
		border-bottom: 1px solid #f3f4f6;
		color: #374151;
		font-size: 0.95rem;
	}

	.timestamp {
		color: #6b7280;
		white-space: nowrap;
	}

	.recipient {
		font-weight: 500;
	}

	.status-badge {
		padding: 4px 10px;
		border-radius: 20px;
		font-size: 0.75rem;
		font-weight: 700;
		letter-spacing: 0.05em;
	}

	.status-sent {
		background-color: #dcfce7;
		color: #166534;
	}

	.status-redirected {
		background-color: #e0f2fe;
		color: #0369a1;
	}

	.status-skipped {
		background-color: #fef3c7;
		color: #92400e;
	}

	.status-failed {
		background-color: #fee2e2;
		color: #991b1b;
	}

	.error-row td {
		padding-top: 0;
		background-color: #fffafb;
	}

	.error-detail {
		font-size: 0.85rem;
		color: #b91c1c;
		padding: 8px 12px;
		border-radius: 4px;
		background-color: #fef2f2;
	}

	.empty-state {
		text-align: center;
		padding: 100px 20px;
		background: #f9fafb;
		border-radius: 12px;
		border: 2px dashed #e5e7eb;
	}

	.error {
		color: #ef4444;
		margin-bottom: 20px;
		padding: 10px;
		background: #fee2e2;
		border-radius: 6px;
	}

	.hero-container {
		margin-bottom: 2rem;
	}
</style>

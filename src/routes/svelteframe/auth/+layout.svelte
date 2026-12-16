<!-- FILE: src/routes/svelteframe/auth/+layout.svelte -->
<!-- Shared auth layout: loads Turnstile once for all auth pages -->
<script lang="ts">
	import { browser } from '$app/environment';
	import { onMount } from 'svelte';
	import { env } from '$env/dynamic/public';

	/**
	 * Attempts to load the Cloudflare Turnstile script if it hasn't been loaded yet.
	 * Retries up to `maxWait` ms if the script tag is already in the DOM but hasn't
	 * initialized yet (e.g. slow network). Safe to call multiple times — idempotent.
	 */
	function ensureTurnstileLoaded(maxWait = 6000) {
		if (typeof window === 'undefined') return;

		// Bot protection is optional until configured: with no site key,
		// pages proceed without the widget (server skips verification too).
		if (!env?.PUBLIC_TURNSTILE_SITE_KEY) {
			window.dispatchEvent(new CustomEvent('turnstile:ready'));
			return;
		}

		// If already initialized, do nothing
		if ((window as any).turnstile) return;

		// Check if script tag is already present (avoid injecting twice)
		const existing = document.querySelector('script[src*="challenges.cloudflare.com/turnstile"]');
		if (!existing) {
			const script = document.createElement('script');
			script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
			script.async = true;
			script.defer = true;
			document.head.appendChild(script);
		}

		// Poll until loaded, then dispatch custom event so pages can react
		const pollInterval = 100;
		let elapsed = 0;
		const poll = setInterval(() => {
			elapsed += pollInterval;
			if ((window as any).turnstile) {
				clearInterval(poll);
				window.dispatchEvent(new CustomEvent('turnstile:ready'));
				return;
			}
			if (elapsed >= maxWait) {
				clearInterval(poll);
				console.error('[Auth Layout] Turnstile failed to initialize after', maxWait, 'ms');
				window.dispatchEvent(new CustomEvent('turnstile:failed'));
			}
		}, pollInterval);
	}

	onMount(() => {
		ensureTurnstileLoaded();
	});
</script>

<svelte:head>
	<title>Auth | {env?.PUBLIC_APP_NAME || 'SvelteFrame'}</title>
</svelte:head>

<slot />

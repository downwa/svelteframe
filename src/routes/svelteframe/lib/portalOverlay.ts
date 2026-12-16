import { writable } from 'svelte/store';

/**
 * Store to manage the Portal Overlay.
 * If null, the overlay is hidden.
 * If a string (URL), the overlay is shown with an iframe pointing to that URL.
 */
export const portalOverlayUrl = writable<string | null>(null);

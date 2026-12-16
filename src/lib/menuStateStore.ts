import { writable } from 'svelte/store';

/**
 * A global store to track and control the navigation menu state across components.
 * This allows external components like AdminBar to signal the menu to close.
 */
export const isMenuOpen = writable(false);

export function toggleMenu() {
	isMenuOpen.update((n) => !n);
}

export function closeMenu() {
	isMenuOpen.set(false);
}

export function openMenu() {
	isMenuOpen.set(true);
}

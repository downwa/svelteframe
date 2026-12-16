import { writable } from 'svelte/store';

export type HeaderTheme = 'light' | 'dark' | 'default';

/**
 * Store to manage the header's contrast theme.
 * 'light' -> Use dark icons/text (on light background)
 * 'dark'  -> Use light icons/text (on dark background)
 * 'default' -> Standard behavior (same as light)
 */
export const headerTheme = writable<HeaderTheme>('light');

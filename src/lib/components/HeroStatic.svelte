<script lang="ts">
	// Host sites replace this with their own hero; the stock version
	// delegates to SvelteFrame's generic public hero component.
	import HeroStatic from '$routes/svelteframe/_pubcomponents/HeroStatic.svelte';
	import type { HeroSlide } from '$routes/svelteframe/_pubcomponents/Hero.types';

	export let slides: HeroSlide[] = [];
	export let staticHeadingText: string = '';
	export let height: string = '20vh';
	export let imageVerticalPosition: string = 'center';
</script>

<HeroStatic {slides} {staticHeadingText} {height} {imageVerticalPosition} />

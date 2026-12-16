<!-- FILE: src/routes/svelteframe/portal/sharedfiles/+page.svelte -->
<script lang="ts">
	import type { PageData } from './$types';
	import SharedFiles from '../../_components/SharedFiles.svelte';
	import HeroStatic from '../../_pubcomponents/HeroStatic.svelte';
	import type { HeroSlide } from '../../_pubcomponents/Hero.types';

	import headerImg1 from '../../lib/assets/images/portal-header.webp';
	import headerImg2 from '../../lib/assets/images/portal-header-p-2000.webp';
	import headerImg3 from '../../lib/assets/images/portal-header-p-1600.webp';
	import headerImg4 from '../../lib/assets/images/portal-header-p-1080.webp';
	import headerImg5 from '../../lib/assets/images/portal-header-p-800.webp';
	import headerImg6 from '../../lib/assets/images/portal-header-p-500.webp';

	export let data: PageData;

	const heroSlidesData: HeroSlide[] = [
		{
			bgImageSrc: headerImg1,
			bgImageSet: [
				{ src: headerImg1, minWidth: 2001 },
				{ src: headerImg2, minWidth: 1601 },
				{ src: headerImg3, minWidth: 1081 },
				{ src: headerImg4, minWidth: 801 },
				{ src: headerImg5, minWidth: 501 },
				{ src: headerImg6, minWidth: 0 }
			],
			bgImageAlt: 'An overview of Lake Nunavaugaluk, with mountains in the background',
			headingPhrase: 'Shared Files',
			subText: 'Access company resources, documents, and shared public archives.',
			buttonText: '',
			buttonLink: '',
			progressText: ''
		}
	];
</script>

<svelte:head>
	<title>Shared Files | User Portal</title>
</svelte:head>

<div class="hero-wrapper">
	<HeroStatic slides={heroSlidesData} />
	<a href="/svelteframe/portal" class="portal-home-btn">
		<span class="arrow">←</span>
		<span class="text">Back to Portal</span>
	</a>
</div>

<div class="page-container">
	<SharedFiles
		canUploadFiles={data.canUploadFiles}
		effectivePermission={data.effectivePermission as 'R' | 'W' | 'A' | 'D'}
		currentACL={data.currentACL}
		availableUsers={data.availableUsers || []}
		initialPath={data.currentPath || ''}
	/>
</div>

<style>
	.hero-wrapper {
		position: absolute;
		top: 0;
		left: 0;
		right: 0;
		z-index: 10;
	}

	.portal-home-btn {
		position: fixed;
		bottom: 2rem;
		right: 2rem;
		z-index: 1000;
		display: flex;
		align-items: center;
		gap: 0.5rem;
		background: rgba(0, 0, 0, 0.4);
		backdrop-filter: blur(12px);
		-webkit-backdrop-filter: blur(12px);
		border: 1px solid rgba(255, 255, 255, 0.2);
		padding: 0.6rem 1rem;
		border-radius: 9999px;
		color: white;
		text-decoration: none;
		font-size: 0.85rem;
		font-weight: 500;
		transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
		box-shadow: 0 4px 12px rgba(0, 0, 0, 0.2);
	}

	.portal-home-btn:hover {
		background: rgba(0, 0, 0, 0.6);
		transform: scale(1.05);
		border-color: rgba(255, 255, 255, 0.4);
		box-shadow: 0 6px 16px rgba(0, 0, 0, 0.3);
	}

	.portal-home-btn .arrow {
		font-size: 1.1rem;
		transition: transform 0.3s ease;
	}

	.portal-home-btn:hover .arrow {
		transform: translateX(-3px);
	}

	.page-container {
		max-width: 1400px;
		margin: 0 auto;
		padding: 3.5rem 2rem 2rem 2rem;
		margin-top: 55px; /* Hero height offset */
	}

	.page-container {
		max-width: 1400px;
		margin: 0 auto;
		padding: 2rem;
	}

	/* Hero responsiveness overrides to match board portal */
	.hero-wrapper :global(.hero-heading) {
		font-size: 1.25rem !important;
		margin-bottom: 0.1rem !important;
	}

	.hero-wrapper :global(.hero-subtext) {
		font-size: 0.8rem !important;
		line-height: 1.2 !important;
		margin-top: 0 !important;
	}

	.hero-wrapper :global(.hero-content-positioner) {
		padding: 1rem 2rem !important;
	}
</style>

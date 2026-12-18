<script lang="ts">
	import { env } from '$env/dynamic/public';
	// Import through the host-editable wrappers in $lib/components
	// (which delegate to SvelteFrame's generic _pubcomponents), the
	// same pattern host sites use, so the editor edits the host copy.
	import HeroStatic from '$lib/components/HeroStatic.svelte';
	import Footer from '$lib/components/Footer.svelte';
	import heroImg from '$routes/svelteframe/lib/assets/images/portal-header.webp';
	import heroImg2000 from '$routes/svelteframe/lib/assets/images/portal-header-p-2000.webp';
	import heroImg1600 from '$routes/svelteframe/lib/assets/images/portal-header-p-1600.webp';
	import heroImg1080 from '$routes/svelteframe/lib/assets/images/portal-header-p-1080.webp';
	import heroImg800 from '$routes/svelteframe/lib/assets/images/portal-header-p-800.webp';
	import heroImg500 from '$routes/svelteframe/lib/assets/images/portal-header-p-500.webp';

	const appName = env?.PUBLIC_APP_NAME || 'SvelteFrame';

	const heroSlides = [
		{
			bgImageSrc: heroImg,
			bgImageSet: [
				{ src: heroImg2000, minWidth: 1600 },
				{ src: heroImg1600, minWidth: 1200 },
				{ src: heroImg1080, minWidth: 900 },
				{ src: heroImg800, minWidth: 600 },
				{ src: heroImg500, minWidth: 0 }
			],
			bgImageAlt: 'Mountain lake at dawn with pine forest',
			headingPhrase: appName,
			subText: 'A SvelteKit site framework with a built-in visual editor, user portal, and ACL-based access control.'
		}
	];
</script>

<svelte:head>
	<title>{appName}</title>
</svelte:head>

<HeroStatic slides={heroSlides} height="42vh" />

<main class="home">
	<section class="cards">
		<a class="card" href="/svelteframe/setup" data-sveltekit-preload-data="off">
			<h2>Setup</h2>
			<p>First-run configuration: admin account, email delivery, and security settings.</p>
		</a>
		<a class="card" href="/svelteframe/portal" data-sveltekit-preload-data="off">
			<h2>User Portal</h2>
			<p>Sign in to manage your profile, keys, and the actions your account can access.</p>
		</a>
		<a class="card" href="/svelteframe" rel="external" data-sveltekit-reload>
			<h2>Content Editor</h2>
			<p>Edit pages and components in the browser (available in development builds).</p>
		</a>
		<a class="card" href="/svelteframe/portal/api-explorer" data-sveltekit-preload-data="off">
			<h2>API Explorer WXYZ</h2>
			<p>Browse and test the SvelteFrame HTTP APIs your account can reach.</p>
		</a>
	</section>

	<section class="about">
		<h2>About this site</h2>
		<p>This home page is the stock SvelteFrame landing page. Replace it with your own content, or edit it in place with the Content Editor while running <code>bun run dev</code>. Editor-only markup (the <code>data-sp-id</code> / <code>data-sp-file</code> attributes the editor uses to map clicks back to source files) is compiled in only for editing builds; production builds ship clean HTML source.</p>
	</section>
</main>

<Footer />

<style>
	.home {
		max-width: 1100px;
		margin: 0 auto;
		padding: 2.5rem 1.5rem 4rem;
		font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
	}
	.cards {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
		gap: 1rem;
	}
	.card {
		display: block;
		padding: 1.25rem;
		border: 1px solid #e2e8f0;
		border-radius: 0.75rem;
		text-decoration: none;
		color: #0f172a;
		background: #f8fafc;
	}
	.card:hover {
		border-color: #2563eb;
	}
	.card h2 {
		margin: 0 0 0.5rem;
		font-size: 1.15rem;
	}
	.card p {
		margin: 0;
		line-height: 1.5;
		color: #475569;
	}
	.about {
		margin-top: 2.5rem;
		line-height: 1.6;
		color: #334155;
	}
</style>

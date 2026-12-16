<script lang="ts">
	import { env } from '$env/dynamic/public';
	const appName = env?.PUBLIC_APP_NAME || 'SvelteFrame';
	// Basic About Page Template
</script>

<main class="about-page">
	<h1>About Us</h1>
	<p class="intro">Learn more about our mission and the team behind {appName}.</p>

	<section class="mission">
		<h2>Our Mission</h2>
		<p>We aim to provide the best visual editing experience for Svelte developers.</p>
	</section>

	<section class="team">
		<h2>Our Team</h2>
		<p>A group of passionate developers dedicated to innovation.</p>
	</section>
</main>

<style>
	.about-page {
		padding: 2rem;
		max-width: 800px;
		margin: 0 auto;
	}
	h1 {
		font-size: 2.5rem;
		margin-bottom: 1.5rem;
	}
	h2 {
		font-size: 1.8rem;
		margin-top: 2rem;
		margin-bottom: 1rem;
	}
	.intro {
		font-size: 1.2rem;
		color: #64748b;
		margin-bottom: 2rem;
	}
</style>

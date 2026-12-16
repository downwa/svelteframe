<script lang="ts">
	import { env } from '$env/dynamic/public';
	const appName = env?.PUBLIC_APP_NAME || 'SvelteFrame';
	// Basic Home Page Template
</script>

<main class="home-page">
	<section class="hero">
		<h1>Welcome to Our Site</h1>
		<p>Discover our amazing features and services.</p>
	</section>

	<section class="content">
		<h2>Main Content Area</h2>
		<p>Start editing this page using the {appName} editor!</p>
	</section>
</main>

<style>
	.home-page {
		padding: 2rem;
		max-width: 1200px;
		margin: 0 auto;
	}
	.hero {
		text-align: center;
		padding: 4rem 1rem;
		background: #f8fafc;
		border-radius: 1rem;
		margin-bottom: 2rem;
	}
	h1 {
		font-size: 3rem;
		margin-bottom: 1rem;
	}
	h2 {
		font-size: 2rem;
		margin-bottom: 1rem;
	}
</style>

<script lang="ts">
	// Basic Contact Page Template
</script>

<main class="contact-page">
	<h1>Contact Us</h1>
	<p>Have questions? We'd love to hear from you.</p>

	<form class="contact-form">
		<label>
			Name
			<input type="text" placeholder="Your Name" />
		</label>
		<label>
			Email
			<input type="email" placeholder="your@email.com" />
		</label>
		<label>
			Message
			<textarea placeholder="How can we help?"></textarea>
		</label>
		<button type="submit">Send Message</button>
	</form>
</main>

<style>
	.contact-page {
		padding: 2rem;
		max-width: 600px;
		margin: 0 auto;
	}
	h1 {
		font-size: 2.5rem;
		margin-bottom: 1.5rem;
	}
	.contact-form {
		display: flex;
		flex-direction: column;
		gap: 1rem;
		background: #fff;
		padding: 2rem;
		border: 1px solid #e2e8f0;
		border-radius: 0.5rem;
	}
	label {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	input,
	textarea {
		padding: 0.75rem;
		border: 1px solid #cbd5e1;
		border-radius: 0.25rem;
	}
	textarea {
		height: 150px;
	}
	button {
		padding: 0.75rem;
		background: var(--sp-color-accent, #7c3aed);
		color: white;
		border: none;
		border-radius: 0.25rem;
		cursor: pointer;
	}
</style>

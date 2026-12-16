<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { browser } from '$app/environment';

	export let url: string;
	export const title: string = 'PDF Document';
	export let page: number = 1;
	export let fallbackUrl: string = '/svelteframe/pdfjs/web/viewer.html';
	export let width: string = '100%';
	export let height: string = '100%';

	let container: HTMLElement;
	let PDFObject: any;

	async function embedPDF() {
		if (!browser || !container || !PDFObject) return;

		// Clear previous content
		container.innerHTML = '';

		// PDFObject automatically appends ?file=encodeURIComponent(url) if forcePDFJS is used
		// or if the browser doesn't support inline PDFs.
		// We ensure the URL is absolute if it's a relative path so the iframe doesn't break resolving.
		const absoluteUrl = url.startsWith('/') ? new URL(url, window.location.origin).href : url;

		const isMobile = window.innerWidth < 600;
		const options = {
			page: page,
			pdfOpenParams: {
				view: 'FitH',
				pagemode: isMobile ? 'none' : 'thumbs',
				zoom: isMobile ? 'page-width' : '90',
				toolbar: 0,
				statusbar: 0,
				messages: 0,
				navpanes: 0
			},
			fallbackLink: `<p>Your browser does not support inline PDFs. <a href='${absoluteUrl}'>Click here to download the PDF</a></p>`,
			PDFJS_URL: fallbackUrl
		};

		// PDFObject.embed returns the element on success, or null on failure (forced fallback)
		PDFObject.embed(absoluteUrl, container, options);
	}

	onMount(async () => {
		if (browser) {
			// Dynamic import to avoid SSR issues and only load when needed
			const mod = await import('pdfobject');
			PDFObject = mod.default || mod;
			await tick();
			embedPDF();
		}
	});

	// Re-embed if URL or Page changes
	$: if (browser && (url || page)) {
		embedPDF();
	}
</script>

<div class="pdf-viewer-container" style="width: {width}; height: {height};">
	<div bind:this={container} class="pdf-embed-target">
		<div class="loading-placeholder">
			<div class="spinner"></div>
			<p>Loading document...</p>
		</div>
	</div>
</div>

<style>
	.pdf-viewer-container {
		display: flex;
		flex-direction: column;
		background: #525659;
		position: relative;
	}

	.pdf-embed-target {
		flex: 1;
		width: 100%;
		height: 100%;
	}

	/* Styling for the PDFJS fallback iframe if injected by PDFObject */
	:global(.pdfobject-container) {
		height: 100%;
		width: 100%;
	}

	:global(.pdfobject) {
		border: none;
	}

	.loading-placeholder {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		height: 100%;
		color: rgba(255, 255, 255, 0.7);
		gap: 1rem;
	}

	.spinner {
		width: 40px;
		height: 40px;
		border: 4px solid rgba(255, 255, 255, 0.1);
		border-left-color: #fff;
		border-radius: 50%;
		animation: spin 1s linear infinite;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
</style>

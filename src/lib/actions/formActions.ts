// src/lib/actions/formActions.ts
import { formatPhoneNumber as formatPhoneNumberUtil } from '$lib/utils/formatting';

/**
 * A Svelte action that auto-formats an input field to a US phone number (XXX-XXX-XXXX) as the user types.
 */
export function formatPhoneNumber(node: HTMLInputElement) {
	const handleInput = () => {
		const value = node.value;
		const cleaned = ('' + value).replace(/\D/g, ''); // Strip non-digits

		if (cleaned.length <= 10) {
			node.value = formatPhoneNumberUtil(cleaned);
		} else {
			// Prevent more than 10 digits
			node.value = formatPhoneNumberUtil(cleaned.substring(0, 10));
		}
	};

	node.addEventListener('input', handleInput);

	return {
		destroy() {
			node.removeEventListener('input', handleInput);
		}
	};
}

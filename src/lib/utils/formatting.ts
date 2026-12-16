// src/lib/utils/formatting.ts

/**
 * Formats a string of numbers into a US phone number format (XXX-XXX-XXXX).
 * @param value The string to format.
 * @returns The formatted phone number string.
 */
export function formatPhoneNumber(value: string | null | undefined): string {
	if (!value) return '';

	// 1. Strip all non-digit characters
	const cleaned = ('' + value).replace(/\D/g, '');

	// 2. Slice and add dashes
	const match = cleaned.match(/^(\d{3})(\d{3})?(\d{4})?$/);

	if (match) {
		let formatted = match[1];
		if (match[2]) {
			formatted += '-' + match[2];
		}
		if (match[3]) {
			formatted += '-' + match[3];
		}
		return formatted;
	}

	return value; // Return original value if it doesn't match
}

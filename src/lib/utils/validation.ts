// src/lib/utils/validation.ts
import { stateMap } from '$lib/stateData';

// ZIP codes considered inside the host site's service area.
// Host sites define their own set here; empty means no ZIP is flagged.
const serviceAreaZipCodes = new Set<string>([]);

/**
 * Checks if a given zip code is within the defined service area.
 * @param zipCode The 5-digit zip code string.
 * @returns `true` if the zip code is a service-area resident, `false` otherwise.
 */
export function isServiceAreaResident(zipCode: string | undefined | null): boolean {
	if (!zipCode) return false;
	return serviceAreaZipCodes.has(zipCode.slice(0, 5));
}

/**
 * Checks if a given state code is valid.
 * @param code The 2-letter state code string.
 * @returns `true` if the code is a valid state code, `false` otherwise.
 */
export function isValidStateCode(code: string | undefined | null): boolean {
	if (!code) return false;
	return stateMap.has(code.toUpperCase());
}

export function validateField(value: any, rules: any): boolean {
	if (!rules) return true; // No rules means it's valid

	if (rules.required) {
		// We want to check for undefined or null, but allow `false` and `0`.
		if (value === '' || value === undefined || value === null) return false;

		// Special case for arrays: must have at least one item
		if (Array.isArray(value) && value.length === 0) return false;

		// The `!value` check was too broad, now we are more specific.
		if (typeof value === 'string' && value.trim() === '') return false;
	}

	// This specifically handles "Terms and Conditions" checkboxes.
	if (rules.mustBeTrue) {
		if (value !== true) {
			return false;
		}
	}

	if (rules.minLength && typeof value === 'string' && value.length < rules.minLength) {
		return false;
	}

	if (rules.maxLength && typeof value === 'string' && value.length > rules.maxLength) {
		return false;
	}

	if (rules.pattern && typeof value === 'string' && !rules.pattern.test(value)) {
		return false;
	}

	// Validate state code if the rule is present
	if (rules.validStateCode && !isValidStateCode(value)) {
		return false;
	}

	return true;
}

/**
 * UPDATED FUNCTION: Gets a detailed report of the validation status for a stage.
 * @returns An object with `isValid` (boolean) and an `errorFields` array containing the labels of invalid fields.
 */
export function getStageValidationState(
	stage: any,
	formData: { [key: string]: any }
): { isValid: boolean; errorFields: string[] } {
	const errorFields: string[] = [];
	if (!stage || !stage.fields) return { isValid: true, errorFields: [] };

	for (const field of stage.fields) {
		const isVisible = !field.condition || field.condition(formData);

		// We only care about visible fields that have validation rules.
		if (isVisible && field.validation) {
			if (!validateField(formData[field.id], field.validation)) {
				// Push the human-readable label, stripping the '*' if it exists.
				errorFields.push(field.label.replace('*', ''));
			}
		}
	}

	return {
		isValid: errorFields.length === 0,
		errorFields: errorFields
	};
}

// UPDATE isStageValid to use the new detailed function
export function isStageValid(stage: any, formData: { [key: string]: any }): boolean {
	return getStageValidationState(stage, formData).isValid;
}

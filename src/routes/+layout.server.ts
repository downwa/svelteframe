import type { LayoutServerLoad } from './$types';

// Expose the authenticated user (attached by SvelteFrame's AuthHelper) to
// public pages so components such as the AdminBar can react to it.
export const load: LayoutServerLoad = async ({ locals }) => {
	return { user: locals.user ?? null };
};

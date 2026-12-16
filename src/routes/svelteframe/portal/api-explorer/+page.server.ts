import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { hasPermission } from '$routes/svelteframe/lib/client/access';

export const load: PageServerLoad = async ({ locals }) => {
    const user = locals.user;

    // Strict SuperAdmin check: User must have 'W' (Write) permission at the SvelteFrame root.
    // This ensures only the highest level administrators can access the API explorer.
    if (!user || !hasPermission(user, 'src/routes/svelteframe/', 'W')) {
        throw error(403, 'Access denied. SuperAdmin privileges required.');
    }

    return {
        user
    };
};

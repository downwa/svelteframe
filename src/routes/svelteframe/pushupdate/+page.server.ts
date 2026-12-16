import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
    return {
        lastPushTarget: locals.user?.preferences?.lastPushTarget || ''
    };
};

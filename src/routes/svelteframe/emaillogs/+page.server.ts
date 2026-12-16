import { promises as fs } from 'fs';
import path from 'path';
import { error, fail } from '@sveltejs/kit';
import { hasPermission } from '../lib/server/auth';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
    if (!locals.user || !hasPermission(locals.user, 'src/routes/svelteframe/emaillogs/+page.svelte', 'R')) {
        throw error(403, 'Unauthorized');
    }

    const LOG_FILE = path.join(process.cwd(), 'data/logs/emails.json');
    let logs = [];
    try {
        const data = await fs.readFile(LOG_FILE, 'utf-8');
        logs = JSON.parse(data);
    } catch (e) {
        // No logs yet
    }

    return {
        logs
    };
};

export const actions: Actions = {
    clearLogs: async ({ locals }) => {
        if (!locals.user || !hasPermission(locals.user, 'src/routes/svelteframe/emaillogs/+page.svelte', 'A')) {
            return fail(403, { error: 'Unauthorized' });
        }

        const LOG_FILE = path.join(process.cwd(), 'data/logs/emails.json');
        try {
            await fs.writeFile(LOG_FILE, JSON.stringify([], null, 2));
            return { success: true };
        } catch (e: any) {
            return fail(500, { error: e.message });
        }
    }
};

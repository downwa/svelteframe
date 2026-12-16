// FILE: src/routes/svelteframe/auth/register/+page.server.ts
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies }) => {
    // Read the registration-ticket cookie to extract the email for display.
    // This avoids ever putting the email in the URL (browser history, logs, referrer headers).
    const ticketCookie = cookies.get('registration-ticket');
    let email: string | null = null;

    if (ticketCookie) {
        try {
            const ticket = JSON.parse(ticketCookie);
            email = ticket.email ?? null;
        } catch {
            // Malformed cookie; ignore
        }
    }

    return { email };
};

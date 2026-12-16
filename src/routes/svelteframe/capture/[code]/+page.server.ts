import { error } from '@sveltejs/kit';
import { getCaptureSession, updateCaptureStatus } from '$lib/server/mobileCaptureSessions';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params }) => {
    const { code } = params;
    const session = getCaptureSession(code);

    if (!session) {
        throw error(404, 'Session expired or not found. Please generate a new QR code.');
    }

    // Mark status as connected when mobile page is opened
    updateCaptureStatus(code, 'connected');

    return {
        code,
        sessionConfig: {
            type: session.type,
            props: session.props,
            html: session.html
        }
    };
};

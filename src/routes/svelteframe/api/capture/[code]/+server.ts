import { json, type RequestHandler } from '@sveltejs/kit';
import { createCaptureSession, getCaptureSession, submitCaptureResult, deleteCaptureSession, touchSession, updateCaptureStatus } from '$lib/server/mobileCaptureSessions';

// Create or Reset a session (called by Desktop)
export const POST: RequestHandler = async ({ params, request }) => {
    const { code } = params;
    if (!code) return json({ error: 'Missing code' }, { status: 400 });

    const body = await request.json().catch(() => ({}));
    const type = body.type || 'unknown';
    const props = body.props || {};
    const html = body.html || '';

    createCaptureSession(code, type, props, html);
    return json({ success: true });
};

// Poll/Retrieve capture status & result (called by Desktop)
export const GET: RequestHandler = async ({ params }) => {
    const { code } = params;
    if (!code) return json({ error: 'Missing code' }, { status: 400 });

    const session = getCaptureSession(code);
    if (!session) {
        console.warn(`[CaptureAPI:GET:${code}] Session not found (404)`);
        return json({ error: 'Session expired or not found' }, { status: 404 });
    }

    if (session.result !== undefined && session.result !== null) {
        console.log(`[CaptureAPI:GET:${code}] Returning completed result (size: ${typeof session.result === 'string' ? session.result.length : 'obj'})`);
        return json({ status: 'completed', result: session.result });
    }

    console.log(`[CaptureAPI:GET:${code}] Returning status: ${session.status} (bytesUploaded: ${session.bytesUploaded || 0})`);
    return json({
        status: session.status || 'waiting',
        waiting: true,
        bytesUploaded: session.bytesUploaded || 0
    });
};

// Submit capture result (called by Mobile)
export const PUT: RequestHandler = async ({ params, request }) => {
    const { code } = params;
    if (!code) return json({ error: 'Missing code' }, { status: 400 });

    const { result } = await request.json().catch(() => ({}));
    if (result === undefined || result === null) return json({ error: 'Missing result' }, { status: 400 });

    const success = submitCaptureResult(code, result);
    if (!success) {
        console.warn(`[CaptureAPI:PUT:${code}] Submit failed — session not found (404)`);
        return json({ error: 'Session expired or not found' }, { status: 404 });
    }

    return json({ success: true });
};

// Keepalive / Status update — called by Mobile device
export const PATCH: RequestHandler = async ({ params, request }) => {
    const { code } = params;
    if (!code) return json({ error: 'Missing code' }, { status: 400 });

    const body = await request.json().catch(() => ({}));

    if (body.status) {
        const updated = updateCaptureStatus(code, body.status);
        if (!updated) {
            console.warn(`[CaptureAPI:PATCH:${code}] Status update '${body.status}' failed — session not found (404)`);
            return json({ error: 'Session expired or not found' }, { status: 404 });
        }
        return json({ ok: true, status: body.status });
    }

    const touched = touchSession(code);
    if (!touched) {
        console.warn(`[CaptureAPI:PATCH:${code}] Keepalive failed — session not found (404)`);
        return json({ error: 'Session expired or not found' }, { status: 404 });
    }

    return json({ ok: true });
};

// Explicit cleanup after desktop retrieves result (called by Desktop)
export const DELETE: RequestHandler = async ({ params }) => {
    const { code } = params;
    if (!code) return json({ error: 'Missing code' }, { status: 400 });

    deleteCaptureSession(code);
    return json({ success: true });
};

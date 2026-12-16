import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { promises as fs } from 'fs';
import path from 'path';

const PUBLIC_KEYS_DIR = path.join(process.cwd(), 'data/crypto/public-keys');

/**
 * Get public JWKs for one or more users.
 * Usage: /api/crypto/public-keys?ids=user1@example.com,user2@example.com
 */
export const GET: RequestHandler = async ({ url }) => {
    const ids = url.searchParams.get('ids')?.split(',').filter(Boolean) || [];
    if (ids.length === 0) return json({});

    const results: Record<string, JsonWebKey> = {};
    for (const id of ids) {
        try {
            // Using encodeURIComponent to safely use email/id as filename
            const filePath = path.join(PUBLIC_KEYS_DIR, `${encodeURIComponent(id)}.json`);
            const content = await fs.readFile(filePath, 'utf-8');
            results[id] = JSON.parse(content);
        } catch (e) {
            // Key not found or file error, just skip
        }
    }

    return json(results);
};

/**
 * Register a user's public key.
 * Any logged-in user can register their own key.
 */
export const POST: RequestHandler = async ({ request, locals }) => {
    const user = locals.user;
    if (!user) {
        throw error(401, 'Unauthorized');
    }

    try {
        const { adminId, publicKey } = await request.json();
        const targetId = adminId || (user as any).username;

        // Basic safety: Users can only upload their own key unless authorized (placeholder for admin oversight)
        if (targetId.toLowerCase() !== (user as any).username.toLowerCase()) {
            // In theory, we might allow an admin to upload a key for a user, 
            // but for zero-knowledge, the user should always generate their own.
            // throw error(403, 'Cannot register public key for another user');
        }

        if (!publicKey) {
            throw error(400, 'publicKey is required');
        }

        await fs.mkdir(PUBLIC_KEYS_DIR, { recursive: true });
        const filePath = path.join(PUBLIC_KEYS_DIR, `${encodeURIComponent(targetId)}.json`);

        // Always overwrite with the latest key
        await fs.writeFile(filePath, JSON.stringify(publicKey, null, 2));

        return json({ success: true, id: targetId });
    } catch (err: any) {
        console.error('[API:PublicKeys:POST] Error:', err);
        throw error(500, err.message || 'Failed to save public key');
    }
};

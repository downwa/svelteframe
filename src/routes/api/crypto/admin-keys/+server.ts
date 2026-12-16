// FILE: src/routes/api/crypto/admin-keys/+server.ts

import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { promises as fs, existsSync } from 'fs';
import path from 'path';

import { getObfuscatedUsername } from '$routes/svelteframe/lib/server/auth';

const KEYS_FILE = path.join(process.cwd(), 'data/crypto/admin-keys.json');

/**
 * List all registered admin public keys.
 */
export const GET: RequestHandler = async () => {
    try {
        if (!existsSync(KEYS_FILE)) {
            console.log(`[API] Admin keys file NOT FOUND at: ${KEYS_FILE}`);
            return json([]);
        }
        console.log(`[API] Reading admin keys from: ${KEYS_FILE}`);
        const content = await fs.readFile(KEYS_FILE, 'utf-8');
        const keys = JSON.parse(content);
        return json(keys);
    } catch (e) {
        console.error(`[API] Error reading admin keys from ${KEYS_FILE}:`, e);
        return json([]);
    }
};

/**
 * Register a new admin public key.
 */
export const POST: RequestHandler = async ({ request }: { request: Request }) => {
    try {
        const { adminId: rawAdminId, publicKey } = await request.json();

        if (!rawAdminId || !publicKey) {
            throw error(400, 'Missing adminId or publicKey');
        }

        const adminId = rawAdminId.includes('@') ? getObfuscatedUsername(rawAdminId) : rawAdminId;

        await fs.mkdir(path.dirname(KEYS_FILE), { recursive: true });

        let keys = [];
        try {
            const content = await fs.readFile(KEYS_FILE, 'utf-8');
            keys = JSON.parse(content);
        } catch (e) {
            // New file
        }

        // Compute a fingerprint to deduplicate identical keys
        const crypto = await import('crypto');
        const keyHash = crypto.createHash('sha256').update(JSON.stringify(publicKey)).digest('hex').substring(0, 32);

        // Only add if this exact key doesn't already exist (allows multiple keys per admin)
        const isDuplicate = keys.some((k: any) => k.adminId === adminId && k.keyHash === keyHash);
        if (!isDuplicate) {
            keys.push({ adminId, publicKey, keyHash });
        }

        await fs.writeFile(KEYS_FILE, JSON.stringify(keys, null, 2));

        return json({ success: true });
    } catch (err: any) {
        throw error(500, err.message || 'Failed to save admin key');
    }
};

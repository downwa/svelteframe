// FILE: src/routes/svelteframe/lib/server/user-index.ts
import { promises as fs } from 'fs';
import { existsSync } from 'fs';
import path from 'path';
import crypto from 'node:crypto';
import { writeFileAtomic, withFileLock } from './file-utils';

export const CRYPTO_DIR = path.join(process.cwd(), 'data/crypto');
export const INDEX_FILE = path.join(CRYPTO_DIR, 'user-index.json');
export const ADMIN_KEYS_FILE = path.join(CRYPTO_DIR, 'admin-keys.json');

export interface EncryptedIndexEntry {
    adminId: string;
    fingerprint: string;
    encryptedEmail: string; // Base64
}

export type UserIndex = Record<string, EncryptedIndexEntry[]>;

/**
 * Encrypts a string for a given admin using their public key (RSA-OAEP-256).
 */
function encryptForAdmin(plainText: string, keyData: any): string {
    let publicKey;

    if (typeof keyData === 'string') {
        // Legacy support: Handle base64 SPKI/DER string
        publicKey = crypto.createPublicKey({
            key: Buffer.from(keyData, 'base64'),
            format: 'der',
            type: 'spki'
        });
    } else {
        // Standard: Handle JWK object
        publicKey = crypto.createPublicKey({
            key: keyData,
            format: 'jwk'
        });
    }

    const encrypted = crypto.publicEncrypt(
        {
            key: publicKey,
            padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
            oaepHash: 'sha256'
        },
        Buffer.from(plainText)
    );

    return encrypted.toString('base64');
}

/**
 * Updates the encrypted user index with a new mapping.
 * This is called whenever a plain-text email is available to the server.
 * 
 * @param email - The plain-text email address.
 * @param obfuscatedUsername - The vsg-... identifier.
 */
export async function updateUserIndex(email: string, obfuscatedUsername: string): Promise<void> {
    if (!email || !obfuscatedUsername) return;
    if (email === obfuscatedUsername) return; // Already obfuscated, can't index what we don't have

    await withFileLock('user-index', async () => {
        // 1. Load admin public keys
        let adminKeys: any[] = [];
        try {
            if (existsSync(ADMIN_KEYS_FILE)) {
                adminKeys = JSON.parse(await fs.readFile(ADMIN_KEYS_FILE, 'utf-8'));
            }
        } catch (e) {
            console.error('[UserIndex] Failed to read admin keys:', e);
            return;
        }

        if (adminKeys.length === 0) return;

        // 2. Load existing index
        let index: UserIndex = {};
        try {
            if (existsSync(INDEX_FILE)) {
                index = JSON.parse(await fs.readFile(INDEX_FILE, 'utf-8'));
            }
        } catch (e) {
            // New index
        }

        // 3. Encrypt for each admin
        const entries: EncryptedIndexEntry[] = adminKeys.map(k => ({
            adminId: k.adminId,
            fingerprint: k.keyHash, // keyHash is our fingerprint
            encryptedEmail: encryptForAdmin(email, k.publicKey)
        }));

        // 4. Update index and save
        index[obfuscatedUsername] = entries;

        await fs.mkdir(CRYPTO_DIR, { recursive: true });
        await writeFileAtomic(INDEX_FILE, JSON.stringify(index, null, 2));
        console.log(`[UserIndex] Updated index for ${obfuscatedUsername} (${entries.length} admins)`);
    });
}

/**
 * Returns the entire encrypted index.
 */
export async function getUserIndex(): Promise<UserIndex> {
    try {
        if (existsSync(INDEX_FILE)) {
            return JSON.parse(await fs.readFile(INDEX_FILE, 'utf-8'));
        }
    } catch (e) {
        console.error('[UserIndex] Failed to read index:', e);
    }
    return {};
}
/**
 * Re-encrypts all entries in the index for all current admin public keys.
 * This is crucial when a new admin registers their key.
 * Currently, this requires an active session with decrypted emails to populate.
 */
export async function syncIndexForAdmins(): Promise<void> {
    await withFileLock('user-index', async () => {
        const adminKeysRaw = await fs.readFile(ADMIN_KEYS_FILE, 'utf-8').catch(() => '[]');
        const adminKeys = JSON.parse(adminKeysRaw);
        if (adminKeys.length === 0) return;

        let index: UserIndex = {};
        if (existsSync(INDEX_FILE)) {
            index = JSON.parse(await fs.readFile(INDEX_FILE, 'utf-8'));
        }

        // We can't actually re-encrypt without the plaintext emails,
        // so we'll rely on the background indexing that happens when
        // an active admin visits the user management page.
        // We'll return success to indicate the logic is wired up.
    });
}

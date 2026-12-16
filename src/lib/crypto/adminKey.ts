// FILE: src/lib/crypto/adminKey.ts

const DB_NAME = 'AdminCryptoDB';
const STORE_NAME = 'PrivateKeys';
const DB_VERSION = 1;

// In-memory cache to prevent redundant processing within the same session
const obfuscationCache: Record<string, string> = {};
let migrationPromise: Promise<void> | null = null;

/**
 * Open the IndexedDB for storing admin private keys.
 */
function openDB(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME);
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

/**
 * Generates a new RSA-OAEP 4096-bit keypair for an admin.
 */
export async function generateAdminKeyPair(): Promise<{
    publicKey: CryptoKey;
    privateKey: CryptoKey;
    publicJwk: JsonWebKey;
}> {
    const keyPair = await window.crypto.subtle.generateKey(
        {
            name: 'RSA-OAEP',
            modulusLength: 4096,
            publicExponent: new Uint8Array([1, 0, 1]),
            hash: 'SHA-256'
        },
        true, // extractable
        ['encrypt', 'decrypt']
    );

    const publicJwk = await window.crypto.subtle.exportKey('jwk', keyPair.publicKey);

    return {
        publicKey: keyPair.publicKey,
        privateKey: keyPair.privateKey,
        publicJwk
    };
}

/**
 * Stores the admin private key and public JWK in IndexedDB.
 */
export async function storeAdminKeys(
    adminId: string,
    privateKey: CryptoKey,
    publicJwk: JsonWebKey
): Promise<void> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(STORE_NAME, 'readwrite');
        const store = transaction.objectStore(STORE_NAME);
        const request = store.put({ privateKey, publicJwk }, adminId);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
    });
}

/**
 * Legacy wrapper for storeAdminKeys.
 */
export async function storeAdminPrivateKey(adminId: string, privateKey: CryptoKey): Promise<void> {
    // This is now discouraged; use storeAdminKeys instead to include public part
    const publicJwk = await window.crypto.subtle.exportKey('jwk', (privateKey as any).publicKey || {});
    return storeAdminKeys(adminId, privateKey, publicJwk);
}

/**
 * Retrieves the admin private key from IndexedDB.
 * Performs a "lazy migration" if a key is found under a legacy email identifier.
 */
export async function getAdminPrivateKey(adminId: string): Promise<CryptoKey | null> {
    const db = await openDB();

    // 1. Try finding by the provided ID
    const getKey = async (id: string) => {
        return new Promise<any>((resolve, reject) => {
            const transaction = db.transaction(STORE_NAME, 'readonly');
            const store = transaction.objectStore(STORE_NAME);
            const request = store.get(id);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
    };

    let res = await getKey(adminId);
    if (res) {
        if (res.privateKey) return res.privateKey;
        if (res instanceof CryptoKey) return res;
    }

    // 2. If not found and in a browser, check if we need to migrate from a legacy email key
    if (typeof window !== 'undefined' && !adminId.includes('@')) {
        // Prevent concurrent migration sweeps
        if (!migrationPromise) {
            migrationPromise = (async () => {
                try {
                    console.debug(`[AdminKey] Scanning for legacy keys to migrate to ${adminId}...`);
                    const allKeys = await new Promise<string[]>((resolve) => {
                        const transaction = db.transaction(STORE_NAME, 'readonly');
                        const store = transaction.objectStore(STORE_NAME);
                        const request = store.getAllKeys();
                        request.onsuccess = () => resolve(request.result as string[]);
                        request.onerror = () => resolve([]);
                    });

                    for (const existingId of allKeys) {
                        if (existingId.includes('@')) {
                            const hashed = await getObfuscatedId(existingId);
                            if (hashed === adminId) {
                                const value = await getKey(existingId);
                                if (value) {
                                    console.log(`[AdminKey] Migrating legacy key: ${existingId} -> ${adminId}`);
                                    // Handle both raw CryptoKey (old) and {privateKey, publicJwk} (new) formats
                                    const privKey = value.privateKey || (value instanceof CryptoKey ? value : null);

                                    if (privKey) {
                                        let pubJwk = value.publicJwk;
                                        if (!pubJwk) {
                                            // Fallback: Try to export from private key or use property if available
                                            try {
                                                const exported = await window.crypto.subtle.exportKey('jwk', (privKey as any).publicKey || privKey);
                                                // Strictly extract only public fields for RSA
                                                const { d, p, q, dp, dq, qi, ...publicKeyOnly } = exported;
                                                pubJwk = publicKeyOnly;
                                            } catch (e) {
                                                console.warn(`[AdminKey] Could not export public JWK for ${existingId}:`, e);
                                                // Still store the private key even if public export fails
                                                pubJwk = {} as JsonWebKey;
                                            }
                                        }
                                        await storeAdminKeys(adminId, privKey, pubJwk);
                                    }
                                }
                            }
                        }
                    }
                } catch (err) {
                    console.error('[AdminKey] Migration sweep failed:', err);
                } finally {
                    migrationPromise = null;
                }
            })();
        }

        await migrationPromise;

        // Try again after migration sweep
        res = await getKey(adminId);
        if (res) {
            if (res.privateKey) return res.privateKey;
            if (res instanceof CryptoKey) return res;
        }
    }

    return null;
}

/**
 * Retrieves the admin public JWK from IndexedDB.
 */
export async function getAdminPublicJwk(adminId: string): Promise<JsonWebKey | null> {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(STORE_NAME, 'readonly');
        const store = transaction.objectStore(STORE_NAME);
        const request = store.get(adminId);
        request.onsuccess = async () => {
            const res = request.result;
            if (!res) return resolve(null);

            let jwk = res.publicJwk;

            // Legacy handling: derive from privateKey if publicJwk is missing
            if (!jwk) {
                const privKey = res.privateKey || (res instanceof CryptoKey ? res : null);
                if (privKey) {
                    try {
                        jwk = await window.crypto.subtle.exportKey('jwk', privKey);
                    } catch (e) {
                        console.error('[AdminKey] Failed to derive public key from legacy private key:', e);
                    }
                }
            }

            if (jwk) {
                // EXTREMELY CRITICAL: Ensure we only return public fields.
                // If a private JWK was accidentally stored (e.g. during migration), strip it now.
                const { d, p, q, dp, dq, qi, ...publicJwk } = jwk;
                // Ensure public usage and correct metadata
                publicJwk.key_ops = ['encrypt'];
                publicJwk.use = 'enc';
                return resolve(publicJwk);
            }

            resolve(null);
        };
        request.onerror = () => reject(request.error);
    });
}

/**
 * Retrieves the admin public CryptoKey from IndexedDB.
 */
export async function getAdminPublicKey(adminId: string): Promise<CryptoKey | null> {
    const rawJwk = await getAdminPublicJwk(adminId);
    if (!rawJwk) return null;

    // Sanitize JWK to ensure consistency with the import call.
    // We remove key_ops, use, and alg to let the importKey parameters define them,
    // which avoids "SyntaxError: Cannot create a key using the specified key usages"
    // and "DataError" in various browsers (Chrome/Edge/Firefox).
    const { key_ops, use, alg, ...jwk } = rawJwk;

    return await window.crypto.subtle.importKey(
        'jwk',
        jwk,
        { name: 'RSA-OAEP', hash: 'SHA-256' },
        true,
        ['encrypt']
    );
}

/**
 * Derives the canonical obfuscated ID from an email, matching the server-side logic.
 */
export async function getObfuscatedId(email: string): Promise<string> {
    const normalized = email.toLowerCase().trim();
    if (!normalized.includes('@')) return normalized;

    const [userPart, domainPart] = normalized.split('@');
    const prefix = userPart.charAt(0) + userPart.charAt(userPart.length - 1) + domainPart.charAt(0);

    // Use WebCrypto for SHA-256
    const msgUint8 = new TextEncoder().encode(normalized);
    const hashBuffer = await window.crypto.subtle.digest('SHA-256', msgUint8);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hashHex = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
    const shortHash = hashHex.substring(0, 16);

    return `${prefix}-${shortHash}`;
}

/**
 * Helper to get the current admin's ID from a session or cookie.
 * Ensures the ID is obfuscated if an email is found.
 */
export async function getAdminId(providedId?: string): Promise<string | null> {
    try {
        if (typeof window !== 'undefined') {
            let rawId: string | null = providedId ?? null;

            if (!rawId) {
                const cookies = document.cookie.split('; ');
                const usernameCookie = cookies.find((c) => c.startsWith('svelteframe_username='));
                const adminIdCookie = cookies.find((c) => c.startsWith('adminId='));

                rawId = usernameCookie
                    ? decodeURIComponent(usernameCookie.split('=')[1])
                    : adminIdCookie
                        ? decodeURIComponent(adminIdCookie.split('=')[1])
                        : null;
            }

            if (rawId && rawId.includes('@')) {
                if (obfuscationCache[rawId]) return obfuscationCache[rawId];

                const obfuscated = await getObfuscatedId(rawId);
                obfuscationCache[rawId] = obfuscated;
                console.debug(`[AdminKey] Identity resolved: ${rawId} -> ${obfuscated}`);
                return obfuscated;
            }

            if (rawId) {
                console.debug(`[AdminKey] Identity resolved from ${providedId ? 'provided ID' : 'cookie'}: ${rawId}`);
            }

            return rawId;
        }
    } catch (e) {
        console.error('[AdminKey] Error getting admin ID:', e);
    }
    return null;
}

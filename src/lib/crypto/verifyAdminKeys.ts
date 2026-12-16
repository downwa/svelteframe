// FILE: src/lib/crypto/verifyAdminKeys.ts

import { env } from '$env/dynamic/public';
import { importKeyFromBase64 } from './dataLayer';

/**
 * Computes a SHA-256 fingerprint for a CryptoKey.
 * Supports RSA public/private keys (using SPKI) and AES secret keys (using raw).
 * Falls back to JWK for other types.
 */
export async function computeFingerprint(key: CryptoKey): Promise<string> {
    let exported: ArrayBuffer;

    try {
        if (key.type === 'public' || key.type === 'private') {
            // For RSA, we MUST use the public part (SPKI) for stability.
            // Private keys cannot be exported as SPKI directly in Web Crypto.
            if (key.type === 'private') {
                const jwk = await window.crypto.subtle.exportKey('jwk', key);
                // Extract public fields
                const { d, p, q, dp, dq, qi, ...publicJwk } = jwk;
                const pubKey = await window.crypto.subtle.importKey(
                    'jwk',
                    publicJwk,
                    { name: 'RSA-OAEP', hash: 'SHA-256' },
                    true,
                    ['encrypt']
                );
                exported = await window.crypto.subtle.exportKey('spki', pubKey);
            } else {
                exported = await window.crypto.subtle.exportKey('spki', key);
            }
        } else if (key.type === 'secret') {
            // For AES, use raw bytes
            exported = await window.crypto.subtle.exportKey('raw', key);
        } else {
            // Fallback to JWK + Stringify for anything else
            const jwk = await window.crypto.subtle.exportKey('jwk', key);
            exported = new TextEncoder().encode(JSON.stringify(jwk)).buffer as ArrayBuffer;
        }
    } catch (e) {
        // Ultimate fallback
        const jwk = await window.crypto.subtle.exportKey('jwk', key);
        exported = new TextEncoder().encode(JSON.stringify(jwk)).buffer as ArrayBuffer;
    }

    const hash = await window.crypto.subtle.digest('SHA-256', exported);
    return (
        'SHA-256:' +
        [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join(':')
    );
}

/**
 * Fetches admin fingerprints from DNS via Cloudflare DoH.
 * Authoritative source 1.
 * Returns a Map where each adminId maps to an ARRAY of fingerprints (multi-device).
 */
async function fetchWithTimeout(url: string, options: RequestInit = {}, timeoutMs = 10000): Promise<Response> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const res = await fetch(url, { ...options, signal: controller.signal });
        return res;
    } finally {
        clearTimeout(timeoutId);
    }
}

async function fetchDNSFingerprints(): Promise<Map<string, string[]>> {
    const domain = env.PUBLIC_APP_DOMAIN || 'example.com';
    const dnsName = `_adminkeys.${domain}`;

    const res = await fetchWithTimeout(
        'https://cloudflare-dns.com/dns-query?' +
        new URLSearchParams({
            name: dnsName,
            type: 'TXT'
        }),
        { headers: { Accept: 'application/dns-json' } },
        10000
    );
    let data: any;
    try {
        data = await res.json();
    } catch (e) {
        console.warn('[VerifyAdminKeys] Failed to parse DNS response:', e);
        return new Map();
    }
    const fps = new Map<string, string[]>();

    for (const answer of data.Answer ?? []) {
        // DNS TXT records are often wrapped in quotes
        const clean = answer.data.replace(/^"|"$/g, '');
        // Format: admin:id:fingerprint
        const match = clean.match(/^admin:([^:]+):(SHA-256:[a-f0-9:]+)$/);
        if (match) {
            const existing = fps.get(match[1]) || [];
            existing.push(match[2]);
            fps.set(match[1], existing);
        }
    }
    return fps;
}

/**
 * Fetches admin fingerprints from GitHub.
 * Authoritative source 2.
 * Supports both legacy single-string and new array formats.
 */
async function fetchGitHubFingerprint(adminId: string): Promise<string[]> {
    // Optional GitHub keystore (raw-content base URL ending in '/').
    // Unset disables the GitHub fingerprint source; DNS TXT still applies.
    const baseUrl = env.PUBLIC_GITHUB_KEYSTORE_URL || '';
    if (!baseUrl) return [];
    const fileName = `${encodeURIComponent(adminId)}_key-fingerprint.json`;
    const url = `${baseUrl}${fileName}`;

    try {
        const res = await fetchWithTimeout(url, {}, 10000);
        if (!res.ok) return [];
        const data: Record<string, string | string[]> = await res.json();
        const value = data[adminId];
        if (!value) return [];
        // Support both legacy single-string and new array format
        return Array.isArray(value) ? value : [value];
    } catch (e) {
        console.error(`Failed to fetch fingerprint from GitHub for ${adminId}:`, e);
        return [];
    }
}

/**
 * Fetches admin keys from the server (untrusted cache).
 */
async function fetchServerKeys(): Promise<{ adminId: string; publicKey: JsonWebKey }[]> {
    try {
        const res = await fetchWithTimeout('/api/crypto/admin-keys', {}, 10000);
        if (!res.ok) return [];
        return await res.json();
    } catch (e) {
        console.warn('[VerifyAdminKeys] Failed to fetch server keys:', e);
        return [];
    }
}

export interface VerificationResult {
    trusted: boolean;
    adminKeys: Map<string, CryptoKey[]>; // Changed to array of keys
    warnings: string[];
}

let cachedVerifiedKeys: Promise<VerificationResult> | null = null;

const CACHE_KEY = 'verified_admin_keys_v2';

/**
 * Main verification function. Cross-checks fingerprints between:
 * 1. Server API
 * 2. DNS TXT records
 * 3. GitHub Keystore
 *
 * Supports multiple keys per adminId. A key is trusted if its fingerprint
 * matches ANY of the fingerprints listed in DNS/GitHub for that admin.
 */
export async function getVerifiedAdminKeys(): Promise<VerificationResult> {
    if (cachedVerifiedKeys) return cachedVerifiedKeys;

    cachedVerifiedKeys = (async () => {
        const isDevelopment =
            typeof window !== 'undefined' &&
            (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

        const tryCache = async () => {
            if (typeof window === 'undefined') return null;
            try {
                const cached = localStorage.getItem(CACHE_KEY);
                if (cached) {
                    console.log('[VerifyAdminKeys:DEBUG] Parsing cached admin keys from localStorage, type:', typeof cached, 'length:', cached.length, 'preview:', cached.substring(0, 80));
                    const data = JSON.parse(cached);
                    const verified = new Map<string, CryptoKey[]>();

                    for (const adminId in data.keys) {
                        const jwks = data.keys[adminId];
                        const keys = await Promise.all(
                            jwks.map((jwk: any) =>
                                window.crypto.subtle.importKey(
                                    'jwk',
                                    jwk,
                                    { name: 'RSA-OAEP', hash: 'SHA-256' },
                                    true,
                                    ['encrypt']
                                )
                            )
                        );
                        verified.set(adminId, keys);
                    }

                    console.log('[VerifyAdminKeys] Loaded from local cache');
                    return {
                        trusted: data.trusted,
                        adminKeys: verified,
                        warnings: [...data.warnings, 'Operating in Offline Mode (using cached keys).']
                    };
                }
            } catch (e) {
                console.warn('[VerifyAdminKeys] Failed to load from cache:', e);
            }
            return null;
        };

        // 1. Try to load from CACHE first if offline
        if (typeof window !== 'undefined' && !navigator.onLine) {
            const result = await tryCache();
            if (result) return result;
        }

        const warnings: string[] = [];
        const verified = new Map<string, CryptoKey[]>();

        try {
            // 2. Fetch from DNS and Server
            const [serverKeys, dnsFps] = await Promise.all([fetchServerKeys(), fetchDNSFingerprints()]);

            // 3. Loop through server-provided keys and cross-check
            for (const record of serverKeys) {
                try {
                    let key: CryptoKey;

                    if (typeof record.publicKey === 'object') {
                        key = await window.crypto.subtle.importKey(
                            'jwk',
                            record.publicKey as JsonWebKey,
                            { name: 'RSA-OAEP', hash: 'SHA-256' },
                            true,
                            ['encrypt']
                        );
                    } else if (typeof record.publicKey === 'string') {
                        const rawKey = base64ToBuffer(record.publicKey).buffer as ArrayBuffer;
                        key = await window.crypto.subtle.importKey(
                            'spki',
                            rawKey,
                            { name: 'RSA-OAEP', hash: 'SHA-256' },
                            true,
                            ['encrypt']
                        );
                    } else {
                        throw new Error('Unknown public key format');
                    }

                    const fingerprint = await computeFingerprint(key);
                    const dnsEntries = dnsFps.get(record.adminId) || [];
                    const githubEntries = await fetchGitHubFingerprint(record.adminId);

                    let mismatch = false;
                    let authoritativeChecked = false;

                    if (dnsEntries.length > 0) {
                        authoritativeChecked = true;
                        if (!dnsEntries.includes(fingerprint)) {
                            warnings.push(`Admin "${record.adminId}" fingerprint ${fingerprint} not found in DNS list.`);
                            mismatch = true;
                        }
                    }

                    if (githubEntries.length > 0) {
                        authoritativeChecked = true;
                        if (!githubEntries.includes(fingerprint)) {
                            warnings.push(
                                `Admin "${record.adminId}" fingerprint ${fingerprint} not found in GitHub list.`
                            );
                            mismatch = true;
                        }
                    }

                    if (!mismatch) {
                        if (authoritativeChecked || isDevelopment) {
                            if (!authoritativeChecked) {
                                warnings.push(
                                    `Admin "${record.adminId}" trusted via server-only key (Development Mode).`
                                );
                            }
                            const existing = verified.get(record.adminId) || [];
                            existing.push(key);
                            verified.set(record.adminId, existing);
                        } else {
                            warnings.push(`Admin "${record.adminId}" NOT verified: No DNS or GitHub record found.`);
                        }
                    }
                } catch (e) {
                    console.warn(`[VerifyAdminKeys] Failed to import key for admin "${record.adminId}":`, e);
                    warnings.push(`Failed to import key for admin "${record.adminId}".`);
                }
            }

            const result = {
                trusted: verified.size > 0 && !warnings.some((w) => w.includes('mismatch')),
                adminKeys: verified,
                warnings
            };

            // 4. Update Cache (JWK serialization)
            if (typeof window !== 'undefined' && result.trusted) {
                try {
                    const jwkExport: any = {};
                    for (const [id, keys] of verified) {
                        jwkExport[id] = await Promise.all(
                            keys.map((k) => window.crypto.subtle.exportKey('jwk', k))
                        );
                    }
                    localStorage.setItem(
                        CACHE_KEY,
                        JSON.stringify({
                            trusted: result.trusted,
                            warnings: result.warnings,
                            keys: jwkExport,
                            timestamp: Date.now()
                        })
                    );
                } catch (e) {
                    console.warn('[VerifyAdminKeys] Failed to save result to cache:', e);
                }
            }

            return result;
        } catch (e) {
            console.warn('[VerifyAdminKeys] Network failure, trying cache fallback:', e);
            const cachedResult = await tryCache();
            if (cachedResult) return cachedResult;

            cachedVerifiedKeys = null;
            console.error('[VerifyAdminKeys] All sources failed. Returning empty admin keys. Encryption will not be possible.', e);
            return { trusted: false, adminKeys: new Map(), warnings: ['All admin key sources failed'] };
        }
    })();

    return cachedVerifiedKeys;
}

// Helper needed for legacy string import
function base64ToBuffer(base64: string): Uint8Array {
    const binary = window.atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
}

/**
 * Alias for getVerifiedAdminKeys used by UI components.
 */
export async function adminKeys(): Promise<VerificationResult> {
    return getVerifiedAdminKeys();
}

/**
 * Specifically verifies a given local public key against DNS and GitHub sources.
 */
export async function verifySpecificAdminKey(
    adminId: string,
    publicKey: CryptoKey
): Promise<{ matchesDNS: boolean; matchesGitHub: boolean; fingerprint: string }> {
    const fingerprint = await computeFingerprint(publicKey);
    const [dnsFps, githubEntries] = await Promise.all([
        fetchDNSFingerprints(),
        fetchGitHubFingerprint(adminId)
    ]);

    const dnsEntries = dnsFps.get(adminId) || [];

    return {
        matchesDNS: dnsEntries.includes(fingerprint),
        matchesGitHub: githubEntries.includes(fingerprint),
        fingerprint
    };
}

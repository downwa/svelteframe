// src/lib/crypto/dataLayer.ts
//
// Host-application data layer hook.
//
// SvelteFrame's admin-key verification only needs the base64 key import
// helper, which is re-exported from the SvelteFrame client crypto module.
// Applications that encrypt records for multiple admin keys should
// implement rewrapAllPermits() here so a newly registered admin key can
// decrypt existing records (re-wrap each record's data key for the new
// admin public key and return how many records were re-wrapped).
export { base64ToBuffer, importKeyFromBase64 } from '$routes/svelteframe/lib/client/crypto';

/**
 * Re-wrap encrypted record keys for a newly registered admin key.
 * The stock implementation is a no-op: the public SvelteFrame copy ships
 * no encrypted-record store of its own.
 */
export async function rewrapAllPermits(_user: unknown): Promise<number> {
    return 0;
}

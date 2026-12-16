// src/lib/utils/zip.ts
import { isServiceAreaResident } from './validation';

/**
 * Looks up city and state abbreviation for a given zip code using zippopotam.us.
 * @param zip The 5-digit zip code.
 * @returns Object with city, state, and isServiceArea status, or null if lookup fails.
 */
export async function lookupZipCode(zip: string): Promise<{ city: string; state: string; isServiceArea: boolean } | null> {
    if (zip.length !== 5) return null;

    if (typeof navigator !== 'undefined' && !navigator.onLine) return null;

    try {
        const response = await fetch(`https://api.zippopotam.us/us/${zip}`);
        if (response.ok) {
            const data = await response.json();
            const place = data.places[0];
            return {
                city: place['place name'],
                state: place['state abbreviation'],
                isServiceArea: isServiceAreaResident(zip)
            };
        }
    } catch (error) {
        console.error('Zip code lookup failed:', error);
    }

    return null;
}

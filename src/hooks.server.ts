// FILE: src/hooks.server.ts

import 'reflect-metadata';
import { handleAuth } from '$routes/svelteframe/lib/AuthHelper';
import '$routes/svelteframe/lib/server/startup'; // runs the SvelteFrame startup check

/**
 * All SvelteFrame authentication and authorization is delegated to the
 * AuthHelper library.
 */
export const handle = handleAuth;

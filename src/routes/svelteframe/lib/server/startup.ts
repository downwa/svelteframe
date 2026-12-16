// FILE: src/routes/svelteframe/lib/server/startup.ts
import { promises as fs } from 'fs';
import { existsSync } from 'fs';
import path from 'path';
import {
  listUserFiles,
  getUserByUsername,
  saveUser,
  createUser,
  cleanupSessions
} from '$routes/svelteframe/lib/server/auth';
import { cleanupExpiredTokens } from '$routes/svelteframe/lib/server/device-tokens';
import { sendVerificationEmail } from '$routes/svelteframe/lib/server/email';
// --- FIX: Import MODE for logging and debugLog ---
import { env } from '$env/dynamic/private';
import { debugLog } from '$routes/svelteframe/lib/debug';
import crypto from 'node:crypto';
import { exec } from 'child_process';
import { registerJob, initCronService } from '$lib/server/cronService';

let initPromise: Promise<void> | null = null;
let isInitialized = false;

const CONFIG_FLAG_FILE = '.svelteframe-configured';

/**
 * Handles the creation and verification flow for the admin user.
 * This is now separate from general startup logic so it can be called 
 * manually if setup was JUST completed.
 */
export interface AdminBootstrapResult {
  verifyUrl: string | null;
  passkeyUrl: string | null;
  registrationToken: string | null;
  username: string;
}

export async function createAdminUser(
  opts: { verifiedViaSetup?: boolean; adminUsername?: string; baseUrl?: string } = {}
): Promise<AdminBootstrapResult> {
  debugLog('SvelteFrame: Ensuring Admin User exists...');
  // Explicit overrides win over env: during setup save the .env file has
  // not been reloaded yet, so env still holds pre-setup values.
  const adminUsername = opts.adminUsername || env.ADMINUSER || 'admin';
  const fallbackPort = env.ORIGINPORT || '5173';
  const baseUrl = opts.baseUrl || env.ORIGIN || `http://localhost:${fallbackPort}`;

  try {
    let user = await getUserByUsername(adminUsername);
    let isNewOrModified = false;

    if (!user) {
      debugLog(`SvelteFrame: Admin user '${adminUsername}' not found. Creating...`);
      const displayName = env.ADMIN_DISPLAY_NAME || adminUsername.split('@')[0] || adminUsername;
      user = await createUser(adminUsername, displayName);
      isNewOrModified = true;
    }

    if (!user.acl) user.acl = [];
    const hasSrcAccess = user.acl.some((entry) => entry.path === 'src/' && entry.permission === 'W');

    if (!hasSrcAccess) {
      debugLog(`SvelteFrame: Granting 'src/' write access to admin user '${adminUsername}'.`);
      user.acl.push({ permission: 'W', path: 'src/' });
      isNewOrModified = true;
    }

    if (isNewOrModified) {
      await saveUser(user);
    }

    // Setup-wizard bootstrap: the operator already proved server possession
    // by uploading the .confirm file, so mark the admin verified and hand
    // back a direct passkey-registration link. No email round-trip needed.
    if (opts.verifiedViaSetup) {
      if (!user.verified) {
        user.verified = true;
        user.status = 'Verified';
        user.tokenConsumedTimestamp = Date.now();
      }
      const sessionToken = crypto.randomBytes(32).toString('hex');
      user.registrationSessionToken = sessionToken;
      user.registrationSessionTimestamp = Date.now();
      await saveUser(user);
      const passkeyUrl = `${baseUrl}/svelteframe/auth/register?username=${encodeURIComponent(adminUsername)}&verified=true`;
      debugLog('SvelteFrame: Admin verified via setup; passkey registration ready.');
      return { verifyUrl: null, passkeyUrl, registrationToken: sessionToken, username: adminUsername };
    }

    if (!user.verified) {
      const token = crypto.randomBytes(32).toString('hex');
      user.verificationToken = token;
      user.tokenTimestamp = Date.now();
      await saveUser(user);

      const verifyUrl = `${baseUrl}/svelteframe/auth/verify-email?token=${token}`;

      console.log('\n================================================================');
      console.log(' svelteframe ADMIN SETUP REQUIRED');
      console.log('================================================================');
      console.log(` Admin User:  '${adminUsername}'`);
      console.log(' Status:      Unverified');
      console.log(' Action:      To verify this account and create your passkey,');
      console.log('              please access the following URL:');
      console.log('');
      console.log(` ${verifyUrl}`);
      console.log('');
      console.log('================================================================\n');

      if (env.ORIGIN) {
        try {
          // Fire and forget; do not await as SMTP hangs can block the entire app initialization 
          // (including the AuthHelper initPromise which blocks ALL requests)
          sendVerificationEmail(user, verifyUrl).catch(e =>
            console.error('SvelteFrame: Background verification email failed:', e)
          );
        } catch (emailErr) {
          console.error('SvelteFrame: Failed to send verification email:', emailErr);
        }
      }
      return { verifyUrl, passkeyUrl: null, registrationToken: null, username: adminUsername };
    }
    return { verifyUrl: null, passkeyUrl: null, registrationToken: null, username: adminUsername };
  } catch (e) {
    console.error('SvelteFrame: Error during admin user creation:', e);
    return { verifyUrl: null, passkeyUrl: null, registrationToken: null, username: adminUsername };
  }
}

/**
 * Opens the user's default browser to a specific URL.
 */
function openBrowser(url: string) {
  try {
    const platform = process.platform;
    if (platform === 'win32') {
      exec(`start ${url}`);
    } else if (platform === 'darwin') {
      exec(`open ${url}`);
    } else {
      exec(`xdg-open ${url}`);
    }
  } catch (e) {
    // Silently fail if browser can't be opened
  }
}

async function _initializeSvelteFrame() {
  const flagPath = path.join(process.cwd(), CONFIG_FLAG_FILE);
  const exists = existsSync(flagPath);

  debugLog(`[Startup] Checking flag at: ${flagPath} - Found: ${exists}`);

  if (!exists) {
    const fallbackPort = env.ORIGINPORT || '5173';
    const baseUrl = env.ORIGIN || `http://localhost:${fallbackPort}`;
    const setupUrl = `${baseUrl}/svelteframe/setup`;

    console.log('\n================================================================');
    console.log(' svelteframe INITIAL SETUP REQUIRED');
    console.log('================================================================');
    console.log(' Action:      Please complete the setup wizard at the');
    console.log('              following URL:');
    console.log('');
    console.log(` ${setupUrl}`);
    console.log('');
    console.log('================================================================\n');

    // Auto-launch browser to setup if in development/standalone mode
    openBrowser(setupUrl);
    return true;
  }

  // If configured, ensure admin user is ready
  await createAdminUser();
  return true;
}

async function exclusiveInit() {
  await initCronService();

  registerJob('cleanup-sessions', '0 * * * *', 'Cleanup Sessions', async () => {
    await cleanupSessions();
  }).catch(console.error);

  registerJob('cleanup-tokens', '0 * * * *', 'Cleanup Expired Tokens', async () => {
    await cleanupExpiredTokens();
  }).catch(console.error);

  // Host sites can register their own scheduled jobs here via registerJob().


  return await _initializeSvelteFrame();
}

export async function initializeSvelteFrame() {
  if (!isInitialized) {
    if (!initPromise) {
      initPromise = (async () => {
        try {
          isInitialized = await exclusiveInit();
        } catch (e) {
          console.error('SvelteFrame: Critical Error during initialization:', e);
        }
      })();
    }
    await initPromise;
  }
}

import { building } from '$app/environment';

if (!building) {
  initializeSvelteFrame();
}

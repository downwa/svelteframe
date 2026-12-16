// FILE: src/routes/svelteframe/useradmin/+page.server.ts
import { fail } from '@sveltejs/kit';
import { promises as fs } from 'fs';
import { existsSync } from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { PageServerLoad, Actions } from './$types';
import {
  getAllUsers,
  getUserByUsername,
  saveUser,
  getUserPath,
  getUserKeysPath,
  getObfuscatedUsername,
  hasPermission,
  type User
} from '$routes/svelteframe/lib/server/auth';
import { getUserIndex, ADMIN_KEYS_FILE } from '$routes/svelteframe/lib/server/user-index';
import { deleteKeyWrapper, getKeyWrappers } from '$routes/svelteframe/lib/server/key-wrappers';
import { writeFileAtomic, withFileLock } from '$routes/svelteframe/lib/server/file-utils';
import { sendVerificationEmail } from '$routes/svelteframe/lib/server/email';

export const load: PageServerLoad = async () => {
  const users = await getAllUsers();
  const { isoBase64URL } = await import('@simplewebauthn/server/helpers');

  // Merge lastUsedAt from key-wrappers into credentials
  for (const user of users) {
    if (user.credentials && user.credentials.length > 0) {
      try {
        const wrappers = await getKeyWrappers(user.username);
        (user as any).hasRecoveryPassword = wrappers.some((w) => w.type === 'RECOVERY_PASSWORD');

        for (const cred of user.credentials) {
          const credIdStr = isoBase64URL.fromBuffer(cred.credentialID);
          // Convert to string for client-side consumption
          cred.credentialID = credIdStr;

          const wrapper = wrappers.find((w) => w.credentialId === credIdStr);
          if (wrapper) {
            // Already handled by credential.lastUsedAt update in verification,
            // but this ensures wrappers which might be updated independently also sync.
            if (wrapper.lastUsedAt && (!cred.lastUsedAt || wrapper.lastUsedAt > cred.lastUsedAt)) {
              cred.lastUsedAt = wrapper.lastUsedAt;
            }
            if (wrapper.type === 'PRF') {
              cred.usesPRF = true;
            }
          }
        }
      } catch (e) {
        console.error(`[load] Error fetching wrappers for ${user.username}:`, e);
      }
    }
  }

  const userIndex = await getUserIndex();

  // Sort users: Invited users first, Self-registered users last
  users.sort((a, b) => {
    if (a.source === 'self' && b.source !== 'self') return 1;
    if (a.source !== 'self' && b.source === 'self') return -1;
    return 0;
  });

  let adminKeys = [];
  if (existsSync(ADMIN_KEYS_FILE)) {
    try {
      adminKeys = JSON.parse(await fs.readFile(ADMIN_KEYS_FILE, 'utf-8'));
    } catch (e) {
      console.error('[UserAdmin:Load] Failed to parse admin-keys.json:', e);
    }
  }

  return { users, userIndex, adminKeys };
};

export const actions: Actions = {
  saveUser: async ({ request, url }) => {
    const data = await request.formData();
    const userPayload = data.get('user') as string;
    const originalUsername = data.get('originalUsername') as string | null;

    if (!userPayload) {
      return fail(400, { error: 'User data is missing.' });
    }

    const userFromClient: User = JSON.parse(userPayload);

    // --- FIX: Prevent Credential Corruption ---
    // If editing an existing user, fetch the original user data from the server
    // to ensure we don't overwrite critical credential information.
    if (originalUsername) {
      const originalUser = await getUserByUsername(originalUsername);
      if (!originalUser) {
        return fail(404, { error: `Original user ${originalUsername} not found.` });
      }

      const oldId = originalUsername.includes('@') ? getObfuscatedUsername(originalUsername) : originalUsername;
      const newEmail = userFromClient.username.includes('@') ? userFromClient.username : null;
      const newId = newEmail ? getObfuscatedUsername(newEmail) : userFromClient.username;

      if (oldId !== newId) {
        console.log(`[saveUser] Detected identity change: ${oldId} -> ${newId}`);

        // 1. Duplicate Email/ID Check
        const existingUser = await getUserByUsername(newEmail || userFromClient.username);
        if (existingUser && existingUser.username !== originalUsername) {
          return fail(400, { error: `The identity ${newEmail || userFromClient.username} is already in use by another account.` });
        }

        // 2. Admin Key Migration
        try {
          if (existsSync(ADMIN_KEYS_FILE)) {
            const adminKeys: any[] = JSON.parse(await fs.readFile(ADMIN_KEYS_FILE, 'utf-8'));
            const keyEntryIndex = adminKeys.findIndex(k => k.adminId === oldId);
            if (keyEntryIndex !== -1) {
              console.log(`[saveUser] Migrating admin public key: ${oldId} -> ${newId}`);
              adminKeys[keyEntryIndex].adminId = newId;
              await writeFileAtomic(ADMIN_KEYS_FILE, JSON.stringify(adminKeys, null, 2));

              // Crucially update the encryption index immediately for this user
              const { updateUserIndex } = await import('$routes/svelteframe/lib/server/user-index');
              if (newEmail) await updateUserIndex(newEmail, newId);
            }
          }
        } catch (e) {
          console.error('[saveUser] Failed to migrate admin keys:', e);
        }

        // 3. Update Verification Status if email changed
        if (newEmail) {
          originalUser.verified = false;
          originalUser.status = 'Unverified';
          const token = crypto.randomBytes(32).toString('hex');
          originalUser.verificationToken = token;
          originalUser.tokenTimestamp = Date.now();
          const verifyUrl = `${url.origin}/svelteframe/auth/verify-email?token=${token}#username=${newEmail}`;
          await sendVerificationEmail(originalUser, verifyUrl, newEmail);
        }

        // 4. Save New Record
        originalUser.displayName = userFromClient.displayName;
        originalUser.username = userFromClient.username;
        originalUser.acl = userFromClient.acl;
        await saveUser(originalUser);

        // 5. Aggressive Cleanup of ALL potential old identity files
        try {
          const pathsToUnlink = [
            getUserPath(oldId),
            getUserKeysPath(oldId),
            getUserPath(originalUsername),
            getUserKeysPath(originalUsername),
            path.join(process.cwd(), `data/users/user-${oldId}.json`),
            path.join(process.cwd(), `data/users/keys-${oldId}.json`),
            path.join(process.cwd(), `data/users/user-${originalUsername}.json`),
            path.join(process.cwd(), `data/users/keys-${originalUsername}.json`)
          ];

          for (const p of [...new Set(pathsToUnlink)]) {
            if (existsSync(p)) {
              console.log(`[saveUser] Cleaning up orphan: ${p}`);
              await fs.unlink(p);
            }
          }
        } catch (e) {
          console.error(`[saveUser] Error cleaning up old files for ${oldId}:`, e);
        }
      } else {
        // Normal Safe Merge (No identity change)
        originalUser.displayName = userFromClient.displayName;
        originalUser.username = userFromClient.username;
        originalUser.acl = userFromClient.acl;
        await saveUser(originalUser);
      }
    } else {
      // New User creation
      const email = userFromClient.username;

      const existingUser = await getUserByUsername(email);
      if (existingUser) {
        return fail(400, { error: `The email address ${email} is already in use.` });
      }

      const token = crypto.randomBytes(32).toString('hex');
      userFromClient.verificationToken = token;
      userFromClient.tokenTimestamp = Date.now();
      userFromClient.verified = false;
      userFromClient.status = 'Unverified';
      userFromClient.source = 'invited';

      if (!userFromClient.id) userFromClient.id = crypto.randomUUID();
      if (!userFromClient.acl) userFromClient.acl = [];

      const verifyUrl = `${url.origin}/svelteframe/auth/verify-email?token=${token}#username=${email}&displayName=${encodeURIComponent(userFromClient.displayName || '')}`;
      const emailResult = await sendVerificationEmail(userFromClient, verifyUrl, email);
      if (!emailResult.success) {
        return fail(500, { error: `User file created, but verification email failed to send: ${emailResult.error}` });
      }
      await saveUser(userFromClient);
    }

    return {
      success: true,
      message: `User data saved successfully. If the identity changed, old records were purged.`
    };
  },

  deleteUser: async ({ request }) => {
    const data = await request.formData();
    const username = data.get('username') as string;

    const activePath = getUserPath(username);
    const keysPath = getUserKeysPath(username);
    const disabledPath = `${activePath}.disabled`;
    const disabledKeysPath = `${keysPath}.disabled`;

    const results = await Promise.allSettled([
      fs.unlink(activePath),
      fs.unlink(keysPath),
      fs.unlink(disabledPath),
      fs.unlink(disabledKeysPath)
    ]);

    const realError = results.find(
      (result) => result.status === 'rejected' && result.reason.code !== 'ENOENT'
    );

    if (realError) {
      const reason = (realError as PromiseRejectedResult).reason;
      return fail(500, { error: `Failed to delete user: ${reason.message}` });
    }

    return { success: true, message: `User ${username} deleted.` };
  },

  deleteCredential: async ({ request }) => {
    const data = await request.formData();
    const username = data.get('username') as string;
    const credentialId = data.get('credentialId') as string;

    if (!username || !credentialId) {
      return fail(400, { error: 'Username and Credential ID are required.' });
    }

    try {
      // 1. Update User File
      const user = await getUserByUsername(username);
      if (!user) {
        return fail(404, { error: 'User not found.' });
      }

      const { isoBase64URL } = await import('@simplewebauthn/server/helpers');
      const initialCredCount = user.credentials?.length || 0;
      user.credentials = (user.credentials || []).filter((c: any) => {
        const id = typeof c.credentialID === 'string'
          ? c.credentialID
          : isoBase64URL.fromBuffer(c.credentialID);
        return id !== credentialId;
      });

      if (user.credentials.length === initialCredCount) {
        // Fallback check if the above didn't match (e.g. format differences)
        user.credentials = (user.credentials || []).filter((c: any) => c.id !== credentialId);
      }

      await saveUser(user);

      // 2. Update Keys File (remove linked PRF wrappers)
      const wrappers = await getKeyWrappers(username);
      // Ensure we match the credentialId correctly, handling potential format differences
      // Normalizing both sides by removing base64 padding to be absolutely sure
      const normalizedTarget = credentialId.replace(/=+$/, '');
      const wrappersToDelete = wrappers.filter(w => {
        if (w.type !== 'PRF' || !w.credentialId) return false;
        const normalizedWId = w.credentialId.replace(/=+$/, '');
        return normalizedWId === normalizedTarget;
      });

      if (wrappersToDelete.length > 0) {
        for (const w of wrappersToDelete) {
          await deleteKeyWrapper(username, w.id);
        }
      }

      return { success: true, message: 'Credential deleted successfully.' };
    } catch (e: any) {
      console.error('[deleteCredential] Error:', e);
      return fail(500, { error: `Failed to delete credential: ${e.message}` });
    }
  },

  disableUser: async ({ request }) => {
    const data = await request.formData();
    const username = data.get('username') as string;
    try {
      const userPath = getUserPath(username);
      if (existsSync(userPath)) {
        await fs.rename(userPath, `${userPath}.disabled`);
      }
      const keysPath = getUserKeysPath(username);
      if (existsSync(keysPath)) {
        await fs.rename(keysPath, `${keysPath}.disabled`);
      }
      return { success: true, message: `User ${username} disabled.` };
    } catch (e: any) {
      return fail(500, { error: `Failed to disable user: ${e.message}` });
    }
  },

  enableUser: async ({ request }) => {
    const data = await request.formData();
    const username = data.get('username') as string;
    try {
      const userPath = getUserPath(username);
      const disabledPath = `${userPath}.disabled`;
      if (existsSync(disabledPath)) {
        await fs.rename(disabledPath, userPath);
      }
      const keysPath = getUserKeysPath(username);
      const disabledKeysPath = `${keysPath}.disabled`;
      if (existsSync(disabledKeysPath)) {
        await fs.rename(disabledKeysPath, keysPath);
      }
      return { success: true, message: `User ${username} enabled.` };
    } catch (e: any) {
      return fail(500, { error: `Failed to enable user: ${e.message}` });
    }
  },

  registerAdminKey: async ({ request, locals }) => {
    console.log(`[UserAdmin] registerAdminKey requested by: ${locals.user?.username || 'GUEST'}`);

    if (!locals.user) {
      console.warn('[UserAdmin] No user in locals');
      return fail(401, { error: 'Not logged in' });
    }

    const hasPerm = hasPermission(locals.user, 'src/routes/svelteframe/useradmin/+page.svelte', 'W');
    console.log(`[UserAdmin] Permission check for 'W' on useradmin page: ${hasPerm}`);

    if (!hasPerm) {
      return fail(403, { error: 'Unauthorized' });
    }

    const formData = await request.formData();
    const publicKey = formData.get('publicKey') as string;
    console.log(`[UserAdmin] Received public key (length: ${publicKey?.length || 0})`);

    if (!publicKey) return fail(400, { error: 'Public key is required.' });

    const adminId = locals.user.username;
    const keyHash = crypto.createHash('sha256').update(publicKey).digest('hex').substring(0, 32);
    console.log(`[UserAdmin] Admin ID: ${adminId}, Key Hash: ${keyHash}`);

    let publicKeyToStore: any = publicKey;
    try {
      publicKeyToStore = JSON.parse(publicKey);
    } catch (e) {
      // If not JSON, store as is (legacy support or SPKI)
    }

    try {
      await withFileLock(ADMIN_KEYS_FILE, async () => {
        let adminKeys: any[] = [];
        if (existsSync(ADMIN_KEYS_FILE)) {
          adminKeys = JSON.parse(await fs.readFile(ADMIN_KEYS_FILE, 'utf-8'));
        }

        // Check if this exact key (same adminId + fingerprint) already exists
        const isDuplicate = adminKeys.some(k => k.adminId === adminId && k.keyHash === keyHash);
        if (!isDuplicate) {
          // Append — don't replace. This allows multiple keys per admin (one per device/origin).
          adminKeys.push({ adminId, publicKey: publicKeyToStore, keyHash });
        }

        console.log(`[UserAdmin] Attempting to write ${adminKeys.length} keys to: ${ADMIN_KEYS_FILE}`);
        await writeFileAtomic(ADMIN_KEYS_FILE, JSON.stringify(adminKeys, null, 2));
        console.log(`[UserAdmin] Successfully wrote admin-keys.json to disk.`);
      });

      return { success: true, message: 'Admin key registered successfully.' };
    } catch (e: any) {
      console.error('[UserAdmin] Failed to register admin key:', e);
      return fail(500, { error: e.message || 'Internal server error' });
    }
  },

  syncUserIndex: async ({ locals }) => {
    if (!locals.user || !hasPermission(locals.user, 'src/routes/svelteframe/useradmin/+page.svelte', 'W')) {
      return fail(403, { error: 'Unauthorized' });
    }

    try {
      console.log('[UserAdmin] syncUserIndex requested');
      const { syncIndexForAdmins } = await import('$routes/svelteframe/lib/server/user-index');
      await syncIndexForAdmins();
      return { success: true, message: 'Index scan triggered. If you have any decrypted emails, they are being re-indexed.' };
    } catch (e: any) {
      console.error('[UserAdmin] syncUserIndex failed:', e);
      return fail(500, { error: e.message });
    }
  },

  updateIndexEntry: async ({ request, locals }) => {
    if (!locals.user || !hasPermission(locals.user, 'src/routes/svelteframe/useradmin/+page.svelte', 'W')) {
      return fail(403, { error: 'Unauthorized' });
    }

    const formData = await request.formData();
    const email = formData.get('email') as string;
    const obfuscatedUsername = formData.get('obfuscatedUsername') as string;

    if (!email || !obfuscatedUsername) {
      return fail(400, { error: 'Missing email or obfuscatedUsername' });
    }

    try {
      const { updateUserIndex } = await import('$routes/svelteframe/lib/server/user-index');
      await updateUserIndex(email, obfuscatedUsername);
      return { success: true };
    } catch (e: any) {
      console.error('[UserAdmin] Failed to update index entry:', e);
      return fail(500, { error: e.message });
    }
  },

  resendVerification: async ({ request, url }) => {
    const data = await request.formData();
    const username = data.get('username') as string;
    const emailFromClient = data.get('email') as string | null;

    const user = await getUserByUsername(username);
    if (!user) {
      return fail(404, { error: 'User not found.' });
    }

    // Determine the actual recipient email.
    // If we have an email from the client, verify it matches the obfuscated username.
    let recipientEmail = username;
    if (emailFromClient && emailFromClient.includes('@')) {
      const computedId = getObfuscatedUsername(emailFromClient);
      if (computedId === username) {
        recipientEmail = emailFromClient;
        console.log(`[resendVerification] Using verified client-provided email for ${username}`);
      } else {
        console.warn(`[resendVerification] Client provided email ${emailFromClient} does not match ID ${username}`);
      }
    }

    const token = crypto.randomBytes(32).toString('hex');
    user.verificationToken = token;
    user.tokenTimestamp = Date.now();
    user.tokenConsumedTimestamp = undefined; // Clear previous consumption
    user.verified = false; // Reset verification status to allow fresh flow
    await saveUser(user);

    const verifyUrl = `${url.origin}/svelteframe/auth/verify-email?token=${token}#username=${recipientEmail}&displayName=${encodeURIComponent(user.displayName || '')}`;
    const result = await sendVerificationEmail(user, verifyUrl, recipientEmail);

    if (!result.success) {
      return fail(500, { error: result.error || 'Failed to send verification email.' });
    }

    return {
      success: true,
      message: (result as any).message || `Verification email resent to ${recipientEmail}.`
    } as any;
  }
};

import { promises as fs, existsSync } from 'fs';
import path from 'path';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { debugLog } from '../debug';
import crypto from 'node:crypto';
import { updateUserIndex } from './user-index';

export interface AclEntry {
  permission: 'R' | 'E' | 'W' | 'A' | 'D';
  path: string;
}

export interface DecryptedUserData {
  displayName: string;
  acl: AclEntry[];
  fullName?: string;
  email?: string;
  phone?: string;
  streetAddress?: string;
  zipCode?: string;
  city?: string;
  state?: string;
  siteData?: any;
}

export interface User {
  username: string;      // Obfuscated identifier (hash of email)
  email?: string;        // The actual email address (stored securely server-side)
  id?: string;           // UUID to prevent authenticator collisions on re-registration
  displayName?: string;
  name?: string;
  fullName?: string;
  siteData?: any;
  acl?: AclEntry[];
  credentials: any[];
  verified?: boolean;
  verificationToken?: string;
  tokenTimestamp?: number;
  tokenConsumedTimestamp?: number;
  registrationSessionToken?: string;
  registrationSessionTimestamp?: number;
  encryptedData?: string; // Base64 encoded string
  permissions?: {
    canEditHtml: boolean;
    canEditProps: boolean;
    canEditStyle: boolean;
    canEditSource: boolean;
  };

  // --- Zero-Knowledge Encrypted Data Blob (MEK-based) ---
  encryptedDataBlob?: string; // Base64 encoded encrypted data
  encryptedDataIV?: string; // Base64 encoded IV
  status?: string;        // Account status (Verified, Unverified, Disabled)

  preferences?: {
    keepMenuActive?: boolean;
    keepSidebarActive?: boolean;
    parsingDepth?: number;
    hasSeenWalkthrough?: boolean;
    theme?: 'dark' | 'light';
    voiceEditModel?: string;
    lastPushTarget?: string;
  };

  // Migration / Device Addition
  addDeviceToken?: string;
  addDeviceTokenTimestamp?: number;
  source?: 'self' | 'invited';
}

export function encodeUsernameForCookie(username: string): string {
  return Buffer.from(username).toString('base64url');
}

/**
 * Derives an obfuscated identifier for a user from their email address.
 * Format: prefix-hash (e.g. vsg-1a2b3c4d...)
 * @param email The user's email address.
 */
export function getObfuscatedUsername(email: string): string {
  const normalized = email.toLowerCase().trim();
  const [userPart, domainPart] = normalized.split('@');
  if (!userPart || !domainPart) return normalized;

  const prefix = userPart.charAt(0) + userPart.charAt(userPart.length - 1) + domainPart.charAt(0);
  const hash = crypto.createHash('sha256').update(normalized).digest('hex').substring(0, 16);
  return `${prefix}-${hash}`;
}

// --- CONSTANT: User Data Directory ---
const DATA_USERS_DIR = path.join(process.cwd(), 'data/users');

// (Internal getUserPath moved below to be exported)

export async function getUserByUsername(
  username: string,
): Promise<User | null> {
  // 1. Determine the expected obfuscated path
  const obfuscatedId = username.includes('@') ? getObfuscatedUsername(username) : username;
  let userPath = getUserPath(obfuscatedId);

  // 2. Migration Logic: If obfuscated file doesn't exist, check legacy
  if (!existsSync(userPath)) {
    if (username.includes('@')) {
      const legacyPath = path.join(DATA_USERS_DIR, `user-${username.toLowerCase()}.json`);
      if (existsSync(legacyPath)) {
        console.log(`[Auth] Migrating legacy user file: ${username} -> ${userPath}`);
        try {
          await fs.mkdir(DATA_USERS_DIR, { recursive: true });
          await fs.rename(legacyPath, userPath);

          const legacyKeysPath = path.join(DATA_USERS_DIR, `keys-${username.toLowerCase()}.json`);
          const newKeysPath = getUserKeysPath(obfuscatedId);
          if (existsSync(legacyKeysPath)) {
            await fs.rename(legacyKeysPath, newKeysPath);
          }
        } catch (e) {
          console.error(`[Auth] Migration failed for ${username}:`, e);
          userPath = legacyPath; // Fallback to reading legacy
        }
      } else {
        return null;
      }
    } else {
      return null;
    }
  }

  try {
    const userFile = await fs.readFile(userPath, 'utf-8');
    const user: User = JSON.parse(userFile);

    // Ensure internal username is also obfuscated
    if (user.username && user.username.includes('@')) {
      user.username = getObfuscatedUsername(user.username);
      await saveUser(user);
    }
    // ...

    if (user.credentials) {
      user.credentials = user.credentials.map((cred) => ({
        ...cred,
        credentialID: isoBase64URL.toBuffer(cred.credentialID),
        credentialPublicKey: Uint8Array.from(
          Object.values(cred.credentialPublicKey),
        ),
      }));
    }

    return user;
  } catch (error) {
    console.error(`[Auth] Error reading or parsing user ${username}:`, error);
    return null;
  }
}

/**
 * Finds a user by their unique ID.
 * Warning: This iterates through all active user files, so it may be slow for large user bases.
 * @param id The UUID of the user.
 */
export async function getUserById(id: string): Promise<User | null> {
  const { active } = await listUserFiles();
  for (const username of active) {
    const user = await getUserByUsername(username);
    if (user && user.id === id) {
      return user;
    }
  }
  return null;
}

export async function saveUser(user: User): Promise<void> {
  const needsObfuscation = user.username.includes('@');
  const email = needsObfuscation ? user.username : null;
  const id = needsObfuscation ? getObfuscatedUsername(user.username) : user.username;
  const userPath = path.join(DATA_USERS_DIR, `user-${id}.json`);

  if (email) {
    updateUserIndex(email, id).catch(err => console.error('[Auth] Failed to update user index:', err));
  }

  const userToSave = JSON.parse(JSON.stringify(user));
  if (needsObfuscation) {
    userToSave.username = id;
  }

  if (userToSave.credentials && userToSave.credentials.length > 0) {
    userToSave.credentials = user.credentials.map((cred) => {
      // ... (rest of credentials logic remains same)
      const finalCredentialID =
        typeof cred.credentialID === 'string'
          ? cred.credentialID
          : isoBase64URL.fromBuffer(cred.credentialID);

      const finalPublicKey =
        cred.credentialPublicKey instanceof Array
          ? cred.credentialPublicKey
          : Array.from(cred.credentialPublicKey);

      return {
        ...cred,
        credentialID: finalCredentialID,
        credentialPublicKey: finalPublicKey,
      };
    });
  }

  // Ensure directory exists
  await fs.mkdir(DATA_USERS_DIR, { recursive: true });

  const { writeFileAtomic, withFileLock } = await import('./file-utils');
  await withFileLock(`user:${id}`, async () => {
    await writeFileAtomic(userPath, JSON.stringify(userToSave, null, 2));
  });
}

// --- NEW: Helper functions to get paths (Internal but exported for admin actions) ---
// --- NEW: Helper functions to get paths (Internal but exported for admin actions) ---
export const getUserPath = (username: string) => {
  const id = username.includes('@') ? getObfuscatedUsername(username) : username;
  return path.join(DATA_USERS_DIR, `user-${id}.json`);
};
export const getUserKeysPath = (username: string) => {
  const id = username.includes('@') ? getObfuscatedUsername(username) : username;
  return path.join(DATA_USERS_DIR, `keys-${id}.json`);
};

// --- NEW: Helper function to list user files by status ---
/**
 * Scans the users directory and returns a list of active and disabled user files.
 * @returns An object with arrays of active and disabled usernames.
 */
export async function listUserFiles(): Promise<{
  active: string[];
  disabled: string[];
}> {
  try {
    if (!existsSync(DATA_USERS_DIR)) {
      return { active: [], disabled: [] };
    }
    const files = await fs.readdir(DATA_USERS_DIR);

    const activeFiles = files.filter(f => f.startsWith('user-') && f.endsWith('.json'));
    const disabledFiles = files.filter(f => f.startsWith('user-') && f.endsWith('.json.disabled'));

    const active = activeFiles.map(f => f.slice(5, -5));
    const disabled = disabledFiles.map(f => f.slice(5, -14)); // remove 'user-' and '.json.disabled'

    return { active, disabled };
  } catch (error) {
    console.error('Error listing user files:', error);
    return { active: [], disabled: [] };
  }
}

export async function getAllUsers() {
  const { active, disabled } = await listUserFiles();
  const allUsers: (User & { status: string })[] = [];

  const seen = new Set<string>();
  for (const username of active) {
    const user = await getUserByUsername(username);
    if (user && !seen.has(user.username)) {
      seen.add(user.username);
      allUsers.push({
        ...user,
        status: user.verified ? 'Verified' : 'Unverified',
      });
    }
  }

  for (const username of disabled) {
    try {
      const userPath = path.join(DATA_USERS_DIR, `user-${username}.json.disabled`);
      const userFile = await fs.readFile(userPath, 'utf-8');
      const user: User = JSON.parse(userFile);
      allUsers.push({ ...user, status: 'Disabled' });
    } catch (e) {
      console.error(`Could not read disabled user file for ${username}`, e);
    }
  }
  return allUsers;
}

export async function createUser(
  email: string,
  displayName: string,
): Promise<User> {
  const newUser: User = {
    username: getObfuscatedUsername(email),
    email,  // Store the actual email for secure retrieval
    id: crypto.randomUUID(), // Assign unique ID
    displayName,
    credentials: [],
    acl: [],
    verified: false,
  };
  await saveUser(newUser);
  // Also index the initial email
  updateUserIndex(email, newUser.username).catch(err => console.error('[Auth] Failed to index new user:', err));
  return newUser;
}

// --- Session Management ---
const SESSIONS_FILE = path.join(DATA_USERS_DIR, '../sessions.json');

interface SessionData {
  username: string;
  expiresAt: number;
  undoMarkers?: Record<string, string>; // store -> timestamp
}

// In-memory cache for performance, but allows reload from disk
let sessionsCache: Map<string, SessionData> | null = null;

async function loadSessions(): Promise<Map<string, SessionData>> {
  if (sessionsCache) return sessionsCache;

  try {
    const data = await fs.readFile(SESSIONS_FILE, 'utf-8');
    const parsed = JSON.parse(data);
    sessionsCache = new Map(Object.entries(parsed));
  } catch (error) {
    sessionsCache = new Map();
  }
  return sessionsCache;
}

async function saveSessions(): Promise<void> {
  if (!sessionsCache) return;
  const obj = Object.fromEntries(sessionsCache);
  const { writeFileAtomic, withFileLock } = await import('./file-utils');

  await withFileLock('sessions', async () => {
    await writeFileAtomic(SESSIONS_FILE, JSON.stringify(obj, null, 2));
  });
}

/**
 * Removes expired sessions from the sessions file to prevent it from growing indefinitely.
 */
export async function cleanupSessions(): Promise<void> {
  const sessions = await loadSessions();
  const now = Date.now();
  let modified = false;

  for (const [sessionId, data] of sessions.entries()) {
    if (now > data.expiresAt) {
      sessions.delete(sessionId);
      modified = true;
    }
  }

  if (modified) {
    debugLog(`[cleanupSessions] Removed expired sessions. Remaining: ${sessions.size}`);
    await saveSessions();
  }
}

export async function createSession(username: string): Promise<string> {
  const sessionId = crypto.randomUUID();
  const sessions = await loadSessions();

  sessions.set(sessionId, {
    username,
    expiresAt: Date.now() + (24 * 60 * 60 * 1000) // 24 hours
  });

  await saveSessions();
  return sessionId;
}

export async function getSession(sessionId: string): Promise<{ username: string } | undefined> {
  // Always ensure cache is loaded
  const sessions = await loadSessions();
  const session = sessions.get(sessionId);

  if (!session) return undefined;

  // Check expiration
  if (Date.now() > session.expiresAt) {
    sessions.delete(sessionId);
    saveSessions().catch(console.error); // Fire and forget cleanup
    return undefined;
  }

  return { username: session.username };
}

/**
 * Updates the undo marker for a specific store in the session.
 */
export async function setSessionUndoMarker(sessionId: string, store: string, timestamp: string | null): Promise<void> {
  const sessions = await loadSessions();
  const session = sessions.get(sessionId);
  if (!session) return;

  if (!session.undoMarkers) session.undoMarkers = {};
  if (timestamp) {
    session.undoMarkers[store] = timestamp;
  } else {
    delete session.undoMarkers[store];
  }

  await saveSessions();
}

/**
 * Retrieves the current undo marker for a specific store in the session.
 */
export async function getSessionUndoMarker(sessionId: string, store: string): Promise<string | undefined> {
  const sessions = await loadSessions();
  const session = sessions.get(sessionId);
  return session?.undoMarkers?.[store];
}

// --- Encrypted Data Blob Management ---

/**
 * Save encrypted data blob for a user.
 * 
 * @param username - The user's email/username
 * @param encryptedData - Base64 encoded encrypted data
 * @param iv - Base64 encoded IV
 */
export async function saveEncryptedData(
  username: string,
  encryptedData: string,
  iv: string
): Promise<void> {
  const user = await getUserByUsername(username);
  if (!user) throw new Error('User not found');

  user.encryptedDataBlob = encryptedData;
  user.encryptedDataIV = iv;

  await saveUser(user);
}


/**
 * Get encrypted data blob for a user.
 * 
 * @param username - The user's email/username
 * @returns Object with encrypted data and IV, or null if not found
 */
export async function getEncryptedData(
  username: string
): Promise<{ encryptedData: string; iv: string } | null> {
  const user = await getUserByUsername(username);
  if (!user || !user.encryptedDataBlob || !user.encryptedDataIV) {
    return null;
  }

  return {
    encryptedData: user.encryptedDataBlob,
    iv: user.encryptedDataIV,
  };
}

/**
 * Checks if a user has a recovery password wrapper.
 */
export async function hasRecoveryPassword(username: string): Promise<boolean> {
  const { getKeyWrappers } = await import('./key-wrappers');
  const wrappers = await getKeyWrappers(username);
  return wrappers.some((w) => w.type === 'RECOVERY_PASSWORD');
}

/**
 * Checks if a user has a specific permission for a path.
 * Supports hierarchical path inheritance and Admin ('A') override for 'W' and 'R'.
 */
export function hasPermission(
  user: User,
  targetPath: string,
  requiredPermission: 'R' | 'W' | 'A' | 'D' | 'E'
): boolean {
  if (!user?.acl) return false;

  const normalize = (p: string) => {
    let norm = p.replace(/\\/g, '/');
    if (norm.startsWith('src/')) norm = norm.substring(3);
    if (!norm.startsWith('/')) norm = '/' + norm;
    return norm;
  };

  const normalizedTargetPath = normalize(targetPath);
  let hasRead = false;
  let hasEditor = false;
  let hasWrite = false;
  let hasAdmin = false;

  // 1. Check for Deny (D) overrides first
  for (const acl of user.acl) {
    if (acl.permission !== 'D') continue;
    const normalizedAclPath = normalize(acl.path);
    const isDirectoryRule = normalizedAclPath.endsWith('/');
    if (isDirectoryRule) {
      if (normalizedTargetPath.startsWith(normalizedAclPath)) return false;
    } else {
      if (normalizedTargetPath === normalizedAclPath) return false;
    }
  }

  // 2. Check for matching rules
  for (const acl of user.acl) {
    const normalizedAclPath = normalize(acl.path);
    const isDirectoryRule = normalizedAclPath.endsWith('/');
    let match = false;

    if (isDirectoryRule) {
      if (normalizedTargetPath.startsWith(normalizedAclPath)) match = true;
    } else {
      if (normalizedTargetPath === normalizedAclPath) match = true;
    }

    if (match) {
      if (acl.permission === 'A') {
        hasAdmin = true;
        hasWrite = true;
        hasEditor = true;
        hasRead = true;
      } else if (acl.permission === 'W') {
        hasWrite = true;
        hasEditor = true;
        hasRead = true;
      } else if (acl.permission === 'E') {
        hasEditor = true;
        hasRead = true;
      } else if (acl.permission === 'R') {
        hasRead = true;
      }
    }
  }

  if (requiredPermission === 'A') return hasAdmin;
  if (requiredPermission === 'W') return hasWrite || hasAdmin;
  if (requiredPermission === 'E') return hasWrite || hasEditor || hasAdmin;
  if (requiredPermission === 'R') return hasWrite || hasEditor || hasRead || hasAdmin;
  if (requiredPermission === 'D') return false; // D is used for filtering, not requested directly

  return false;
}

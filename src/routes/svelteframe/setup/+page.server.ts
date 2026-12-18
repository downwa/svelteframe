import type { PageServerLoad } from './$types';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const CONFIRMATION_FILE = '0-SvelteFrame-Admin.confirm';
const CONFIG_FLAG_FILE = '.svelteframe-configured';

export const load: PageServerLoad = (async ({ cookies, url }) => {
  // Check if session cookie exists
  const session = cookies.get('svelteframe_setup_session');
  let key = '';
  const filePath = path.resolve(CONFIRMATION_FILE);
  const fileExists = fs.existsSync(filePath);

  if (!session && !fileExists) {
    console.log('Generating admin confirmation key...');
    key = crypto.randomBytes(24).toString('hex');
    const content = `Admin confirmation key: ${key}`;
    fs.writeFileSync(filePath, content);
    console.log('--- ADMIN CONFIRMATION KEY GENERATED ---');
    console.log(`KEY: ${key}`);
    console.log('-----------------------------------------');
  } else if (fileExists) {
    // If we have a file, extract the key for hashing/comparison
    const content = fs.readFileSync(filePath, 'utf-8');
    const match = content.match(/Admin confirmation key: (.*)/);
    if (match) key = match[1];
  }

  const currentKeyHash = key ? crypto.createHash('sha256').update(key).digest('hex') : '';
  const isConfigured = fs.existsSync(path.resolve(CONFIG_FLAG_FILE));

  // Read existing .env for pre-filling
  const envPath = path.resolve('.env');
  const env: Record<string, string> = {};
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, 'utf-8').split('\n');
    for (const line of lines) {
      const match = line.match(/^\s*([\w]+)\s*=\s*["']?(.*?)["']?\s*$/);
      if (match) {
        env[match[1]] = match[2];
      }
    }
  }

  // The auth action deletes the confirmation file after a successful
  // upload, so "session cookie present + file gone" also means the
  // operator already authenticated. Without this, a dev-server restart
  // (triggered by integration file writes) reloading the wizard between
  // auth and save would strand the operator at the upload step with no
  // file left to upload.
  const isAuthenticated =
    session === currentKeyHash || (!fileExists && !!session);

  return {
    key: JSON.stringify({ key }),
    env,
    isAuthenticated,
    isConfigured,
    projectRoot: process.cwd(),
    // The address this wizard was actually reached at, so the client can
    // seed ORIGIN/RPID defaults from it without mutating its config
    // object after mount (see the note in +page.svelte onMount).
    requestOrigin: url.origin,
    requestHostname: url.hostname,
    requestPort: url.port || (url.protocol === 'https:' ? '443' : '80')
  };
}) satisfies PageServerLoad;

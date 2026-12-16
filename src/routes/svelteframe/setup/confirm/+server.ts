import { json, type RequestHandler } from '@sveltejs/kit';
import fs from 'fs';
import path from 'path';
import crypto from 'node:crypto'; // Use Node.js crypto
import { mergeFile } from '../merge-helper';
import { createAdminUser } from '$routes/svelteframe/lib/server/startup';
import { writeFileAtomicSync } from '$routes/svelteframe/lib/server/file-utils';

const CONFIRMATION_FILE = '0-SvelteFrame-Admin.confirm';

// Helper to copy directory recursively
async function copyDir(src: string, dest: string) {
  if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
  const entries = await fs.promises.readdir(src, { withFileTypes: true });

  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);

    if (entry.isDirectory()) {
      await copyDir(srcPath, destPath);
    } else {
      await fs.promises.copyFile(srcPath, destPath);
    }
  }
}

function ensureEnvVar(env: string, key: string, value: string): string {
  if (value === undefined || value === null) return env;

  const pattern = new RegExp(`^${key}=.*$`, 'm');
  const newLine = `${key}="${value}"`;

  if (env.match(pattern)) {
    // Replace existing variable
    return env.replace(pattern, newLine);
  }

  // Append new variable
  if (env.length && !env.endsWith('\n')) env += '\n';
  env += `${newLine}\n`;
  return env;
}

function addValuesToEnv(vars: Record<string, string>) {
  const envPath = path.resolve('.env');
  let env = '';
  if (fs.existsSync(envPath)) {
    env = fs.readFileSync(envPath, 'utf-8');
  }

  for (const [key, value] of Object.entries(vars)) {
    env = ensureEnvVar(env, key, value);
  }

  // Atomic write to prevent corruption
  writeFileAtomicSync(envPath, env, 'utf-8');
}

export const POST: RequestHandler = async ({ request, cookies }) => {
  console.log('[Setup API] Received POST request');
  const data = await request.formData();
  const action = data.get('action')?.toString() || 'legacy';
  console.log('[Setup API] Action:', action);

  if (action === 'auth') {
    const uploaded = data.get('file');
    if (!uploaded || !(uploaded instanceof File)) {
      return json({ message: 'Missing or invalid confirmation file (check form data)' }, { status: 400 });
    }

    const confirmationPath = path.resolve(CONFIRMATION_FILE);
    if (!fs.existsSync(confirmationPath)) {
      return json({ message: `Confirmation file not found on server at: ${confirmationPath}` }, { status: 500 });
    }

    const uploadedContent = Buffer.from(await uploaded.arrayBuffer()).toString('utf-8').trim();
    const originalContent = fs.readFileSync(confirmationPath, 'utf-8').trim();

    // Extract key: "Admin confirmation key: <key>"
    const uploadedKeyMatch = uploadedContent.match(/Admin confirmation key: (.*)/);
    const originalKeyMatch = originalContent.match(/Admin confirmation key: (.*)/);

    const uploadedKey = uploadedKeyMatch ? uploadedKeyMatch[1].trim() : uploadedContent;
    const originalKey = originalKeyMatch ? originalKeyMatch[1].trim() : originalContent;

    console.log(`[Setup API] Auth: comparing keys...`);
    if (uploadedKey !== originalKey || !originalKey) {
      console.log(`[Setup API] Auth: MISMATCH!`);
      console.log(`[Setup API] Uploaded Key: "${uploadedKey}" (len: ${uploadedKey.length})`);
      console.log(`[Setup API] Original Key: "${originalKey}" (len: ${originalKey.length})`);
      return json({
        message: 'Key mismatch or empty key.',
        debug: { uploadedKeyLen: uploadedKey.length, originalKeyLen: originalKey.length }
      }, { status: 400 });
    }

    // Auth successful, set session cookie tied to the key hash
    console.log('[Setup API] Auth: SUCCESS. Hashing key and setting cookie...');
    const keyHash = crypto.createHash('sha256').update(originalKey).digest('hex');
    cookies.set('svelteframe_setup_session', keyHash, {
      path: '/svelteframe',
      httpOnly: true,
      sameSite: 'strict',
      maxAge: 60 * 60 * 2 // 2 hours
    });

    // Remove the confirmation file
    console.log('[Setup API] Auth: deleting confirmation file...');
    try {
      fs.unlinkSync(confirmationPath);
      console.log(`[Setup] Deleted confirmation file: ${CONFIRMATION_FILE}`);
    } catch (e: any) {
      console.warn(`[Setup] Could not delete confirmation file: ${e.message}`);
    }

    return json({ success: true, message: 'Authenticated' });
  }

  // Actions below require authentication
  const session = cookies.get('svelteframe_setup_session');
  if (!session && action !== 'legacy') {
    return json({ message: 'Session expired or unauthorized' }, { status: 401 });
  }

  if (action === 'save' || action === 'legacy') {
    // Final cleanup of confirmation file if it exists
    const confirmationPath = path.resolve(CONFIRMATION_FILE);
    if (fs.existsSync(confirmationPath)) {
      try { fs.unlinkSync(confirmationPath); } catch (_) { }
    }

    const varsToAdd: Record<string, string> = {};
    const keys = [
      'ADMINUSER',
      'MAIL_SERVER',
      'MAIL_PORT',
      'MAIL_USER',
      'MAIL_PASS',
      'EMAIL_FROM_ADDRESS',
      'ADMIN_DISPLAY_NAME',
      'RPID',
      'ORIGINPORT',
      'ORIGIN',
      'PUBLIC_CKEDITOR_LICENSE_KEY',
      'NODE_ENV',
      'PUBLIC_TURNSTILE_SITE_KEY',
      'TURNSTILE_SECRET_KEY',
      'BREVO_API_KEY',
      'BREVO_SMTP_KEY',
      'MSGRAPH_SECRET',
      'MSGRAPH_APPID',
      'MSGRAPH_TENID',
      'OPENROUTER_API_KEY',
      'PUBLIC_SITE_URL',
      'PUBLIC_SITE_NAME',
      'EMAIL_FROM_NAME',
      'PUBLIC_APP_NAME'
    ];

    for (const key of keys) {
      const val = data.get(key);
      if (val !== null) {
        varsToAdd[key] = val.toString().trim();
      }
    }

    // NEW: Create flag file FIRST to ensure it exists before server restart
    fs.writeFileSync('.svelteframe-configured', 'true');
    console.log('[Setup API] Config flag written.');

    // Create admin first
    const verifyUrl = await createAdminUser();

    // Schedule .env write for AFTER returning the response, to avoid breaking the client connection
    setTimeout(() => {
      addValuesToEnv(varsToAdd);
      console.log('[Setup API] .env updated. Restarting soon...');
    }, 1000);

    return json({
      success: true,
      message: 'Configuration saved and admin creation initiated.',
      verifyUrl
    });
  }

  if (action === 'integrate') {
    const targetPath = data.get('targetPath')?.toString();
    const absoluteTarget = targetPath
      ? (path.isAbsolute(targetPath) ? targetPath : path.resolve(targetPath))
      : process.cwd();

    if (!fs.existsSync(absoluteTarget))
      return json({ message: 'Target directory not found' }, { status: 404 });

    // Preview changes for root files
    const rootFiles = [
      'package.json',
      'hooks.server.ts',
      'tsconfig.json',
      'vite.config.ts',
      'tailwind.config.js'
    ];
    const results = [];

    for (const file of rootFiles) {
      const srcPath = path.resolve(file);
      if (fs.existsSync(srcPath)) {
        const res = await mergeFile(srcPath, absoluteTarget, file);
        results.push(res);
      }
    }

    const routesPath = path.join(absoluteTarget, 'src/routes');
    const otherRoutes: string[] = [];
    if (fs.existsSync(routesPath)) {
      const entries = fs.readdirSync(routesPath);
      for (const entry of entries) {
        if (entry !== 'svelteframe' && fs.statSync(path.join(routesPath, entry)).isDirectory()) {
          otherRoutes.push(entry);
        }
      }
    }

    return json({ success: true, results, otherRoutes });
  }

  if (action === 'apply-integration') {
    const targetPath = data.get('targetPath')?.toString();
    const approvedFiles = JSON.parse(data.get('approvedFiles')?.toString() || '[]');
    const cleanInstall = data.get('cleanInstall') === 'true';

    const absoluteTarget = targetPath
      ? (path.isAbsolute(targetPath) ? targetPath : path.resolve(targetPath))
      : process.cwd();

    if (cleanInstall && absoluteTarget === process.cwd()) {
      return json({ message: 'Clean Install is not allowed when target is the current project root.' }, { status: 400 });
    }

    if (cleanInstall) {
      console.log(`[API] Cleaning target directory (protecting .git): ${absoluteTarget}`);
      const entries = fs.readdirSync(absoluteTarget);
      for (const entry of entries) {
        if (entry === '.git' || entry === 'README.svelteframe.md' || entry === 'DEVELOPMENT.svelteframe.md') {
          console.log(`[API] Skipping protected path: ${entry}`);
          continue;
        }
        const entryPath = path.join(absoluteTarget, entry);
        try {
          if (fs.statSync(entryPath).isDirectory()) {
            console.log(`[API] Deleting directory: ${entry}`);
            fs.rmSync(entryPath, { recursive: true, force: true });
          } else {
            console.log(`[API] Deleting file: ${entry}`);
            fs.unlinkSync(entryPath);
          }
        } catch (e) {
          console.warn(`[API] Error removing ${entry}:`, e);
        }
      }
    }

    // 1. Copy routes/svelteframe
    await copyDir('src/routes/svelteframe', path.join(absoluteTarget, 'src/routes/svelteframe'));

    // 2. Copy shared libs
    await copyDir('src/lib/portal-actions', path.join(absoluteTarget, 'src/lib/portal-actions'));

    // 2.2 Ensure src/lib/authExceptions.ts exists (copying default template if missing)
    const targetAuthExceptions = path.join(absoluteTarget, 'src/lib/authExceptions.ts');
    if (!fs.existsSync(targetAuthExceptions)) {
      const defaultTemplatePath = path.resolve('src/routes/svelteframe/lib/authExceptions.ts');
      if (fs.existsSync(defaultTemplatePath)) {
        const destLibDir = path.dirname(targetAuthExceptions);
        if (!fs.existsSync(destLibDir)) fs.mkdirSync(destLibDir, { recursive: true });
        fs.copyFileSync(defaultTemplatePath, targetAuthExceptions);
        console.log('[Setup API] Generated default src/lib/authExceptions.ts');
      }
    }

    // 2.5 Copy framework static assets to project static folder
    const frameworkStatic = 'src/routes/svelteframe/static';
    if (fs.existsSync(frameworkStatic)) {
      await copyDir(frameworkStatic, path.join(absoluteTarget, 'static/svelteframe'));
    }

    // 3. Apply approved merges
    for (const fileResult of approvedFiles) {
      if (fileResult.diff && fileResult.status === 'merged') {
        fs.writeFileSync(path.join(absoluteTarget, fileResult.file), fileResult.diff);
      } else if (fileResult.status === 'new') {
        const srcPath = path.resolve(fileResult.file);
        fs.copyFileSync(srcPath, path.join(absoluteTarget, fileResult.file));
      }
    }

    // 4. Copy SvelteFrame Documentation
    const docs = ['README.svelteframe.md', 'DEVELOPMENT.svelteframe.md'];
    for (const doc of docs) {
      const srcDoc = path.join('src/routes/svelteframe', doc);
      if (fs.existsSync(srcDoc)) {
        fs.copyFileSync(srcDoc, path.join(absoluteTarget, doc));
      }
    }

    return json({ success: true, message: 'Integration complete!' });
  }

  return json({ message: 'Invalid action' }, { status: 400 });
};

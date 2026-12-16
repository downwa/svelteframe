import { env } from '$env/dynamic/private';
import { createHmac, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Token format: base64url(payload) + "." + base64url(hmac-sha256)
 * This is a simple signed token, not a full JWT — no external dependencies.
 */

const SECRET_FILE = 'data/sso-secret.key';

function getOrCreateSecret(): string {
  const paths = [
    join(process.cwd(), SECRET_FILE),
    join(process.cwd(), 'site', SECRET_FILE),
  ];

  for (const p of paths) {
    if (existsSync(p)) {
      return readFileSync(p, 'utf-8').trim();
    }
  }

  // Check env var first
  const envSecret = env.SSO_SECRET;
  if (envSecret) return envSecret;

  // Generate and persist a new secret
  const secret = randomBytes(32).toString('hex');
  const target = paths[0];
  mkdirSync(join(target, '..'), { recursive: true });
  writeFileSync(target, secret, { mode: 0o600 });
  console.log('[sso] Generated new SSO secret at', target);
  return secret;
}

let _secret: string | null = null;

function getSecret(): string {
  if (!_secret) _secret = getOrCreateSecret();
  return _secret;
}

function base64url(buf: Buffer): string {
  return buf.toString('base64url');
}

function base64urlDecode(s: string): Buffer {
  return Buffer.from(s, 'base64url');
}

export interface SsoTokenPayload {
  sub: string;        // username (obfuscated)
  displayName: string;
  email: string | null;
  siteAccess: boolean;
  siteId: string | null;
  iat: number;        // issued at (unix seconds)
  exp: number;        // expiry (unix seconds)
}

export async function signSsoToken(payload: SsoTokenPayload): Promise<string> {
  const secret = getSecret();
  const payloadJson = JSON.stringify(payload);
  const payloadB64 = base64url(Buffer.from(payloadJson, 'utf-8'));

  const hmac = createHmac('sha256', secret);
  hmac.update(payloadB64);
  const sig = base64url(hmac.digest());

  return `${payloadB64}.${sig}`;
}

export function verifySsoToken(token: string): SsoTokenPayload | null {
  try {
    const secret = getSecret();
    const [payloadB64, sig] = token.split('.');
    if (!payloadB64 || !sig) return null;

    // Verify signature
    const hmac = createHmac('sha256', secret);
    hmac.update(payloadB64);
    const expectedSig = base64url(hmac.digest());

    if (sig !== expectedSig) return null;

    // Decode payload
    const payloadJson = base64urlDecode(payloadB64).toString('utf-8');
    const payload = JSON.parse(payloadJson) as SsoTokenPayload;

    // Check expiry
    if (Date.now() / 1000 > payload.exp) return null;

    return payload;
  } catch {
    return null;
  }
}

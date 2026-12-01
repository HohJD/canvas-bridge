import crypto from 'node:crypto';

/**
 * Authenticated encryption (AES-256-GCM) for everything this server hands out:
 * OAuth client IDs, sign-in forms, authorization codes, access and refresh tokens.
 *
 * Nothing is stored server-side. A person's Canvas address and token live only inside
 * these sealed strings, which Claude keeps for their connection. Without SEAL_KEY they
 * cannot be read or forged. Each kind of string uses its own "purpose" as associated data,
 * so one kind can never be replayed as another (a refresh token is not an access token).
 */

export type Purpose = 'client' | 'pending' | 'code' | 'access' | 'refresh';

const VERSION = 'v1';

function keys(): Buffer[] {
  const decode = (name: string, required: boolean): Buffer | null => {
    const raw = process.env[name];
    if (!raw) {
      if (required) throw new Error(`${name} is not set. Generate one with: openssl rand -base64 32`);
      return null;
    }
    const key = Buffer.from(raw, 'base64');
    if (key.length !== 32) throw new Error(`${name} must be 32 bytes, base64-encoded`);
    return key;
  };
  // SEAL_KEY seals new strings; SEAL_KEY_PREVIOUS (optional) still opens old ones during a key rotation.
  return [decode('SEAL_KEY', true)!, decode('SEAL_KEY_PREVIOUS', false)].filter((k): k is Buffer => k !== null);
}

const aad = (purpose: Purpose) => Buffer.from(`canvas-connector:${VERSION}:${purpose}`);

export function seal(purpose: Purpose, data: Record<string, unknown>, ttlSeconds?: number): string {
  const body = { ...data, ...(ttlSeconds ? { exp: Math.floor(Date.now() / 1000) + ttlSeconds } : {}) };
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keys()[0], iv);
  cipher.setAAD(aad(purpose));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(body), 'utf8'), cipher.final()]);
  return `${VERSION}.${Buffer.concat([iv, ciphertext, cipher.getAuthTag()]).toString('base64url')}`;
}

/** Returns the sealed data, or null if it is malformed, tampered with, of another purpose, or expired. */
export function open<T extends Record<string, unknown>>(purpose: Purpose, token: unknown): (T & { exp?: number }) | null {
  if (typeof token !== 'string' || token.length > 8192 || !token.startsWith(`${VERSION}.`)) return null;
  const raw = Buffer.from(token.slice(VERSION.length + 1), 'base64url');
  if (raw.length < 12 + 16 + 2) return null;
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(raw.length - 16);
  const ciphertext = raw.subarray(12, raw.length - 16);
  for (const key of keys()) {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAAD(aad(purpose));
      decipher.setAuthTag(tag);
      const data = JSON.parse(Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8'));
      if (typeof data !== 'object' || data === null) return null;
      if (typeof data.exp === 'number' && data.exp < Date.now() / 1000) return null;
      return data;
    } catch {
      // wrong key or tampered: try the next key
    }
  }
  return null;
}

/** Short stable fingerprint used to bind codes and tokens to the client that requested them. */
export function fingerprint(value: string): string {
  return crypto.createHash('sha256').update(value).digest('base64url').slice(0, 22);
}

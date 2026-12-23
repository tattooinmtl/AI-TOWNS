import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';

const SESSION_COOKIE = 'ai_towns_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

function getMasterKey(): Buffer {
  const explicit = process.env.APP_ENCRYPTION_SECRET?.trim();
  if (explicit && explicit.length >= 16) {
    return createHash('sha256').update(explicit).digest();
  }
  if (process.env.VERCEL) {
    throw new Error(
      'APP_ENCRYPTION_SECRET is not set (or shorter than 16 chars) in the serverless environment. ' +
        'Set it in the Vercel project env — a strong random value — before using auth or the key vault.',
    );
  }
  const devFallback =
    process.env.APP_ENCRYPTION_SECRET?.trim() ||
    'ai-towns-local-dev-only-secret-key-do-not-use-in-prod';
  return createHash('sha256').update(devFallback).digest();
}

/**
 * Hashes a user password with scrypt + 16-byte random salt.
 */
export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, hexHash] = storedHash.split(':');
  if (!salt || !hexHash) return false;
  const expected = Buffer.from(hexHash, 'hex');
  const actual = scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return timingSafeEqual(expected, actual);
}

/**
 * Encrypts a user's personal API key using AES-256-GCM before storing in SQL.
 */
export function encryptSecret(plaintext: string): string {
  const key = getMasterKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`;
}

export function decryptSecret(payload: string): string {
  const [ivB64, tagB64, dataB64] = payload.split('.');
  if (!ivB64 || !tagB64 || !dataB64) throw new Error('Invalid encrypted secret format');
  const key = getMasterKey();
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function maskApiKey(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length <= 6) return '••••••';
  return `${trimmed.slice(0, 3)}••••${trimmed.slice(-4)}`;
}

export interface SessionUser {
  userId: number;
  username: string;
}

export function createSessionToken(user: SessionUser): string {
  const payload = Buffer.from(
    JSON.stringify({
      uid: user.userId,
      usr: user.username,
      exp: Date.now() + SESSION_TTL_MS,
    }),
    'utf8',
  ).toString('base64url');

  const sig = createHmac('sha256', getMasterKey()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): SessionUser | null {
  if (!token) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;

  const expectedSig = createHmac('sha256', getMasterKey()).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid?: number;
      usr?: string;
      exp?: number;
    };
    if (!parsed.uid || !parsed.usr || !parsed.exp || parsed.exp < Date.now()) return null;
    return { userId: Number(parsed.uid), username: String(parsed.usr) };
  } catch {
    return null;
  }
}

export function getSessionFromRequest(request: Request): SessionUser | null {
  const authHeader = request.headers.get('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    const user = verifySessionToken(authHeader.slice(7).trim());
    if (user) return user;
  }

  const cookieHeader = request.headers.get('cookie') ?? '';
  for (const part of cookieHeader.split(';')) {
    const [rawName, ...rest] = part.trim().split('=');
    if (rawName === SESSION_COOKIE) {
      return verifySessionToken(decodeURIComponent(rest.join('=')));
    }
  }
  return null;
}

export function makeSessionCookieHeader(token: string, requestUrl: string): string {
  const isSecure = requestUrl.startsWith('https://');
  const maxAge = Math.floor(SESSION_TTL_MS / 1000);
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isSecure ? '; Secure' : ''}`;
}

export function makeClearSessionCookieHeader(requestUrl: string): string {
  const isSecure = requestUrl.startsWith('https://');
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isSecure ? '; Secure' : ''}`;
}

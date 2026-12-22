import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { config } from '../config.ts';
import { getDb } from '../db.ts';
import { HttpError } from '../types.ts';

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  role: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

const SCRYPT_KEYLEN = 64;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function signPayload(payloadB64: string): string {
  return crypto
    .createHmac('sha256', config.sessionSecret)
    .update(payloadB64)
    .digest('base64url');
}

export function createSessionToken(userId: number): string {
  const payload = JSON.stringify({
    uid: userId,
    exp: Date.now() + config.sessionMaxAgeMs,
  });
  const payloadB64 = Buffer.from(payload, 'utf8').toString('base64url');
  const sig = signPayload(payloadB64);
  return `${payloadB64}.${sig}`;
}

export function verifySessionToken(token: string): { uid: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  const expectedSig = signPayload(payloadB64);
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const data = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      uid: number;
      exp: number;
    };
    if (typeof data.uid !== 'number' || typeof data.exp !== 'number') return null;
    if (Date.now() > data.exp) return null;
    return { uid: data.uid };
  } catch {
    return null;
  }
}

export function parseCookies(header?: string): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    cookies[key] = decodeURIComponent(value);
  }
  return cookies;
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(config.cookieName, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    maxAge: config.sessionMaxAgeMs,
    path: config.basePath || '/',
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(config.cookieName, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    path: config.basePath || '/',
  });
}

export function resolveProxyAuthUser(req: Request): AuthUser | null {
  if (!config.trustProxyAuth) return null;
  const rawEmail = String(req.headers['x-auth-user-email'] || '').trim().toLowerCase();
  if (!rawEmail || !rawEmail.includes('@')) return null;

  const rawName = String(req.headers['x-auth-user-name'] || '').trim() || rawEmail.split('@')[0];
  const rawRole = String(req.headers['x-auth-user-role'] || '').trim().toLowerCase() || 'admin';
  const db = getDb();

  let user = db
    .prepare('SELECT id, email, name, role FROM users WHERE email = ?')
    .get(rawEmail) as AuthUser | undefined;

  if (!user) {
    const unusableHash = hashPassword(crypto.randomBytes(32).toString('hex'));
    const info = db
      .prepare('INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, ?)')
      .run(rawEmail, rawName, unusableHash, rawRole);
    user = { id: Number(info.lastInsertRowid), email: rawEmail, name: rawName, role: rawRole };
  } else if (user.role !== rawRole || user.name !== rawName) {
    db.prepare('UPDATE users SET name = ?, role = ? WHERE id = ?').run(rawName, rawRole, user.id);
    user = { ...user, name: rawName, role: rawRole };
  }

  return user;
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const proxyUser = resolveProxyAuthUser(req);
  if (proxyUser) {
    req.user = proxyUser;
    return next();
  }

  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[config.cookieName];
  if (!token) {
    return next(new HttpError(401, 'Authentication required'));
  }
  const verified = verifySessionToken(token);
  if (!verified) {
    return next(new HttpError(401, 'Session expired or invalid'));
  }
  const user = getDb()
    .prepare('SELECT id, email, name, role FROM users WHERE id = ?')
    .get(verified.uid) as AuthUser | undefined;
  if (!user) {
    return next(new HttpError(401, 'User account not found'));
  }
  req.user = user;
  next();
}

// Simple in-memory rate limiter for auth endpoints (per IP)
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function authRateLimit(maxAttempts = 15, windowMs = 15 * 60 * 1000) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (bucket.count >= maxAttempts) {
      res.status(429).json({ error: 'Too many authentication attempts. Please try again later.' });
      return;
    }
    bucket.count += 1;
    next();
  };
}

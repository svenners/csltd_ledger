import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.ts';
import {
  authRateLimit,
  clearSessionCookie,
  createSessionToken,
  hashPassword,
  parseCookies,
  resolveProxyAuthUser,
  setSessionCookie,
  verifyPassword,
  verifySessionToken,
} from '../middleware/auth.ts';
import { config } from '../config.ts';
import { HttpError } from '../types.ts';

export const authRouter = Router();

const setupSchema = z.object({
  email: z.string().email().max(255),
  name: z.string().trim().min(1).max(120),
  password: z.string().min(10, 'Password must be at least 10 characters').max(200),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

authRouter.get('/status', (req, res) => {
  const db = getDb();
  const proxyUser = resolveProxyAuthUser(req);
  if (proxyUser) {
    res.json({
      needsSetup: false,
      authenticated: true,
      user: proxyUser,
      features: {
        pdfAiEnabled: Boolean(config.geminiApiKey),
      },
    });
    return;
  }

  const userCount = (db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c;
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[config.cookieName];
  let user: { id: number; email: string; name: string; role: string } | null = null;
  if (token) {
    const verified = verifySessionToken(token);
    if (verified) {
      user =
        (db
          .prepare('SELECT id, email, name, role FROM users WHERE id = ?')
          .get(verified.uid) as typeof user) ?? null;
    }
  }
  res.json({
    needsSetup: userCount === 0,
    authenticated: Boolean(user),
    user,
    features: {
      pdfAiEnabled: Boolean(config.geminiApiKey),
    },
  });
});

authRouter.post('/setup', authRateLimit(10), (req, res, next) => {
  try {
    const db = getDb();
    const userCount = (db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c;
    if (userCount > 0) {
      throw new HttpError(409, 'Initial setup has already been completed. Please sign in.');
    }
    const parsed = setupSchema.parse(req.body);
    const passwordHash = hashPassword(parsed.password);
    const info = db
      .prepare('INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, ?)')
      .run(parsed.email.trim().toLowerCase(), parsed.name, passwordHash, 'admin');
    const userId = Number(info.lastInsertRowid);
    const token = createSessionToken(userId);
    setSessionCookie(res, token);
    res.status(201).json({
      user: { id: userId, email: parsed.email.trim().toLowerCase(), name: parsed.name, role: 'admin' },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', authRateLimit(15), (req, res, next) => {
  try {
    const parsed = loginSchema.parse(req.body);
    const db = getDb();
    const row = db
      .prepare('SELECT id, email, name, role, password_hash FROM users WHERE email = ?')
      .get(parsed.email.trim().toLowerCase()) as
      | { id: number; email: string; name: string; role: string; password_hash: string }
      | undefined;

    if (!row || !verifyPassword(parsed.password, row.password_hash)) {
      throw new HttpError(401, 'Invalid email or password.');
    }

    const token = createSessionToken(row.id);
    setSessionCookie(res, token);
    res.json({
      user: { id: row.id, email: row.email, name: row.name, role: row.role },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({
    success: true,
    redirectTo: config.trustProxyAuth ? '/logout' : undefined,
  });
});

import crypto from 'crypto';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config();

const isProd = process.env.NODE_ENV === 'production';

// Use explicit SESSION_SECRET in production; fallback to ephemeral CSPRNG secret if unset.
let sessionSecret = process.env.SESSION_SECRET?.trim() || '';
if (!sessionSecret) {
  sessionSecret = crypto.randomBytes(32).toString('hex');
  if (isProd) {
    console.warn(
      '[config] WARNING: SESSION_SECRET is not set. Using an ephemeral secret — active sessions will reset on restart. Set SESSION_SECRET in production.'
    );
  }
}

function normalizeBasePath(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed === '/') return '';
  return '/' + trimmed.replace(/^\/+|\/+$/g, '');
}

function deriveBasePath(): string {
  if (process.env.BASE_PATH !== undefined) {
    return normalizeBasePath(process.env.BASE_PATH);
  }
  const appUrlRaw = process.env.APP_URL?.trim();
  if (appUrlRaw) {
    try {
      const pathname = normalizeBasePath(new URL(appUrlRaw).pathname);
      if (pathname) return pathname;
    } catch {
      // Ignore malformed APP_URL and fall back to /uk
    }
  }
  return '/uk';
}

export const config = {
  isProd,
  port: Number(process.env.PORT) || 3000,
  host: process.env.HOST || '0.0.0.0',
  basePath: deriveBasePath(),
  databasePath: path.resolve(process.env.DATABASE_PATH || './data/ukledger.db'),
  uploadsDir: path.resolve(process.env.UPLOADS_DIR || './data/uploads'),
  sessionSecret,
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  cookieName: 'ukledger_session',
  sessionMaxAgeMs: 7 * 24 * 60 * 60 * 1000, // 7 days
  allowedOrigin: process.env.ALLOWED_ORIGIN?.trim() || '',
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() || '',
  geminiModel: process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite',
  appUrl: (process.env.APP_URL?.trim() || '').replace(/\/+$/, ''),
  googleClientId: process.env.GOOGLE_CLIENT_ID?.trim() || '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET?.trim() || '',
  seedDemoData: process.env.SEED_DEMO_DATA === 'true',
  trustProxyAuth: process.env.TRUST_PROXY_AUTH === 'true',
  maxUploadBytes: 10 * 1024 * 1024, // 10 MB
};

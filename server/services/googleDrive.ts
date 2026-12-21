import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { config } from '../config.ts';
import { getDb } from '../db.ts';
import { HttpError } from '../types.ts';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.readonly openid email';

const ALLOWED_STATEMENT_MIMES = new Map<string, '.csv' | '.xlsx' | '.pdf'>([
  ['text/csv', '.csv'],
  ['application/csv', '.csv'],
  ['application/vnd.ms-excel', '.csv'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.xlsx'],
  ['application/pdf', '.pdf'],
]);

const FOLDER_MIME = 'application/vnd.google-apps.folder';
const SHEET_MIME = 'application/vnd.google-apps.spreadsheet';

function getEncryptionKey(): Buffer {
  return crypto.createHash('sha256').update(`drive-tokens:${config.sessionSecret}`).digest();
}

export function encryptToken(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptToken(ciphertext: string): string {
  const parts = ciphertext.split('.');
  if (parts.length !== 3) throw new Error('Invalid encrypted token format');
  const [ivB64, tagB64, dataB64] = parts;
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getEncryptionKey(),
    Buffer.from(ivB64, 'base64url')
  );
  decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64url')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

/**
 * Escapes backslashes FIRST, then single quotes, to prevent Google Drive query injection.
 */
export function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export function isValidDriveId(id: string): boolean {
  return id === 'root' || /^[a-zA-Z0-9_-]{5,120}$/.test(id);
}

export function isDriveConfigured(): boolean {
  return Boolean(config.googleClientId && config.googleClientSecret);
}

export function getRedirectUri(originFallback?: string): string {
  const rawBase = (config.appUrl || originFallback || `http://localhost:${config.port}`).replace(/\/+$/, '');
  const base =
    config.basePath && !rawBase.endsWith(config.basePath)
      ? `${rawBase}${config.basePath}`
      : rawBase;
  return `${base}/api/drive/callback`;
}

export function signOAuthState(userId: number): string {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, exp: Date.now() + 10 * 60 * 1000 }),
    'utf8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(`drive-state:${payload}`)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyOAuthState(state: string): { uid: number } | null {
  const parts = state.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(`drive-state:${payload}`)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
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

export function buildGoogleAuthUrl(userId: number, redirectUri: string): string {
  if (!isDriveConfigured()) {
    throw new HttpError(
      501,
      'Google Drive integration is not configured on the server. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.'
    );
  }
  const params = new URLSearchParams({
    client_id: config.googleClientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: DRIVE_SCOPE,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state: signOAuthState(userId),
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  id_token?: string;
}

export async function exchangeCodeForTokens(
  userId: number,
  code: string,
  redirectUri: string
): Promise<{ googleEmail: string | null }> {
  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: config.googleClientId,
      client_secret: config.googleClientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    console.error('[googleDrive] Token exchange failed:', res.status, text);
    throw new HttpError(502, 'Failed to exchange Google authorization code.');
  }

  const tokens = (await res.json()) as TokenResponse;
  let googleEmail: string | null = null;
  if (tokens.id_token) {
    try {
      const payload = JSON.parse(
        Buffer.from(tokens.id_token.split('.')[1], 'base64url').toString('utf8')
      ) as { email?: string };
      googleEmail = payload.email ?? null;
    } catch {
      // Optional email display only
    }
  }

  const expiresAt = Date.now() + (tokens.expires_in - 60) * 1000;
  const db = getDb();
  const existing = db
    .prepare('SELECT refresh_token_enc FROM drive_connections WHERE user_id = ?')
    .get(userId) as { refresh_token_enc: string | null } | undefined;

  const refreshEnc = tokens.refresh_token
    ? encryptToken(tokens.refresh_token)
    : existing?.refresh_token_enc ?? null;

  db.prepare(
    `INSERT INTO drive_connections (user_id, google_email, access_token_enc, refresh_token_enc, expires_at, updated_at)
     VALUES (?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(user_id) DO UPDATE SET
       google_email = COALESCE(excluded.google_email, drive_connections.google_email),
       access_token_enc = excluded.access_token_enc,
       refresh_token_enc = COALESCE(excluded.refresh_token_enc, drive_connections.refresh_token_enc),
       expires_at = excluded.expires_at,
       updated_at = datetime('now')`
  ).run(userId, googleEmail, encryptToken(tokens.access_token), refreshEnc, expiresAt);

  return { googleEmail };
}

async function getValidAccessToken(userId: number): Promise<string> {
  const db = getDb();
  const row = db
    .prepare(
      'SELECT access_token_enc, refresh_token_enc, expires_at FROM drive_connections WHERE user_id = ?'
    )
    .get(userId) as
    | { access_token_enc: string; refresh_token_enc: string | null; expires_at: number }
    | undefined;

  if (!row) {
    throw new HttpError(401, 'Google Drive is not connected.');
  }

  if (Date.now() < row.expires_at) {
    try {
      return decryptToken(row.access_token_enc);
    } catch {
      // Secret changed; force reconnect
      db.prepare('DELETE FROM drive_connections WHERE user_id = ?').run(userId);
      throw new HttpError(401, 'Google Drive session expired. Please reconnect.');
    }
  }

  if (!row.refresh_token_enc) {
    throw new HttpError(401, 'Google Drive token expired. Please reconnect.');
  }

  let refreshToken: string;
  try {
    refreshToken = decryptToken(row.refresh_token_enc);
  } catch {
    db.prepare('DELETE FROM drive_connections WHERE user_id = ?').run(userId);
    throw new HttpError(401, 'Google Drive session expired. Please reconnect.');
  }

  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: refreshToken,
      client_id: config.googleClientId,
      client_secret: config.googleClientSecret,
      grant_type: 'refresh_token',
    }),
  });

  if (!res.ok) {
    db.prepare('DELETE FROM drive_connections WHERE user_id = ?').run(userId);
    throw new HttpError(401, 'Google Drive authorization was revoked. Please reconnect.');
  }

  const tokens = (await res.json()) as TokenResponse;
  const expiresAt = Date.now() + (tokens.expires_in - 60) * 1000;
  db.prepare(
    "UPDATE drive_connections SET access_token_enc = ?, expires_at = ?, updated_at = datetime('now') WHERE user_id = ?"
  ).run(encryptToken(tokens.access_token), expiresAt, userId);

  return tokens.access_token;
}

export interface DriveItem {
  id: string;
  name: string;
  mimeType: string;
  isFolder: boolean;
  size: number | null;
  modifiedTime: string | null;
}

export async function listDriveItems(
  userId: number,
  params: { folderId: string; search?: string; pageToken?: string }
): Promise<{ items: DriveItem[]; nextPageToken: string | null; folderName: string }> {
  if (!isValidDriveId(params.folderId)) {
    throw new HttpError(400, 'Invalid Google Drive folder ID.');
  }

  const token = await getValidAccessToken(userId);

  // Build safe Drive search query
  const parts: string[] = ['trashed = false'];
  if (params.search && params.search.trim()) {
    const escaped = escapeDriveQueryValue(params.search.trim());
    parts.push(`name contains '${escaped}'`);
  } else {
    parts.push(`'${escapeDriveQueryValue(params.folderId)}' in parents`);
  }

  const mimeFilters = [
    `mimeType = '${FOLDER_MIME}'`,
    `mimeType = '${SHEET_MIME}'`,
    ...Array.from(ALLOWED_STATEMENT_MIMES.keys()).map((m) => `mimeType = '${m}'`),
  ];
  parts.push(`(${mimeFilters.join(' or ')})`);

  const qs = new URLSearchParams({
    q: parts.join(' and '),
    pageSize: '50',
    orderBy: 'folder,name',
    fields: 'nextPageToken,files(id,name,mimeType,size,modifiedTime)',
  });
  if (params.pageToken) qs.set('pageToken', params.pageToken);

  const res = await fetch(`${GOOGLE_DRIVE_API}/files?${qs.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (res.status === 401) {
    throw new HttpError(401, 'Google Drive authorization expired. Please reconnect.');
  }
  if (!res.ok) {
    const text = await res.text();
    console.error('[googleDrive] List failed:', res.status, text);
    throw new HttpError(502, 'Failed to list files from Google Drive.');
  }

  const data = (await res.json()) as {
    nextPageToken?: string;
    files?: Array<{
      id: string;
      name: string;
      mimeType: string;
      size?: string;
      modifiedTime?: string;
    }>;
  };

  let folderName = 'My Drive';
  if (params.folderId !== 'root') {
    const metaRes = await fetch(
      `${GOOGLE_DRIVE_API}/files/${encodeURIComponent(params.folderId)}?fields=name`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (metaRes.ok) {
      const meta = (await metaRes.json()) as { name?: string };
      if (meta.name) folderName = meta.name;
    }
    getDb()
      .prepare('UPDATE drive_connections SET last_folder_id = ? WHERE user_id = ?')
      .run(params.folderId, userId);
  }

  const items: DriveItem[] = (data.files ?? []).map((f) => ({
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    isFolder: f.mimeType === FOLDER_MIME,
    size: f.size ? Number(f.size) || null : null,
    modifiedTime: f.modifiedTime ?? null,
  }));

  return {
    items,
    nextPageToken: data.nextPageToken ?? null,
    folderName,
  };
}

export async function downloadDriveFileToTemp(
  userId: number,
  fileId: string,
  destDir: string
): Promise<{
  filePath: string;
  originalname: string;
  driveFileId: string;
  driveFileUrl: string | null;
}> {
  if (!isValidDriveId(fileId) || fileId === 'root') {
    throw new HttpError(400, 'Invalid Google Drive file ID.');
  }

  const token = await getValidAccessToken(userId);
  const metaRes = await fetch(
    `${GOOGLE_DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,webViewLink`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!metaRes.ok) {
    throw new HttpError(502, 'Could not retrieve file metadata from Google Drive.');
  }
  const meta = (await metaRes.json()) as {
    id: string;
    name: string;
    mimeType: string;
    size?: string;
    webViewLink?: string;
  };

  if (meta.size && Number(meta.size) > config.maxUploadBytes) {
    throw new HttpError(400, 'Selected file exceeds the 10 MB size limit.');
  }

  let downloadUrl: string;
  let ext: '.csv' | '.xlsx' | '.pdf';
  let displayName = path.basename(meta.name);

  if (meta.mimeType === SHEET_MIME) {
    // Export Google Sheets directly as CSV!
    downloadUrl = `${GOOGLE_DRIVE_API}/files/${encodeURIComponent(fileId)}/export?mimeType=text/csv`;
    ext = '.csv';
    if (!displayName.toLowerCase().endsWith('.csv')) displayName += '.csv';
  } else {
    const mappedExt = ALLOWED_STATEMENT_MIMES.get(meta.mimeType);
    const nameExt = path.extname(displayName).toLowerCase();
    if (mappedExt) {
      ext = mappedExt;
    } else if (nameExt === '.csv' || nameExt === '.xlsx' || nameExt === '.pdf') {
      ext = nameExt;
    } else {
      throw new HttpError(400, 'Only CSV, XLSX, PDF, or Google Sheets files can be imported.');
    }
    downloadUrl = `${GOOGLE_DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`;
    if (!displayName.toLowerCase().endsWith(ext)) displayName += ext;
  }

  const fileRes = await fetch(downloadUrl, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!fileRes.ok) {
    throw new HttpError(502, 'Failed to download file from Google Drive.');
  }

  const buffer = Buffer.from(await fileRes.arrayBuffer());
  if (buffer.length > config.maxUploadBytes) {
    throw new HttpError(400, 'Downloaded file exceeds the 10 MB size limit.');
  }

  fs.mkdirSync(destDir, { recursive: true });
  const filePath = path.join(destDir, `${crypto.randomUUID()}${ext}`);
  fs.writeFileSync(filePath, buffer);

  return {
    filePath,
    originalname: displayName,
    driveFileId: meta.id,
    driveFileUrl: meta.webViewLink ?? `https://drive.google.com/file/d/${encodeURIComponent(meta.id)}/view`,
  };
}

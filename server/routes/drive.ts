import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.ts';
import { getDb } from '../db.ts';
import {
  buildGoogleAuthUrl,
  downloadDriveFileToTemp,
  exchangeCodeForTokens,
  getRedirectUri,
  isDriveConfigured,
  listDriveItems,
  verifyOAuthState,
} from '../services/googleDrive.ts';
import { previewStatementFile } from './imports.ts';
import { HttpError } from '../types.ts';

export const driveRouter = Router();

const stagingDir = path.join(config.uploadsDir, 'staging');

function originFromReq(req: { protocol: string; get: (h: string) => string | undefined }): string {
  const host = req.get('host');
  return host ? `${req.protocol}://${host}` : `http://localhost:${config.port}`;
}

driveRouter.get('/drive/status', (req, res) => {
  const userId = req.user!.id;
  const row = getDb()
    .prepare('SELECT google_email, last_folder_id FROM drive_connections WHERE user_id = ?')
    .get(userId) as { google_email: string | null; last_folder_id: string } | undefined;

  res.json({
    configured: isDriveConfigured(),
    connected: Boolean(row),
    email: row?.google_email ?? null,
    lastFolderId: row?.last_folder_id ?? 'root',
  });
});

driveRouter.get('/drive/auth-url', (req, res, next) => {
  try {
    const redirectUri = getRedirectUri(originFromReq(req));
    const url = buildGoogleAuthUrl(req.user!.id, redirectUri);
    res.json({ url });
  } catch (err) {
    next(err);
  }
});

driveRouter.get('/drive/callback', async (req, res) => {
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  const errorParam = typeof req.query.error === 'string' ? req.query.error : '';

  const base = config.basePath;

  if (errorParam) {
    res.redirect(`${base}/statements?tab=import&drive=cancelled`);
    return;
  }

  const verified = verifyOAuthState(state);
  if (!code || !verified || verified.uid !== req.user!.id) {
    res.redirect(`${base}/statements?tab=import&drive=error`);
    return;
  }

  try {
    const redirectUri = getRedirectUri(originFromReq(req));
    await exchangeCodeForTokens(req.user!.id, code, redirectUri);
    res.redirect(`${base}/statements?tab=import&drive=connected`);
  } catch (err) {
    console.error('[drive callback]', err);
    res.redirect(`${base}/statements?tab=import&drive=error`);
  }
});

driveRouter.post('/drive/disconnect', (req, res) => {
  getDb().prepare('DELETE FROM drive_connections WHERE user_id = ?').run(req.user!.id);
  res.json({ success: true });
});

driveRouter.get('/drive/files', async (req, res, next) => {
  try {
    const folderId = typeof req.query.folderId === 'string' && req.query.folderId.trim()
      ? req.query.folderId.trim()
      : 'root';
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const pageToken = typeof req.query.pageToken === 'string' ? req.query.pageToken : undefined;
    const data = await listDriveItems(req.user!.id, { folderId, search, pageToken });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

const drivePreviewSchema = z.object({
  fileId: z.string().min(5).max(120),
  sort_code: z.string().max(20).optional().nullable(),
  account_number: z.string().max(20).optional().nullable(),
});

driveRouter.post('/drive/preview', async (req, res, next) => {
  let tempPath: string | null = null;
  try {
    const data = drivePreviewSchema.parse(req.body);
    if (!isDriveConfigured()) {
      throw new HttpError(501, 'Google Drive is not configured on the server.');
    }
    const downloaded = await downloadDriveFileToTemp(req.user!.id, data.fileId, stagingDir);
    tempPath = downloaded.filePath;
    const preview = await previewStatementFile({
      filePath: downloaded.filePath,
      originalname: downloaded.originalname,
      sortCode: data.sort_code ?? null,
      accountNumber: data.account_number ?? null,
    });
    res.json({
      ...preview,
      source: 'google_drive',
      driveFileId: downloaded.driveFileId,
      driveFileUrl: downloaded.driveFileUrl,
    });
  } catch (err) {
    next(err);
  } finally {
    if (tempPath) fs.rmSync(tempPath, { force: true });
  }
});

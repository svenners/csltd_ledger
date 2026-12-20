import type { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { ZodError } from 'zod';
import { HttpError } from '../types.ts';

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({
      error: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'Validation failed',
      details: err.flatten().fieldErrors,
    });
    return;
  }

  if (err instanceof multer.MulterError) {
    const msg =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'Uploaded file exceeds the 10 MB limit.'
        : `Upload error: ${err.message}`;
    res.status(400).json({ error: msg });
    return;
  }

  // SQLite constraint errors
  const sqliteErr = err as { code?: string; message?: string };
  if (sqliteErr?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
    res.status(409).json({ error: 'A record with this unique value already exists.' });
    return;
  }
  if (sqliteErr?.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
    res.status(409).json({
      error: 'Cannot complete operation because this record is referenced elsewhere.',
    });
    return;
  }

  console.error('[server error]', err);
  res.status(500).json({ error: 'An unexpected server error occurred.' });
}

import { describe, expect, it } from 'vitest';
import {
  decryptToken,
  encryptToken,
  escapeDriveQueryValue,
  isValidDriveId,
  signOAuthState,
  verifyOAuthState,
} from '../server/services/googleDrive.ts';

describe('Google Drive security helpers', () => {
  it('escapes backslashes before single quotes to prevent query injection', () => {
    expect(escapeDriveQueryValue("O'Brien")).toBe("O\\'Brien");
    expect(escapeDriveQueryValue("foo\\'bar")).toBe("foo\\\\\\'bar");
    expect(escapeDriveQueryValue('normal file.csv')).toBe('normal file.csv');
  });

  it('validates Google Drive IDs strictly', () => {
    expect(isValidDriveId('root')).toBe(true);
    expect(isValidDriveId('1aBcDeFgHiJkLmNoPqRsTuVwXyZ_-012')).toBe(true);
    expect(isValidDriveId("abc' or 1=1--")).toBe(false);
    expect(isValidDriveId('../etc/passwd')).toBe(false);
    expect(isValidDriveId('')).toBe(false);
  });

  it('encrypts and decrypts OAuth tokens with AES-256-GCM', () => {
    const secret = 'ya29.a0AfH6SM-example-token';
    const enc = encryptToken(secret);
    expect(enc).not.toContain(secret);
    expect(decryptToken(enc)).toBe(secret);
  });

  it('signs and verifies OAuth CSRF state tokens', () => {
    const state = signOAuthState(42);
    expect(verifyOAuthState(state)).toEqual({ uid: 42 });
    expect(verifyOAuthState(`${state}x`)).toBeNull();
    expect(verifyOAuthState('invalid')).toBeNull();
  });
});

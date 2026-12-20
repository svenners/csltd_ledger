import React, { useState } from 'react';
import { Landmark, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../utils/api';
import type { AuthUser } from '../types';

export function AuthPage({
  needsSetup,
  onAuthenticated,
}: {
  needsSetup: boolean;
  onAuthenticated: (user: AuthUser) => void;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const endpoint = needsSetup ? '/api/auth/setup' : '/api/auth/login';
      const body = needsSetup ? { name, email, password } : { email, password };
      const res = await apiRequest<{ user: AuthUser }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-md rounded-lg border border-outline-variant bg-surface p-6 shadow-sm">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary text-white">
            <Landmark className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-on-surface">UK Ledger Pro</h1>
            <p className="text-xs text-on-surface-variant">
              {needsSetup
                ? 'Initial administrator setup'
                : 'Sign in to your self-hosted ledger'}
            </p>
          </div>
        </div>

        {needsSetup && (
          <div className="mb-4 flex items-start gap-2 rounded border border-secondary/30 bg-secondary-container p-3 text-xs text-on-secondary-container">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Create the first administrator account. Your password is hashed locally with scrypt
              and sessions use HttpOnly cookies.
            </span>
          </div>
        )}

        {error && (
          <div role="alert" className="mb-4 rounded border border-error/30 bg-error-container px-3 py-2 text-xs text-on-error-container">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {needsSetup && (
            <div>
              <label htmlFor="auth-name" className="mb-1 block text-xs font-medium text-on-surface">
                Full name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                className="w-full rounded border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
                placeholder="Jane Smith"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="mb-1 block text-xs font-medium text-on-surface">
              Email address
            </label>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              className="w-full rounded border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
              placeholder="admin@company.co.uk"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="mb-1 block text-xs font-medium text-on-surface">
              Password {needsSetup && <span className="text-on-surface-variant">(min 10 characters)</span>}
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={needsSetup ? 10 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={needsSetup ? 'new-password' : 'current-password'}
              className="w-full rounded border border-outline-variant bg-surface px-3 py-2 text-sm text-on-surface focus:border-primary focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary-container disabled:opacity-60"
          >
            {submitting
              ? 'Please wait...'
              : needsSetup
                ? 'Create administrator account'
                : 'Sign in'}
          </button>
        </form>
      </div>
    </div>
  );
}

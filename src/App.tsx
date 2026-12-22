import React, { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { apiRequest, BASE_PATH } from './utils/api';
import { ToastProvider } from './components/ui/Toast';
import { Layout } from './components/Layout';
import { AuthPage } from './pages/AuthPage';
import { Dashboard } from './pages/Dashboard';
import { Transactions } from './pages/Transactions';
import { Categories } from './pages/Categories';
import { Rules } from './pages/Rules';
import { StatementsHub } from './pages/StatementsHub';
import { Reports } from './pages/Reports';
import { Invoices } from './pages/Invoices';
import { SettingsPage } from './pages/Settings';
import type { AuthUser } from './types';

interface AuthStatus {
  needsSetup: boolean;
  authenticated: boolean;
  user: AuthUser | null;
  features: { pdfAiEnabled: boolean };
}

export function App() {
  const [status, setStatus] = useState<AuthStatus | null>(null);
  const [companyName, setCompanyName] = useState('UK Ledger Pro');

  const checkAuth = async () => {
    try {
      const s = await apiRequest<AuthStatus>('/api/auth/status');
      setStatus(s);
      if (s.authenticated) {
        apiRequest<Record<string, string>>('/api/settings')
          .then((cfg) => {
            if (cfg.company_name) setCompanyName(cfg.company_name);
          })
          .catch(() => {});
      }
    } catch {
      setStatus({ needsSetup: false, authenticated: false, user: null, features: { pdfAiEnabled: false } });
    }
  };

  useEffect(() => {
    checkAuth();
  }, []);

  const handleLogout = async () => {
    const res = await apiRequest<{ success?: boolean; redirectTo?: string }>('/api/auth/logout', {
      method: 'POST',
    }).catch(() => null);
    if (res?.redirectTo) {
      window.location.href = res.redirectTo;
      return;
    }
    checkAuth();
  };

  if (!status) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-sm text-on-surface-variant">
        Loading UK Ledger Pro...
      </div>
    );
  }

  return (
    <ToastProvider>
      {!status.authenticated || !status.user ? (
        <AuthPage
          needsSetup={status.needsSetup}
          onAuthenticated={() => checkAuth()}
        />
      ) : (
        <BrowserRouter basename={BASE_PATH || undefined}>
          <Layout user={status.user} companyName={companyName} onLogout={handleLogout}>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/transactions" element={<Transactions />} />
              <Route path="/statements" element={<StatementsHub pdfAiEnabled={status.features.pdfAiEnabled} />} />
              <Route path="/import" element={<Navigate to="/statements?tab=import" replace />} />
              <Route path="/duplicates" element={<Navigate to="/statements?tab=duplicates" replace />} />
              <Route path="/reports" element={<Reports />} />
              <Route path="/invoices" element={<Invoices />} />
              <Route path="/rules" element={<Rules />} />
              <Route path="/categories" element={<Categories />} />
              <Route path="/settings" element={<SettingsPage onCompanyNameChange={setCompanyName} />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Layout>
        </BrowserRouter>
      )}
    </ToastProvider>
  );
}

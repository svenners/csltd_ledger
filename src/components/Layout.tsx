import React, { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  ArrowLeftRight,
  Tags,
  Sparkles,
  Files,
  FileBarChart2,
  ReceiptText,
  Settings,
  LogOut,
  Menu,
  X,
  Landmark,
} from 'lucide-react';
import type { AuthUser } from '../types';
import { cn } from '../utils/format';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const PRIMARY_NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/transactions', label: 'Transactions', icon: ArrowLeftRight },
  { to: '/statements', label: 'Statements', icon: Files },
  { to: '/reports', label: 'VAT & Reports', icon: FileBarChart2 },
  { to: '/invoices', label: 'Invoices & CRM', icon: ReceiptText },
];

const BOTTOM_NAV_ITEMS: NavItem[] = [
  { to: '/rules', label: 'Auto-Rules', icon: Sparkles },
  { to: '/categories', label: 'Nominal Codes', icon: Tags },
  { to: '/settings', label: 'Settings', icon: Settings },
];

const PAGE_TITLES: Record<string, string> = Object.fromEntries(
  [...PRIMARY_NAV_ITEMS, ...BOTTOM_NAV_ITEMS].map((item) => [item.to, item.label])
);

export function Layout({
  user,
  companyName,
  onLogout,
  children,
}: {
  user: AuthUser;
  companyName: string;
  onLogout: () => void;
  children: React.ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const title = PAGE_TITLES[location.pathname] ?? 'UK Ledger Pro';

  const renderNavItem = (item: NavItem) => {
    const Icon = item.icon;
    return (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.to === '/'}
        onClick={() => setMobileOpen(false)}
        className={({ isActive }) =>
          cn(
            'flex items-center gap-2.5 rounded px-3 py-2 text-sm font-medium transition-colors',
            isActive
              ? 'bg-white/15 text-white'
              : 'text-slate-300 hover:bg-white/10 hover:text-white'
          )
        }
      >
        {({ isActive }) => (
          <>
            <Icon className={cn('h-4 w-4 shrink-0', isActive ? 'text-white' : 'text-slate-400')} />
            <span>{item.label}</span>
          </>
        )}
      </NavLink>
    );
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-primary text-on-primary">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded bg-secondary text-white">
            <Landmark className="h-4 w-4" />
          </div>
          <div className="leading-tight">
            <div className="text-sm font-semibold tracking-tight">UK Ledger Pro</div>
            <div className="max-w-[140px] truncate text-[11px] text-on-primary-container">
              {companyName || 'Fiscal Precision'}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
          className="rounded p-1 text-on-primary-container hover:bg-white/10 hover:text-white lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav aria-label="Main navigation" className="flex flex-1 flex-col overflow-y-auto px-2 py-3">
        <div className="space-y-0.5">{PRIMARY_NAV_ITEMS.map(renderNavItem)}</div>
        <div className="mt-auto space-y-0.5 border-t border-white/10 pt-3">
          <div className="px-3 pb-1 text-[10px] font-semibold tracking-wider text-on-primary-container uppercase">
            Configuration
          </div>
          {BOTTOM_NAV_ITEMS.map(renderNavItem)}
        </div>
      </nav>

      <div className="border-t border-white/10 p-3">
        <div className="mb-2 px-2">
          <div className="truncate text-xs font-medium text-white">{user.name}</div>
          <div className="truncate text-[11px] text-on-primary-container">{user.email}</div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/10 hover:text-white"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-background text-on-surface">
      {/* Desktop fixed sidebar */}
      <aside className="no-print hidden w-60 shrink-0 lg:block">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile slide-over sidebar */}
      {mobileOpen && (
        <div
          className="no-print fixed inset-0 z-50 flex bg-primary/50 lg:hidden"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileOpen(false);
          }}
        >
          <aside className="h-full w-64 shadow-xl">{sidebarContent}</aside>
        </div>
      )}

      {/* Main content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between border-b border-outline-variant bg-surface px-4 lg:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="rounded p-1.5 text-on-surface-variant hover:bg-surface-low lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="text-base font-semibold text-on-surface">{title}</h1>
          </div>
          <span className="hidden rounded-full bg-secondary-container px-2.5 py-0.5 text-xs font-medium text-on-secondary-container sm:inline-flex">
            Cash Basis · GBP
          </span>
        </header>

        <main className="mx-auto w-full max-w-[1280px] flex-1 p-4 lg:p-6">{children}</main>
      </div>
    </div>
  );
}

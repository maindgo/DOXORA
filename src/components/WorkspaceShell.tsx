import React, { useState } from 'react';
import {
  AlertTriangle,
  CreditCard,
  FileDiff,
  FilePenLine,
  FileSearch,
  Files,
  FolderHeart,
  GraduationCap,
  History,
  Languages,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  Moon,
  Scissors,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  TableProperties,
  Wrench,
  X,
} from 'lucide-react';
import { AdminMessagePopup } from './AdminMessagePopup';
import { AnnouncementBanner } from './AnnouncementBanner';
import { DoxoraLogo } from './DoxoraLogo';
import { NotificationCenter } from './NotificationCenter';
import { PWAInstallButton } from './PWAInstallButton';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { formatBytes } from '../types/doxora';

export interface NavItem {
  path: string;
  label: string;
  group: 'Core Workspace' | 'AI & More Tools' | 'Account' | 'Administration';
  icon: React.ComponentType<{ className?: string }>;
  comingSoon?: boolean;
  beta?: boolean;
  adminOnly?: boolean;
}

export const WORKSPACE_NAV_ITEMS: NavItem[] = [
  // Active Workspace Features
  { path: '/app', label: 'Dashboard', group: 'Core Workspace', icon: LayoutDashboard },
  { path: '/app/documents', label: 'Document Library', group: 'Core Workspace', icon: Files },
  { path: '/app/pdf-tools', label: 'PDF Merge / Split / Compress', group: 'Core Workspace', icon: Scissors },
  { path: '/app/folders', label: 'Favorites & Folders', group: 'Core Workspace', icon: FolderHeart },
  { path: '/app/compare', label: 'Document Comparison', group: 'Core Workspace', icon: FileDiff, beta: true },
  { path: '/app/history', label: 'Activity History', group: 'Core Workspace', icon: History },

  // AI & Phase 2 Tools — Coming Soon
  { path: '/app/assistant', label: 'Chat with Documents', group: 'AI & More Tools', icon: MessageSquareText, comingSoon: true },
  { path: '/app/analyzer', label: 'AI Summarise', group: 'AI & More Tools', icon: FileSearch, comingSoon: true },
  { path: '/app/phase-2', label: 'All Upcoming AI Tools', group: 'AI & More Tools', icon: Sparkles, comingSoon: true },
  { path: '/app/creator', label: 'AI Document Creator', group: 'AI & More Tools', icon: FilePenLine, comingSoon: true },
  { path: '/app/extractor', label: 'Smart Data Extractor', group: 'AI & More Tools', icon: TableProperties, comingSoon: true },
  { path: '/app/translate', label: 'AI Document Translator', group: 'AI & More Tools', icon: Languages, comingSoon: true },
  { path: '/app/quiz', label: 'AI Quiz Generator', group: 'AI & More Tools', icon: GraduationCap, comingSoon: true },

  // Account
  { path: '/app/plans', label: 'Plans & Quotas', group: 'Account', icon: CreditCard, comingSoon: true },
  { path: '/app/settings', label: 'Profile & Settings', group: 'Account', icon: Settings },

  // Administration (Admin verified only)
  { path: '/app/admin', label: 'Admin Dashboard', group: 'Administration', icon: ShieldCheck, adminOnly: true },
];

interface WorkspaceShellProps {
  currentPath: string;
  onNavigate: (path: string) => void;
  children: React.ReactNode;
}

export function WorkspaceShell({ currentPath, onNavigate, children }: WorkspaceShellProps) {
  const {
    firebaseUser,
    isGuest,
    isAdmin,
    profile,
    logout,
    signInWithGoogle,
    platformConfig,
    accountRestriction,
    notifications,
    markNotificationRead,
  } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);

  const visibleNavItems = WORKSPACE_NAV_ITEMS.filter((item) => {
    if (item.adminOnly && !isAdmin) return false;
    if (
      item.group === 'AI & More Tools' &&
      item.path !== '/app/assistant' &&
      item.path !== '/app/analyzer' &&
      !platformConfig.phase2Visible &&
      !isAdmin
    ) {
      return false;
    }
    return true;
  });

  const activeItem =
    visibleNavItems.find((item) => item.path === currentPath) ??
    WORKSPACE_NAV_ITEMS.find((item) => item.path === currentPath) ??
    WORKSPACE_NAV_ITEMS[0];

  const storageUsed = profile?.storageUsedBytes ?? 0;
  const storageLimit = profile?.storageLimitBytes ?? 500 * 1024 * 1024;
  const storagePct = Math.min(100, Math.round((storageUsed / Math.max(1, storageLimit)) * 100));

  const groups: NavItem['group'][] = isAdmin
    ? ['Administration', 'Core Workspace', 'AI & More Tools', 'Account']
    : ['Core Workspace', 'AI & More Tools', 'Account'];

  const unreadWarnings = notifications.filter((n) => n.category === 'warning' && !n.isRead);

  const renderNavContent = () => (
    <div className="flex flex-col h-full">
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
        <button
          type="button"
          onClick={() => {
            onNavigate('/app');
            setMobileOpen(false);
          }}
          className="flex items-center gap-2.5 text-base font-bold text-[#111827] dark:text-white cursor-pointer"
        >
          <DoxoraLogo size={26} />
          <span className="font-display">DOXORA</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {groups.map((group) => {
          const groupItems = visibleNavItems.filter((i) => i.group === group);
          if (groupItems.length === 0) return null;
          return (
            <div key={group} className="space-y-1">
              <p className="px-3 text-xs font-medium text-[#64748B] dark:text-slate-400">
                {group === 'AI & More Tools' ? 'AI Features · Coming Soon' : group}
              </p>
              {groupItems.map((item) => {
                const Icon = item.icon;
                const isActive = currentPath === item.path;
                return (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => {
                      onNavigate(item.path);
                      setMobileOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 min-h-[40px] rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#2563EB]/10 text-[#2563EB] dark:bg-[#2563EB]/20 dark:text-[#60A5FA]'
                        : item.comingSoon
                          ? 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <span className="flex items-center gap-3 min-w-0">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.beta && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300 shrink-0">
                        Beta
                      </span>
                    )}
                    {item.comingSoon && (
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B] dark:text-slate-500 shrink-0">
                        Soon
                      </span>
                    )}
                    {item.adminOnly && (
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-[#2563EB] dark:text-[#60A5FA] shrink-0">
                        Admin
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          );
        })}
      </nav>

      {/* Storage & Account Footer */}
      <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3 shrink-0">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-[#64748B] dark:text-slate-400">
            <span>{isGuest ? 'Session Storage' : 'Cloud Storage'}</span>
            <span className="font-mono tabular-nums">
              {formatBytes(storageUsed)} / {formatBytes(storageLimit)}
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-[#2563EB] rounded-full transition-all"
              style={{ width: `${storagePct}%` }}
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#111827] dark:text-white truncate">
              {profile?.displayName || firebaseUser?.displayName || 'Workspace User'}
            </p>
            <p className="text-[11px] text-[#64748B] dark:text-slate-400 truncate">
              {isGuest ? 'Guest Mode · Local Session' : profile?.email || firebaseUser?.email}
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              await logout();
              onNavigate('/');
            }}
            title={isGuest ? 'Exit Guest Mode' : 'Sign out'}
            aria-label={isGuest ? 'Exit Guest Mode' : 'Sign out'}
            className="p-2 rounded-lg text-slate-500 hover:text-red-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120] text-[#111827] dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[265px] shrink-0 bg-white dark:bg-[#111827] border-r border-slate-200 dark:border-slate-800 sticky top-0 h-screen">
        {renderNavContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-white dark:bg-[#111827] h-full border-r border-slate-200 dark:border-slate-800 z-10">
            {renderNavContent()}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 px-4 sm:px-6 lg:px-8 bg-white dark:bg-[#111827] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 min-w-[44px] min-h-[44px] flex items-center justify-center"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-[#64748B] dark:text-slate-400">
                DOXORA
              </span>
              <span className="hidden sm:inline text-slate-300 dark:text-slate-700">/</span>
              <span className="font-display font-semibold text-[#111827] dark:text-white truncate">
                {activeItem.label}
                {activeItem.beta ? ' · Beta' : ''}
                {activeItem.comingSoon && activeItem.path !== '/app/phase-2' ? ' · Coming Soon' : ''}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <NotificationCenter />
            <PWAInstallButton />
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle light or dark mode"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/app/documents')}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8] transition-colors whitespace-nowrap cursor-pointer"
            >
              Upload Document
            </button>
          </div>
        </header>

        {currentPath !== '/app/admin' && <AnnouncementBanner />}

        {platformConfig.maintenanceMode && isAdmin && (
          <div className="mx-4 sm:mx-6 lg:mx-8 mt-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
            <span className="inline-flex items-center gap-2">
              <Wrench className="w-4 h-4 shrink-0" />
              <span>
                <span className="font-semibold">Maintenance Mode is ON:</span> Normal users and
                guests currently see the maintenance screen. You have verified Administrator bypass
                access.
              </span>
            </span>
            <button
              type="button"
              onClick={() => onNavigate('/app/admin')}
              className="font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline whitespace-nowrap text-left cursor-pointer"
            >
              Manage in Admin Console
            </button>
          </div>
        )}

        {accountRestriction.hasWarning && accountRestriction.warningMessage && (
          <div className="mx-4 sm:mx-6 lg:mx-8 mt-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
            <span className="inline-flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <span>
                <span className="font-semibold">Account Warning:</span>{' '}
                {accountRestriction.warningMessage}
              </span>
            </span>
            {unreadWarnings.length > 0 && (
              <button
                type="button"
                onClick={async () => {
                  for (const w of unreadWarnings) {
                    await markNotificationRead(w.id);
                  }
                }}
                className="font-semibold text-amber-800 dark:text-amber-300 hover:underline whitespace-nowrap text-left cursor-pointer"
              >
                Acknowledge
              </button>
            )}
          </div>
        )}

        {isGuest && (
          <div className="mx-4 sm:mx-6 lg:mx-8 mt-4 rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-200">
            <span>
              You are in <span className="font-semibold">Guest Mode</span>. Your uploaded files,
              folders, and PDF edits remain active for this browser session.
            </span>
            <button
              type="button"
              onClick={() => signInWithGoogle().catch(() => onNavigate('/login'))}
              className="font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline whitespace-nowrap text-left cursor-pointer"
            >
              Sign in with Google to save permanently
            </button>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">{children}</main>
      </div>
      {currentPath !== '/app/admin' && <AdminMessagePopup />}
    </div>
  );
}

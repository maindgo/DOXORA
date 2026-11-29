import React from 'react';
import { Ban, Clock, LogOut, Mail, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatTimestamp, SUPPORT_EMAIL } from '../types/doxora';

interface AccountRestrictedPageProps {
  onNavigate: (path: string) => void;
}

export function AccountRestrictedPage({ onNavigate }: AccountRestrictedPageProps) {
  const { accountRestriction, logout, profile } = useAuth();

  const title =
    accountRestriction.kind === 'permanently_blocked'
      ? 'Account Permanently Blocked'
      : accountRestriction.kind === 'temporary_block'
        ? 'Account Temporarily Restricted'
        : 'Account Deactivated';

  const Icon =
    accountRestriction.kind === 'temporary_block'
      ? Clock
      : accountRestriction.kind === 'permanently_blocked'
        ? Ban
        : ShieldAlert;

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120] text-[#111827] dark:text-slate-100 flex items-center justify-center p-4 sm:p-8">
      <div className="max-w-lg w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 space-y-6 text-center shadow-sm">
        <div className="w-14 h-14 rounded-2xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto">
          <Icon className="w-7 h-7" />
        </div>

        <div className="space-y-2">
          <h1 className="font-display text-2xl font-bold text-[#111827] dark:text-white">
            {title}
          </h1>
          <p className="text-xs text-[#64748B] dark:text-slate-400">
            Account: <span className="font-mono">{profile?.email}</span>
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4 text-left space-y-2 text-xs">
          <p className="font-semibold text-[#111827] dark:text-white">Reason</p>
          <p className="text-[#64748B] dark:text-slate-300 leading-relaxed">
            {accountRestriction.reason}
          </p>
          {accountRestriction.kind === 'temporary_block' &&
            accountRestriction.restrictedUntilMs > 0 && (
              <p className="text-[#64748B] dark:text-slate-400 pt-1">
                Restriction ends:{' '}
                <span className="font-semibold text-[#111827] dark:text-white">
                  {formatTimestamp(new Date(accountRestriction.restrictedUntilMs))}
                </span>
              </p>
            )}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3">
          <a
            href={`mailto:${SUPPORT_EMAIL}?subject=Account%20Review%20Request`}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] transition-colors"
          >
            <Mail className="w-4 h-4" />
            <span>Contact Support ({SUPPORT_EMAIL})</span>
          </a>
          <button
            type="button"
            onClick={async () => {
              await logout();
              onNavigate('/login');
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </div>
  );
}

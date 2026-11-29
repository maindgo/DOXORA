import React from 'react';
import { CalendarClock, CheckCircle2, LogOut, Mail, ShieldCheck, Wrench } from 'lucide-react';
import { AnnouncementBanner } from '../components/AnnouncementBanner';
import { UPLOADED_LOGO_PATH } from '../components/SplashScreen';
import { useAuth } from '../context/AuthContext';
import {
  DEFAULT_MAINTENANCE_MESSAGE,
  DEFAULT_MAINTENANCE_SCHEDULE,
  DEFAULT_MAINTENANCE_UPDATE_ITEMS,
  SUPPORT_EMAIL,
} from '../types/doxora';

interface MaintenancePageProps {
  onNavigate: (path: string) => void;
}

export function MaintenancePage({ onNavigate }: MaintenancePageProps) {
  const { platformConfig, firebaseUser, isGuest, logout } = useAuth();

  const rawDescription = platformConfig.maintenanceMessage?.trim() || DEFAULT_MAINTENANCE_MESSAGE;
  const description = rawDescription.replace(/^MAIND\s*GO\b/i, 'DOXORA');
  const schedule = platformConfig.maintenanceSchedule?.trim() || DEFAULT_MAINTENANCE_SCHEDULE;
  const updateItems =
    Array.isArray(platformConfig.maintenanceUpdateItems) &&
    platformConfig.maintenanceUpdateItems.length > 0
      ? platformConfig.maintenanceUpdateItems
      : DEFAULT_MAINTENANCE_UPDATE_ITEMS;
  const isSignedInAny = Boolean(firebaseUser || isGuest);

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120] text-[#111827] dark:text-slate-100 flex flex-col">
      <AnnouncementBanner />
      <div className="flex-1 flex flex-col justify-between px-4 py-8 sm:px-8">
        <header className="max-w-4xl w-full mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 p-1 flex items-center justify-center shrink-0">
              <img
                src={UPLOADED_LOGO_PATH}
                alt="DOXORA logo"
                className="w-full h-full object-contain"
              />
            </div>
            <div>
              <p className="font-display text-sm font-bold tracking-tight text-[#111827] dark:text-white">
                DOXORA
              </p>
              <p className="text-[11px] text-[#64748B] dark:text-slate-400">
                Documents. Simplified.
              </p>
            </div>
          </div>

          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 text-xs font-semibold text-amber-700 dark:text-amber-300">
            <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
            <span>Scheduled Maintenance</span>
          </div>
        </header>

        <main className="max-w-2xl w-full mx-auto my-8 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-10 shadow-sm space-y-7">
          {/* Custom Maintenance SVG Illustration */}
          <div className="mx-auto w-44 h-32 flex items-center justify-center">
            <svg
              viewBox="0 0 220 160"
              className="w-full h-full"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <rect
                x="24"
                y="22"
                width="172"
                height="116"
                rx="18"
                className="fill-blue-50 dark:fill-slate-900 stroke-blue-200 dark:stroke-slate-700"
                strokeWidth="2"
              />
              <rect x="40" y="38" width="84" height="10" rx="5" className="fill-blue-200 dark:fill-slate-700" />
              <rect x="40" y="56" width="58" height="8" rx="4" className="fill-slate-200 dark:fill-slate-800" />
              <rect x="40" y="74" width="140" height="46" rx="10" className="fill-white dark:fill-[#111827] stroke-slate-200 dark:stroke-slate-700" strokeWidth="1.5" />
              <circle cx="152" cy="54" r="20" className="fill-[#2563EB]/15 stroke-[#2563EB]" strokeWidth="2.5" />
              <path
                d="M152 44V54L159 58"
                stroke="#2563EB"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <rect x="54" y="92" width="76" height="8" rx="4" className="fill-[#2563EB]/80" />
              <rect x="54" y="106" width="48" height="6" rx="3" className="fill-slate-300 dark:fill-slate-600" />
            </svg>
          </div>

          <div className="text-center space-y-3">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA]">
              <Wrench className="w-3.5 h-3.5 animate-spin" style={{ animationDuration: '6s' }} />
              <span>Maintenance Status: Active Upgrade in Progress</span>
            </div>

            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#111827] dark:text-white">
              We&apos;ll Be Back Soon!
            </h1>

            <p className="text-sm sm:text-base text-[#64748B] dark:text-slate-300 leading-relaxed max-w-xl mx-auto">
              {description}
            </p>
          </div>

          {/* Scheduled Window & New Update Includes Breakdown */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-5 space-y-4 text-left">
            <div className="flex items-start gap-2.5 pb-3 border-b border-slate-200 dark:border-slate-800">
              <CalendarClock className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0 mt-0.5" />
              <div className="text-xs space-y-0.5">
                <p className="font-semibold text-[#111827] dark:text-white">Scheduled</p>
                <p className="text-[#64748B] dark:text-slate-300">{schedule}</p>
              </div>
            </div>

            <div className="space-y-2.5">
              <p className="text-xs font-bold uppercase tracking-wider text-[#111827] dark:text-white">
                New Update includes:
              </p>
              <ul className="space-y-2 text-xs sm:text-sm text-[#64748B] dark:text-slate-300">
                {updateItems.map((item, idx) => (
                  <li key={`${idx}-${item.slice(0, 12)}`} className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0 mt-0.5" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-5 space-y-3 text-center">
            <p className="text-xs font-medium text-[#111827] dark:text-slate-200">
              Thank you for your patience. We appreciate your support.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <a
                href={`mailto:${SUPPORT_EMAIL}?subject=DOXORA%20Maintenance%20Support`}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2563EB] text-white text-xs sm:text-sm font-semibold hover:bg-[#1D4ED8] transition-colors"
              >
                <Mail className="w-4 h-4" />
                <span>Contact Support ({SUPPORT_EMAIL})</span>
              </a>

              {isSignedInAny && (
                <button
                  type="button"
                  onClick={async () => {
                    await logout();
                    onNavigate('/login');
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              )}
            </div>
          </div>
        </main>

        <footer className="max-w-4xl w-full mx-auto flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#64748B] dark:text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#2563EB]" />
            <span>Read-only service status page</span>
          </span>
          {!isSignedInAny && (
            <button
              type="button"
              onClick={() => onNavigate('/login')}
              className="hover:text-[#111827] dark:hover:text-slate-300 transition-colors cursor-pointer"
            >
              Account Sign In
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}

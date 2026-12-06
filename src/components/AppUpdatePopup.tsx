import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  DEFAULT_APP_UPDATE_MESSAGE,
  DEFAULT_APP_UPDATE_TITLE,
  DEFAULT_APP_UPDATE_VERSION,
} from '../types/doxora';

interface AppUpdatePopupProps {
  currentPath: string;
}

function getSafeDownloadUrl(rawUrl?: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // Fallback regex check for simple URLs
    if (/^https?:\/\/\S+$/i.test(trimmed)) {
      return trimmed;
    }
  }
  return '';
}

export function AppUpdatePopup({ currentPath }: AppUpdatePopupProps) {
  const { platformConfig, isAdmin } = useAuth();
  const [dismissedKey, setDismissedKey] = useState<string>(() => {
    try {
      return window.sessionStorage.getItem('doxora_dismissed_app_update_v1') || '';
    } catch {
      return '';
    }
  });
  const [downloadStarted, setDownloadStarted] = useState(false);
  const [copied, setCopied] = useState(false);

  const safeUrl = useMemo(
    () => getSafeDownloadUrl(platformConfig.appUpdateUrl),
    [platformConfig.appUpdateUrl],
  );
  const versionLabel =
    (platformConfig.appUpdateVersion || '').trim() || DEFAULT_APP_UPDATE_VERSION;
  const titleText =
    (platformConfig.appUpdateTitle || '').trim() || DEFAULT_APP_UPDATE_TITLE;
  const messageText =
    (platformConfig.appUpdateMessage || '').trim() || DEFAULT_APP_UPDATE_MESSAGE;
  const isMandatory = Boolean(platformConfig.appUpdateForce);

  const activeKey = `${versionLabel}::${safeUrl}`;

  // Never show on the Admin Console itself, or during Maintenance Mode (for non-admins), or if disabled/no valid URL
  const shouldHideForRoute = currentPath === '/app/admin';
  const shouldHideForMaintenance = platformConfig.maintenanceMode && !isAdmin;
  const isDismissed = (!isMandatory || isAdmin) && dismissedKey === activeKey;

  if (
    !platformConfig.appUpdateEnabled ||
    !safeUrl ||
    shouldHideForRoute ||
    shouldHideForMaintenance ||
    isDismissed
  ) {
    return null;
  }

  const canDismiss = !isMandatory || isAdmin;

  const handleDismiss = () => {
    if (!canDismiss) return;
    setDismissedKey(activeKey);
    try {
      window.sessionStorage.setItem('doxora_dismissed_app_update_v1', activeKey);
    } catch {
      // ignore storage errors
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(safeUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // ignore clipboard restriction in embedded WebViews
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="doxora-app-update-title"
    >
      <div className="w-full max-w-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        {/* Top Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
              <Smartphone className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-100">
                  App Update Available
                </span>
                <span className="px-2 py-0.5 rounded-md bg-white/20 text-white font-mono text-[11px] font-semibold">
                  {versionLabel}
                </span>
              </div>
              <p className="text-xs text-blue-100 truncate">
                DOXORA Android APK Package
              </p>
            </div>
          </div>

          {canDismiss && (
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Close update popup"
              className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-4">
          <div className="space-y-2">
            <h2
              id="doxora-app-update-title"
              className="font-display text-lg font-bold text-[#111827] dark:text-white"
            >
              {titleText}
            </h2>
            <p className="text-sm text-[#475569] dark:text-slate-300 leading-relaxed whitespace-pre-wrap max-h-48 overflow-y-auto">
              {messageText}
            </p>
          </div>

          <div className="rounded-xl border border-blue-100 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 p-3.5 flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300">
            <Sparkles className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Tap <span className="font-semibold">Download Updated APK</span> below to get the latest
              release directly, then open the downloaded file to install the update.
            </p>
          </div>

          {downloadStarted && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200 flex items-start gap-2">
              <Check className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Download triggered. If your Android APK wrapper did not start automatically, tap{' '}
                <span className="font-semibold">Copy Link</span> and open it in Chrome.
              </span>
            </div>
          )}

          {isMandatory && isAdmin && (
            <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
              Admin Notice: Mandatory mode is active for users; you can dismiss this preview as Admin.
            </p>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex flex-col gap-2.5">
          <a
            href={safeUrl}
            target="_blank"
            rel="noopener noreferrer"
            download
            onClick={() => setDownloadStarted(true)}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] transition-colors shadow-sm"
          >
            <Download className="w-4 h-4" />
            <span>Download Updated Version ({versionLabel})</span>
            <ExternalLink className="w-3.5 h-3.5 opacity-80" />
          </a>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleCopyLink}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Link Copied' : 'Copy Download Link'}</span>
            </button>

            {canDismiss && (
              <button
                type="button"
                onClick={handleDismiss}
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {isMandatory && isAdmin ? 'Dismiss (Admin)' : 'Remind Me Later'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

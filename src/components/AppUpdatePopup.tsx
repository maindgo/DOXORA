import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { resolveApiUrl } from '../lib/apiClient';
import {
  DEFAULT_APP_UPDATE_VERSION,
  sanitizeAppUpdateMessage,
  sanitizeAppUpdateTitle,
} from '../types/doxora';

interface AppUpdatePopupProps {
  currentPath: string;
}

const SESSION_DISMISS_KEY = 'doxora_dismissed_web_update_v1';
const APPLIED_MANUAL_UPDATE_KEY = 'doxora_applied_manual_update_v1';

async function fetchLatestDeployedBuildId(): Promise<string | null> {
  const candidates = [`/version.json?t=${Date.now()}`, resolveApiUrl(`/api/app-version?t=${Date.now()}`)];
  for (const url of candidates) {
    try {
      const res = await fetch(url, {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) continue;
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('application/json')) continue;
      const data = (await res.json()) as { buildId?: string };
      if (typeof data?.buildId === 'string' && data.buildId.trim() && data.buildId !== 'dev') {
        return data.buildId.trim();
      }
    } catch {
      // try next candidate
    }
  }
  return null;
}

async function clearAppCachesAndReload(): Promise<void> {
  try {
    if (typeof window.__doxoraApplySwUpdate === 'function') {
      await Promise.race([
        window.__doxoraApplySwUpdate(false),
        new Promise<void>((resolve) => window.setTimeout(resolve, 1500)),
      ]).catch(() => undefined);
    }

    if (typeof caches !== 'undefined') {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }

    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        registrations.map(async (reg) => {
          try {
            if (reg.waiting) {
              reg.waiting.postMessage({ type: 'SKIP_WAITING' });
            }
            await reg.update();
          } catch {
            // ignore registration update failures
          }
        }),
      );
    }
  } catch {
    // ignore cache clear failures and still reload
  }

  window.location.reload();
}

export function AppUpdatePopup({ currentPath }: AppUpdatePopupProps) {
  const { platformConfig, isAdmin } = useAuth();
  const [detectedBuildId, setDetectedBuildId] = useState<string | null>(null);
  const [swUpdateReady, setSwUpdateReady] = useState(false);
  const [updating, setUpdating] = useState(false);

  const [sessionDismissedKey, setSessionDismissedKey] = useState<string>(() => {
    try {
      return window.sessionStorage.getItem(SESSION_DISMISS_KEY) || '';
    } catch {
      return '';
    }
  });

  const [appliedManualKey, setAppliedManualKey] = useState<string>(() => {
    try {
      return window.localStorage.getItem(APPLIED_MANUAL_UPDATE_KEY) || '';
    } catch {
      return '';
    }
  });

  const autoDetectEnabled = platformConfig.appUpdateAutoDetect !== false;
  const currentBuildId = typeof __DOXORA_BUILD_ID__ === 'string' ? __DOXORA_BUILD_ID__ : 'dev';

  const checkDeployedVersion = useCallback(async () => {
    if (!autoDetectEnabled) return;
    if (currentBuildId === 'dev') return;
    const remoteBuildId = await fetchLatestDeployedBuildId();
    if (remoteBuildId && remoteBuildId !== currentBuildId) {
      setDetectedBuildId(remoteBuildId);
    }
  }, [autoDetectEnabled, currentBuildId]);

  // Listen for Service Worker update notifications & poll for new GitHub/web deployments
  useEffect(() => {
    if (!autoDetectEnabled) return;

    const handleSwAvailable = () => {
      setSwUpdateReady(true);
    };
    window.addEventListener('doxora:sw-update-available', handleSwAvailable);

    void checkDeployedVersion();
    const intervalId = window.setInterval(() => {
      void checkDeployedVersion();
    }, 45_000);

    const handleFocus = () => {
      void checkDeployedVersion();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkDeployedVersion();
      }
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('doxora:sw-update-available', handleSwAvailable);
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [autoDetectEnabled, checkDeployedVersion]);

  const manualVersionLabel =
    (platformConfig.appUpdateVersion || '').trim() || DEFAULT_APP_UPDATE_VERSION;
  const manualNonce = (platformConfig.appUpdateNonce || '').trim();
  const manualKey = `${manualVersionLabel}::${manualNonce}`;
  const isManualPopupActive =
    Boolean(platformConfig.appUpdateEnabled) && appliedManualKey !== manualKey;

  const isAutoUpdateDetected =
    autoDetectEnabled && (Boolean(detectedBuildId) || swUpdateReady);

  const shouldHideForRoute = currentPath === '/app/admin';
  const shouldHideForMaintenance = platformConfig.maintenanceMode && !isAdmin;

  const activeUpdateKey = isAutoUpdateDetected
    ? `build::${detectedBuildId || 'sw'}::${isManualPopupActive ? manualKey : 'auto'}`
    : isManualPopupActive
      ? `manual::${manualKey}`
      : '';

  const isMandatory = isManualPopupActive && Boolean(platformConfig.appUpdateForce);
  const isDismissed =
    (!isMandatory || isAdmin) && Boolean(activeUpdateKey) && sessionDismissedKey === activeUpdateKey;

  if (
    (!isManualPopupActive && !isAutoUpdateDetected) ||
    shouldHideForRoute ||
    shouldHideForMaintenance ||
    isDismissed
  ) {
    return null;
  }

  const versionBadge = isManualPopupActive
    ? manualVersionLabel
    : detectedBuildId
      ? `Build ${detectedBuildId.slice(0, 7)}`
      : 'Latest';

  const titleText = isManualPopupActive
    ? sanitizeAppUpdateTitle(platformConfig.appUpdateTitle)
    : sanitizeAppUpdateTitle();

  const messageText = isManualPopupActive
    ? sanitizeAppUpdateMessage(platformConfig.appUpdateMessage)
    : 'A newer version of DOXORA has been published. Download and apply the update now to see all latest changes and features.';

  const canDismiss = !isMandatory || isAdmin;

  const handleDismiss = () => {
    if (!canDismiss || updating) return;
    setSessionDismissedKey(activeUpdateKey);
    try {
      window.sessionStorage.setItem(SESSION_DISMISS_KEY, activeUpdateKey);
    } catch {
      // ignore storage errors
    }
  };

  const handleDownloadAndUpdate = async () => {
    if (updating) return;
    setUpdating(true);

    if (isManualPopupActive) {
      setAppliedManualKey(manualKey);
      try {
        window.localStorage.setItem(APPLIED_MANUAL_UPDATE_KEY, manualKey);
      } catch {
        // ignore storage errors
      }
    }

    await clearAppCachesAndReload();
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="doxora-app-update-title"
    >
      <div className="w-full max-w-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5 text-white" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-100">
                  App Update Available
                </span>
                <span className="px-2 py-0.5 rounded-md bg-white/20 text-white font-mono text-[11px] font-semibold">
                  {versionBadge}
                </span>
              </div>
              <p className="text-xs text-blue-100 truncate">
                DOXORA Web Application
              </p>
            </div>
          </div>

          {canDismiss && (
            <button
              type="button"
              onClick={handleDismiss}
              disabled={updating}
              aria-label="Close update popup"
              className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/15 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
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
            <CheckCircle2 className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              Your saved documents and session stay intact. Tapping update downloads the newest
              release and opens the updated app immediately.
            </p>
          </div>

          {isMandatory && isAdmin && (
            <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
              Admin Notice: Mandatory mode is active for users; you can dismiss this preview as Admin.
            </p>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex flex-col gap-2">
          <button
            type="button"
            disabled={updating}
            onClick={() => void handleDownloadAndUpdate()}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#2563EB] text-white text-sm font-semibold hover:bg-[#1D4ED8] transition-colors shadow-sm cursor-pointer disabled:opacity-70"
          >
            {updating ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span>
              {updating
                ? 'Downloading & Updating App...'
                : `Download & Update Now (${versionBadge})`}
            </span>
          </button>

          {canDismiss && (
            <button
              type="button"
              disabled={updating}
              onClick={handleDismiss}
              className="w-full px-3.5 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
            >
              {isMandatory && isAdmin ? 'Dismiss (Admin)' : 'Remind Me Later'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

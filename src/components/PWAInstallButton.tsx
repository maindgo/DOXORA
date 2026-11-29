import React, { useEffect, useState } from 'react';
import { Download, ExternalLink, MonitorSmartphone, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ className = '' }) => {
  const { isInstallable, isInstalled, isIOS, isInIframe, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (!showGuide) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowGuide(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showGuide]);

  // Hide automatically when running as an already-installed standalone PWA
  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      setInstalling(true);
      try {
        const accepted = await install();
        if (!accepted) {
          return;
        }
      } finally {
        setInstalling(false);
      }
      return;
    }
    setShowGuide(true);
  };

  const currentUrl = typeof window !== 'undefined' ? window.location.href : '/';

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        disabled={installing}
        aria-label="Download DOXORA app"
        title="Install DOXORA app"
        className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-blue-200 dark:border-blue-800/80 bg-blue-50/80 dark:bg-blue-950/40 text-[#2563EB] dark:text-[#60A5FA] hover:bg-blue-100/80 dark:hover:bg-blue-900/50 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${className}`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden sm:inline">{installing ? 'Installing...' : 'Download App'}</span>
        <span className="sm:hidden">{installing ? '...' : 'App'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-title"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 shadow-xl space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="w-14 h-14 rounded-2xl bg-white border border-slate-200 dark:border-slate-700 p-1.5 shrink-0 flex items-center justify-center shadow-xs">
                  <img
                    src="/pwa-192x192.png"
                    alt="DOXORA app icon"
                    className="w-full h-full object-contain rounded-xl"
                  />
                </div>
                <div>
                  <h3
                    id="pwa-install-title"
                    className="font-display text-lg font-bold text-[#111827] dark:text-white"
                  >
                    Install DOXORA
                  </h3>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">
                    Documents. Simplified.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install dialog"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5 text-sm text-slate-700 dark:text-slate-300">
                <p className="font-semibold text-[#111827] dark:text-white flex items-center gap-2">
                  <Share className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" />
                  Install on iPhone or iPad
                </p>
                <ol className="list-decimal list-inside space-y-1.5 text-xs leading-relaxed">
                  <li>
                    Tap the <span className="font-semibold">Share</span> icon in the Safari toolbar.
                  </li>
                  <li>
                    Scroll down and select{' '}
                    <span className="font-semibold">Add to Home Screen</span>.
                  </li>
                  <li>
                    Tap <span className="font-semibold">Add</span> to save DOXORA with the app icon.
                  </li>
                </ol>
              </div>
            ) : (
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5 text-sm text-slate-700 dark:text-slate-300">
                <p className="font-semibold text-[#111827] dark:text-white flex items-center gap-2">
                  <MonitorSmartphone className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" />
                  Install on Desktop or Android
                </p>
                <ol className="list-decimal list-inside space-y-1.5 text-xs leading-relaxed">
                  {isInIframe && (
                    <li>
                      Open DOXORA in a standalone browser tab using the button below so your browser
                      can show the native install prompt.
                    </li>
                  )}
                  <li>
                    In Chrome, Edge, or Brave, click the{' '}
                    <span className="font-semibold">Install</span> icon in the right side of the
                    address bar (or open the browser menu and choose{' '}
                    <span className="font-semibold">Install DOXORA</span>).
                  </li>
                  <li>
                    On Android Chrome, tap the menu (<span className="font-semibold">&#8942;</span>)
                    and choose <span className="font-semibold">Add to Home screen</span>.
                  </li>
                </ol>
              </div>
            )}

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
              {isInIframe && (
                <a
                  href={currentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open in Browser Tab</span>
                </a>
              )}
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

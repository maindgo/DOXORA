import React, { useEffect, useState } from 'react';
import { DoxoraLogo } from './DoxoraLogo';

interface SplashScreenProps {
  onComplete: () => void;
}

export const UPLOADED_LOGO_PATH =
  '/assets/aistudio/file_000000008d5482118df9438c88d15a0f_07df911b.webp';

export function SplashScreen({ onComplete }: SplashScreenProps) {
  const [progress, setProgress] = useState(22);
  const [fadingOut, setFadingOut] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    const t1 = setTimeout(() => setProgress(62), 200);
    const t2 = setTimeout(() => setProgress(94), 650);
    const t3 = setTimeout(() => {
      setProgress(100);
      setFadingOut(true);
    }, 1000);
    const t4 = setTimeout(() => {
      onComplete();
    }, 1250);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      clearTimeout(t4);
    };
  }, [onComplete]);

  return (
    <div
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-white dark:bg-[#0B1120] px-6 transition-opacity duration-300 ${
        fadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      role="status"
      aria-label="Loading DOXORA"
    >
      <div className="max-w-sm w-full flex flex-col items-center text-center space-y-6">
        {/* Uploaded DOXORA Brand Logo */}
        <div className="bg-white rounded-3xl p-4 sm:p-5 shadow-xs border border-slate-100 dark:border-slate-800">
          {!imgFailed ? (
            <img
              src={UPLOADED_LOGO_PATH}
              alt="DOXORA — Documents. Simplified."
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-48 sm:w-56 h-auto object-contain mx-auto"
            />
          ) : (
            <div className="w-48 sm:w-56 py-6 flex flex-col items-center justify-center gap-2">
              <DoxoraLogo size={52} />
              <span className="font-display text-xl font-bold text-[#111827]">DOXORA</span>
            </div>
          )}
        </div>

        {/* Tagline & Loading Bar Below Logo */}
        <div className="w-full space-y-3">
          <p className="font-display text-base sm:text-lg font-semibold tracking-tight text-[#111827] dark:text-white">
            Documents. Simplified.
          </p>

          <div className="w-full max-w-[240px] mx-auto space-y-2">
            <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-[#2563EB] rounded-full transition-all duration-500 ease-out"
                style={{ width: `${progress}%` }}
              />
            </div>
            <p className="text-xs text-[#64748B] dark:text-slate-400">
              Loading your workspace...
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

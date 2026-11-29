import React from 'react';
import { Megaphone } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { SUPPORT_EMAIL } from '../types/doxora';

function renderAnnouncementWithEmail(text: string) {
  const parts = text.split(new RegExp(`(${SUPPORT_EMAIL.replace('.', '\\.')})`, 'gi'));
  return parts.map((part, idx) =>
    part.toLowerCase() === SUPPORT_EMAIL.toLowerCase() ? (
      <a
        key={`${part}-${idx}`}
        href={`mailto:${SUPPORT_EMAIL}`}
        className="underline font-bold text-[#2563EB] dark:text-[#60A5FA] hover:text-[#1D4ED8] dark:hover:text-blue-300 mx-0.5"
      >
        {part}
      </a>
    ) : (
      <React.Fragment key={`${idx}-${part.slice(0, 8)}`}>{part}</React.Fragment>
    ),
  );
}

export function AnnouncementBanner() {
  const { platformConfig } = useAuth();

  if (!platformConfig.announcementEnabled || !platformConfig.announcementText.trim()) {
    return null;
  }

  const text = platformConfig.announcementText.trim();

  return (
    <div
      role="region"
      aria-label="Platform announcement"
      className="w-full bg-blue-50/90 dark:bg-blue-950/35 border-b border-blue-200/80 dark:border-blue-900/70 text-[#111827] dark:text-slate-100 overflow-hidden"
    >
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-9 flex items-center gap-2.5">
        <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-[#2563EB]/10 dark:bg-[#2563EB]/25 text-[#2563EB] dark:text-[#60A5FA] shrink-0">
          <Megaphone className="w-3.5 h-3.5" />
        </span>

        <div className="flex-1 min-w-0 overflow-hidden">
          <div className="animate-announcement-marquee items-center text-xs font-medium tracking-wide whitespace-nowrap">
            <span className="pr-16 inline-flex items-center">
              {renderAnnouncementWithEmail(text)}
            </span>
            <span aria-hidden="true" className="pr-16 inline-flex items-center">
              {renderAnnouncementWithEmail(text)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

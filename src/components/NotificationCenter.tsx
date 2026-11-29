import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Bell, Check, Info, Megaphone, ShieldAlert, Wrench, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatTimestamp, type MessageCategory } from '../types/doxora';

function getCategoryMeta(category: MessageCategory) {
  switch (category) {
    case 'warning':
      return {
        label: 'Account Warning',
        icon: AlertTriangle,
        color: 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40',
      };
    case 'security_alert':
      return {
        label: 'Security Alert',
        icon: ShieldAlert,
        color: 'text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40',
      };
    case 'maintenance':
      return {
        label: 'Maintenance',
        icon: Wrench,
        color: 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40',
      };
    case 'announcement':
      return {
        label: 'Announcement',
        icon: Megaphone,
        color: 'text-[#2563EB] dark:text-[#60A5FA] bg-blue-50 dark:bg-blue-950/40',
      };
    default:
      return {
        label: 'Message',
        icon: Info,
        color: 'text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800',
      };
  }
}

export function NotificationCenter() {
  const {
    isGuest,
    notifications,
    publicNotices,
    unreadNotificationCount,
    markNotificationRead,
  } = useAuth();
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [open]);

  if (isGuest) return null;

  const totalCount = notifications.length + publicNotices.length;

  return (
    <div ref={panelRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Open notifications and admin messages"
        className="relative p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
      >
        <Bell className="w-4 h-4" />
        {unreadNotificationCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
            {unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Message and Notification Center"
          className="absolute right-0 mt-2 w-80 sm:w-96 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] shadow-xl z-50 overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <div>
              <h3 className="font-display text-sm font-bold text-[#111827] dark:text-white">
                Message &amp; Notification Center
              </h3>
              <p className="text-[11px] text-[#64748B] dark:text-slate-400">
                {unreadNotificationCount} unread · {totalCount} total
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close notifications"
              className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
            {totalCount === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-[#64748B] dark:text-slate-400">
                No notifications or admin messages yet.
              </div>
            ) : (
              <>
                {notifications.map((n) => {
                  const meta = getCategoryMeta(n.category);
                  const Icon = meta.icon;
                  return (
                    <div
                      key={n.id}
                      className={`p-4 space-y-1.5 ${
                        n.isRead ? 'opacity-80' : 'bg-blue-50/40 dark:bg-blue-950/20'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold ${meta.color}`}
                        >
                          <Icon className="w-3 h-3" />
                          <span>{meta.label}</span>
                        </span>
                        {!n.isRead && (
                          <button
                            type="button"
                            onClick={() => markNotificationRead(n.id)}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
                          >
                            <Check className="w-3 h-3" />
                            <span>Mark read</span>
                          </button>
                        )}
                      </div>
                      <p className="text-xs font-semibold text-[#111827] dark:text-white">
                        {n.title}
                      </p>
                      <p className="text-xs text-[#64748B] dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                        {n.body}
                      </p>
                      <p className="text-[10px] text-[#64748B] dark:text-slate-500">
                        {formatTimestamp(n.createdAt)}
                      </p>
                    </div>
                  );
                })}

                {publicNotices.map((notice) => {
                  const meta = getCategoryMeta(notice.category);
                  const Icon = meta.icon;
                  return (
                    <div key={notice.id} className="p-4 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold ${meta.color}`}
                        >
                          <Icon className="w-3 h-3" />
                          <span>{meta.label}</span>
                        </span>
                        <span className="text-[10px] text-[#64748B] dark:text-slate-500">
                          Platform Notice
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-[#111827] dark:text-white">
                        {notice.title}
                      </p>
                      <p className="text-xs text-[#64748B] dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                        {notice.body}
                      </p>
                      <p className="text-[10px] text-[#64748B] dark:text-slate-500">
                        {formatTimestamp(notice.createdAt)}
                      </p>
                    </div>
                  );
                })}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, Megaphone, ShieldAlert, Wrench, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatTimestamp, type MessageCategory } from '../types/doxora';

interface PopupMessageItem {
  kind: 'notification' | 'notice';
  id: string;
  category: MessageCategory;
  title: string;
  body: string;
  createdAt: unknown;
}

function getAckStorageKey(uid: string): string {
  return `doxora_ack_notices_v1_${uid}`;
}

function loadAckedNoticeIds(uid: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(getAckStorageKey(uid));
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((v): v is string => typeof v === 'string'));
  } catch {
    return new Set();
  }
}

function saveAckedNoticeIds(uid: string, ids: Set<string>): void {
  try {
    window.localStorage.setItem(getAckStorageKey(uid), JSON.stringify(Array.from(ids).slice(-100)));
  } catch {
    // ignore storage errors
  }
}

function getCategoryStyle(category: MessageCategory) {
  switch (category) {
    case 'warning':
      return {
        label: 'Account Warning',
        icon: AlertTriangle,
        iconBox: 'bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400',
      };
    case 'security_alert':
      return {
        label: 'Security Alert',
        icon: ShieldAlert,
        iconBox: 'bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400',
      };
    case 'maintenance':
      return {
        label: 'Maintenance Notice',
        icon: Wrench,
        iconBox: 'bg-blue-50 dark:bg-blue-950/50 text-[#2563EB] dark:text-[#60A5FA]',
      };
    case 'announcement':
      return {
        label: 'Announcement from Admin',
        icon: Megaphone,
        iconBox: 'bg-blue-50 dark:bg-blue-950/50 text-[#2563EB] dark:text-[#60A5FA]',
      };
    default:
      return {
        label: 'Message from Admin',
        icon: Info,
        iconBox: 'bg-blue-50 dark:bg-blue-950/50 text-[#2563EB] dark:text-[#60A5FA]',
      };
  }
}

export function AdminMessagePopup() {
  const {
    firebaseUser,
    isGuest,
    isAdmin,
    notifications,
    publicNotices,
    markNotificationRead,
  } = useAuth();

  const uid = firebaseUser?.uid || '';
  const [ackedNoticeIds, setAckedNoticeIds] = useState<Set<string>>(() =>
    uid ? loadAckedNoticeIds(uid) : new Set(),
  );
  const [sessionDismissedIds, setSessionDismissedIds] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (uid) {
      setAckedNoticeIds(loadAckedNoticeIds(uid));
    } else {
      setAckedNoticeIds(new Set());
    }
    setSessionDismissedIds(new Set());
  }, [uid]);

  const pendingQueue = useMemo<PopupMessageItem[]>(() => {
    if (isGuest || !firebaseUser) return [];

    const items: PopupMessageItem[] = [];

    // 1. Direct unread messages/warnings sent to this user
    for (const n of notifications) {
      if (!n.isRead && n.senderUid !== firebaseUser.uid && !sessionDismissedIds.has(n.id)) {
        items.push({
          kind: 'notification',
          id: n.id,
          category: n.category,
          title: n.title,
          body: n.body,
          createdAt: n.createdAt,
        });
      }
    }

    // 2. Active broadcast notices from admin (shown to regular users)
    if (!isAdmin) {
      for (const notice of publicNotices) {
        if (
          notice.active &&
          !ackedNoticeIds.has(notice.id) &&
          !sessionDismissedIds.has(notice.id)
        ) {
          items.push({
            kind: 'notice',
            id: notice.id,
            category: notice.category,
            title: notice.title,
            body: notice.body,
            createdAt: notice.createdAt,
          });
        }
      }
    }

    return items;
  }, [ackedNoticeIds, firebaseUser, isAdmin, isGuest, notifications, publicNotices, sessionDismissedIds]);

  const current = pendingQueue[0] ?? null;
  if (!current) return null;

  const meta = getCategoryStyle(current.category);
  const Icon = meta.icon;

  const handleAcknowledge = async () => {
    if (busy) return;
    setBusy(true);
    try {
      if (current.kind === 'notification') {
        await markNotificationRead(current.id);
      } else if (uid) {
        const next = new Set(ackedNoticeIds);
        next.add(current.id);
        setAckedNoticeIds(next);
        saveAckedNoticeIds(uid, next);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDismissLater = () => {
    setSessionDismissedIds((prev) => {
      const next = new Set(prev);
      next.add(current.id);
      return next;
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-popup-title"
    >
      <div className="w-full max-w-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${meta.iconBox}`}>
              <Icon className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] truncate">
                {meta.label}
              </p>
              <p className="text-[11px] text-[#64748B] dark:text-slate-400 tabular-nums">
                {formatTimestamp(current.createdAt)}
                {pendingQueue.length > 1 ? ` · 1 of ${pendingQueue.length}` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDismissLater}
            aria-label="Close popup for now"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 sm:p-6 space-y-3">
          <h2
            id="admin-popup-title"
            className="font-display text-lg font-bold text-[#111827] dark:text-white"
          >
            {current.title}
          </h2>
          <p className="text-sm text-[#475569] dark:text-slate-300 leading-relaxed whitespace-pre-wrap max-h-60 overflow-y-auto">
            {current.body}
          </p>
        </div>

        <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={handleDismissLater}
            disabled={busy}
            className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Later
          </button>
          <button
            type="button"
            onClick={handleAcknowledge}
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] transition-colors disabled:opacity-50 cursor-pointer"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{busy ? 'Saving...' : 'Got it'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

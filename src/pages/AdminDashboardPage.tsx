import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  CalendarClock,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  LayoutDashboard,
  Megaphone,
  MessageSquare,
  RefreshCw,
  Rocket,
  Search,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
  UserMinus,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { collection, onSnapshot, query } from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import {
  executeUserModeration,
  fetchGuestMetrics,
  fetchTotalPlatformActivities,
  getDisplayAccountStatus,
  sendAdminMessage,
  updatePlatformConfigAdmin,
  type ModerationActionInput,
} from '../lib/adminRepo';
import { db } from '../lib/firebase';
import {
  DEFAULT_ANNOUNCEMENT_TEXT,
  DEFAULT_APP_UPDATE_MESSAGE,
  DEFAULT_APP_UPDATE_TITLE,
  DEFAULT_APP_UPDATE_VERSION,
  sanitizeAppUpdateMessage,
  sanitizeAppUpdateTitle,
  DEFAULT_MAINTENANCE_MESSAGE,
  DEFAULT_MAINTENANCE_SCHEDULE,
  DEFAULT_MAINTENANCE_UPDATE_ITEMS,
  formatBytes,
  formatTimestamp,
  PRIMARY_ADMIN_EMAIL,
  type AccountSecurityStatus,
  type AdminMessageRecord,
  type MessageCategory,
  type SecurityLogRecord,
  type UserProfile,
} from '../types/doxora';

export type AdminSectionId =
  | 'overview'
  | 'users'
  | 'security'
  | 'messages'
  | 'maintenance'
  | 'phase2'
  | 'announcement'
  | 'appUpdate'
  | 'settings';

const ADMIN_TABS: {
  id: AdminSectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'users', label: 'User Management', icon: Users },
  { id: 'security', label: 'Security Center', icon: ShieldAlert },
  { id: 'messages', label: 'Messages', icon: MessageSquare },
  { id: 'maintenance', label: 'Maintenance Control', icon: Wrench },
  { id: 'phase2', label: 'Phase 2 Updates', icon: Rocket },
  { id: 'announcement', label: 'Announcement Settings', icon: Megaphone },
  { id: 'appUpdate', label: 'App Updates', icon: RefreshCw },
  { id: 'settings', label: 'Admin Settings', icon: Settings },
];

function statusBadge(user: UserProfile) {
  if (user.isDeactivated) {
    return {
      label: 'Deactivated',
      cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
    };
  }
  const st = getDisplayAccountStatus(user);
  switch (st) {
    case 'warning_issued':
      return {
        label: 'Warning Issued',
        cls: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
      };
    case 'temporary_block':
      return {
        label: 'Temporary Block',
        cls: 'bg-orange-50 text-orange-700 dark:bg-orange-950/50 dark:text-orange-300',
      };
    case 'under_investigation':
      return {
        label: 'Under Investigation',
        cls: 'bg-purple-50 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300',
      };
    case 'permanently_blocked':
      return {
        label: 'Permanently Blocked',
        cls: 'bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300',
      };
    default:
      return {
        label: 'Active',
        cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
      };
  }
}

interface PendingModerationModal {
  user: UserProfile;
  action: ModerationActionInput['action'];
  title: string;
  description: string;
  danger?: boolean;
}

export function AdminDashboardPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { firebaseUser, isAdmin, platformConfig } = useAuth();
  const [section, setSection] = useState<AdminSectionId>('overview');

  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [securityLogs, setSecurityLogs] = useState<SecurityLogRecord[]>([]);
  const [adminMessages, setAdminMessages] = useState<AdminMessageRecord[]>([]);
  const [guestStats, setGuestStats] = useState({ activeGuestCount: 0, totalGuestSessionsIssued: 0 });
  const [totalActivityCount, setTotalActivityCount] = useState(0);

  const [userSearch, setUserSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | AccountSecurityStatus | 'deactivated'>('all');
  const [selectedUser, setSelectedUser] = useState<UserProfile | null>(null);

  // Moderation confirmation modal state
  const [pendingAction, setPendingAction] = useState<PendingModerationModal | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [blockHours, setBlockHours] = useState(24);
  const [customWarningMsg, setCustomWarningMsg] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  // Messaging center state
  const [msgTargetType, setMsgTargetType] = useState<'individual' | 'broadcast'>('broadcast');
  const [msgRecipientUid, setMsgRecipientUid] = useState('');
  const [msgCategory, setMsgCategory] = useState<MessageCategory>('announcement');
  const [msgTitle, setMsgTitle] = useState('');
  const [msgBody, setMsgBody] = useState('');
  const [msgBusy, setMsgBusy] = useState(false);

  // Platform settings draft state
  const [maintDraftMsg, setMaintDraftMsg] = useState(
    platformConfig.maintenanceMessage || DEFAULT_MAINTENANCE_MESSAGE,
  );
  const [maintScheduleDraft, setMaintScheduleDraft] = useState(
    platformConfig.maintenanceSchedule || DEFAULT_MAINTENANCE_SCHEDULE,
  );
  const [maintUpdatesDraft, setMaintUpdatesDraft] = useState(
    (platformConfig.maintenanceUpdateItems && platformConfig.maintenanceUpdateItems.length > 0
      ? platformConfig.maintenanceUpdateItems
      : DEFAULT_MAINTENANCE_UPDATE_ITEMS
    ).join('\n'),
  );
  const [maintReason, setMaintReason] = useState('');
  const [maintConfirmOpen, setMaintConfirmOpen] = useState(false);
  const [nextMaintState, setNextMaintState] = useState<boolean>(!platformConfig.maintenanceMode);

  const [announceEnabledDraft, setAnnounceEnabledDraft] = useState(
    platformConfig.announcementEnabled,
  );
  const [announceTextDraft, setAnnounceTextDraft] = useState(
    platformConfig.announcementText || DEFAULT_ANNOUNCEMENT_TEXT,
  );
  const [phase2VisibleDraft, setPhase2VisibleDraft] = useState(platformConfig.phase2Visible);
  const [appUpdateEnabledDraft, setAppUpdateEnabledDraft] = useState(
    Boolean(platformConfig.appUpdateEnabled),
  );
  const [appUpdateAutoDetectDraft, setAppUpdateAutoDetectDraft] = useState(
    platformConfig.appUpdateAutoDetect !== false,
  );
  const [appUpdateVersionDraft, setAppUpdateVersionDraft] = useState(
    platformConfig.appUpdateVersion || DEFAULT_APP_UPDATE_VERSION,
  );
  const [appUpdateTitleDraft, setAppUpdateTitleDraft] = useState(
    sanitizeAppUpdateTitle(platformConfig.appUpdateTitle),
  );
  const [appUpdateMessageDraft, setAppUpdateMessageDraft] = useState(
    sanitizeAppUpdateMessage(platformConfig.appUpdateMessage),
  );
  const [appUpdateForceDraft, setAppUpdateForceDraft] = useState(
    Boolean(platformConfig.appUpdateForce),
  );
  const [settingsReason, setSettingsReason] = useState('');

  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    setMaintDraftMsg(platformConfig.maintenanceMessage || DEFAULT_MAINTENANCE_MESSAGE);
    setMaintScheduleDraft(platformConfig.maintenanceSchedule || DEFAULT_MAINTENANCE_SCHEDULE);
    setMaintUpdatesDraft(
      (platformConfig.maintenanceUpdateItems && platformConfig.maintenanceUpdateItems.length > 0
        ? platformConfig.maintenanceUpdateItems
        : DEFAULT_MAINTENANCE_UPDATE_ITEMS
      ).join('\n'),
    );
    setAnnounceEnabledDraft(platformConfig.announcementEnabled);
    setAnnounceTextDraft(platformConfig.announcementText || DEFAULT_ANNOUNCEMENT_TEXT);
    setPhase2VisibleDraft(platformConfig.phase2Visible);
    setAppUpdateEnabledDraft(Boolean(platformConfig.appUpdateEnabled));
    setAppUpdateAutoDetectDraft(platformConfig.appUpdateAutoDetect !== false);
    setAppUpdateVersionDraft(platformConfig.appUpdateVersion || DEFAULT_APP_UPDATE_VERSION);
    setAppUpdateTitleDraft(sanitizeAppUpdateTitle(platformConfig.appUpdateTitle));
    setAppUpdateMessageDraft(sanitizeAppUpdateMessage(platformConfig.appUpdateMessage));
    setAppUpdateForceDraft(Boolean(platformConfig.appUpdateForce));
  }, [platformConfig]);

  // Subscribe to Admin collections when verified admin is active
  useEffect(() => {
    if (!isAdmin || !db) return;

    const unsubUsers = onSnapshot(query(collection(db, 'users')), (snap) => {
      const rows = snap.docs.map((d) => d.data() as UserProfile);
      rows.sort((a, b) => {
        const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
        const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
        return tb - ta;
      });
      setAllUsers(rows);
      setSelectedUser((prev) => (prev ? rows.find((u) => u.uid === prev.uid) ?? prev : null));
    });

    const unsubLogs = onSnapshot(query(collection(db, 'securityLogs')), (snap) => {
      const rows = snap.docs.map((d) => d.data() as SecurityLogRecord);
      rows.sort((a, b) => {
        const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
        const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
        return tb - ta;
      });
      setSecurityLogs(rows);
    });

    const unsubMsgs = onSnapshot(query(collection(db, 'adminMessages')), (snap) => {
      const rows = snap.docs.map((d) => d.data() as AdminMessageRecord);
      rows.sort((a, b) => {
        const ta = (a.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
        const tb = (b.createdAt as { toMillis?: () => number })?.toMillis?.() ?? 0;
        return tb - ta;
      });
      setAdminMessages(rows);
    });

    void Promise.all([fetchGuestMetrics(), fetchTotalPlatformActivities()]).then(
      ([gStats, actCount]) => {
        setGuestStats(gStats);
        setTotalActivityCount(actCount);
      },
    );

    return () => {
      unsubUsers();
      unsubLogs();
      unsubMsgs();
    };
  }, [isAdmin]);

  // Compute live metrics
  const metrics = useMemo(() => {
    let active = 0;
    let deactivated = 0;
    let tempBlocked = 0;
    let permBlocked = 0;
    let underInvestigation = 0;
    let warnings = 0;
    const planCounts: Record<string, number> = { free: 0, plus: 0, pro: 0, business: 0 };

    for (const u of allUsers) {
      planCounts[u.plan || 'free'] = (planCounts[u.plan || 'free'] || 0) + 1;
      if (u.isDeactivated) {
        deactivated += 1;
        continue;
      }
      const st = getDisplayAccountStatus(u);
      if (st === 'permanently_blocked') permBlocked += 1;
      else if (st === 'temporary_block') tempBlocked += 1;
      else if (st === 'under_investigation') underInvestigation += 1;
      else if (st === 'warning_issued') {
        warnings += 1;
        active += 1;
      } else {
        active += 1;
      }
    }

    const recentAlerts = securityLogs.filter((l) =>
      ['warning_issued', 'temporary_block', 'permanently_blocked', 'under_investigation'].includes(
        l.action,
      ),
    );

    return {
      totalRegistered: allUsers.length,
      active,
      deactivated,
      guestUsers: guestStats.activeGuestCount,
      tempBlocked,
      permBlocked,
      underInvestigation,
      warnings,
      totalPlatformActivity: totalActivityCount,
      recentAlerts,
      planCounts,
    };
  }, [allUsers, guestStats.activeGuestCount, securityLogs, totalActivityCount]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return allUsers.filter((u) => {
      if (statusFilter === 'deactivated' && !u.isDeactivated) return false;
      if (
        statusFilter !== 'all' &&
        statusFilter !== 'deactivated' &&
        (u.isDeactivated || getDisplayAccountStatus(u) !== statusFilter)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q)
      );
    });
  }, [allUsers, statusFilter, userSearch]);

  const selectedUserLogs = useMemo(() => {
    if (!selectedUser) return [];
    return securityLogs.filter((l) => l.userId === selectedUser.uid);
  }, [securityLogs, selectedUser]);

  if (!isAdmin) {
    return (
      <div className="max-w-xl mx-auto my-12 bg-white dark:bg-[#111827] border border-red-200 dark:border-red-900 rounded-2xl p-8 text-center space-y-4">
        <ShieldAlert className="w-10 h-10 text-red-600 mx-auto" />
        <h1 className="font-display text-xl font-bold text-[#111827] dark:text-white">
          Administrator Access Required
        </h1>
        <p className="text-sm text-[#64748B] dark:text-slate-400">
          This area is strictly protected by server-side role verification and Firestore Security Rules.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('/app')}
          className="px-4 py-2 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] cursor-pointer"
        >
          Return to Dashboard
        </button>
      </div>
    );
  }

  const adminUid = firebaseUser!.uid;
  const adminEmail = firebaseUser!.email || PRIMARY_ADMIN_EMAIL;

  const openModerationDialog = (
    user: UserProfile,
    action: ModerationActionInput['action'],
    title: string,
    description: string,
    danger = false,
  ) => {
    setActionReason('');
    setBlockHours(24);
    setCustomWarningMsg('');
    setPendingAction({ user, action, title, description, danger });
  };

  const handleConfirmModeration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingAction) return;
    if (!actionReason.trim()) {
      setToast({ kind: 'error', text: 'Please enter a reason for this action.' });
      return;
    }
    setActionBusy(true);
    setToast(null);
    try {
      await executeUserModeration({
        targetUser: pendingAction.user,
        adminUid,
        adminEmail,
        action: pendingAction.action,
        reason: actionReason,
        durationHours: blockHours,
        customWarningMessage: customWarningMsg,
      });
      setToast({ kind: 'success', text: `${pendingAction.title} completed and logged.` });
      setPendingAction(null);
    } catch (err) {
      setToast({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to apply moderation action.',
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleSendMessageSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsgBusy(true);
    setToast(null);
    try {
      const targetUser = allUsers.find((u) => u.uid === msgRecipientUid);
      await sendAdminMessage({
        adminUid,
        adminEmail,
        targetType: msgTargetType,
        recipientUser: targetUser,
        category: msgCategory,
        title: msgTitle,
        body: msgBody,
      });
      setToast({ kind: 'success', text: 'Message sent and recorded in admin message history.' });
      setMsgTitle('');
      setMsgBody('');
    } catch (err) {
      setToast({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to send message.',
      });
    } finally {
      setMsgBusy(false);
    }
  };

  const parsedUpdateItemsDraft = useMemo(
    () =>
      maintUpdatesDraft
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, 10),
    [maintUpdatesDraft],
  );

  const handleSaveMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!maintReason.trim()) {
      setToast({ kind: 'error', text: 'Please provide a reason for toggling Maintenance Mode.' });
      return;
    }
    setActionBusy(true);
    setToast(null);
    try {
      await updatePlatformConfigAdmin({
        adminUid,
        adminEmail,
        nextConfig: {
          maintenanceMode: nextMaintState,
          maintenanceMessage: maintDraftMsg || DEFAULT_MAINTENANCE_MESSAGE,
          maintenanceSchedule: maintScheduleDraft || DEFAULT_MAINTENANCE_SCHEDULE,
          maintenanceUpdateItems:
            parsedUpdateItemsDraft.length > 0
              ? parsedUpdateItemsDraft
              : DEFAULT_MAINTENANCE_UPDATE_ITEMS,
          announcementEnabled: platformConfig.announcementEnabled,
          announcementText: platformConfig.announcementText || DEFAULT_ANNOUNCEMENT_TEXT,
          phase2Visible: platformConfig.phase2Visible,
          appUpdateEnabled: Boolean(platformConfig.appUpdateEnabled),
          appUpdateAutoDetect: platformConfig.appUpdateAutoDetect !== false,
          appUpdateVersion: platformConfig.appUpdateVersion || DEFAULT_APP_UPDATE_VERSION,
          appUpdateTitle: platformConfig.appUpdateTitle || DEFAULT_APP_UPDATE_TITLE,
          appUpdateMessage: platformConfig.appUpdateMessage || DEFAULT_APP_UPDATE_MESSAGE,
          appUpdateUrl: platformConfig.appUpdateUrl || '',
          appUpdateForce: Boolean(platformConfig.appUpdateForce),
          appUpdateNonce: platformConfig.appUpdateNonce || '',
        },
        auditAction: nextMaintState ? 'maintenance_enabled' : 'maintenance_disabled',
        reason: maintReason,
        previousMaintenanceMode: platformConfig.maintenanceMode,
      });
      setToast({
        kind: 'success',
        text: nextMaintState
          ? 'Maintenance Mode enabled. Normal users and guests now see the Maintenance Page.'
          : 'Maintenance Mode disabled. Platform access restored for all users.',
      });
      setMaintConfirmOpen(false);
      setMaintReason('');
    } catch (err) {
      setToast({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to update maintenance settings.',
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleSavePlatformSettings = async (
    reasonLabel: string,
    overrides?: Partial<{
      announcementEnabled: boolean;
      announcementText: string;
      phase2Visible: boolean;
      appUpdateEnabled: boolean;
      appUpdateAutoDetect: boolean;
      appUpdateVersion: string;
      appUpdateTitle: string;
      appUpdateMessage: string;
      appUpdateUrl: string;
      appUpdateForce: boolean;
      appUpdateNonce: string;
    }>,
  ) => {
    setActionBusy(true);
    setToast(null);
    try {
      await updatePlatformConfigAdmin({
        adminUid,
        adminEmail,
        nextConfig: {
          maintenanceMode: platformConfig.maintenanceMode,
          maintenanceMessage: maintDraftMsg || platformConfig.maintenanceMessage,
          maintenanceSchedule: maintScheduleDraft || DEFAULT_MAINTENANCE_SCHEDULE,
          maintenanceUpdateItems:
            parsedUpdateItemsDraft.length > 0
              ? parsedUpdateItemsDraft
              : DEFAULT_MAINTENANCE_UPDATE_ITEMS,
          announcementEnabled: overrides?.announcementEnabled ?? announceEnabledDraft,
          announcementText: overrides?.announcementText ?? announceTextDraft,
          phase2Visible: overrides?.phase2Visible ?? phase2VisibleDraft,
          appUpdateEnabled:
            overrides?.appUpdateEnabled ?? Boolean(platformConfig.appUpdateEnabled),
          appUpdateAutoDetect:
            overrides?.appUpdateAutoDetect ?? platformConfig.appUpdateAutoDetect !== false,
          appUpdateVersion:
            overrides?.appUpdateVersion ??
            (platformConfig.appUpdateVersion || DEFAULT_APP_UPDATE_VERSION),
          appUpdateTitle:
            overrides?.appUpdateTitle ??
            (platformConfig.appUpdateTitle || DEFAULT_APP_UPDATE_TITLE),
          appUpdateMessage:
            overrides?.appUpdateMessage ??
            (platformConfig.appUpdateMessage || DEFAULT_APP_UPDATE_MESSAGE),
          appUpdateUrl: overrides?.appUpdateUrl ?? (platformConfig.appUpdateUrl || ''),
          appUpdateForce:
            overrides?.appUpdateForce ?? Boolean(platformConfig.appUpdateForce),
          appUpdateNonce: overrides?.appUpdateNonce ?? (platformConfig.appUpdateNonce || ''),
        },
        auditAction: 'settings_updated',
        reason: settingsReason.trim() || reasonLabel,
        previousMaintenanceMode: platformConfig.maintenanceMode,
      });
      setSettingsReason('');
      setToast({ kind: 'success', text: 'Platform settings updated and audited.' });
    } catch (err) {
      setToast({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to save platform settings.',
      });
    } finally {
      setActionBusy(false);
    }
  };

  const handleSaveAppUpdateSettings = async (
    overrides?: Partial<{
      appUpdateEnabled: boolean;
      appUpdateAutoDetect: boolean;
    }>,
  ) => {
    const effectiveEnabled = overrides?.appUpdateEnabled ?? appUpdateEnabledDraft;
    const effectiveAutoDetect = overrides?.appUpdateAutoDetect ?? appUpdateAutoDetectDraft;
    if (overrides?.appUpdateEnabled !== undefined) {
      setAppUpdateEnabledDraft(overrides.appUpdateEnabled);
    }
    if (overrides?.appUpdateAutoDetect !== undefined) {
      setAppUpdateAutoDetectDraft(overrides.appUpdateAutoDetect);
    }
    const nextNonce = effectiveEnabled ? String(Date.now()) : platformConfig.appUpdateNonce || '';
    await handleSavePlatformSettings(
      effectiveEnabled
        ? `Enabled Web App Update popup (${appUpdateVersionDraft.trim() || DEFAULT_APP_UPDATE_VERSION})`
        : overrides?.appUpdateAutoDetect !== undefined
          ? `${effectiveAutoDetect ? 'Enabled' : 'Disabled'} automatic GitHub deploy update detection`
          : 'Disabled Web App Update popup',
      {
        appUpdateEnabled: effectiveEnabled,
        appUpdateAutoDetect: effectiveAutoDetect,
        appUpdateVersion: appUpdateVersionDraft.trim() || DEFAULT_APP_UPDATE_VERSION,
        appUpdateTitle: appUpdateTitleDraft.trim() || DEFAULT_APP_UPDATE_TITLE,
        appUpdateMessage: appUpdateMessageDraft.trim() || DEFAULT_APP_UPDATE_MESSAGE,
        appUpdateUrl: '',
        appUpdateForce: appUpdateForceDraft,
        appUpdateNonce: nextNonce,
      },
    );
  };

  const maxStatusChartVal = Math.max(
    1,
    metrics.active,
    metrics.deactivated,
    metrics.tempBlocked,
    metrics.permBlocked,
    metrics.underInvestigation,
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA]">
            <ShieldCheck className="w-4 h-4" />
            <span>Administrator Console · Verified ({adminEmail})</span>
          </div>
          <h1 className="font-display text-2xl font-bold text-[#111827] dark:text-white">
            DOXORA Admin &amp; Security Dashboard
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
              platformConfig.maintenanceMode
                ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                platformConfig.maintenanceMode ? 'bg-amber-500 animate-pulse' : 'bg-emerald-500'
              }`}
            />
            <span>
              {platformConfig.maintenanceMode ? 'Maintenance ON (Admin Bypass Active)' : 'Platform Online'}
            </span>
          </span>
        </div>
      </div>

      {toast && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-3 text-xs flex items-center justify-between gap-3 ${
            toast.kind === 'error'
              ? 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
              : 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          <span>{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="p-1 rounded hover:bg-black/5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Admin Layout: Left Sidebar Navigation + Active Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <aside className="lg:col-span-3 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-3 space-y-1">
          {ADMIN_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold transition-colors text-left cursor-pointer ${
                  active
                    ? 'bg-[#2563EB] text-white'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </aside>

        <div className="lg:col-span-9 space-y-6 min-w-0">
          {/* 1. OVERVIEW */}
          {section === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-3.5">
                {[
                  { label: 'Total Registered Users', value: metrics.totalRegistered, tone: 'text-[#111827] dark:text-white' },
                  { label: 'Active Users', value: metrics.active, tone: 'text-emerald-600 dark:text-emerald-400' },
                  { label: 'Deactivated Accounts', value: metrics.deactivated, tone: 'text-slate-600 dark:text-slate-300' },
                  { label: 'Guest Users', value: metrics.guestUsers, tone: 'text-[#2563EB] dark:text-[#60A5FA]' },
                  { label: 'Temporarily Blocked', value: metrics.tempBlocked, tone: 'text-orange-600 dark:text-orange-400' },
                  { label: 'Permanently Blocked', value: metrics.permBlocked, tone: 'text-red-600 dark:text-red-400' },
                  { label: 'Under Investigation', value: metrics.underInvestigation, tone: 'text-purple-600 dark:text-purple-400' },
                  { label: 'Total Platform Activity', value: metrics.totalPlatformActivity, tone: 'text-[#111827] dark:text-white' },
                  {
                    label: 'Maintenance Status',
                    value: platformConfig.maintenanceMode ? 'ON' : 'OFF',
                    tone: platformConfig.maintenanceMode
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400',
                  },
                  {
                    label: 'Web Update Popup',
                    value: platformConfig.appUpdateEnabled ? 'ON' : 'AUTO',
                    tone: platformConfig.appUpdateEnabled
                      ? 'text-[#2563EB] dark:text-[#60A5FA]'
                      : 'text-emerald-600 dark:text-emerald-400',
                  },
                  { label: 'Recent Security Alerts', value: metrics.recentAlerts.length, tone: 'text-red-600 dark:text-red-400' },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-1"
                  >
                    <p className="text-[11px] font-medium text-[#64748B] dark:text-slate-400">
                      {stat.label}
                    </p>
                    <p className={`font-mono text-2xl font-bold tabular-nums ${stat.tone}`}>
                      {stat.value}
                    </p>
                  </div>
                ))}
              </div>

              {/* Charts */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                  <h2 className="font-display text-sm font-bold text-[#111827] dark:text-white">
                    Account Status Breakdown
                  </h2>
                  <div className="space-y-3 text-xs">
                    {[
                      { label: 'Active', val: metrics.active, color: 'bg-emerald-500' },
                      { label: 'Warning Issued', val: metrics.warnings, color: 'bg-amber-500' },
                      { label: 'Under Investigation', val: metrics.underInvestigation, color: 'bg-purple-500' },
                      { label: 'Temporary Block', val: metrics.tempBlocked, color: 'bg-orange-500' },
                      { label: 'Permanently Blocked', val: metrics.permBlocked, color: 'bg-red-500' },
                      { label: 'Deactivated', val: metrics.deactivated, color: 'bg-slate-400' },
                    ].map((row) => (
                      <div key={row.label} className="space-y-1">
                        <div className="flex justify-between">
                          <span className="text-slate-700 dark:text-slate-300">{row.label}</span>
                          <span className="font-mono font-semibold tabular-nums">{row.val}</span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${row.color}`}
                            style={{ width: `${Math.round((row.val / maxStatusChartVal) * 100)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                  <h2 className="font-display text-sm font-bold text-[#111827] dark:text-white">
                    Recent Security Alerts &amp; Events
                  </h2>
                  {metrics.recentAlerts.length === 0 ? (
                    <p className="text-xs text-[#64748B] dark:text-slate-400">
                      No security warnings, blocks, or investigations logged yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-60 overflow-y-auto">
                      {metrics.recentAlerts.slice(0, 6).map((alert) => (
                        <div key={alert.id} className="py-2.5 space-y-0.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#111827] dark:text-white truncate">
                              {alert.action.replace(/_/g, ' ')} · {alert.userEmail || alert.userId}
                            </span>
                            <span className="text-[10px] text-[#64748B] dark:text-slate-400 shrink-0">
                              {formatTimestamp(alert.createdAt)}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#64748B] dark:text-slate-400 truncate">
                            Reason: {alert.reason}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* 2. USER MANAGEMENT */}
          {section === 'users' && (
            <div className="space-y-5">
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Search users by name, email, or UID..."
                      className="w-full pl-9 pr-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <select
                    value={statusFilter}
                    onChange={(e) =>
                      setStatusFilter(e.target.value as typeof statusFilter)
                    }
                    className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="all">All Statuses ({allUsers.length})</option>
                    <option value="active">Active</option>
                    <option value="warning_issued">Warning Issued</option>
                    <option value="under_investigation">Under Investigation</option>
                    <option value="temporary_block">Temporary Block</option>
                    <option value="permanently_blocked">Permanently Blocked</option>
                    <option value="deactivated">Deactivated</option>
                  </select>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                      <tr>
                        <th className="py-2.5 pr-4 font-medium">User</th>
                        <th className="py-2.5 px-3 font-medium">Status</th>
                        <th className="py-2.5 px-3 font-medium">Plan &amp; Storage</th>
                        <th className="py-2.5 px-3 font-medium">Created / Last Active</th>
                        <th className="py-2.5 pl-3 text-right font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {filteredUsers.map((u) => {
                        const badge = statusBadge(u);
                        const isSelfAdmin = u.email.toLowerCase() === PRIMARY_ADMIN_EMAIL;
                        return (
                          <tr key={u.uid} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                            <td className="py-3 pr-4">
                              <p className="font-semibold text-[#111827] dark:text-white">
                                {u.displayName || 'User'}
                              </p>
                              <p className="text-[11px] text-[#64748B] dark:text-slate-400">
                                {u.email}
                              </p>
                              <p className="font-mono text-[10px] text-slate-400">{u.uid}</p>
                            </td>
                            <td className="py-3 px-3">
                              <span className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-semibold ${badge.cls}`}>
                                {badge.label}
                              </span>
                            </td>
                            <td className="py-3 px-3 tabular-nums">
                              <p className="font-medium uppercase">{u.plan}</p>
                              <p className="text-[11px] text-[#64748B] dark:text-slate-400">
                                {formatBytes(u.storageUsedBytes)} · {u.aiRequestsUsed} AI ops
                              </p>
                            </td>
                            <td className="py-3 px-3 text-[11px] text-[#64748B] dark:text-slate-400">
                              <p>Created: {formatTimestamp(u.createdAt)}</p>
                              <p>Active: {formatTimestamp(u.lastActiveAt || u.updatedAt)}</p>
                            </td>
                            <td className="py-3 pl-3 text-right">
                              <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setSelectedUser(u)}
                                  className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                  title="Inspect account details"
                                >
                                  Inspect
                                </button>
                                {!isSelfAdmin && (
                                  <>
                                    {u.isDeactivated ? (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          openModerationDialog(
                                            u,
                                            'activated',
                                            'Activate Account',
                                            `Restore active status for ${u.email}.`,
                                          )
                                        }
                                        className="px-2 py-1 rounded-md bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                                      >
                                        Activate
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          openModerationDialog(
                                            u,
                                            'deactivated',
                                            'Deactivate Account',
                                            `Deactivate ${u.email} so they cannot access workspace tools.`,
                                            true,
                                          )
                                        }
                                        className="px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                      >
                                        Deactivate
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                      {filteredUsers.length === 0 && (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-[#64748B] dark:text-slate-400">
                            No matching users found.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Selected User Inspector */}
              {selectedUser && (
                <div className="bg-white dark:bg-[#111827] border border-blue-200 dark:border-blue-900 rounded-2xl p-5 space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className="font-display text-base font-bold text-[#111827] dark:text-white">
                        Account Inspector: {selectedUser.displayName}
                      </h3>
                      <p className="text-xs text-[#64748B] dark:text-slate-400">
                        {selectedUser.email} · UID: <code className="font-mono">{selectedUser.uid}</code>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedUser(null)}
                      className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60">
                      <p className="text-[#64748B] dark:text-slate-400">Current Status</p>
                      <p className="font-semibold mt-0.5">{statusBadge(selectedUser).label}</p>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60">
                      <p className="text-[#64748B] dark:text-slate-400">Created Date</p>
                      <p className="font-semibold mt-0.5">{formatTimestamp(selectedUser.createdAt)}</p>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/60">
                      <p className="text-[#64748B] dark:text-slate-400">Last Activity</p>
                      <p className="font-semibold mt-0.5">
                        {formatTimestamp(selectedUser.lastActiveAt || selectedUser.updatedAt)}
                      </p>
                    </div>
                  </div>

                  {selectedUser.email.toLowerCase() !== PRIMARY_ADMIN_EMAIL && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          openModerationDialog(
                            selectedUser,
                            'warning_issued',
                            'Issue Security Warning',
                            `Send an official account warning to ${selectedUser.email}.`,
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 cursor-pointer"
                      >
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>Issue Warning</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          openModerationDialog(
                            selectedUser,
                            'under_investigation',
                            'Place Under Investigation',
                            `Flag ${selectedUser.email} for security investigation and human review.`,
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-600 text-white text-xs font-semibold hover:bg-purple-700 cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Investigate</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          openModerationDialog(
                            selectedUser,
                            'temporary_block',
                            'Temporarily Block Account',
                            `Temporarily restrict ${selectedUser.email} for a specified duration.`,
                            true,
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-600 text-white text-xs font-semibold hover:bg-orange-700 cursor-pointer"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>Temporary Block</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          openModerationDialog(
                            selectedUser,
                            'permanently_blocked',
                            'Permanently Block Account',
                            `Permanently block ${selectedUser.email} after reviewing account activity.`,
                            true,
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 cursor-pointer"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>Permanent Block</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          openModerationDialog(
                            selectedUser,
                            'restored',
                            'Restore Account',
                            `Restore full active access for ${selectedUser.email}.`,
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 cursor-pointer"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Restore Account</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMsgTargetType('individual');
                          setMsgRecipientUid(selectedUser.uid);
                          setMsgCategory('individual');
                          setSection('messages');
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Message User</span>
                      </button>
                    </div>
                  )}

                  <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <p className="text-xs font-semibold text-[#111827] dark:text-white">
                      Previous Moderation Actions ({selectedUserLogs.length})
                    </p>
                    {selectedUserLogs.length === 0 ? (
                      <p className="text-xs text-[#64748B] dark:text-slate-400">
                        No moderation history recorded for this account.
                      </p>
                    ) : (
                      <div className="space-y-1.5 max-h-44 overflow-y-auto">
                        {selectedUserLogs.map((l) => (
                          <div
                            key={l.id}
                            className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 text-xs flex items-center justify-between gap-3"
                          >
                            <div>
                              <span className="font-semibold">{l.action.replace(/_/g, ' ')}</span>
                              <span className="text-[#64748B] dark:text-slate-400">
                                {' '}
                                ({l.previousStatus} → {l.newStatus}) · {l.reason}
                              </span>
                            </div>
                            <span className="text-[10px] text-[#64748B] shrink-0">
                              {formatTimestamp(l.createdAt)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 3. SECURITY CENTER */}
          {section === 'security' && (
            <div className="space-y-5">
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
                <div className="space-y-1">
                  <h2 className="font-display text-base font-bold text-[#111827] dark:text-white">
                    Security Center &amp; Human Review Queue
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">
                    Accounts are never auto-permanently blocked without investigation and human
                    review. Select any user to warn, investigate, temporarily restrict, restore, or
                    permanently block.
                  </p>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                  {[
                    { label: 'Active', val: metrics.active, cls: 'border-emerald-200 dark:border-emerald-900' },
                    { label: 'Warning Issued', val: metrics.warnings, cls: 'border-amber-200 dark:border-amber-900' },
                    { label: 'Temporary Block', val: metrics.tempBlocked, cls: 'border-orange-200 dark:border-orange-900' },
                    { label: 'Under Investigation', val: metrics.underInvestigation, cls: 'border-purple-200 dark:border-purple-900' },
                    { label: 'Permanently Blocked', val: metrics.permBlocked, cls: 'border-red-200 dark:border-red-900' },
                  ].map((s) => (
                    <div key={s.label} className={`p-3 rounded-xl border ${s.cls}`}>
                      <p className="text-[11px] text-[#64748B] dark:text-slate-400">{s.label}</p>
                      <p className="font-mono text-lg font-bold tabular-nums mt-0.5">{s.val}</p>
                    </div>
                  ))}
                </div>

                {/* Quick Moderation Table */}
                <div className="overflow-x-auto pt-2">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                      <tr>
                        <th className="py-2 pr-3 font-medium">Account</th>
                        <th className="py-2 px-3 font-medium">Security Status</th>
                        <th className="py-2 px-3 font-medium">Last Note</th>
                        <th className="py-2 pl-3 text-right font-medium">Security Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {allUsers
                        .filter((u) => u.email.toLowerCase() !== PRIMARY_ADMIN_EMAIL)
                        .map((u) => {
                          const badge = statusBadge(u);
                          return (
                            <tr key={u.uid}>
                              <td className="py-2.5 pr-3">
                                <p className="font-semibold text-[#111827] dark:text-white">
                                  {u.displayName}
                                </p>
                                <p className="text-[11px] text-[#64748B] dark:text-slate-400">
                                  {u.email}
                                </p>
                              </td>
                              <td className="py-2.5 px-3">
                                <span className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-semibold ${badge.cls}`}>
                                  {badge.label}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-[11px] text-[#64748B] dark:text-slate-400 max-w-xs truncate">
                                {u.moderationReason || 'Clean standing'}
                              </td>
                              <td className="py-2.5 pl-3 text-right">
                                <div className="inline-flex flex-wrap justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openModerationDialog(
                                        u,
                                        'warning_issued',
                                        'Issue Warning',
                                        `Send custom warning message to ${u.email}.`,
                                      )
                                    }
                                    className="px-2 py-1 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 font-medium cursor-pointer"
                                  >
                                    Warn
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openModerationDialog(
                                        u,
                                        'under_investigation',
                                        'Investigate Account',
                                        `Place ${u.email} under investigation.`,
                                      )
                                    }
                                    className="px-2 py-1 rounded bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 font-medium cursor-pointer"
                                  >
                                    Investigate
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openModerationDialog(
                                        u,
                                        'temporary_block',
                                        'Temporary Block',
                                        `Temporarily restrict ${u.email}.`,
                                        true,
                                      )
                                    }
                                    className="px-2 py-1 rounded bg-orange-50 dark:bg-orange-950/50 text-orange-700 dark:text-orange-300 font-medium cursor-pointer"
                                  >
                                    Temp Block
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openModerationDialog(
                                        u,
                                        'permanently_blocked',
                                        'Permanent Block',
                                        `Permanently block ${u.email} after review.`,
                                        true,
                                      )
                                    }
                                    className="px-2 py-1 rounded bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 font-medium cursor-pointer"
                                  >
                                    Perm Block
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openModerationDialog(
                                        u,
                                        'restored',
                                        'Restore Account',
                                        `Restore ${u.email} to Active status.`,
                                      )
                                    }
                                    className="px-2 py-1 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 font-medium cursor-pointer"
                                  >
                                    Restore
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Immutable Security Audit Log */}
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                <h3 className="font-display text-sm font-bold text-[#111827] dark:text-white">
                  Immutable Security Audit Logs ({securityLogs.length})
                </h3>
                <div className="overflow-x-auto max-h-80">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 dark:border-slate-800 text-[#64748B] dark:text-slate-400">
                      <tr>
                        <th className="py-2 pr-3 font-medium">Date &amp; Time</th>
                        <th className="py-2 px-3 font-medium">Target User ID</th>
                        <th className="py-2 px-3 font-medium">Admin ID</th>
                        <th className="py-2 px-3 font-medium">Action</th>
                        <th className="py-2 px-3 font-medium">Status Transition</th>
                        <th className="py-2 pl-3 font-medium">Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {securityLogs.map((log) => (
                        <tr key={log.id}>
                          <td className="py-2.5 pr-3 whitespace-nowrap text-[11px] text-[#64748B]">
                            {formatTimestamp(log.createdAt)}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px]">
                            {log.userEmail || log.userId}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px]">{log.adminId}</td>
                          <td className="py-2.5 px-3 font-semibold">{log.action}</td>
                          <td className="py-2.5 px-3 text-[11px]">
                            {log.previousStatus} → {log.newStatus}
                          </td>
                          <td className="py-2.5 pl-3 text-[11px]">{log.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 4. ADMIN MESSAGING CENTER */}
          {section === 'messages' && (
            <div className="space-y-5">
              <form
                onSubmit={handleSendMessageSubmit}
                className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4"
              >
                <h2 className="font-display text-base font-bold text-[#111827] dark:text-white">
                  Admin Messaging Center
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#64748B] mb-1">
                      Delivery Target
                    </label>
                    <select
                      value={msgTargetType}
                      onChange={(e) =>
                        setMsgTargetType(e.target.value as 'individual' | 'broadcast')
                      }
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="broadcast">Platform Broadcast (All Signed-In Users)</option>
                      <option value="individual">Individual User</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#64748B] mb-1">
                      Message Category
                    </label>
                    <select
                      value={msgCategory}
                      onChange={(e) => setMsgCategory(e.target.value as MessageCategory)}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="announcement">Important Announcement</option>
                      <option value="individual">Individual Message</option>
                      <option value="warning">Account Warning</option>
                      <option value="maintenance">Maintenance Notification</option>
                      <option value="security_alert">Security Alert</option>
                    </select>
                  </div>
                </div>

                {msgTargetType === 'individual' && (
                  <div>
                    <label className="block text-xs font-medium text-[#64748B] mb-1">
                      Recipient User
                    </label>
                    <select
                      value={msgRecipientUid}
                      onChange={(e) => setMsgRecipientUid(e.target.value)}
                      required
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="">Select a registered user...</option>
                      {allUsers.map((u) => (
                        <option key={u.uid} value={u.uid}>
                          {u.displayName} ({u.email})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-[#64748B] mb-1">
                    Subject / Title
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={200}
                    value={msgTitle}
                    onChange={(e) => setMsgTitle(e.target.value)}
                    placeholder="e.g. Scheduled Maintenance Window or Account Notice"
                    className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#64748B] mb-1">
                    Message Body
                  </label>
                  <textarea
                    required
                    rows={4}
                    maxLength={2000}
                    value={msgBody}
                    onChange={(e) => setMsgBody(e.target.value)}
                    placeholder="Write clear, helpful guidance for the user or platform..."
                    className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={msgBusy}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{msgBusy ? 'Sending...' : 'Send Message'}</span>
                  </button>
                </div>
              </form>

              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3">
                <h3 className="font-display text-sm font-bold text-[#111827] dark:text-white">
                  Sent Message History ({adminMessages.length})
                </h3>
                {adminMessages.length === 0 ? (
                  <p className="text-xs text-[#64748B] dark:text-slate-400">
                    No messages sent yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-72 overflow-y-auto">
                    {adminMessages.map((m) => (
                      <div key={m.id} className="py-3 space-y-1 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#111827] dark:text-white">
                            [{m.category}] {m.title}
                          </span>
                          <span className="text-[10px] text-[#64748B]">
                            {formatTimestamp(m.createdAt)}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#64748B] dark:text-slate-400">
                          Target:{' '}
                          {m.targetType === 'broadcast'
                            ? 'All Users (Broadcast)'
                            : m.recipientEmail || m.recipientUid}
                        </p>
                        <p className="text-slate-700 dark:text-slate-300">{m.body}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 5. MAINTENANCE CONTROL */}
          {section === 'maintenance' && (
            <div className="space-y-5">
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="font-display text-base font-bold text-[#111827] dark:text-white">
                      Global Maintenance Mode Control
                    </h2>
                    <p className="text-xs text-[#64748B] dark:text-slate-400">
                      When enabled, all registered users and guests are blocked from workspace tools,
                      Firestore writes, and backend APIs and see only the Maintenance Page.
                      Administrator ({adminEmail}) retains full bypass access.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setNextMaintState(!platformConfig.maintenanceMode);
                      setMaintReason('');
                      setMaintConfirmOpen(true);
                    }}
                    className={`px-4 py-2.5 rounded-xl text-xs font-semibold text-white whitespace-nowrap cursor-pointer ${
                      platformConfig.maintenanceMode
                        ? 'bg-emerald-600 hover:bg-emerald-700'
                        : 'bg-amber-600 hover:bg-amber-700'
                    }`}
                  >
                    {platformConfig.maintenanceMode
                      ? 'Disable Maintenance Mode'
                      : 'Enable Maintenance Mode'}
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-[#64748B]">
                      Scheduled Window / Timing
                    </label>
                    <input
                      type="text"
                      maxLength={160}
                      value={maintScheduleDraft}
                      onChange={(e) => setMaintScheduleDraft(e.target.value)}
                      placeholder="e.g. Scheduled Maintenance · Expected back online in 30 minutes"
                      className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-[#64748B]">
                      Maintenance Page Description
                    </label>
                    <textarea
                      rows={3}
                      maxLength={500}
                      value={maintDraftMsg}
                      onChange={(e) => setMaintDraftMsg(e.target.value)}
                      className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-[#64748B]">
                      New Update includes (one item per line, max 10)
                    </label>
                    <textarea
                      rows={4}
                      value={maintUpdatesDraft}
                      onChange={(e) => setMaintUpdatesDraft(e.target.value)}
                      placeholder={'Item 1\nItem 2\nItem 3\nItem 4'}
                      className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() =>
                        handleSavePlatformSettings('Updated maintenance page schedule and update details')
                      }
                      className="px-4 py-2 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
                    >
                      Save Maintenance Details
                    </button>
                  </div>
                </div>
              </div>

              {/* Admin Live Preview of Maintenance Information Shown to Users */}
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold text-[#111827] dark:text-white">
                    Maintenance Page Information (User &amp; Admin View)
                  </h3>
                  <span
                    className={`px-2.5 py-0.5 rounded-md text-[11px] font-semibold ${
                      platformConfig.maintenanceMode
                        ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                        : 'bg-slate-100 text-[#64748B] dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {platformConfig.maintenanceMode ? 'Live for Users' : 'Standby Preview'}
                  </span>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-5 space-y-4">
                  <div className="flex items-start gap-2.5 pb-3 border-b border-slate-200 dark:border-slate-800 text-xs">
                    <CalendarClock className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA] shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold text-[#111827] dark:text-white">Scheduled</p>
                      <p className="text-[#64748B] dark:text-slate-300">
                        {maintScheduleDraft.trim() || DEFAULT_MAINTENANCE_SCHEDULE}
                      </p>
                    </div>
                  </div>

                  <p className="text-xs text-[#64748B] dark:text-slate-300 leading-relaxed">
                    {maintDraftMsg.trim() || DEFAULT_MAINTENANCE_MESSAGE}
                  </p>

                  <div className="space-y-2">
                    <p className="text-xs font-bold uppercase tracking-wider text-[#111827] dark:text-white">
                      New Update includes:
                    </p>
                    <ul className="space-y-1.5 text-xs text-[#64748B] dark:text-slate-300">
                      {(parsedUpdateItemsDraft.length > 0
                        ? parsedUpdateItemsDraft
                        : DEFAULT_MAINTENANCE_UPDATE_ITEMS
                      ).map((item, idx) => (
                        <li key={`${idx}-${item.slice(0, 12)}`} className="flex items-start gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA] shrink-0 mt-0.5" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 6. PHASE 2 UPDATES */}
          {section === 'phase2' && (
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-base font-bold text-[#111827] dark:text-white">
                    Phase 2 Coming Soon Visibility
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">
                    Control whether normal users and guests can view the Phase 2 Coming Soon
                    preview page in navigation. Features remain placeholders only.
                  </p>
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => {
                      const next = !phase2VisibleDraft;
                      setPhase2VisibleDraft(next);
                      void handleSavePlatformSettings(
                        next ? 'Enabled Phase 2 Coming Soon page visibility' : 'Hidden Phase 2 Coming Soon page',
                        { phase2Visible: next },
                      );
                    }}
                    className={`px-4 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer ${
                      phase2VisibleDraft
                        ? 'bg-[#2563EB] hover:bg-[#1D4ED8]'
                        : 'bg-slate-600 hover:bg-slate-700'
                    }`}
                  >
                    {phase2VisibleDraft ? 'Visible to Users (Click to Hide)' : 'Hidden (Click to Show)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('/app/phase-2')}
                    className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Preview Page
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 7. ANNOUNCEMENT SETTINGS */}
          {section === 'announcement' && (
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-bold text-[#111827] dark:text-white">
                    Scrolling Announcement Banner
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-slate-400">
                    Displayed as a smooth horizontal marquee on the main application workspace.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAnnounceEnabledDraft((v) => !v)}
                  className={`px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                    announceEnabledDraft
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {announceEnabledDraft ? 'Banner Enabled' : 'Banner Disabled'}
                </button>
              </div>

              <textarea
                rows={3}
                maxLength={500}
                value={announceTextDraft}
                onChange={(e) => setAnnounceTextDraft(e.target.value)}
                className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setAnnounceTextDraft(DEFAULT_ANNOUNCEMENT_TEXT)}
                  className="text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
                >
                  Reset to default announcement text
                </button>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() =>
                    handleSavePlatformSettings(
                      announceEnabledDraft
                        ? 'Updated and enabled announcement banner'
                        : 'Disabled announcement banner',
                    )
                  }
                  className="px-4 py-2 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] cursor-pointer"
                >
                  Save Announcement Settings
                </button>
              </div>
            </div>
          )}

          {/* 8. IN-APP WEB UPDATE CONTROL */}
          {section === 'appUpdate' && (
            <div className="space-y-5">
              {/* Auto-Detect New GitHub Sync Deployments */}
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <h2 className="font-display text-base font-bold text-[#111827] dark:text-white">
                        Auto-Detect GitHub Sync &amp; Web Deployments
                      </h2>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                          platformConfig.appUpdateAutoDetect !== false
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {platformConfig.appUpdateAutoDetect !== false ? 'AUTO ON' : 'OFF'}
                      </span>
                    </div>
                    <p className="text-xs text-[#64748B] dark:text-slate-400">
                      Whenever you sync new code to GitHub and redeploy the web app, active users
                      automatically get an in-app notification popup to download and load the latest
                      app code without losing their workspace.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() =>
                      void handleSaveAppUpdateSettings({
                        appUpdateAutoDetect: !appUpdateAutoDetectDraft,
                      })
                    }
                    className={`px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                      appUpdateAutoDetectDraft
                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    {appUpdateAutoDetectDraft ? 'Auto-Detect: ENABLED' : 'Auto-Detect: DISABLED'}
                  </button>
                </div>
              </div>

              {/* Manual Update Popup Control */}
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <h2 className="font-display text-base font-bold text-[#111827] dark:text-white">
                        Manual In-App Update Popup
                      </h2>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                          platformConfig.appUpdateEnabled
                            ? 'bg-blue-50 text-[#2563EB] dark:bg-blue-950/50 dark:text-[#60A5FA]'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {platformConfig.appUpdateEnabled ? 'LIVE FOR USERS' : 'DISABLED'}
                      </span>
                    </div>
                    <p className="text-xs text-[#64748B] dark:text-slate-400">
                      Turn this on manually anytime you want to show a release popup to users inside
                      the web app. Clicking Download refreshes caches and loads your latest live code.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() =>
                      void handleSaveAppUpdateSettings({
                        appUpdateEnabled: !appUpdateEnabledDraft,
                      })
                    }
                    className={`px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
                      appUpdateEnabledDraft
                        ? 'bg-[#2563EB] text-white hover:bg-[#1D4ED8]'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    {appUpdateEnabledDraft ? 'Manual Popup: ENABLED' : 'Manual Popup: DISABLED'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-[#64748B]">
                      New App Version Label
                    </label>
                    <input
                      type="text"
                      maxLength={40}
                      value={appUpdateVersionDraft}
                      onChange={(e) => setAppUpdateVersionDraft(e.target.value)}
                      placeholder="e.g. v1.2.0"
                      className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-[#64748B]">
                      Popup Title
                    </label>
                    <input
                      type="text"
                      maxLength={160}
                      value={appUpdateTitleDraft}
                      onChange={(e) => setAppUpdateTitleDraft(e.target.value)}
                      placeholder="New Update Available"
                      className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#64748B]">
                    What&apos;s New / Update Message
                  </label>
                  <textarea
                    rows={3}
                    maxLength={600}
                    value={appUpdateMessageDraft}
                    onChange={(e) => setAppUpdateMessageDraft(e.target.value)}
                    placeholder="Describe bug fixes, new AI tools, or improvements in this release..."
                    className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-3.5 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold text-[#111827] dark:text-white">
                      Mandatory Update Mode
                    </p>
                    <p className="text-[11px] text-[#64748B] dark:text-slate-400">
                      When enabled, users cannot dismiss the popup with &ldquo;Remind Me Later&rdquo;
                      and must download the update. (Admin always retains bypass access.)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAppUpdateForceDraft((v) => !v)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold shrink-0 cursor-pointer ${
                      appUpdateForceDraft
                        ? 'bg-amber-600 text-white'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {appUpdateForceDraft ? 'Mandatory ON' : 'Optional (Dismissible)'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setAppUpdateVersionDraft(DEFAULT_APP_UPDATE_VERSION);
                      setAppUpdateTitleDraft(DEFAULT_APP_UPDATE_TITLE);
                      setAppUpdateMessageDraft(DEFAULT_APP_UPDATE_MESSAGE);
                    }}
                    className="text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
                  >
                    Reset text to defaults
                  </button>
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleSaveAppUpdateSettings()}
                      className="px-4 py-2 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
                    >
                      {actionBusy ? 'Saving...' : 'Save & Push Update Settings'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Live Popup Preview */}
              <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold text-[#111827] dark:text-white">
                    Live Popup Preview (User Device View)
                  </h3>
                  <span className="text-[11px] font-medium text-[#64748B] dark:text-slate-400">
                    {appUpdateEnabledDraft
                      ? 'Manual popup active for all users'
                      : appUpdateAutoDetectDraft
                        ? 'Auto-shows whenever a new GitHub deploy is detected'
                        : 'All update popups disabled'}
                  </span>
                </div>

                <div className="max-w-md mx-auto bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-lg overflow-hidden">
                  <div className="px-4 py-3.5 bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] text-white flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-blue-100">
                          App Update Available
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-white/20 font-mono text-[10px] font-semibold">
                          {appUpdateVersionDraft.trim() || DEFAULT_APP_UPDATE_VERSION}
                        </span>
                      </div>
                      <p className="text-[11px] text-blue-100 truncate">DOXORA Web Application</p>
                    </div>
                  </div>
                  <div className="p-4 space-y-2.5">
                    <p className="font-display text-base font-bold text-[#111827] dark:text-white">
                      {appUpdateTitleDraft.trim() || DEFAULT_APP_UPDATE_TITLE}
                    </p>
                    <p className="text-xs text-[#64748B] dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                      {appUpdateMessageDraft.trim() || DEFAULT_APP_UPDATE_MESSAGE}
                    </p>
                  </div>
                  <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 flex flex-col gap-2">
                    <div className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-[#2563EB] text-white text-xs font-semibold">
                      <Download className="w-3.5 h-3.5" />
                      <span>
                        Download &amp; Update Now (
                        {appUpdateVersionDraft.trim() || DEFAULT_APP_UPDATE_VERSION})
                      </span>
                    </div>
                    {!appUpdateForceDraft && (
                      <p className="text-center text-[11px] text-[#64748B] dark:text-slate-400">
                        Remind Me Later button will also be shown
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 9. ADMIN SETTINGS */}
          {section === 'settings' && (
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
              <h2 className="font-display text-base font-bold text-[#111827] dark:text-white">
                Admin Control Center &amp; System Summary
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                  <p className="text-[#64748B]">Application Status</p>
                  <p className="font-semibold text-sm">
                    {platformConfig.maintenanceMode ? 'Maintenance Mode Active' : 'Operational (Online)'}
                  </p>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                  <p className="text-[#64748B]">Verified Administrator</p>
                  <p className="font-semibold text-sm">{adminEmail}</p>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                  <p className="text-[#64748B]">Announcement Banner</p>
                  <p className="font-semibold text-sm">
                    {platformConfig.announcementEnabled ? 'Enabled' : 'Disabled'}
                  </p>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                  <p className="text-[#64748B]">In-App Web Update Popup</p>
                  <p className="font-semibold text-sm">
                    {platformConfig.appUpdateEnabled
                      ? `Manual ON (${platformConfig.appUpdateVersion || DEFAULT_APP_UPDATE_VERSION})`
                      : platformConfig.appUpdateAutoDetect !== false
                        ? 'Auto-Detect GitHub Deploys ON'
                        : 'Disabled'}
                  </p>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                  <p className="text-[#64748B]">Phase 2 Coming Soon Page</p>
                  <p className="font-semibold text-sm">
                    {platformConfig.phase2Visible ? 'Visible' : 'Hidden'}
                  </p>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                  <p className="text-[#64748B]">Total Security Audit Logs</p>
                  <p className="font-mono font-bold text-lg tabular-nums">{securityLogs.length}</p>
                </div>
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                  <p className="text-[#64748B]">Total Platform Activities</p>
                  <p className="font-mono font-bold text-lg tabular-nums">{totalActivityCount}</p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setSection('users')}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Open User Management
                </button>
                <button
                  type="button"
                  onClick={() => setSection('security')}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Open Security Center
                </button>
                <button
                  type="button"
                  onClick={() => setSection('messages')}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Open Messaging Center
                </button>
                <button
                  type="button"
                  onClick={() => setSection('maintenance')}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Maintenance Controls
                </button>
                <button
                  type="button"
                  onClick={() => setSection('appUpdate')}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  App Updates
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Moderation Confirmation + Mandatory Reason Modal */}
      {pendingAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmModeration}
            className="w-full max-w-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-[#111827] dark:text-white">
                  {pendingAction.title}
                </h3>
                <p className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
                  {pendingAction.description}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {pendingAction.action === 'temporary_block' && (
              <div>
                <label className="block text-xs font-medium text-[#64748B] mb-1">
                  Restriction Duration (hours)
                </label>
                <select
                  value={blockHours}
                  onChange={(e) => setBlockHours(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value={1}>1 hour</option>
                  <option value={6}>6 hours</option>
                  <option value={24}>24 hours (1 day)</option>
                  <option value={72}>72 hours (3 days)</option>
                  <option value={168}>168 hours (7 days)</option>
                  <option value={720}>720 hours (30 days)</option>
                </select>
              </div>
            )}

            {pendingAction.action === 'warning_issued' && (
              <div>
                <label className="block text-xs font-medium text-[#64748B] mb-1">
                  Custom Warning Message (sent to user inbox)
                </label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={customWarningMsg}
                  onChange={(e) => setCustomWarningMsg(e.target.value)}
                  placeholder="Explain what policy or usage issue triggered this warning..."
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#64748B] mb-1">
                Audit Reason (required)
              </label>
              <textarea
                required
                rows={3}
                maxLength={500}
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                placeholder="Record the reason for this administrative action..."
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>

            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={actionBusy}
                className={`px-4 py-2 rounded-xl text-xs font-semibold text-white cursor-pointer disabled:opacity-50 ${
                  pendingAction.danger
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-[#2563EB] hover:bg-[#1D4ED8]'
                }`}
              >
                {actionBusy ? 'Applying...' : 'Confirm & Log Action'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Maintenance Confirmation Modal */}
      {maintConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveMaintenance}
            className="w-full max-w-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-xl"
          >
            <h3 className="font-display text-base font-bold text-[#111827] dark:text-white">
              {nextMaintState ? 'Enable Global Maintenance Mode?' : 'Disable Maintenance Mode?'}
            </h3>
            <p className="text-xs text-[#64748B] dark:text-slate-400">
              {nextMaintState
                ? 'Normal users and guests will immediately see the Maintenance Page and lose access to tools and data writes. You will retain full Admin Bypass access.'
                : 'Normal users and guests will immediately regain full access to the application.'}
            </p>
            <div>
              <label className="block text-xs font-medium text-[#64748B] mb-1">
                Audit Reason (required)
              </label>
              <input
                type="text"
                required
                maxLength={500}
                value={maintReason}
                onChange={(e) => setMaintReason(e.target.value)}
                placeholder="e.g. Scheduled Phase 2 database preparation"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setMaintConfirmOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={actionBusy}
                className="px-4 py-2 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] cursor-pointer disabled:opacity-50"
              >
                {actionBusy ? 'Updating...' : 'Confirm'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

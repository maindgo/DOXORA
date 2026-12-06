import {
  collection,
  collectionGroup,
  doc,
  getCountFromServer,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { apiGetJson, apiPostJson } from './apiClient';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  createSafeId,
  type AccountSecurityStatus,
  type MessageCategory,
  type PlatformConfig,
  type SecurityAuditAction,
  type UserProfile,
} from '../types/doxora';

export interface GuestMetricsResponse {
  activeGuestCount: number;
  totalGuestSessionsIssued: number;
}

export async function fetchGuestMetrics(): Promise<GuestMetricsResponse> {
  try {
    return await apiGetJson<GuestMetricsResponse>('/api/admin/guest-metrics');
  } catch {
    return { activeGuestCount: 0, totalGuestSessionsIssued: 0 };
  }
}

export async function fetchTotalPlatformActivities(): Promise<number> {
  try {
    const snap = await getCountFromServer(collectionGroup(db, 'activities'));
    return snap.data().count;
  } catch {
    return 0;
  }
}

export function getDisplayAccountStatus(user: UserProfile): AccountSecurityStatus {
  if (user.accountStatus === 'permanently_blocked') return 'permanently_blocked';
  if (
    user.accountStatus === 'temporary_block' &&
    (user.restrictedUntilMs ?? 0) > Date.now()
  ) {
    return 'temporary_block';
  }
  if (user.accountStatus === 'under_investigation') return 'under_investigation';
  if (user.accountStatus === 'warning_issued') return 'warning_issued';
  return 'active';
}

export interface ModerationActionInput {
  targetUser: UserProfile;
  adminUid: string;
  adminEmail: string;
  action:
    | 'warning_issued'
    | 'temporary_block'
    | 'permanently_blocked'
    | 'under_investigation'
    | 'restored'
    | 'activated'
    | 'deactivated';
  reason: string;
  durationHours?: number;
  customWarningMessage?: string;
}

export async function executeUserModeration(input: ModerationActionInput): Promise<void> {
  const { targetUser, adminUid, adminEmail, action, reason, durationHours = 24, customWarningMessage } = input;
  const trimmedReason = reason.trim().slice(0, 500);
  if (!trimmedReason) {
    throw new Error('A reason is required for every moderation and security action.');
  }

  const prevStatus = targetUser.isDeactivated
    ? 'deactivated'
    : getDisplayAccountStatus(targetUser);

  let nextStatus: AccountSecurityStatus = targetUser.accountStatus || 'active';
  let nextDeactivated = Boolean(targetUser.isDeactivated);
  let nextRestrictedUntilMs = 0;
  let actionLabel = '';

  switch (action) {
    case 'activated':
      nextDeactivated = false;
      nextStatus = 'active';
      actionLabel = 'Account activated';
      break;
    case 'deactivated':
      nextDeactivated = true;
      actionLabel = 'Account deactivated';
      break;
    case 'warning_issued':
      nextStatus = 'warning_issued';
      actionLabel = 'Warning issued';
      break;
    case 'temporary_block': {
      const hours = Math.max(1, Math.min(8760, Math.round(durationHours || 24)));
      nextStatus = 'temporary_block';
      nextRestrictedUntilMs = Date.now() + hours * 60 * 60 * 1000;
      actionLabel = `Temporarily restricted (${hours}h)`;
      break;
    }
    case 'under_investigation':
      nextStatus = 'under_investigation';
      actionLabel = 'Placed under investigation';
      break;
    case 'permanently_blocked':
      nextStatus = 'permanently_blocked';
      actionLabel = 'Permanently blocked';
      break;
    case 'restored':
      nextStatus = 'active';
      nextDeactivated = false;
      nextRestrictedUntilMs = 0;
      actionLabel = 'Account restored to active';
      break;
  }

  const userPath = `users/${targetUser.uid}`;
  try {
    await updateDoc(doc(db, 'users', targetUser.uid), {
      accountStatus: nextStatus,
      isDeactivated: nextDeactivated,
      restrictedUntilMs: nextRestrictedUntilMs,
      moderationReason: trimmedReason,
      lastModerationAction: actionLabel.slice(0, 200),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, userPath);
  }

  // Deliver warning or restriction notice to user's Notification Center
  if (action === 'warning_issued' || action === 'restored' || action === 'temporary_block') {
    const notifId = createSafeId('notif');
    const title =
      action === 'warning_issued'
        ? 'Account Security Warning'
        : action === 'temporary_block'
          ? 'Temporary Account Restriction'
          : 'Account Restored';
    const body =
      customWarningMessage?.trim() ||
      (action === 'warning_issued'
        ? `An administrator issued a warning on your account. Reason: ${trimmedReason}`
        : action === 'temporary_block'
          ? `Your account has been temporarily restricted for ${durationHours} hour(s). Reason: ${trimmedReason}`
          : `Your account review is complete and full access has been restored. Note: ${trimmedReason}`);

    try {
      await setDoc(doc(db, 'users', targetUser.uid, 'notifications', notifId), {
        id: notifId,
        recipientUid: targetUser.uid,
        category: action === 'warning_issued' ? 'warning' : 'security_alert',
        title,
        body: body.slice(0, 2000),
        senderUid: adminUid,
        isRead: false,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.CREATE,
        `users/${targetUser.uid}/notifications/${notifId}`,
      );
    }
  }

  const logId = createSafeId('sec');
  const newStatusLabel = nextDeactivated ? 'deactivated' : nextStatus;
  try {
    await setDoc(doc(db, 'securityLogs', logId), {
      id: logId,
      userId: targetUser.uid,
      userEmail: (targetUser.email || '').slice(0, 320),
      adminId: adminUid,
      adminEmail: adminEmail.slice(0, 320),
      action,
      reason: trimmedReason,
      previousStatus: prevStatus,
      newStatus: newStatusLabel,
      durationHours: action === 'temporary_block' ? Math.max(1, Math.round(durationHours || 24)) : 0,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `securityLogs/${logId}`);
  }
}

export interface SendAdminMessageInput {
  adminUid: string;
  adminEmail: string;
  targetType: 'individual' | 'broadcast';
  recipientUser?: UserProfile;
  category: MessageCategory;
  title: string;
  body: string;
}

export async function sendAdminMessage(input: SendAdminMessageInput): Promise<void> {
  const { adminUid, adminEmail, targetType, recipientUser, category, title, body } = input;
  const cleanTitle = title.trim().slice(0, 200);
  const cleanBody = body.trim().slice(0, 2000);
  if (!cleanTitle || !cleanBody) {
    throw new Error('Message title and content are required.');
  }
  if (targetType === 'individual' && !recipientUser) {
    throw new Error('Select a recipient user for individual messages.');
  }

  const msgId = createSafeId('msg');
  try {
    await setDoc(doc(db, 'adminMessages', msgId), {
      id: msgId,
      senderUid: adminUid,
      targetType,
      recipientUid: targetType === 'individual' ? recipientUser!.uid : '',
      recipientEmail: targetType === 'individual' ? recipientUser!.email : '',
      category,
      title: cleanTitle,
      body: cleanBody,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `adminMessages/${msgId}`);
  }

  if (targetType === 'individual' && recipientUser) {
    const notifId = createSafeId('notif');
    try {
      await setDoc(doc(db, 'users', recipientUser.uid, 'notifications', notifId), {
        id: notifId,
        recipientUid: recipientUser.uid,
        category,
        title: cleanTitle,
        body: cleanBody,
        senderUid: adminUid,
        isRead: false,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.CREATE,
        `users/${recipientUser.uid}/notifications/${notifId}`,
      );
    }
  } else {
    const noticeId = createSafeId('notice');
    const noticeCat =
      category === 'maintenance' || category === 'security_alert' ? category : 'announcement';
    try {
      await setDoc(doc(db, 'publicNotices', noticeId), {
        id: noticeId,
        category: noticeCat,
        title: cleanTitle,
        body: cleanBody,
        active: true,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `publicNotices/${noticeId}`);
    }
  }

  const logId = createSafeId('sec');
  try {
    await setDoc(doc(db, 'securityLogs', logId), {
      id: logId,
      userId: targetType === 'individual' ? recipientUser!.uid : 'broadcast_all',
      userEmail: targetType === 'individual' ? recipientUser!.email : 'All Users',
      adminId: adminUid,
      adminEmail: adminEmail.slice(0, 320),
      action: 'message_sent' as SecurityAuditAction,
      reason: `${category}: ${cleanTitle}`.slice(0, 500),
      previousStatus: 'n/a',
      newStatus: 'notified',
      durationHours: 0,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `securityLogs/${logId}`);
  }
}

export async function updatePlatformConfigAdmin(input: {
  adminUid: string;
  adminEmail: string;
  nextConfig: Omit<PlatformConfig, 'id' | 'updatedByUid' | 'updatedAt'>;
  auditAction: SecurityAuditAction;
  reason: string;
  previousMaintenanceMode: boolean;
}): Promise<void> {
  const { adminUid, adminEmail, nextConfig, auditAction, reason, previousMaintenanceMode } = input;
  const trimmedReason = reason.trim().slice(0, 500);
  if (!trimmedReason) {
    throw new Error('A reason is required when updating platform settings.');
  }

  const cleanSchedule = (nextConfig.maintenanceSchedule || '').trim().slice(0, 160);
  const cleanUpdates = (nextConfig.maintenanceUpdateItems || [])
    .map((item) => item.trim().slice(0, 200))
    .filter(Boolean)
    .slice(0, 10);
  const cleanAppUpdateUrl = (nextConfig.appUpdateUrl || '').trim().slice(0, 1000);
  if (nextConfig.appUpdateEnabled && !/^https?:\/\/.+/i.test(cleanAppUpdateUrl)) {
    throw new Error('Please enter a valid https:// or http:// APK download link before enabling the update popup.');
  }
  if (cleanAppUpdateUrl && !/^https?:\/\/.+/i.test(cleanAppUpdateUrl)) {
    throw new Error('Download link must start with https:// or http://.');
  }

  try {
    await setDoc(doc(db, 'system', 'platformConfig'), {
      id: 'platformConfig',
      maintenanceMode: nextConfig.maintenanceMode,
      maintenanceMessage: nextConfig.maintenanceMessage.trim().slice(0, 500),
      maintenanceSchedule: cleanSchedule,
      maintenanceUpdateItems: cleanUpdates,
      announcementEnabled: nextConfig.announcementEnabled,
      announcementText: nextConfig.announcementText.trim().slice(0, 500),
      phase2Visible: nextConfig.phase2Visible,
      appUpdateEnabled: Boolean(nextConfig.appUpdateEnabled),
      appUpdateVersion: (nextConfig.appUpdateVersion || '').trim().slice(0, 40),
      appUpdateTitle: (nextConfig.appUpdateTitle || '').trim().slice(0, 160),
      appUpdateMessage: (nextConfig.appUpdateMessage || '').trim().slice(0, 600),
      appUpdateUrl: cleanAppUpdateUrl,
      appUpdateForce: Boolean(nextConfig.appUpdateForce),
      updatedByUid: adminUid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'system/platformConfig');
  }

  // Refresh backend server cache immediately
  try {
    await apiPostJson('/api/admin/config-refresh', {});
  } catch {
    // non-fatal; server TTL expires within seconds
  }

  const logId = createSafeId('sec');
  try {
    await setDoc(doc(db, 'securityLogs', logId), {
      id: logId,
      userId: 'system_platform',
      userEmail: 'global_config',
      adminId: adminUid,
      adminEmail: adminEmail.slice(0, 320),
      action: auditAction,
      reason: trimmedReason,
      previousStatus: previousMaintenanceMode ? 'maintenance_on' : 'online',
      newStatus: nextConfig.maintenanceMode ? 'maintenance_on' : 'online',
      durationHours: 0,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `securityLogs/${logId}`);
  }
}

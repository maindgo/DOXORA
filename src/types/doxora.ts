export type PlanTierId = 'free' | 'plus' | 'pro' | 'business';

export interface PlanConfig {
  id: PlanTierId;
  name: string;
  audience: string;
  storageLimitBytes: number;
  storageLabel: string;
  aiRequestsLimit: number;
  maxFileSizeBytes: number;
  maxFileSizeLabel: string;
  highlights: string[];
}

export const PLAN_CONFIGS: Record<PlanTierId, PlanConfig> = {
  free: {
    id: 'free',
    name: 'Free',
    audience: 'For students and personal evaluation',
    storageLimitBytes: 500 * 1024 * 1024,
    storageLabel: '500 MB',
    aiRequestsLimit: 100,
    maxFileSizeBytes: 15 * 1024 * 1024,
    maxFileSizeLabel: '15 MB per file',
    highlights: [
      'Up to 500 MB document storage',
      '100 monthly AI operations',
      'Full client-side PDF toolkit',
      'Supported on web and mobile browsers',
    ],
  },
  plus: {
    id: 'plus',
    name: 'Plus',
    audience: 'For freelancers and independent researchers',
    storageLimitBytes: 5 * 1024 * 1024 * 1024,
    storageLabel: '5 GB',
    aiRequestsLimit: 1000,
    maxFileSizeBytes: 25 * 1024 * 1024,
    maxFileSizeLabel: '25 MB per file',
    highlights: [
      '5 GB encrypted workspace storage',
      '1,000 monthly AI operations',
      'Multi-document comparison & translation',
      'Ad-free workspace experience',
    ],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    audience: 'For power professionals and consultants',
    storageLimitBytes: 25 * 1024 * 1024 * 1024,
    storageLabel: '25 GB',
    aiRequestsLimit: 5000,
    maxFileSizeBytes: 25 * 1024 * 1024,
    maxFileSizeLabel: '25 MB per file',
    highlights: [
      '25 GB document library capacity',
      '5,000 monthly AI operations',
      'Structured extraction to CSV & DOCX',
      'Priority extraction and OCR processing',
    ],
  },
  business: {
    id: 'business',
    name: 'Business',
    audience: 'For high-volume operations and organizations',
    storageLimitBytes: 100 * 1024 * 1024 * 1024,
    storageLabel: '100 GB',
    aiRequestsLimit: 25000,
    maxFileSizeBytes: 25 * 1024 * 1024,
    maxFileSizeLabel: '25 MB per file',
    highlights: [
      '100 GB configurable organization storage',
      '25,000 monthly AI operations',
      'Dedicated audit trail & workspace controls',
      'Custom billing integration ready',
    ],
  },
};

export type AccountSecurityStatus =
  | 'active'
  | 'warning_issued'
  | 'temporary_block'
  | 'under_investigation'
  | 'permanently_blocked';

export type UserRole = 'user' | 'admin';

export const PRIMARY_ADMIN_EMAIL = 'maind.go2000@gmail.com';
export const SUPPORT_EMAIL = 'support.maindgo@gmail.com';
export const DEFAULT_ANNOUNCEMENT_TEXT =
  'NEW UPDATE COMING SOON! IF YOU HAVE ANY SUGGESTIONS OR COMPLAINTS ABOUT THE APP, YOU CAN CONTACT US AT support.maindgo@gmail.com. FEEL FREE TO SHARE YOUR OPINIONS WITH US. WE APPRECIATE YOUR SUGGESTIONS!';
export const DEFAULT_MAINTENANCE_MESSAGE =
  'MAINDGO is currently undergoing scheduled maintenance to improve your experience. We are working to bring you a better, faster and more reliable platform.';
export const DEFAULT_MAINTENANCE_SCHEDULE =
  'Scheduled Maintenance Window · Active Upgrade in Progress';
export const DEFAULT_MAINTENANCE_UPDATE_ITEMS: string[] = [
  'Improved Guest Mode reliability and persistent browser sessions',
  'Upgraded Security Center protections and account monitoring',
  'Infrastructure preparation for upcoming Phase 2 document tools',
  'General performance improvements and stability refinements',
];

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  plan: PlanTierId;
  storageUsedBytes: number;
  storageLimitBytes: number;
  aiRequestsUsed: number;
  aiRequestsLimit: number;
  themePreference: 'light' | 'dark' | 'system';
  role?: UserRole;
  accountStatus?: AccountSecurityStatus;
  isDeactivated?: boolean;
  restrictedUntilMs?: number;
  moderationReason?: string;
  lastModerationAction?: string;
  lastActiveAt?: unknown;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface PlatformConfig {
  id: 'platformConfig';
  maintenanceMode: boolean;
  maintenanceMessage: string;
  maintenanceSchedule?: string;
  maintenanceUpdateItems?: string[];
  announcementEnabled: boolean;
  announcementText: string;
  phase2Visible: boolean;
  updatedByUid: string;
  updatedAt: unknown;
}

export type MessageCategory =
  | 'individual'
  | 'announcement'
  | 'warning'
  | 'maintenance'
  | 'security_alert';

export interface UserNotification {
  id: string;
  recipientUid: string;
  category: MessageCategory;
  title: string;
  body: string;
  senderUid: string;
  isRead: boolean;
  readAt?: unknown;
  createdAt: unknown;
}

export interface PublicNotice {
  id: string;
  category: MessageCategory;
  title: string;
  body: string;
  active: boolean;
  createdAt: unknown;
}

export interface AdminMessageRecord {
  id: string;
  senderUid: string;
  targetType: 'individual' | 'broadcast';
  recipientUid: string;
  recipientEmail: string;
  category: MessageCategory;
  title: string;
  body: string;
  createdAt: unknown;
}

export type SecurityAuditAction =
  | 'warning_issued'
  | 'temporary_block'
  | 'permanently_blocked'
  | 'under_investigation'
  | 'restored'
  | 'activated'
  | 'deactivated'
  | 'maintenance_enabled'
  | 'maintenance_disabled'
  | 'message_sent'
  | 'settings_updated';

export interface SecurityLogRecord {
  id: string;
  userId: string;
  userEmail: string;
  adminId: string;
  adminEmail: string;
  action: SecurityAuditAction;
  reason: string;
  previousStatus: string;
  newStatus: string;
  durationHours: number;
  createdAt: unknown;
}

export interface FolderRecord {
  id: string;
  ownerId: string;
  name: string;
  color: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export type DocumentExtension = 'pdf' | 'docx' | 'txt' | 'png' | 'jpg' | 'jpeg' | 'webp';

export interface DocumentRecord {
  id: string;
  ownerId: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  fileExt: DocumentExtension;
  folderId: string;
  tags: string[];
  isFavorite: boolean;
  storagePath: string;
  downloadUrl: string;
  storageProvider: 'firebase_storage' | 'inline_preview';
  extractedText: string;
  pageCount: number;
  previewSnippet: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export type ActivityActionType =
  | 'upload'
  | 'analyze'
  | 'assistant'
  | 'create'
  | 'extract'
  | 'pdf_tool'
  | 'compare'
  | 'translate'
  | 'quiz'
  | 'rename'
  | 'delete'
  | 'export';

export interface ActivityLog {
  id: string;
  ownerId: string;
  actionType: ActivityActionType;
  title: string;
  documentId: string;
  documentName: string;
  details: string;
  createdAt: unknown;
}

export type SavedArtifactKind = 'draft' | 'analysis' | 'extraction' | 'quiz' | 'translation';

export interface SavedArtifact {
  id: string;
  ownerId: string;
  kind: SavedArtifactKind;
  title: string;
  category: string;
  sourceDocumentId: string;
  content: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** idx;
  return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export function formatTimestamp(ts: unknown): string {
  if (!ts) return 'Just now';
  try {
    const maybeDate =
      typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function'
        ? (ts as { toDate: () => Date }).toDate()
        : ts instanceof Date
          ? ts
          : new Date(String(ts));
    if (Number.isNaN(maybeDate.getTime())) return 'Just now';
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(maybeDate);
  } catch {
    return 'Just now';
  }
}

export function createSafeId(prefix = 'dx'): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now().toString(36)}_${random}`;
}

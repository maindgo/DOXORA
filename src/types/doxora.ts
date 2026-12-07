export type PlanTierId = 'free' | 'plus' | 'pro' | 'business';

export interface PlanConfig {
  id: PlanTierId;
  name: string;
  badgeText: string;
  priceLabel: string;
  pricePeriod: string;
  billingOptions: string[];
  audience: string;
  storageLimitBytes: number;
  storageLabel: string;
  aiRequestsLimit: number;
  maxFileSizeBytes: number;
  maxFileSizeLabel: string;
  highlights: string[];
}

export const PLAN_BUILT_FOR = [
  'Students',
  'Freelancers',
  'Researchers',
  'Professionals',
  'Companies & teams',
] as const;

export const PLAN_CONFIGS: Record<PlanTierId, PlanConfig> = {
  free: {
    id: 'free',
    name: 'FREE',
    badgeText: 'ACTIVE NOW',
    priceLabel: 'Rs. 0',
    pricePeriod: 'forever',
    billingOptions: [],
    audience: 'For students and personal evaluation',
    storageLimitBytes: 500 * 1024 * 1024,
    storageLabel: '500 MB',
    aiRequestsLimit: 100,
    maxFileSizeBytes: 15 * 1024 * 1024,
    maxFileSizeLabel: '15 MB per file',
    highlights: [
      '500 MB storage',
      '100 AI actions / month',
      '15 MB per file',
      'Full PDF toolkit',
      'Guest mode',
    ],
  },
  plus: {
    id: 'plus',
    name: 'PLUS',
    badgeText: 'COMING SOON',
    priceLabel: 'Rs. 99',
    pricePeriod: 'per month',
    billingOptions: ['Rs. 199 / quarter', 'Rs. 299 / year'],
    audience: 'For freelancers and independent researchers',
    storageLimitBytes: 5 * 1024 * 1024 * 1024,
    storageLabel: '5 GB',
    aiRequestsLimit: 1000,
    maxFileSizeBytes: 25 * 1024 * 1024,
    maxFileSizeLabel: '25 MB per file',
    highlights: [
      '5 GB storage',
      '1,000 AI actions / month',
      '25 MB per file',
      'Ad-free experience',
      'Multi-document comparison & translation',
    ],
  },
  pro: {
    id: 'pro',
    name: 'PRO',
    badgeText: 'COMING SOON',
    priceLabel: 'Rs. 199',
    pricePeriod: 'per month',
    billingOptions: ['Rs. 299 / quarter', 'Rs. 399 / year'],
    audience: 'For power professionals and consultants',
    storageLimitBytes: 25 * 1024 * 1024 * 1024,
    storageLabel: '25 GB',
    aiRequestsLimit: 5000,
    maxFileSizeBytes: 25 * 1024 * 1024,
    maxFileSizeLabel: '25 MB per file',
    highlights: [
      '25 GB storage',
      '5,000 AI actions / month',
      'Contract & resume analysis',
      'Extraction to CSV & DOCX',
      'Priority OCR processing',
    ],
  },
  business: {
    id: 'business',
    name: 'BUSINESS',
    badgeText: 'COMING SOON',
    priceLabel: 'Rs. 299',
    pricePeriod: 'per month',
    billingOptions: ['Rs. 399 / quarter', 'Rs. 499 / year'],
    audience: 'For high-volume operations and organizations',
    storageLimitBytes: 100 * 1024 * 1024 * 1024,
    storageLabel: '100 GB',
    aiRequestsLimit: 25000,
    maxFileSizeBytes: 25 * 1024 * 1024,
    maxFileSizeLabel: '25 MB per file',
    highlights: [
      '100 GB storage',
      '25,000 AI actions / month',
      'Team workspace & AI assistant',
      'API access',
      'Audit trail & access controls',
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
  'DOXORA is currently undergoing scheduled maintenance to improve your experience. We are working to bring you a better, faster and more reliable platform.';
export const DEFAULT_MAINTENANCE_SCHEDULE =
  'Scheduled Maintenance Window · Active Upgrade in Progress';
export const DEFAULT_MAINTENANCE_UPDATE_ITEMS: string[] = [
  'Improved Guest Mode reliability and persistent browser sessions',
  'Upgraded Security Center protections and account monitoring',
  'Infrastructure preparation for upcoming Phase 2 document tools',
  'General performance improvements and stability refinements',
];
export const DEFAULT_APP_UPDATE_VERSION = 'v1.1.0';
export const DEFAULT_APP_UPDATE_TITLE = 'New Update Available';
export const DEFAULT_APP_UPDATE_MESSAGE =
  'A newer version of DOXORA is live with the latest code updates, fixes, and features. Click below to download and launch the updated web app.';

export function sanitizeAppUpdateTitle(rawTitle?: string | null): string {
  const trimmed = (rawTitle || '').trim();
  if (!trimmed || /\bapk\b/i.test(trimmed)) {
    return DEFAULT_APP_UPDATE_TITLE;
  }
  return trimmed;
}

export function sanitizeAppUpdateMessage(rawMessage?: string | null): string {
  const trimmed = (rawMessage || '').trim();
  if (!trimmed || /\bapk\b/i.test(trimmed) || /\bandroid app\b/i.test(trimmed)) {
    return DEFAULT_APP_UPDATE_MESSAGE;
  }
  return trimmed;
}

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
  appUpdateEnabled?: boolean;
  appUpdateAutoDetect?: boolean;
  appUpdateVersion?: string;
  appUpdateTitle?: string;
  appUpdateMessage?: string;
  appUpdateUrl?: string;
  appUpdateForce?: boolean;
  appUpdateNonce?: string;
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

export type DocumentExtension =
  | 'pdf'
  | 'docx'
  | 'txt'
  | 'png'
  | 'jpg'
  | 'jpeg'
  | 'webp'
  | 'csv'
  | 'xlsx'
  | 'xls';

export type FinancialDocumentCategory =
  | 'sales_invoice'
  | 'purchase_invoice'
  | 'bank_statement'
  | 'upi_screenshot'
  | 'bill_receipt'
  | 'salary_slip'
  | 'credit_note'
  | 'spreadsheet'
  | 'general_document';

export type DocumentProcessingStatus =
  | 'uploading'
  | 'reading'
  | 'extracting'
  | 'validating'
  | 'checking_duplicates'
  | 'saving'
  | 'completed'
  | 'pending_verification'
  | 'duplicate'
  | 'failed';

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
  docHash?: string;
  processingStatus?: DocumentProcessingStatus;
  documentCategory?: FinancialDocumentCategory;
  processingError?: string;
  linkedTransactionId?: string;
  confidenceScore?: number;
  duplicateOfDocId?: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export type DebitCreditType = 'debit' | 'credit' | 'unknown';
export type IncomeExpenseType = 'income' | 'expense' | 'transfer' | 'unknown';
export type InvoiceStatusType =
  | 'paid'
  | 'unpaid'
  | 'partially_paid'
  | 'overdue'
  | 'credit_note'
  | 'not_applicable'
  | 'unknown';
export type VerificationStatus = 'verified' | 'pending_verification' | 'rejected' | 'duplicate';

export interface ExtractedFinancialRecord {
  documentType: FinancialDocumentCategory;
  documentTypeLabel: string;
  isFinancialDocument: boolean;
  transactionDate: string; // YYYY-MM-DD or ''
  dueDate: string;
  transactionId: string;
  invoiceNumber: string;
  senderName: string;
  receiverName: string;
  vendorName: string;
  customerName: string;
  counterpartyRole: 'vendor' | 'customer' | 'bank' | 'employer' | 'employee' | 'other';
  totalAmount: number | null;
  taxableAmount: number | null;
  gstTotal: number | null;
  cgstAmount: number | null;
  sgstAmount: number | null;
  igstAmount: number | null;
  currency: string;
  paymentMethod: string;
  debitOrCredit: DebitCreditType;
  incomeOrExpense: IncomeExpenseType;
  invoiceStatus: InvoiceStatusType;
  category: string;
  description: string;
  confidenceScore: number;
  aiWarnings: string[];
  lineTransactions?: ExtractedLineTransaction[];
}

export interface ExtractedLineTransaction {
  transactionDate: string;
  transactionId: string;
  description: string;
  vendorOrCustomer: string;
  totalAmount: number | null;
  debitOrCredit: DebitCreditType;
  incomeOrExpense: IncomeExpenseType;
  paymentMethod: string;
  category: string;
  currency: string;
}

export interface TransactionRecord {
  id: string;
  ownerId: string;
  documentId: string;
  documentName: string;
  docHash: string;
  documentCategory: FinancialDocumentCategory;
  transactionDate: string; // YYYY-MM-DD
  dueDate: string;
  transactionId: string; // UTR / Bank Ref / Txn ID
  invoiceNumber: string;
  senderName: string;
  receiverName: string;
  vendorName: string;
  customerName: string;
  partyId: string;
  totalAmount: number;
  taxableAmount: number;
  gstTotal: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  currency: string;
  paymentMethod: string;
  debitOrCredit: DebitCreditType;
  incomeOrExpense: IncomeExpenseType;
  invoiceStatus: InvoiceStatusType;
  category: string;
  description: string;
  confidenceScore: number;
  verificationStatus: VerificationStatus;
  validationIssues: string[];
  duplicateReason: string;
  accountingPosted: boolean;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface InvoiceRecord {
  id: string;
  ownerId: string;
  documentId: string;
  transactionRecordId: string;
  invoiceNumber: string;
  invoiceKind: 'sales' | 'purchase' | 'credit_note';
  issueDate: string;
  dueDate: string;
  partyId: string;
  partyName: string;
  taxableAmount: number;
  gstTotal: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalAmount: number;
  currency: string;
  status: InvoiceStatusType;
  verificationStatus: VerificationStatus;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface ExpenseRecord {
  id: string;
  ownerId: string;
  documentId: string;
  transactionRecordId: string;
  expenseDate: string;
  vendorId: string;
  vendorName: string;
  category: string;
  paymentMethod: string;
  taxableAmount: number;
  gstTotal: number;
  totalAmount: number;
  currency: string;
  description: string;
  verificationStatus: VerificationStatus;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface IncomeRecord {
  id: string;
  ownerId: string;
  documentId: string;
  transactionRecordId: string;
  incomeDate: string;
  customerId: string;
  customerName: string;
  category: string;
  paymentMethod: string;
  taxableAmount: number;
  gstTotal: number;
  totalAmount: number;
  currency: string;
  description: string;
  verificationStatus: VerificationStatus;
  createdAt: unknown;
  updatedAt: unknown;
}

export interface PartyRecord {
  id: string;
  ownerId: string;
  partyType: 'vendor' | 'customer';
  name: string;
  normalizedName: string;
  totalAmount: number;
  transactionCount: number;
  lastTransactionDate: string;
  currency: string;
  createdAt: unknown;
  updatedAt: unknown;
}

export type LedgerBookType =
  | 'general'
  | 'sales'
  | 'purchase'
  | 'expense'
  | 'bank'
  | 'gst';

export type AccountType = 'asset' | 'liability' | 'income' | 'expense';

export interface LedgerEntryRecord {
  id: string;
  ownerId: string;
  documentId: string;
  transactionRecordId: string;
  entryDate: string;
  ledgerType: LedgerBookType;
  debitAccount: string;
  debitAccountType: AccountType;
  creditAccount: string;
  creditAccountType: AccountType;
  amount: number;
  currency: string;
  narration: string;
  referenceNumber: string;
  createdAt: unknown;
}

export type FinancialAuditAction =
  | 'document_uploaded'
  | 'ai_extracted'
  | 'validation_flagged'
  | 'duplicate_detected'
  | 'transaction_auto_saved'
  | 'transaction_approved'
  | 'transaction_edited'
  | 'transaction_rejected'
  | 'invoice_marked_paid'
  | 'ledger_posted'
  | 'processing_failed'
  | 'processing_retried';

export interface AuditLogRecord {
  id: string;
  ownerId: string;
  action: FinancialAuditAction;
  documentId: string;
  documentName: string;
  transactionRecordId: string;
  status: string;
  summary: string;
  createdAt: unknown;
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

export function formatCurrency(amount: number, currency = 'INR'): string {
  const safeVal = Number.isFinite(amount) ? amount : 0;
  const code = (currency || 'INR').toUpperCase();
  try {
    return new Intl.NumberFormat(code === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency: code,
      maximumFractionDigits: 2,
    }).format(safeVal);
  } catch {
    return `${code} ${safeVal.toFixed(2)}`;
  }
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

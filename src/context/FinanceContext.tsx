import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { useAuth } from './AuthContext';
import {
  buildDoubleEntryLinesForTransaction,
  computeAccountingMetrics,
  type ComputedAccountingMetrics,
} from '../lib/accountingEngine';
import { apiPostJson, getAuthHeaders } from '../lib/apiClient';
import { detectDuplicates, type DuplicateCheckResult } from '../lib/duplicateDetector';
import {
  dataUrlToBase64Payload,
  fetchUrlAsImagePayload,
  fileToBase64Data,
  isImageOrScreenshotFile,
  normalizeScreenshotOrFile,
  uploadDocumentFast,
} from '../lib/fastUpload';
import { db, handleFirestoreError, isFirebaseConfigured, OperationType } from '../lib/firebase';
import { validateFinancialExtraction } from '../lib/financialValidation';
import { renderPdfFirstPageThumbnail } from '../lib/pdfTools';
import {
  createSafeId,
  type AuditLogRecord,
  type DocumentProcessingStatus,
  type DocumentRecord,
  type ExpenseRecord,
  type ExtractedFinancialRecord,
  type FinancialAuditAction,
  type FinancialDocumentCategory,
  type IncomeRecord,
  type InvoiceRecord,
  type LedgerEntryRecord,
  type PartyRecord,
  type TransactionRecord,
} from '../types/doxora';

const GUEST_FINANCE_KEY = 'doxora_guest_finance_v1';

interface GuestFinanceState {
  guestId: string;
  transactions: TransactionRecord[];
  invoices: InvoiceRecord[];
  expenses: ExpenseRecord[];
  income: IncomeRecord[];
  vendors: PartyRecord[];
  customers: PartyRecord[];
  ledgerEntries: LedgerEntryRecord[];
  auditLogs: AuditLogRecord[];
}

export interface PipelineTaskState {
  taskId: string;
  fileName: string;
  documentId?: string;
  stage: DocumentProcessingStatus;
  stageLabel: string;
  progressPct: number;
  error?: string;
  duplicateReason?: string;
  confidenceScore?: number;
  createdTransactionsCount?: number;
}

export interface ApproveTransactionPatch {
  transactionDate?: string;
  dueDate?: string;
  transactionId?: string;
  invoiceNumber?: string;
  vendorName?: string;
  customerName?: string;
  senderName?: string;
  receiverName?: string;
  totalAmount?: number;
  taxableAmount?: number;
  gstTotal?: number;
  cgstAmount?: number;
  sgstAmount?: number;
  igstAmount?: number;
  currency?: string;
  paymentMethod?: string;
  debitOrCredit?: TransactionRecord['debitOrCredit'];
  incomeOrExpense?: TransactionRecord['incomeOrExpense'];
  invoiceStatus?: TransactionRecord['invoiceStatus'];
  category?: string;
  description?: string;
}

interface FinanceContextValue {
  transactions: TransactionRecord[];
  invoices: InvoiceRecord[];
  expenses: ExpenseRecord[];
  income: IncomeRecord[];
  vendors: PartyRecord[];
  customers: PartyRecord[];
  ledgerEntries: LedgerEntryRecord[];
  auditLogs: AuditLogRecord[];
  metrics: ComputedAccountingMetrics;
  activeTasks: PipelineTaskState[];
  processSmartFiles: (files: File[]) => Promise<void>;
  retryDocumentProcessing: (docItem: DocumentRecord) => Promise<void>;
  approveTransaction: (txId: string, patch?: ApproveTransactionPatch, forceOverrideDuplicate?: boolean) => Promise<void>;
  rejectTransaction: (txId: string, reason?: string) => Promise<void>;
  markInvoicePaid: (invoiceId: string) => Promise<void>;
  clearCompletedTasks: () => void;
}

const FinanceContext = createContext<FinanceContextValue | null>(null);

function normalizePartyName(name: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/\b(pvt|ltd|private|limited|llp|inc|corp|co)\b/g, '')
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 120);
}

function formatReadableError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  if (trimmed.startsWith('{') && trimmed.includes('"error"')) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: string; path?: string };
      if (parsed?.error) {
        return parsed.path ? `${parsed.error} (${parsed.path})` : parsed.error;
      }
    } catch {
      // fall through
    }
  }
  return trimmed;
}

function getMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  if (ts instanceof Date) return ts.getTime();
  const parsed = Date.parse(String(ts));
  return Number.isNaN(parsed) ? 0 : parsed;
}

function loadGuestFinance(guestId: string): GuestFinanceState {
  try {
    const raw = window.localStorage.getItem(GUEST_FINANCE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as GuestFinanceState;
      if (parsed && parsed.guestId === guestId) {
        return {
          guestId,
          transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
          invoices: Array.isArray(parsed.invoices) ? parsed.invoices : [],
          expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
          income: Array.isArray(parsed.income) ? parsed.income : [],
          vendors: Array.isArray(parsed.vendors) ? parsed.vendors : [],
          customers: Array.isArray(parsed.customers) ? parsed.customers : [],
          ledgerEntries: Array.isArray(parsed.ledgerEntries) ? parsed.ledgerEntries : [],
          auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return {
    guestId,
    transactions: [],
    invoices: [],
    expenses: [],
    income: [],
    vendors: [],
    customers: [],
    ledgerEntries: [],
    auditLogs: [],
  };
}

function saveGuestFinance(state: GuestFinanceState): void {
  try {
    window.localStorage.setItem(GUEST_FINANCE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

export function FinanceProvider({ children }: { children: React.ReactNode }) {
  const {
    firebaseUser,
    isGuest,
    profile,
    documents,
    addDocumentRecord,
    updateDocumentRecord,
    logActivity,
    incrementAiUsage,
  } = useAuth();

  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [income, setIncome] = useState<IncomeRecord[]>([]);
  const [vendors, setVendors] = useState<PartyRecord[]>([]);
  const [customers, setCustomers] = useState<PartyRecord[]>([]);
  const [ledgerEntries, setLedgerEntries] = useState<LedgerEntryRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [activeTasks, setActiveTasks] = useState<PipelineTaskState[]>([]);
  const docVisionCacheRef = useRef<Map<string, { base64: string; mimeType: string }>>(new Map());

  const guestUid = isGuest ? profile?.uid || 'guest_local' : '';

  // Load/clear Guest finance state when entering/exiting Guest Mode
  useEffect(() => {
    if (!isGuest) {
      if (!firebaseUser) {
        setTransactions([]);
        setInvoices([]);
        setExpenses([]);
        setIncome([]);
        setVendors([]);
        setCustomers([]);
        setLedgerEntries([]);
        setAuditLogs([]);
      }
      return;
    }
    const loaded = loadGuestFinance(guestUid);
    setTransactions(loaded.transactions);
    setInvoices(loaded.invoices);
    setExpenses(loaded.expenses);
    setIncome(loaded.income);
    setVendors(loaded.vendors);
    setCustomers(loaded.customers);
    setLedgerEntries(loaded.ledgerEntries);
    setAuditLogs(loaded.auditLogs);
  }, [firebaseUser, guestUid, isGuest]);

  // Persist Guest finance state on mutations
  useEffect(() => {
    if (!isGuest || !guestUid) return;
    saveGuestFinance({
      guestId: guestUid,
      transactions,
      invoices,
      expenses,
      income,
      vendors,
      customers,
      ledgerEntries,
      auditLogs,
    });
  }, [
    auditLogs,
    customers,
    expenses,
    guestUid,
    income,
    invoices,
    isGuest,
    ledgerEntries,
    transactions,
    vendors,
  ]);

  // Real-time Firestore listeners for verified signed-in users
  useEffect(() => {
    if (
      isGuest ||
      !isFirebaseConfigured ||
      !db ||
      !firebaseUser ||
      firebaseUser.isAnonymous ||
      !firebaseUser.emailVerified
    ) {
      return;
    }

    const uid = firebaseUser.uid;
    const subscribeCol = <T extends { createdAt?: unknown; updatedAt?: unknown }>(
      subName: string,
      setter: React.Dispatch<React.SetStateAction<T[]>>,
    ) => {
      const q = query(collection(db, 'users', uid, subName), where('ownerId', '==', uid));
      return onSnapshot(
        q,
        (snap) => {
          const rows = snap.docs.map((d) => d.data() as T);
          rows.sort(
            (a, b) =>
              (getMillis(b.updatedAt) || getMillis(b.createdAt)) -
              (getMillis(a.updatedAt) || getMillis(a.createdAt)),
          );
          setter(rows);
        },
        (err) => {
          console.error(`Firestore ${subName} listener error:`, err);
        },
      );
    };

    const unsubs = [
      subscribeCol<TransactionRecord>('transactions', setTransactions),
      subscribeCol<InvoiceRecord>('invoices', setInvoices),
      subscribeCol<ExpenseRecord>('expenses', setExpenses),
      subscribeCol<IncomeRecord>('income', setIncome),
      subscribeCol<PartyRecord>('vendors', setVendors),
      subscribeCol<PartyRecord>('customers', setCustomers),
      subscribeCol<LedgerEntryRecord>('ledgerEntries', setLedgerEntries),
      subscribeCol<AuditLogRecord>('auditLogs', setAuditLogs),
    ];

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [firebaseUser, isGuest]);

  const metrics = useMemo(
    () => computeAccountingMetrics(transactions, ledgerEntries),
    [ledgerEntries, transactions],
  );

  const updateTask = useCallback((taskId: string, patch: Partial<PipelineTaskState>) => {
    setActiveTasks((prev) => prev.map((t) => (t.taskId === taskId ? { ...t, ...patch } : t)));
  }, []);

  const clearCompletedTasks = useCallback(() => {
    setActiveTasks((prev) =>
      prev.filter(
        (t) =>
          t.stage !== 'completed' &&
          t.stage !== 'pending_verification' &&
          t.stage !== 'duplicate' &&
          t.stage !== 'failed',
      ),
    );
  }, []);

  const writeAuditLog = useCallback(
    async (
      action: FinancialAuditAction,
      documentId: string,
      documentName: string,
      transactionRecordId: string,
      status: string,
      summary: string,
    ) => {
      const id = createSafeId('aud');
      const now = new Date();
      const safeSummary = (summary || 'Updated financial document record.').trim().slice(0, 1000) || 'Updated financial document record.';
      if (isGuest) {
        setAuditLogs((prev) => [
          {
            id,
            ownerId: guestUid,
            action,
            documentId,
            documentName: documentName.slice(0, 255),
            transactionRecordId,
            status: status.slice(0, 64),
            summary: safeSummary,
            createdAt: now,
          },
          ...prev,
        ]);
        return;
      }
      if (!firebaseUser || !db) return;
      try {
        await setDoc(doc(db, 'users', firebaseUser.uid, 'auditLogs', id), {
          id,
          ownerId: firebaseUser.uid,
          action,
          documentId: documentId.slice(0, 128),
          documentName: documentName.slice(0, 255),
          transactionRecordId: transactionRecordId.slice(0, 128),
          status: status.slice(0, 64),
          summary: safeSummary,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${firebaseUser.uid}/auditLogs/${id}`);
      }
    },
    [firebaseUser, guestUid, isGuest],
  );

  const updateDocProcessingFields = useCallback(
    async (
      docId: string,
      patch: {
        processingStatus: DocumentProcessingStatus;
        documentCategory?: FinancialDocumentCategory;
        processingError?: string;
        linkedTransactionId?: string;
        confidenceScore?: number;
        duplicateOfDocId?: string;
        docHash?: string;
      },
    ) => {
      if (isGuest) {
        await updateDocumentRecord(docId, {
          ...patch,
          processingError: (patch.processingError ?? '').slice(0, 500),
        });
        return;
      }
      if (!firebaseUser || !db) return;
      const path = `users/${firebaseUser.uid}/documents/${docId}`;
      try {
        await updateDoc(doc(db, 'users', firebaseUser.uid, 'documents', docId), {
          ...patch,
          processingError: (patch.processingError ?? '').slice(0, 500),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [firebaseUser, isGuest, updateDocumentRecord],
  );

  // Shared helper to atomically commit a verified or pending financial document outcome
  const persistProcessedOutcome = useCallback(
    async (params: {
      docId: string;
      docName: string;
      docHash: string;
      extracted: ExtractedFinancialRecord;
      existingDocsSnapshot: DocumentRecord[];
      existingTxSnapshot: TransactionRecord[];
      existingInvSnapshot: InvoiceRecord[];
    }): Promise<{
      finalStatus: DocumentProcessingStatus;
      duplicateResult: DuplicateCheckResult;
      createdCount: number;
    }> => {
      const { docId, docName, docHash, extracted, existingDocsSnapshot, existingTxSnapshot, existingInvSnapshot } =
        params;

      const ownerId = isGuest ? guestUid : firebaseUser?.uid || '';
      if (!ownerId) throw new Error('Authenticated user required.');

      const validation = validateFinancialExtraction(extracted);

      // Build candidate transaction rows (1 for normal documents, or multi-row for bank statements/spreadsheets)
      const hasMultiLines =
        Array.isArray(extracted.lineTransactions) && extracted.lineTransactions.length > 1;

      const primaryPartyName =
        extracted.vendorName ||
        extracted.customerName ||
        extracted.receiverName ||
        extracted.senderName ||
        '';

      // Primary duplicate check
      const dupCheck = detectDuplicates(
        {
          docHash,
          transactionId: extracted.transactionId,
          invoiceNumber: extracted.invoiceNumber,
          transactionDate: validation.normalizedDate,
          totalAmount: validation.sanitizedTotal,
          vendorOrCustomerName: primaryPartyName,
          excludeDocumentId: docId,
        },
        existingDocsSnapshot,
        existingTxSnapshot,
        existingInvSnapshot,
      );

      if (dupCheck.isDuplicate) {
        if (!isGuest && db) {
          const batch = writeBatch(db);
          batch.update(doc(db, 'users', ownerId, 'documents', docId), {
            processingStatus: 'duplicate',
            documentCategory: extracted.documentType,
            processingError: dupCheck.reason.slice(0, 500),
            duplicateOfDocId: (dupCheck.matchedDocId || '').slice(0, 128),
            confidenceScore: extracted.confidenceScore,
            docHash: docHash.slice(0, 128),
            updatedAt: serverTimestamp(),
          });
          const audId = createSafeId('aud');
          batch.set(doc(db, 'users', ownerId, 'auditLogs', audId), {
            id: audId,
            ownerId,
            action: 'duplicate_detected',
            documentId: docId,
            documentName: docName.slice(0, 255),
            transactionRecordId: dupCheck.matchedTransactionId || '',
            status: 'duplicate',
            summary: dupCheck.reason.slice(0, 1000),
            createdAt: serverTimestamp(),
          });
          await batch.commit();
        } else {
          await updateDocumentRecord(docId, {
            processingStatus: 'duplicate',
            documentCategory: extracted.documentType,
            processingError: dupCheck.reason.slice(0, 500),
            duplicateOfDocId: (dupCheck.matchedDocId || '').slice(0, 128),
            confidenceScore: extracted.confidenceScore,
            docHash: docHash.slice(0, 128),
          });
          await writeAuditLog(
            'duplicate_detected',
            docId,
            docName,
            dupCheck.matchedTransactionId || '',
            'duplicate',
            dupCheck.reason,
          );
        }
        return {
          finalStatus: 'duplicate',
          duplicateResult: dupCheck,
          createdCount: 0,
        };
      }

      // If clearly non-financial general document with no monetary fields, complete cleanly without creating transactions
      if (!extracted.isFinancialDocument && extracted.documentType === 'general_document' && validation.sanitizedTotal <= 0) {
        if (!isGuest && db) {
          const batch = writeBatch(db);
          batch.update(doc(db, 'users', ownerId, 'documents', docId), {
            processingStatus: 'completed',
            documentCategory: 'general_document',
            confidenceScore: extracted.confidenceScore,
            docHash: docHash.slice(0, 128),
            updatedAt: serverTimestamp(),
          });
          const audId = createSafeId('aud');
          batch.set(doc(db, 'users', ownerId, 'auditLogs', audId), {
            id: audId,
            ownerId,
            action: 'ai_extracted',
            documentId: docId,
            documentName: docName.slice(0, 255),
            transactionRecordId: '',
            status: 'completed',
            summary: 'Classified as non-financial general document; indexed in document library.',
            createdAt: serverTimestamp(),
          });
          await batch.commit();
        } else {
          await updateDocumentRecord(docId, {
            processingStatus: 'completed',
            documentCategory: 'general_document',
            confidenceScore: extracted.confidenceScore,
            docHash: docHash.slice(0, 128),
          });
          await writeAuditLog(
            'ai_extracted',
            docId,
            docName,
            '',
            'completed',
            'Classified as non-financial general document.',
          );
        }
        return {
          finalStatus: 'completed',
          duplicateResult: dupCheck,
          createdCount: 0,
        };
      }

      const now = new Date();
      const txListToSave: TransactionRecord[] = [];

      if (hasMultiLines) {
        const lines = extracted.lineTransactions!.slice(0, 25);
        for (const line of lines) {
          const amt = Math.max(0, Math.round((Number(line.totalAmount) || 0) * 100) / 100);
          if (amt <= 0) continue;
          const lineDup = detectDuplicates(
            {
              docHash: '',
              transactionId: line.transactionId || '',
              invoiceNumber: '',
              transactionDate: line.transactionDate || '',
              totalAmount: amt,
              vendorOrCustomerName: line.vendorOrCustomer || '',
              excludeDocumentId: docId,
            },
            existingDocsSnapshot,
            [...existingTxSnapshot, ...txListToSave],
            existingInvSnapshot,
          );
          if (lineDup.isDuplicate) continue;

          const partyName = line.vendorOrCustomer || extracted.vendorName || extracted.customerName || '';
          const issues: string[] = ['Extracted from multi-row statement/sheet — verify before posting.'];
          if (!line.transactionDate) issues.push('Missing line transaction date.');
          if (line.incomeOrExpense === 'unknown') issues.push('Uncertain income/expense classification.');

          txListToSave.push({
            id: createSafeId('tx'),
            ownerId,
            documentId: docId,
            documentName: docName.slice(0, 255),
            docHash: '',
            documentCategory: extracted.documentType,
            transactionDate: line.transactionDate || validation.normalizedDate,
            dueDate: '',
            transactionId: (line.transactionId || '').slice(0, 128),
            invoiceNumber: '',
            senderName: line.incomeOrExpense === 'income' ? partyName.slice(0, 200) : '',
            receiverName: line.incomeOrExpense === 'expense' ? partyName.slice(0, 200) : '',
            vendorName: line.incomeOrExpense === 'expense' ? partyName.slice(0, 200) : '',
            customerName: line.incomeOrExpense === 'income' ? partyName.slice(0, 200) : '',
            partyId: '',
            totalAmount: amt,
            taxableAmount: amt,
            gstTotal: 0,
            cgstAmount: 0,
            sgstAmount: 0,
            igstAmount: 0,
            currency: (line.currency || validation.normalizedCurrency || 'INR').slice(0, 16),
            paymentMethod: (line.paymentMethod || extracted.paymentMethod || 'Bank Transfer').slice(0, 64),
            debitOrCredit: line.debitOrCredit || 'unknown',
            incomeOrExpense: line.incomeOrExpense || 'unknown',
            invoiceStatus: 'not_applicable',
            category: (line.category || extracted.category || 'Uncategorized').slice(0, 100),
            description: (line.description || extracted.description || docName).slice(0, 1000),
            confidenceScore: extracted.confidenceScore,
            verificationStatus: 'pending_verification',
            validationIssues: issues.map((s) => s.slice(0, 240)).slice(0, 20),
            duplicateReason: '',
            accountingPosted: false,
            createdAt: now,
            updatedAt: now,
          });
        }
      } else {
        const autoVerified = validation.isValidForAutoSave;
        const allIssues = [...validation.issues, ...validation.warnings]
          .map((s) => s.slice(0, 240))
          .filter(Boolean)
          .slice(0, 20);
        const partyKind: 'vendor' | 'customer' | null =
          extracted.incomeOrExpense === 'income'
            ? 'customer'
            : extracted.incomeOrExpense === 'expense'
              ? 'vendor'
              : null;
        const resolvedVendor =
          extracted.vendorName ||
          (partyKind === 'vendor' ? extracted.receiverName || extracted.senderName : '');
        const resolvedCustomer =
          extracted.customerName ||
          (partyKind === 'customer' ? extracted.senderName || extracted.receiverName : '');

        const partyRawName = partyKind === 'customer' ? resolvedCustomer : resolvedVendor;
        const normParty = normalizePartyName(partyRawName);
        const existingParty =
          partyKind === 'customer'
            ? customers.find((c) => c.normalizedName === normParty)
            : partyKind === 'vendor'
              ? vendors.find((v) => v.normalizedName === normParty)
              : undefined;
        const partyId =
          autoVerified && normParty
            ? existingParty?.id || `${partyKind === 'customer' ? 'cust' : 'vnd'}_${normParty.slice(0, 48)}`
            : '';

        const txRecord: TransactionRecord = {
          id: createSafeId('tx'),
          ownerId,
          documentId: docId,
          documentName: docName.slice(0, 255),
          docHash: docHash.slice(0, 128),
          documentCategory: extracted.documentType,
          transactionDate: validation.normalizedDate,
          dueDate: validation.normalizedDueDate,
          transactionId: (extracted.transactionId || '').slice(0, 128),
          invoiceNumber: (extracted.invoiceNumber || '').slice(0, 128),
          senderName: (extracted.senderName || '').slice(0, 200),
          receiverName: (extracted.receiverName || '').slice(0, 200),
          vendorName: resolvedVendor.slice(0, 200),
          customerName: resolvedCustomer.slice(0, 200),
          partyId,
          totalAmount: validation.sanitizedTotal,
          taxableAmount: validation.sanitizedTaxable,
          gstTotal: validation.sanitizedGst,
          cgstAmount: validation.sanitizedCgst,
          sgstAmount: validation.sanitizedSgst,
          igstAmount: validation.sanitizedIgst,
          currency: validation.normalizedCurrency.slice(0, 16),
          paymentMethod: (extracted.paymentMethod || 'Unknown').slice(0, 64),
          debitOrCredit: extracted.debitOrCredit,
          incomeOrExpense: extracted.incomeOrExpense,
          invoiceStatus: extracted.invoiceStatus,
          category: (extracted.category || 'Uncategorized').slice(0, 100),
          description: (extracted.description || docName).slice(0, 1000),
          confidenceScore: extracted.confidenceScore,
          verificationStatus: autoVerified ? 'verified' : 'pending_verification',
          validationIssues: allIssues,
          duplicateReason: '',
          accountingPosted: false,
          createdAt: now,
          updatedAt: now,
        };
        txListToSave.push(txRecord);
      }

      if (txListToSave.length === 0) {
        // Fallback if multi-line had 0 valid rows
        txListToSave.push({
          id: createSafeId('tx'),
          ownerId,
          documentId: docId,
          documentName: docName.slice(0, 255),
          docHash: docHash.slice(0, 128),
          documentCategory: extracted.documentType,
          transactionDate: validation.normalizedDate,
          dueDate: validation.normalizedDueDate,
          transactionId: (extracted.transactionId || '').slice(0, 128),
          invoiceNumber: (extracted.invoiceNumber || '').slice(0, 128),
          senderName: (extracted.senderName || '').slice(0, 200),
          receiverName: (extracted.receiverName || '').slice(0, 200),
          vendorName: (extracted.vendorName || '').slice(0, 200),
          customerName: (extracted.customerName || '').slice(0, 200),
          partyId: '',
          totalAmount: validation.sanitizedTotal,
          taxableAmount: validation.sanitizedTaxable,
          gstTotal: validation.sanitizedGst,
          cgstAmount: validation.sanitizedCgst,
          sgstAmount: validation.sanitizedSgst,
          igstAmount: validation.sanitizedIgst,
          currency: validation.normalizedCurrency.slice(0, 16),
          paymentMethod: (extracted.paymentMethod || 'Unknown').slice(0, 64),
          debitOrCredit: extracted.debitOrCredit,
          incomeOrExpense: extracted.incomeOrExpense,
          invoiceStatus: extracted.invoiceStatus,
          category: (extracted.category || 'Uncategorized').slice(0, 100),
          description: (extracted.description || docName).slice(0, 1000),
          confidenceScore: extracted.confidenceScore,
          verificationStatus: 'pending_verification',
          validationIssues: [...validation.issues, ...validation.warnings, 'No unambiguous transaction rows detected.']
            .map((s) => s.slice(0, 240))
            .slice(0, 20),
          duplicateReason: '',
          accountingPosted: false,
          createdAt: now,
          updatedAt: now,
        });
      }

      const allVerified = txListToSave.every((t) => t.verificationStatus === 'verified');
      const finalStatus: DocumentProcessingStatus = allVerified ? 'completed' : 'pending_verification';

      const newInvoices: InvoiceRecord[] = [];
      const newExpenses: ExpenseRecord[] = [];
      const newIncome: IncomeRecord[] = [];
      const newLedger: LedgerEntryRecord[] = [];
      const partyUpsertsMap = new Map<
        string,
        { collectionName: 'vendors' | 'customers'; record: PartyRecord; isNew: boolean }
      >();

      for (const tx of txListToSave) {
        if (tx.verificationStatus === 'verified') {
          // Double-entry ledger
          const ledgerDrafts = buildDoubleEntryLinesForTransaction(tx, ownerId);
          if (ledgerDrafts.length > 0) {
            tx.accountingPosted = true;
            for (const ld of ledgerDrafts) {
              newLedger.push({ ...ld, createdAt: now });
            }
          }

          // Income or Expense subcollection
          if (tx.incomeOrExpense === 'expense') {
            newExpenses.push({
              id: createSafeId('exp'),
              ownerId,
              documentId: docId,
              transactionRecordId: tx.id,
              expenseDate: tx.transactionDate,
              vendorId: tx.partyId,
              vendorName: (tx.vendorName || tx.receiverName || 'Vendor').slice(0, 200),
              category: (tx.category || 'Operating Expenses').slice(0, 100),
              paymentMethod: tx.paymentMethod.slice(0, 64),
              taxableAmount: tx.taxableAmount,
              gstTotal: tx.gstTotal,
              totalAmount: tx.totalAmount,
              currency: tx.currency.slice(0, 16),
              description: tx.description.slice(0, 1000),
              verificationStatus: 'verified',
              createdAt: now,
              updatedAt: now,
            });
          } else if (tx.incomeOrExpense === 'income') {
            newIncome.push({
              id: createSafeId('inc'),
              ownerId,
              documentId: docId,
              transactionRecordId: tx.id,
              incomeDate: tx.transactionDate,
              customerId: tx.partyId,
              customerName: (tx.customerName || tx.senderName || 'Customer').slice(0, 200),
              category: (tx.category || 'Sales Revenue').slice(0, 100),
              paymentMethod: tx.paymentMethod.slice(0, 64),
              taxableAmount: tx.taxableAmount,
              gstTotal: tx.gstTotal,
              totalAmount: tx.totalAmount,
              currency: tx.currency.slice(0, 16),
              description: tx.description.slice(0, 1000),
              verificationStatus: 'verified',
              createdAt: now,
              updatedAt: now,
            });
          }

          // Invoice record if invoice/credit note
          if (
            tx.documentCategory === 'sales_invoice' ||
            tx.documentCategory === 'purchase_invoice' ||
            tx.documentCategory === 'credit_note' ||
            Boolean(tx.invoiceNumber)
          ) {
            const invoiceKind: InvoiceRecord['invoiceKind'] =
              tx.documentCategory === 'credit_note'
                ? 'credit_note'
                : tx.incomeOrExpense === 'income' || tx.documentCategory === 'sales_invoice'
                  ? 'sales'
                  : 'purchase';
            newInvoices.push({
              id: createSafeId('inv'),
              ownerId,
              documentId: docId,
              transactionRecordId: tx.id,
              invoiceNumber: (tx.invoiceNumber || tx.transactionId || tx.id.slice(-8).toUpperCase()).slice(0, 128),
              invoiceKind,
              issueDate: tx.transactionDate,
              dueDate: tx.dueDate,
              partyId: tx.partyId,
              partyName: (
                invoiceKind === 'sales'
                  ? tx.customerName || tx.receiverName || 'Customer'
                  : tx.vendorName || tx.senderName || 'Vendor'
              ).slice(0, 200),
              taxableAmount: tx.taxableAmount,
              gstTotal: tx.gstTotal,
              cgstAmount: tx.cgstAmount,
              sgstAmount: tx.sgstAmount,
              igstAmount: tx.igstAmount,
              totalAmount: tx.totalAmount,
              currency: tx.currency.slice(0, 16),
              status: tx.invoiceStatus,
              verificationStatus: 'verified',
              createdAt: now,
              updatedAt: now,
            });
          }

          // Party history upsert (deduplicated per partyId)
          if (tx.partyId && (tx.incomeOrExpense === 'income' || tx.incomeOrExpense === 'expense')) {
            const isCust = tx.incomeOrExpense === 'income';
            const colName = isCust ? 'customers' : 'vendors';
            const displayName = (isCust ? tx.customerName : tx.vendorName) || 'Counterparty';
            const norm = normalizePartyName(displayName) || tx.partyId;
            const priorInBatch = partyUpsertsMap.get(`${colName}:${tx.partyId}`);
            const existing = priorInBatch?.record || (isCust ? customers : vendors).find((p) => p.id === tx.partyId);
            if (existing) {
              partyUpsertsMap.set(`${colName}:${tx.partyId}`, {
                collectionName: colName,
                isNew: priorInBatch ? priorInBatch.isNew : false,
                record: {
                  ...existing,
                  name: displayName.slice(0, 200),
                  normalizedName: norm,
                  totalAmount: Math.round((existing.totalAmount + tx.totalAmount) * 100) / 100,
                  transactionCount: existing.transactionCount + 1,
                  lastTransactionDate:
                    tx.transactionDate > existing.lastTransactionDate
                      ? tx.transactionDate
                      : existing.lastTransactionDate,
                  currency: tx.currency,
                  updatedAt: now,
                },
              });
            } else {
              partyUpsertsMap.set(`${colName}:${tx.partyId}`, {
                collectionName: colName,
                isNew: true,
                record: {
                  id: tx.partyId,
                  ownerId,
                  partyType: isCust ? 'customer' : 'vendor',
                  name: displayName.slice(0, 200),
                  normalizedName: norm,
                  totalAmount: tx.totalAmount,
                  transactionCount: 1,
                  lastTransactionDate: tx.transactionDate,
                  currency: tx.currency,
                  createdAt: now,
                  updatedAt: now,
                },
              });
            }
          }
        }
      }

      const partyUpserts = Array.from(partyUpsertsMap.values());
      const audId = createSafeId('aud');
      const audAction: FinancialAuditAction = allVerified
        ? 'transaction_auto_saved'
        : 'validation_flagged';
      const audSummary = allVerified
        ? `Auto-verified ${txListToSave[0].documentCategory.replace(/_/g, ' ')} (${txListToSave[0].currency} ${txListToSave[0].totalAmount.toFixed(2)}) and posted ${newLedger.length} ledger entry(ies).`
        : `Created ${txListToSave.length} pending verification record(s): ${txListToSave[0].validationIssues.join(' ') || 'Requires user review.'}`;

      if (isGuest) {
        setTransactions((prev) => [...txListToSave, ...prev]);
        if (newInvoices.length > 0) setInvoices((prev) => [...newInvoices, ...prev]);
        if (newExpenses.length > 0) setExpenses((prev) => [...newExpenses, ...prev]);
        if (newIncome.length > 0) setIncome((prev) => [...newIncome, ...prev]);
        if (newLedger.length > 0) setLedgerEntries((prev) => [...newLedger, ...prev]);
        for (const p of partyUpserts) {
          const setter = p.collectionName === 'customers' ? setCustomers : setVendors;
          setter((prev) => {
            const idx = prev.findIndex((x) => x.id === p.record.id);
            if (idx === -1) return [p.record, ...prev];
            return prev.map((x) => (x.id === p.record.id ? p.record : x));
          });
        }
        await updateDocumentRecord(docId, {
          processingStatus: finalStatus,
          documentCategory: extracted.documentType,
          linkedTransactionId: txListToSave[0].id,
          confidenceScore: extracted.confidenceScore,
          docHash: docHash.slice(0, 128),
          processingError: '',
        });
        await writeAuditLog(
          audAction,
          docId,
          docName,
          txListToSave[0].id,
          finalStatus,
          audSummary,
        );
      } else if (db) {
        const batch = writeBatch(db);
        batch.update(doc(db, 'users', ownerId, 'documents', docId), {
          processingStatus: finalStatus,
          documentCategory: extracted.documentType,
          linkedTransactionId: txListToSave[0].id,
          confidenceScore: extracted.confidenceScore,
          docHash: docHash.slice(0, 128),
          processingError: '',
          updatedAt: serverTimestamp(),
        });

        for (const tx of txListToSave) {
          const { createdAt: _c, updatedAt: _u, ...rest } = tx;
          batch.set(doc(db, 'users', ownerId, 'transactions', tx.id), {
            ...rest,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        for (const inv of newInvoices) {
          const { createdAt: _c, updatedAt: _u, ...rest } = inv;
          batch.set(doc(db, 'users', ownerId, 'invoices', inv.id), {
            ...rest,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        for (const exp of newExpenses) {
          const { createdAt: _c, updatedAt: _u, ...rest } = exp;
          batch.set(doc(db, 'users', ownerId, 'expenses', exp.id), {
            ...rest,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        for (const inc of newIncome) {
          const { createdAt: _c, updatedAt: _u, ...rest } = inc;
          batch.set(doc(db, 'users', ownerId, 'income', inc.id), {
            ...rest,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        for (const led of newLedger) {
          const { createdAt: _c, ...rest } = led;
          batch.set(doc(db, 'users', ownerId, 'ledgerEntries', led.id), {
            ...rest,
            createdAt: serverTimestamp(),
          });
        }
        for (const p of partyUpserts) {
          const ref = doc(db, 'users', ownerId, p.collectionName, p.record.id);
          if (p.isNew) {
            const { createdAt: _c, updatedAt: _u, ...rest } = p.record;
            batch.set(ref, {
              ...rest,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } else {
            batch.update(ref, {
              name: p.record.name,
              normalizedName: p.record.normalizedName,
              totalAmount: p.record.totalAmount,
              transactionCount: p.record.transactionCount,
              lastTransactionDate: p.record.lastTransactionDate,
              currency: p.record.currency,
              updatedAt: serverTimestamp(),
            });
          }
        }
        batch.set(doc(db, 'users', ownerId, 'auditLogs', audId), {
          id: audId,
          ownerId,
          action: audAction,
          documentId: docId,
          documentName: docName.slice(0, 255),
          transactionRecordId: txListToSave[0].id,
          status: finalStatus,
          summary: (audSummary.slice(0, 1000) || 'Processed document record.'),
          createdAt: serverTimestamp(),
        });

        await batch.commit();
      }

      return {
        finalStatus,
        duplicateResult: dupCheck,
        createdCount: txListToSave.length,
      };
    },
    [customers, firebaseUser, guestUid, isGuest, updateDocumentRecord, vendors, writeAuditLog],
  );

  const processSingleFile = useCallback(
    async (file: File, taskId: string, workingDocs: DocumentRecord[]) => {
      updateTask(taskId, { stage: 'uploading', stageLabel: 'Uploading & normalizing file...', progressPct: 12 });

      let createdDocId = '';
      let activeFileName = file.name || 'document';
      try {
        const normalizedInput = await normalizeScreenshotOrFile(file);
        activeFileName = normalizedInput.name;
        const isImage = isImageOrScreenshotFile(normalizedInput);

        updateTask(taskId, {
          fileName: activeFileName,
          stage: 'reading',
          stageLabel: isImage ? 'Preparing screenshot for DOXORA Vision...' : 'Reading document content...',
          progressPct: 28,
        });

        const [uploadRes, initialImagePayload] = await Promise.all([
          uploadDocumentFast({
            file: normalizedInput,
            firebaseUser,
            isGuest,
            profile,
            initialStatus: 'extracting',
            initialCategory: 'general_document',
            skipServerOcrForImages: true,
            addDocumentRecord,
            logActivity,
          }),
          isImage ? fileToBase64Data(normalizedInput) : Promise.resolve(null),
        ]);

        const docRecord = uploadRes.record;
        createdDocId = docRecord.id;

        // If a PDF is a scanned image/screenshot with 0 selectable text, render Page 1 as fallback image for Vision
        let visionPayload = initialImagePayload;
        if (!visionPayload && docRecord.fileExt === 'pdf' && !docRecord.extractedText.trim()) {
          try {
            const pdfThumb = await renderPdfFirstPageThumbnail(await normalizedInput.arrayBuffer(), 1400);
            visionPayload = dataUrlToBase64Payload(pdfThumb.dataUrl);
          } catch {
            // proceed with whatever extractedText exists
          }
        }

        if (visionPayload) {
          docVisionCacheRef.current.set(docRecord.id, visionPayload);
        }

        updateTask(taskId, {
          documentId: docRecord.id,
          stage: 'extracting',
          stageLabel: 'Extracting financial data with DOXORA AI...',
          progressPct: 48,
        });

        // Quick file-hash duplicate check before calling AI
        const earlyHashDup = detectDuplicates(
          {
            docHash: docRecord.docHash || '',
            transactionId: '',
            invoiceNumber: '',
            transactionDate: '',
            totalAmount: 0,
            vendorOrCustomerName: '',
            excludeDocumentId: docRecord.id,
          },
          workingDocs,
          transactions,
          invoices,
        );

        if (earlyHashDup.isDuplicate) {
          updateTask(taskId, {
            stage: 'checking_duplicates',
            stageLabel: 'Checking duplicates...',
            progressPct: 80,
          });
          await updateDocProcessingFields(docRecord.id, {
            processingStatus: 'duplicate',
            processingError: earlyHashDup.reason,
            duplicateOfDocId: earlyHashDup.matchedDocId || '',
            docHash: docRecord.docHash || '',
          });
          await writeAuditLog(
            'duplicate_detected',
            docRecord.id,
            docRecord.name,
            earlyHashDup.matchedTransactionId || '',
            'duplicate',
            earlyHashDup.reason,
          );
          updateTask(taskId, {
            stage: 'duplicate',
            stageLabel: 'Duplicate document detected',
            progressPct: 100,
            duplicateReason: earlyHashDup.reason,
          });
          return;
        }

        const extracted = await apiPostJson<ExtractedFinancialRecord>(
          '/api/ai/process-financial-document',
          {
            documentName: docRecord.name,
            fileExt: docRecord.fileExt,
            extractedText: docRecord.extractedText,
            imageBase64: visionPayload?.base64,
            imageMimeType: visionPayload?.mimeType,
          },
        );

        void incrementAiUsage().catch(() => undefined);

        updateTask(taskId, {
          stage: 'validating',
          stageLabel: 'Validating amounts, dates & tax math...',
          progressPct: 68,
          confidenceScore: extracted.confidenceScore,
        });

        updateTask(taskId, {
          stage: 'checking_duplicates',
          stageLabel: 'Checking transaction ID, invoice # & hash duplicates...',
          progressPct: 80,
        });

        updateTask(taskId, {
          stage: 'saving',
          stageLabel: 'Saving verified records & ledgers...',
          progressPct: 92,
        });

        const outcome = await persistProcessedOutcome({
          docId: docRecord.id,
          docName: docRecord.name,
          docHash: docRecord.docHash || '',
          extracted,
          existingDocsSnapshot: workingDocs,
          existingTxSnapshot: transactions,
          existingInvSnapshot: invoices,
        });

        // Add to working snapshot for multi-file batch dedup
        workingDocs.push({
          ...docRecord,
          ownerId: isGuest ? guestUid : firebaseUser?.uid || '',
          processingStatus: outcome.finalStatus,
          createdAt: new Date(),
          updatedAt: new Date(),
        });

        if (outcome.finalStatus === 'duplicate') {
          updateTask(taskId, {
            stage: 'duplicate',
            stageLabel: 'Duplicate detected — skipped creating duplicate record',
            progressPct: 100,
            duplicateReason: outcome.duplicateResult.reason,
          });
        } else if (outcome.finalStatus === 'pending_verification') {
          updateTask(taskId, {
            stage: 'pending_verification',
            stageLabel: 'Ready for your verification',
            progressPct: 100,
            createdTransactionsCount: outcome.createdCount,
          });
        } else {
          updateTask(taskId, {
            stage: 'completed',
            stageLabel: 'Completed & posted to dashboard',
            progressPct: 100,
            createdTransactionsCount: outcome.createdCount,
          });
        }
      } catch (err) {
        const msg = formatReadableError(err, 'Document processing failed.');
        if (createdDocId) {
          await updateDocProcessingFields(createdDocId, {
            processingStatus: 'failed',
            processingError: msg,
          }).catch(() => undefined);
          await writeAuditLog(
            'processing_failed',
            createdDocId,
            activeFileName,
            '',
            'failed',
            msg,
          ).catch(() => undefined);
        }
        updateTask(taskId, {
          stage: 'failed',
          stageLabel: 'Processing failed — click Retry',
          progressPct: 100,
          error: msg,
        });
      }
    },
    [
      addDocumentRecord,
      firebaseUser,
      guestUid,
      incrementAiUsage,
      invoices,
      isGuest,
      logActivity,
      persistProcessedOutcome,
      profile,
      transactions,
      updateDocProcessingFields,
      updateTask,
      writeAuditLog,
    ],
  );

  const processSmartFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      const newTasks: PipelineTaskState[] = files.map((file) => ({
        taskId: createSafeId('tsk'),
        fileName: file.name || 'screenshot.png',
        stage: 'uploading',
        stageLabel: 'Queued for upload...',
        progressPct: 5,
      }));
      setActiveTasks((prev) => [...newTasks, ...prev].slice(0, 30));

      const workingDocs = [...documents];
      for (let i = 0; i < files.length; i += 1) {
        await processSingleFile(files[i], newTasks[i].taskId, workingDocs);
      }
    },
    [documents, processSingleFile],
  );

  const retryDocumentProcessing = useCallback(
    async (docItem: DocumentRecord) => {
      // Idempotency guard: if a transaction already exists for this docId, do not re-create!
      const alreadyLinked = transactions.find(
        (t) => t.documentId === docItem.id && t.verificationStatus !== 'rejected',
      );
      if (alreadyLinked) {
        await updateDocProcessingFields(docItem.id, {
          processingStatus:
            alreadyLinked.verificationStatus === 'verified' ? 'completed' : 'pending_verification',
          linkedTransactionId: alreadyLinked.id,
          processingError: '',
        });
        return;
      }

      const taskId = createSafeId('tsk');
      setActiveTasks((prev) => [
        {
          taskId,
          fileName: docItem.name,
          documentId: docItem.id,
          stage: 'extracting',
          stageLabel: 'Retrying AI extraction...',
          progressPct: 40,
        },
        ...prev,
      ]);

      try {
        await writeAuditLog(
          'processing_retried',
          docItem.id,
          docItem.name,
          '',
          'extracting',
          'User initiated idempotent retry.',
        );

        let imagePayload = docVisionCacheRef.current.get(docItem.id) || null;
        if (!imagePayload && !docItem.extractedText?.trim() && docItem.downloadUrl) {
          const authHeaders = await getAuthHeaders().catch(() => undefined);
          imagePayload = await fetchUrlAsImagePayload(docItem.downloadUrl, authHeaders);
          if (imagePayload) {
            docVisionCacheRef.current.set(docItem.id, imagePayload);
          }
        }

        if (!docItem.extractedText?.trim() && !imagePayload) {
          throw new Error(
            'Original screenshot or image bytes are unavailable after reload. Please upload or paste the screenshot again.',
          );
        }

        const extracted = await apiPostJson<ExtractedFinancialRecord>(
          '/api/ai/process-financial-document',
          {
            documentName: docItem.name,
            fileExt: docItem.fileExt,
            extractedText: docItem.extractedText,
            imageBase64: imagePayload?.base64,
            imageMimeType: imagePayload?.mimeType,
          },
        );
        void incrementAiUsage().catch(() => undefined);

        updateTask(taskId, {
          stage: 'saving',
          stageLabel: 'Validating & saving...',
          progressPct: 85,
        });

        const outcome = await persistProcessedOutcome({
          docId: docItem.id,
          docName: docItem.name,
          docHash: docItem.docHash || '',
          extracted,
          existingDocsSnapshot: documents,
          existingTxSnapshot: transactions,
          existingInvSnapshot: invoices,
        });

        updateTask(taskId, {
          stage: outcome.finalStatus,
          stageLabel:
            outcome.finalStatus === 'completed'
              ? 'Retry succeeded'
              : outcome.finalStatus === 'pending_verification'
                ? 'Ready for verification'
                : 'Duplicate detected',
          progressPct: 100,
          duplicateReason: outcome.duplicateResult.reason || undefined,
        });
      } catch (err) {
        const msg = formatReadableError(err, 'Retry failed.');
        await updateDocProcessingFields(docItem.id, {
          processingStatus: 'failed',
          processingError: msg,
        }).catch(() => undefined);
        updateTask(taskId, {
          stage: 'failed',
          stageLabel: 'Retry failed',
          progressPct: 100,
          error: msg,
        });
      }
    },
    [
      documents,
      incrementAiUsage,
      invoices,
      persistProcessedOutcome,
      transactions,
      updateDocProcessingFields,
      updateTask,
      writeAuditLog,
    ],
  );

  const approveTransaction = useCallback(
    async (txId: string, patch?: ApproveTransactionPatch, forceOverrideDuplicate = false) => {
      const existing = transactions.find((t) => t.id === txId);
      if (!existing) throw new Error('Transaction not found.');

      const ownerId = isGuest ? guestUid : firebaseUser?.uid || '';
      if (!ownerId) throw new Error('Authentication required.');

      const merged: TransactionRecord = {
        ...existing,
        ...(patch || {}),
        totalAmount:
          patch?.totalAmount !== undefined
            ? Math.max(0, Math.round(patch.totalAmount * 100) / 100)
            : existing.totalAmount,
        taxableAmount:
          patch?.taxableAmount !== undefined
            ? Math.max(0, Math.round(patch.taxableAmount * 100) / 100)
            : existing.taxableAmount,
        gstTotal:
          patch?.gstTotal !== undefined
            ? Math.max(0, Math.round(patch.gstTotal * 100) / 100)
            : existing.gstTotal,
        cgstAmount:
          patch?.cgstAmount !== undefined
            ? Math.max(0, Math.round(patch.cgstAmount * 100) / 100)
            : existing.cgstAmount,
        sgstAmount:
          patch?.sgstAmount !== undefined
            ? Math.max(0, Math.round(patch.sgstAmount * 100) / 100)
            : existing.sgstAmount,
        igstAmount:
          patch?.igstAmount !== undefined
            ? Math.max(0, Math.round(patch.igstAmount * 100) / 100)
            : existing.igstAmount,
        verificationStatus: 'verified',
        validationIssues: [],
      };

      if (merged.totalAmount <= 0) {
        throw new Error('Total amount must be greater than 0 before approving.');
      }
      if (!merged.transactionDate) {
        throw new Error('Please enter a valid transaction date (YYYY-MM-DD) before approving.');
      }
      if (merged.incomeOrExpense === 'unknown') {
        throw new Error('Please choose Income, Expense, or Transfer before approving.');
      }

      if (merged.taxableAmount <= 0 && merged.totalAmount >= merged.gstTotal) {
        merged.taxableAmount = Math.round((merged.totalAmount - merged.gstTotal) * 100) / 100;
      }

      const partyRaw =
        merged.incomeOrExpense === 'income'
          ? merged.customerName || merged.senderName || merged.receiverName
          : merged.vendorName || merged.receiverName || merged.senderName;

      if (!forceOverrideDuplicate) {
        const dup = detectDuplicates(
          {
            docHash: '',
            transactionId: merged.transactionId,
            invoiceNumber: merged.invoiceNumber,
            transactionDate: merged.transactionDate,
            totalAmount: merged.totalAmount,
            vendorOrCustomerName: partyRaw,
            excludeDocumentId: merged.documentId,
          },
          documents,
          transactions.filter((t) => t.id !== txId),
          invoices,
        );
        if (dup.isDuplicate) {
          throw new Error(`Duplicate detected: ${dup.reason}`);
        }
      }

      const isIncome = merged.incomeOrExpense === 'income';
      const isExpense = merged.incomeOrExpense === 'expense';
      const normParty = normalizePartyName(partyRaw);
      const existingParty = isIncome
        ? customers.find((c) => c.normalizedName === normParty)
        : isExpense
          ? vendors.find((v) => v.normalizedName === normParty)
          : undefined;
      const partyId =
        (isIncome || isExpense) && normParty
          ? existingParty?.id || `${isIncome ? 'cust' : 'vnd'}_${normParty.slice(0, 48)}`
          : '';
      merged.partyId = partyId;

      const ledgerDrafts = existing.accountingPosted
        ? []
        : buildDoubleEntryLinesForTransaction(merged, ownerId);
      if (ledgerDrafts.length > 0) merged.accountingPosted = true;

      const now = new Date();
      const newInv: InvoiceRecord | null =
        merged.documentCategory === 'sales_invoice' ||
        merged.documentCategory === 'purchase_invoice' ||
        merged.documentCategory === 'credit_note' ||
        Boolean(merged.invoiceNumber)
          ? {
              id: createSafeId('inv'),
              ownerId,
              documentId: merged.documentId,
              transactionRecordId: merged.id,
              invoiceNumber: merged.invoiceNumber || merged.transactionId || merged.id.slice(-8).toUpperCase(),
              invoiceKind:
                merged.documentCategory === 'credit_note'
                  ? 'credit_note'
                  : isIncome
                    ? 'sales'
                    : 'purchase',
              issueDate: merged.transactionDate,
              dueDate: merged.dueDate,
              partyId,
              partyName: partyRaw || 'Counterparty',
              taxableAmount: merged.taxableAmount,
              gstTotal: merged.gstTotal,
              cgstAmount: merged.cgstAmount,
              sgstAmount: merged.sgstAmount,
              igstAmount: merged.igstAmount,
              totalAmount: merged.totalAmount,
              currency: merged.currency || 'INR',
              status: merged.invoiceStatus,
              verificationStatus: 'verified',
              createdAt: now,
              updatedAt: now,
            }
          : null;

      const newExp: ExpenseRecord | null = isExpense
        ? {
            id: createSafeId('exp'),
            ownerId,
            documentId: merged.documentId,
            transactionRecordId: merged.id,
            expenseDate: merged.transactionDate,
            vendorId: partyId,
            vendorName: partyRaw || 'Vendor',
            category: merged.category || 'Operating Expenses',
            paymentMethod: merged.paymentMethod,
            taxableAmount: merged.taxableAmount,
            gstTotal: merged.gstTotal,
            totalAmount: merged.totalAmount,
            currency: merged.currency || 'INR',
            description: merged.description,
            verificationStatus: 'verified',
            createdAt: now,
            updatedAt: now,
          }
        : null;

      const newInc: IncomeRecord | null = isIncome
        ? {
            id: createSafeId('inc'),
            ownerId,
            documentId: merged.documentId,
            transactionRecordId: merged.id,
            incomeDate: merged.transactionDate,
            customerId: partyId,
            customerName: partyRaw || 'Customer',
            category: merged.category || 'Sales Revenue',
            paymentMethod: merged.paymentMethod,
            taxableAmount: merged.taxableAmount,
            gstTotal: merged.gstTotal,
            totalAmount: merged.totalAmount,
            currency: merged.currency || 'INR',
            description: merged.description,
            verificationStatus: 'verified',
            createdAt: now,
            updatedAt: now,
          }
        : null;

      const otherPendingForDoc = transactions.some(
        (t) => t.documentId === merged.documentId && t.id !== merged.id && t.verificationStatus === 'pending_verification',
      );

      if (isGuest) {
        setTransactions((prev) =>
          prev.map((t) => (t.id === txId ? { ...merged, updatedAt: now } : t)),
        );
        if (newInv && !invoices.some((i) => i.transactionRecordId === merged.id)) {
          setInvoices((prev) => [newInv, ...prev]);
        }
        if (newExp && !expenses.some((e) => e.transactionRecordId === merged.id)) {
          setExpenses((prev) => [newExp, ...prev]);
        }
        if (newInc && !income.some((i) => i.transactionRecordId === merged.id)) {
          setIncome((prev) => [newInc, ...prev]);
        }
        if (ledgerDrafts.length > 0) {
          setLedgerEntries((prev) => [...ledgerDrafts.map((l) => ({ ...l, createdAt: now })), ...prev]);
        }
        if (partyId && (isIncome || isExpense)) {
          const setter = isIncome ? setCustomers : setVendors;
          setter((prev) => {
            const found = prev.find((p) => p.id === partyId);
            if (!found) {
              return [
                {
                  id: partyId,
                  ownerId,
                  partyType: isIncome ? 'customer' : 'vendor',
                  name: (partyRaw || 'Counterparty').slice(0, 200),
                  normalizedName: normParty || partyId,
                  totalAmount: merged.totalAmount,
                  transactionCount: 1,
                  lastTransactionDate: merged.transactionDate,
                  currency: merged.currency || 'INR',
                  createdAt: now,
                  updatedAt: now,
                },
                ...prev,
              ];
            }
            return prev.map((p) =>
              p.id === partyId
                ? {
                    ...p,
                    totalAmount: Math.round((p.totalAmount + merged.totalAmount) * 100) / 100,
                    transactionCount: p.transactionCount + 1,
                    lastTransactionDate: merged.transactionDate,
                    updatedAt: now,
                  }
                : p,
            );
          });
        }
        if (!otherPendingForDoc) {
          await updateDocumentRecord(merged.documentId, {
            processingStatus: 'completed',
          });
        }
        await writeAuditLog(
          patch ? 'transaction_edited' : 'transaction_approved',
          merged.documentId,
          merged.documentName,
          merged.id,
          'verified',
          `Verified ${merged.currency} ${merged.totalAmount.toFixed(2)} (${merged.category}) and posted ${ledgerDrafts.length} ledger entries.`,
        );
        return;
      }

      if (!db) return;
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', ownerId, 'transactions', txId), {
        transactionDate: merged.transactionDate,
        dueDate: merged.dueDate,
        transactionId: merged.transactionId,
        invoiceNumber: merged.invoiceNumber,
        senderName: merged.senderName,
        receiverName: merged.receiverName,
        vendorName: merged.vendorName,
        customerName: merged.customerName,
        partyId: merged.partyId,
        totalAmount: merged.totalAmount,
        taxableAmount: merged.taxableAmount,
        gstTotal: merged.gstTotal,
        cgstAmount: merged.cgstAmount,
        sgstAmount: merged.sgstAmount,
        igstAmount: merged.igstAmount,
        currency: merged.currency,
        paymentMethod: merged.paymentMethod,
        debitOrCredit: merged.debitOrCredit,
        incomeOrExpense: merged.incomeOrExpense,
        invoiceStatus: merged.invoiceStatus,
        category: merged.category,
        description: merged.description,
        verificationStatus: 'verified',
        validationIssues: [],
        accountingPosted: merged.accountingPosted,
        updatedAt: serverTimestamp(),
      });

      if (!otherPendingForDoc) {
        batch.update(doc(db, 'users', ownerId, 'documents', merged.documentId), {
          processingStatus: 'completed',
          updatedAt: serverTimestamp(),
        });
      }

      if (newInv && !invoices.some((i) => i.transactionRecordId === merged.id)) {
        const { createdAt: _c, updatedAt: _u, ...rest } = newInv;
        batch.set(doc(db, 'users', ownerId, 'invoices', newInv.id), {
          ...rest,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      if (newExp && !expenses.some((e) => e.transactionRecordId === merged.id)) {
        const { createdAt: _c, updatedAt: _u, ...rest } = newExp;
        batch.set(doc(db, 'users', ownerId, 'expenses', newExp.id), {
          ...rest,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      if (newInc && !income.some((i) => i.transactionRecordId === merged.id)) {
        const { createdAt: _c, updatedAt: _u, ...rest } = newInc;
        batch.set(doc(db, 'users', ownerId, 'income', newInc.id), {
          ...rest,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      for (const ld of ledgerDrafts) {
        batch.set(doc(db, 'users', ownerId, 'ledgerEntries', ld.id), {
          ...ld,
          createdAt: serverTimestamp(),
        });
      }
      if (partyId && (isIncome || isExpense)) {
        const colName = isIncome ? 'customers' : 'vendors';
        const pRef = doc(db, 'users', ownerId, colName, partyId);
        if (existingParty) {
          batch.update(pRef, {
            name: (partyRaw || existingParty.name).slice(0, 200),
            normalizedName: normParty || existingParty.normalizedName,
            totalAmount: Math.round((existingParty.totalAmount + merged.totalAmount) * 100) / 100,
            transactionCount: existingParty.transactionCount + 1,
            lastTransactionDate:
              merged.transactionDate > existingParty.lastTransactionDate
                ? merged.transactionDate
                : existingParty.lastTransactionDate,
            currency: merged.currency || existingParty.currency,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(pRef, {
            id: partyId,
            ownerId,
            partyType: isIncome ? 'customer' : 'vendor',
            name: (partyRaw || 'Counterparty').slice(0, 200),
            normalizedName: normParty || partyId,
            totalAmount: merged.totalAmount,
            transactionCount: 1,
            lastTransactionDate: merged.transactionDate,
            currency: merged.currency || 'INR',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      const audId = createSafeId('aud');
      batch.set(doc(db, 'users', ownerId, 'auditLogs', audId), {
        id: audId,
        ownerId,
        action: patch ? 'transaction_edited' : 'transaction_approved',
        documentId: merged.documentId,
        documentName: merged.documentName,
        transactionRecordId: merged.id,
        status: 'verified',
        summary: `Verified ${merged.currency} ${merged.totalAmount.toFixed(2)} (${merged.category}).`,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
    },
    [customers, documents, expenses, firebaseUser, guestUid, income, invoices, isGuest, transactions, updateDocumentRecord, vendors, writeAuditLog],
  );

  const rejectTransaction = useCallback(
    async (txId: string, reason = 'Rejected by user during review.') => {
      const existing = transactions.find((t) => t.id === txId);
      if (!existing) return;
      const ownerId = isGuest ? guestUid : firebaseUser?.uid || '';
      if (!ownerId) return;

      const now = new Date();
      if (isGuest) {
        setTransactions((prev) =>
          prev.map((t) =>
            t.id === txId
              ? {
                  ...t,
                  verificationStatus: 'rejected',
                  duplicateReason: reason.slice(0, 500),
                  updatedAt: now,
                }
              : t,
          ),
        );
        await writeAuditLog(
          'transaction_rejected',
          existing.documentId,
          existing.documentName,
          txId,
          'rejected',
          reason,
        );
        return;
      }

      if (!db) return;
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', ownerId, 'transactions', txId), {
        verificationStatus: 'rejected',
        duplicateReason: reason.slice(0, 500),
        updatedAt: serverTimestamp(),
      });
      const audId = createSafeId('aud');
      batch.set(doc(db, 'users', ownerId, 'auditLogs', audId), {
        id: audId,
        ownerId,
        action: 'transaction_rejected',
        documentId: existing.documentId,
        documentName: existing.documentName,
        transactionRecordId: txId,
        status: 'rejected',
        summary: reason.slice(0, 1000),
        createdAt: serverTimestamp(),
      });
      await batch.commit();
    },
    [firebaseUser, guestUid, isGuest, transactions, writeAuditLog],
  );

  const markInvoicePaid = useCallback(
    async (invoiceId: string) => {
      const inv = invoices.find((i) => i.id === invoiceId);
      if (!inv || inv.status === 'paid') return;
      const ownerId = isGuest ? guestUid : firebaseUser?.uid || '';
      if (!ownerId) return;

      const today = new Date().toISOString().slice(0, 10);
      const settlementEntry: LedgerEntryRecord = {
        id: createSafeId('led'),
        ownerId,
        documentId: inv.documentId,
        transactionRecordId: inv.transactionRecordId,
        entryDate: today,
        ledgerType: 'bank',
        debitAccount: inv.invoiceKind === 'sales' ? 'Bank / UPI Account' : 'Accounts Payable',
        debitAccountType: inv.invoiceKind === 'sales' ? 'asset' : 'liability',
        creditAccount: inv.invoiceKind === 'sales' ? 'Accounts Receivable' : 'Bank / UPI Account',
        creditAccountType: 'asset',
        amount: inv.totalAmount,
        currency: inv.currency || 'INR',
        narration: `Invoice #${inv.invoiceNumber} settlement (${inv.partyName})`,
        referenceNumber: inv.invoiceNumber,
        createdAt: new Date(),
      };

      if (isGuest) {
        setInvoices((prev) =>
          prev.map((i) => (i.id === invoiceId ? { ...i, status: 'paid', updatedAt: new Date() } : i)),
        );
        setTransactions((prev) =>
          prev.map((t) =>
            t.id === inv.transactionRecordId
              ? { ...t, invoiceStatus: 'paid', updatedAt: new Date() }
              : t,
          ),
        );
        setLedgerEntries((prev) => [settlementEntry, ...prev]);
        await writeAuditLog(
          'invoice_marked_paid',
          inv.documentId,
          inv.invoiceNumber,
          inv.transactionRecordId,
          'paid',
          `Marked invoice #${inv.invoiceNumber} as paid and posted settlement ledger entry.`,
        );
        return;
      }

      if (!db) return;
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', ownerId, 'invoices', invoiceId), {
        status: 'paid',
        updatedAt: serverTimestamp(),
      });
      if (transactions.some((t) => t.id === inv.transactionRecordId)) {
        batch.update(doc(db, 'users', ownerId, 'transactions', inv.transactionRecordId), {
          invoiceStatus: 'paid',
          updatedAt: serverTimestamp(),
        });
      }
      const { createdAt: _c, ...restLed } = settlementEntry;
      batch.set(doc(db, 'users', ownerId, 'ledgerEntries', settlementEntry.id), {
        ...restLed,
        createdAt: serverTimestamp(),
      });
      const audId = createSafeId('aud');
      batch.set(doc(db, 'users', ownerId, 'auditLogs', audId), {
        id: audId,
        ownerId,
        action: 'invoice_marked_paid',
        documentId: inv.documentId,
        documentName: inv.invoiceNumber,
        transactionRecordId: inv.transactionRecordId,
        status: 'paid',
        summary: `Invoice #${inv.invoiceNumber} settled for ${inv.currency} ${inv.totalAmount.toFixed(2)}.`,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
    },
    [firebaseUser, guestUid, invoices, isGuest, transactions, writeAuditLog],
  );

  return (
    <FinanceContext.Provider
      value={{
        transactions,
        invoices,
        expenses,
        income,
        vendors,
        customers,
        ledgerEntries,
        auditLogs,
        metrics,
        activeTasks,
        processSmartFiles,
        retryDocumentProcessing,
        approveTransaction,
        rejectTransaction,
        markInvoicePaid,
        clearCompletedTasks,
      }}
    >
      {children}
    </FinanceContext.Provider>
  );
}

export function useFinance(): FinanceContextValue {
  const ctx = useContext(FinanceContext);
  if (!ctx) throw new Error('useFinance must be used inside FinanceProvider');
  return ctx;
}

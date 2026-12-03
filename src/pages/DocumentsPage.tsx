import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardPaste,
  Clock,
  Copy,
  Download,
  Eye,
  FileText,
  Pencil,
  RefreshCw,
  Search,
  Star,
  Tag,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';
import { PdfFirstPagePreview } from '../components/PdfFirstPagePreview';
import { useAuth } from '../context/AuthContext';
import { useFinance } from '../context/FinanceContext';
import { triggerBlobDownload } from '../lib/apiClient';
import {
  extractClipboardImageFiles,
  readClipboardImagesFromNavigator,
  UNIVERSAL_FILE_INPUT_ACCEPT,
  uploadDocumentFast,
} from '../lib/fastUpload';
import {
  deleteCachedPdfThumbnail,
  getCachedPdfThumbnailsMap,
  type CachedPdfThumbnail,
} from '../lib/pdfPreviewCache';
import {
  formatBytes,
  formatCurrency,
  formatTimestamp,
  PLAN_CONFIGS,
  type DocumentRecord,
  type FinancialDocumentCategory,
} from '../types/doxora';

interface DocumentsPageProps {
  initialDocId?: string;
  onNavigate: (path: string, docId?: string) => void;
}

type DocLibraryTab = 'all' | 'processed' | 'pending' | 'failed' | 'duplicate';

function getNormalizedDocStatus(docItem: DocumentRecord): DocLibraryTab {
  const s = docItem.processingStatus;
  if (!s || s === 'completed') return 'processed';
  if (s === 'pending_verification') return 'pending';
  if (s === 'failed') return 'failed';
  if (s === 'duplicate') return 'duplicate';
  return 'processed';
}

export function DocumentsPage({ initialDocId, onNavigate }: DocumentsPageProps) {
  const {
    firebaseUser,
    isGuest,
    profile,
    documents,
    folders,
    logActivity,
    addDocumentRecord,
    updateDocumentRecord,
    deleteDocumentRecord,
  } = useAuth();
  const { transactions, auditLogs, processSmartFiles, retryDocumentProcessing } = useFinance();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [libraryTab, setLibraryTab] = useState<DocLibraryTab>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | FinancialDocumentCategory>('all');
  const [autoAnalyzeFinance, setAutoAnalyzeFinance] = useState(true);

  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'name' | 'size'>('newest');
  const [filterFolder, setFilterFolder] = useState<string>('all');
  const [filterFavOnly, setFilterFavOnly] = useState(false);

  const [uploading, setUploading] = useState(false);
  const [uploadStage, setUploadStage] = useState('');
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [previewDoc, setPreviewDoc] = useState<DocumentRecord | null>(
    () => documents.find((d) => d.id === initialDocId) ?? null,
  );
  const [pdfThumbnails, setPdfThumbnails] = useState<Record<string, CachedPdfThumbnail>>({});
  const [showExtractedText, setShowExtractedText] = useState<boolean>(() => {
    const initial = documents.find((d) => d.id === initialDocId);
    return Boolean(initial && initial.fileExt !== 'pdf');
  });
  const [renameTarget, setRenameTarget] = useState<DocumentRecord | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [tagTarget, setTagTarget] = useState<DocumentRecord | null>(null);
  const [tagInput, setTagInput] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<DocumentRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const pdfIds = documents.filter((d) => d.fileExt === 'pdf').map((d) => d.id);
    if (pdfIds.length === 0) return;
    let active = true;
    void getCachedPdfThumbnailsMap(pdfIds).then((map) => {
      if (active) setPdfThumbnails((prev) => ({ ...prev, ...map }));
    });
    return () => {
      active = false;
    };
  }, [documents]);

  const handleOpenPreview = useCallback((docItem: DocumentRecord) => {
    setShowExtractedText(docItem.fileExt !== 'pdf');
    setPreviewDoc(docItem);
  }, []);

  const handleThumbnailReady = useCallback((docId: string, thumb: CachedPdfThumbnail) => {
    setPdfThumbnails((prev) => ({ ...prev, [docId]: thumb }));
  }, []);

  const maxFileBytes =
    PLAN_CONFIGS[profile?.plan ?? 'free']?.maxFileSizeBytes ?? 15 * 1024 * 1024;

  const tabCounts = useMemo(() => {
    const counts = { all: documents.length, processed: 0, pending: 0, failed: 0, duplicate: 0 };
    for (const d of documents) {
      counts[getNormalizedDocStatus(d)] += 1;
    }
    return counts;
  }, [documents]);

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = documents.filter((d) => {
      if (libraryTab !== 'all' && getNormalizedDocStatus(d) !== libraryTab) return false;
      if (categoryFilter !== 'all' && (d.documentCategory || 'general_document') !== categoryFilter) {
        return false;
      }
      if (filterFavOnly && !d.isFavorite) return false;
      if (filterFolder !== 'all' && d.folderId !== filterFolder) return false;
      if (q) {
        const hit =
          d.name.toLowerCase().includes(q) ||
          d.previewSnippet.toLowerCase().includes(q) ||
          (d.documentCategory || '').toLowerCase().includes(q) ||
          d.tags.some((t) => t.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'size') return b.sizeBytes - a.sizeBytes;
      const ta =
        (a.updatedAt as { toMillis?: () => number })?.toMillis?.() ??
        (a.updatedAt instanceof Date ? a.updatedAt.getTime() : 0);
      const tb =
        (b.updatedAt as { toMillis?: () => number })?.toMillis?.() ??
        (b.updatedAt instanceof Date ? b.updatedAt.getTime() : 0);
      return sortBy === 'oldest' ? ta - tb : tb - ta;
    });
    return list;
  }, [documents, libraryTab, categoryFilter, search, sortBy, filterFolder, filterFavOnly]);

  const previewLinkedTransactions = useMemo(() => {
    if (!previewDoc) return [];
    return transactions.filter((t) => t.documentId === previewDoc.id);
  }, [previewDoc, transactions]);

  const previewHistory = useMemo(() => {
    if (!previewDoc) return [];
    return auditLogs.filter((l) => l.documentId === previewDoc.id);
  }, [auditLogs, previewDoc]);

  const handleFileUpload = useCallback(
    async (files: FileList | File[] | null) => {
      if (!files || (!firebaseUser && !isGuest)) return;
      const fileList = Array.from(files);
      if (fileList.length === 0) return;

      setErrorMsg(null);
      setStatusMsg(null);
      setUploading(true);
      setUploadProgress(null);

      try {
        if (autoAnalyzeFinance) {
          setUploadStage(
            `Processing ${fileList.length} file${fileList.length === 1 ? '' : 's'} with DOXORA AI Intelligence...`,
          );
          await processSmartFiles(fileList);
          setStatusMsg(
            `Processed ${fileList.length} document${fileList.length === 1 ? '' : 's'} through AI Intelligence & duplicate validation.`,
          );
        } else {
          setUploadStage(
            fileList.length > 1
              ? `Uploading ${fileList.length} files in parallel...`
              : 'Extracting content & uploading...',
          );
          const results = await Promise.all(
            fileList.map((file, idx) =>
              uploadDocumentFast({
                file,
                firebaseUser,
                isGuest,
                profile,
                folderId: filterFolder !== 'all' ? filterFolder : '',
                addDocumentRecord,
                logActivity,
                onStageChange: idx === 0 && fileList.length === 1 ? setUploadStage : undefined,
                onProgress: idx === 0 && fileList.length === 1 ? setUploadProgress : undefined,
                onThumbnailReady: handleThumbnailReady,
              }),
            ),
          );

          if (results.length === 1) {
            const only = results[0];
            const sec = (only.elapsedMs / 1000).toFixed(2);
            setStatusMsg(
              isGuest
                ? `"${only.record.name}" ready in ${sec}s for Chat with Documents and AI Summarise.`
                : `"${only.record.name}" extracted and indexed in ${sec}s.`,
            );
          } else {
            const maxSec = (Math.max(...results.map((r) => r.elapsedMs)) / 1000).toFixed(2);
            setStatusMsg(`${results.length} documents uploaded and indexed in ${maxSec}s.`);
          }
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Upload failed.');
      } finally {
        setUploading(false);
        setUploadStage('');
        setUploadProgress(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    },
    [
      addDocumentRecord,
      autoAnalyzeFinance,
      filterFolder,
      firebaseUser,
      handleThumbnailReady,
      isGuest,
      logActivity,
      processSmartFiles,
      profile,
    ],
  );

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const pastedImages = extractClipboardImageFiles(e.clipboardData);
      if (pastedImages.length > 0) {
        e.preventDefault();
        void handleFileUpload(pastedImages);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleFileUpload]);

  const handlePasteButtonClick = async () => {
    setErrorMsg(null);
    try {
      const images = await readClipboardImagesFromNavigator();
      if (images.length === 0) {
        setErrorMsg('No screenshot found in clipboard. Copy a screenshot or press Ctrl+V.');
        return;
      }
      await handleFileUpload(images);
    } catch {
      setErrorMsg('Press Ctrl+V (or Cmd+V on Mac) to paste a screenshot directly.');
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || !renameValue.trim()) return;
    const nextName = renameValue.trim().slice(0, 255);
    await updateDocumentRecord(renameTarget.id, { name: nextName });
    await logActivity('rename', `Renamed document to ${nextName}`, renameTarget.id, nextName);
    setRenameTarget(null);
  };

  const handleSaveTags = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tagTarget) return;
    const tags = tagInput
      .split(',')
      .map((t) => t.trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 10);
    await updateDocumentRecord(tagTarget.id, { tags });
    setTagTarget(null);
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteDocumentRecord(deleteTarget);
      await deleteCachedPdfThumbnail(deleteTarget.id);
      setPdfThumbnails((prev) => {
        const next = { ...prev };
        delete next[deleteTarget.id];
        return next;
      });
      await logActivity('delete', `Deleted ${deleteTarget.name}`, deleteTarget.id, deleteTarget.name);
      if (previewDoc?.id === deleteTarget.id) setPreviewDoc(null);
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleDownloadDocument = (docItem: DocumentRecord) => {
    if (docItem.downloadUrl) {
      const link = document.createElement('a');
      link.href = docItem.downloadUrl;
      link.download = docItem.name;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      document.body.appendChild(link);
      link.click();
      link.remove();
      return;
    }
    const textBlob = new Blob([docItem.extractedText || docItem.previewSnippet], {
      type: 'text/plain;charset=utf-8',
    });
    const baseName = docItem.name.replace(/\.[^.]+$/, '');
    triggerBlobDownload(textBlob, `${baseName}_extracted.txt`);
  };

  return (
    <div className="space-y-6">
      {/* Header + Upload (supports drag & drop and multi-file) */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
        }}
        onDrop={(e) => {
          e.preventDefault();
          void handleFileUpload(e.dataTransfer.files);
        }}
        className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
      >
        <div className="space-y-1.5">
          <h1 className="font-display text-xl font-bold text-[#111827] dark:text-white">
            Document Management Center
          </h1>
          <p className="text-xs sm:text-sm text-[#64748B] dark:text-slate-400">
            Drop, upload, or paste (Ctrl+V) screenshots, PDF, DOCX, TXT, CSV, XLSX, XLS, PNG, JPG, or WEBP files (max{' '}
            {formatBytes(maxFileBytes)}).
          </p>
          <label className="inline-flex items-center gap-2 text-xs text-[#64748B] dark:text-slate-300 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={autoAnalyzeFinance}
              onChange={(e) => setAutoAnalyzeFinance(e.target.checked)}
            />
            <span>Automatically extract transactions, detect duplicates &amp; update ledgers with DOXORA AI</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={UNIVERSAL_FILE_INPUT_ACCEPT}
            onChange={(e) => void handleFileUpload(e.target.files)}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => void handlePasteButtonClick()}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-[#111827] dark:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <ClipboardPaste className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" />
            <span>Paste Screenshot</span>
          </button>
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            <span>{uploading ? 'Processing...' : 'Upload Document'}</span>
          </button>
        </div>
      </div>

      {/* Status Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {(
          [
            { id: 'all', label: `All Documents (${tabCounts.all})` },
            { id: 'processed', label: `Processed (${tabCounts.processed})` },
            { id: 'pending', label: `Pending Verification (${tabCounts.pending})` },
            { id: 'failed', label: `Failed Processing (${tabCounts.failed})` },
            { id: 'duplicate', label: `Duplicate Documents (${tabCounts.duplicate})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setLibraryTab(tab.id)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-xl transition-colors cursor-pointer ${
              libraryTab === tab.id
                ? 'bg-[#2563EB] text-white'
                : 'bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {uploading && (
        <div className="bg-white dark:bg-[#111827] border border-blue-200 dark:border-blue-900 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs font-medium text-[#111827] dark:text-white">
            <span>{uploadStage}</span>
            {uploadProgress !== null && <span className="font-mono tabular-nums">{uploadProgress}%</span>}
          </div>
          {uploadProgress !== null && (
            <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-[#2563EB] transition-all"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          )}
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-700 dark:text-red-300"
        >
          {errorMsg}
        </div>
      )}

      {statusMsg && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300"
        >
          {statusMsg}
        </div>
      )}

      {/* Search, Filter, Sort Bar */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by file name, category, content, or tag..."
            className="w-full pl-10 pr-4 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-[#111827] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as typeof categoryFilter)}
            aria-label="Filter by document category"
            className="px-3 py-2.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-[#111827] dark:text-white"
          >
            <option value="all">All Categories</option>
            <option value="sales_invoice">Sales Invoice</option>
            <option value="purchase_invoice">Purchase Invoice</option>
            <option value="bank_statement">Bank Statement</option>
            <option value="upi_screenshot">UPI Screenshot</option>
            <option value="bill_receipt">Bill / Receipt</option>
            <option value="salary_slip">Salary Slip</option>
            <option value="credit_note">Credit Note</option>
            <option value="spreadsheet">Spreadsheet</option>
            <option value="general_document">General Document</option>
          </select>

          <select
            value={filterFolder}
            onChange={(e) => setFilterFolder(e.target.value)}
            aria-label="Filter by folder"
            className="px-3 py-2.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-[#111827] dark:text-white"
          >
            <option value="all">All Folders</option>
            <option value="">Unfiled</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            aria-label="Sort documents"
            className="px-3 py-2.5 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-[#111827] dark:text-white"
          >
            <option value="newest">Newest First</option>
            <option value="oldest">Oldest First</option>
            <option value="name">Name (A–Z)</option>
            <option value="size">Largest Size</option>
          </select>

          <button
            type="button"
            onClick={() => setFilterFavOnly((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-medium rounded-xl border transition-colors cursor-pointer ${
              filterFavOnly
                ? 'border-amber-400 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-slate-700 dark:text-slate-300'
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${filterFavOnly ? 'fill-amber-500 text-amber-500' : ''}`} />
            <span>Favorites</span>
          </button>
        </div>
      </div>

      {/* Document List */}
      {filteredDocs.length === 0 ? (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center space-y-3">
          <FileText className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
          <p className="text-base font-semibold text-[#111827] dark:text-white">
            No documents found
          </p>
          <p className="text-xs text-[#64748B] dark:text-slate-400 max-w-md mx-auto">
            Upload a document above or clear your active search, category, and status filters.
          </p>
        </div>
      ) : (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-200 dark:divide-slate-800">
          {filteredDocs.map((docItem) => {
            const folderName = folders.find((f) => f.id === docItem.folderId)?.name;
            const cachedThumb = docItem.fileExt === 'pdf' ? pdfThumbnails[docItem.id] : undefined;
            const normStatus = getNormalizedDocStatus(docItem);

            return (
              <div
                key={docItem.id}
                className="p-4 sm:px-6 sm:py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
              >
                <div className="min-w-0 space-y-1 flex-1">
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        updateDocumentRecord(docItem.id, { isFavorite: !docItem.isFavorite })
                      }
                      aria-label={docItem.isFavorite ? 'Remove favorite' : 'Add favorite'}
                      className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                    >
                      <Star
                        className={`w-4 h-4 ${
                          docItem.isFavorite ? 'text-amber-500 fill-amber-500' : 'text-slate-400'
                        }`}
                      />
                    </button>
                    {docItem.fileExt === 'pdf' && (
                      <button
                        type="button"
                        onClick={() => handleOpenPreview(docItem)}
                        title="Preview first page"
                        aria-label={`Preview first page of ${docItem.name}`}
                        className="w-8 h-10 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 overflow-hidden flex items-center justify-center shrink-0 hover:border-[#2563EB] transition-colors cursor-pointer"
                      >
                        {cachedThumb ? (
                          <img
                            src={cachedThumb.dataUrl}
                            alt={`Page 1 of ${docItem.name}`}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <FileText className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleOpenPreview(docItem)}
                      className="text-sm font-semibold text-[#111827] dark:text-white hover:text-[#2563EB] dark:hover:text-[#60A5FA] truncate text-left cursor-pointer"
                    >
                      {docItem.name}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#64748B] dark:text-slate-400 tabular-nums pl-7">
                    <span>{docItem.fileExt.toUpperCase()}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatBytes(docItem.sizeBytes)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      {normStatus === 'processed' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      ) : normStatus === 'pending' ? (
                        <Clock className="w-3.5 h-3.5 text-amber-600" />
                      ) : normStatus === 'duplicate' ? (
                        <Copy className="w-3.5 h-3.5 text-orange-600" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-red-600" />
                      )}
                      <span className="capitalize">
                        {normStatus === 'pending'
                          ? 'Pending Verification'
                          : normStatus === 'duplicate'
                            ? 'Duplicate'
                            : normStatus === 'failed'
                              ? 'Failed'
                              : 'Processed'}
                      </span>
                    </span>
                    {docItem.documentCategory && docItem.documentCategory !== 'general_document' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">
                          {docItem.documentCategory.replace(/_/g, ' ')}
                        </span>
                      </>
                    )}
                    {folderName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Folder: {folderName}</span>
                      </>
                    )}
                    {docItem.tags.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Tags: {docItem.tags.join(', ')}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>{formatTimestamp(docItem.updatedAt)}</span>
                  </div>

                  {docItem.processingError && (normStatus === 'failed' || normStatus === 'duplicate') && (
                    <p className="text-xs text-red-600 dark:text-red-400 pl-7 truncate">
                      {docItem.processingError}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pl-7 lg:pl-0 shrink-0">
                  {normStatus === 'failed' && (
                    <button
                      type="button"
                      onClick={() => void retryDocumentProcessing(docItem)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8] cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Retry</span>
                    </button>
                  )}
                  {normStatus === 'pending' && (
                    <button
                      type="button"
                      onClick={() => onNavigate('/app/transactions')}
                      className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25 cursor-pointer whitespace-nowrap"
                    >
                      Verify Data
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleOpenPreview(docItem)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{docItem.fileExt === 'pdf' ? 'Page 1 Preview' : 'Preview'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('/app/assistant', docItem.id)}
                    className="px-2.5 py-1.5 text-xs font-medium rounded-lg bg-[#2563EB]/10 text-[#2563EB] dark:text-[#60A5FA] hover:bg-[#2563EB]/20 cursor-pointer whitespace-nowrap"
                  >
                    Chat
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('/app/analyzer', docItem.id)}
                    className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    Summarise
                  </button>

                  <select
                    value={docItem.folderId}
                    onChange={(e) => updateDocumentRecord(docItem.id, { folderId: e.target.value })}
                    aria-label="Move to folder"
                    title="Move to folder"
                    className="px-2 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="">No Folder</option>
                    {folders.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => {
                      setTagTarget(docItem);
                      setTagInput(docItem.tags.join(', '));
                    }}
                    title="Edit tags"
                    aria-label="Edit tags"
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Tag className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setRenameTarget(docItem);
                      setRenameValue(docItem.name);
                    }}
                    title="Rename document"
                    aria-label="Rename document"
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDownloadDocument(docItem)}
                    title="Download"
                    aria-label="Download"
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setDeleteTarget(docItem)}
                    title="Delete document"
                    aria-label="Delete document"
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Preview Modal */}
      {previewDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-3xl max-h-[85vh] bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h3 className="font-display text-base font-bold text-[#111827] dark:text-white truncate">
                  {previewDoc.name}
                </h3>
                <p className="text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
                  {previewDoc.fileExt.toUpperCase()} · {formatBytes(previewDoc.sizeBytes)} ·{' '}
                  {previewDoc.pageCount} pages
                  {previewDoc.documentCategory
                    ? ` · ${previewDoc.documentCategory.replace(/_/g, ' ')}`
                    : ''}
                  {typeof previewDoc.confidenceScore === 'number'
                    ? ` · ${previewDoc.confidenceScore}% AI confidence`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                aria-label="Close preview"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {previewDoc.fileExt === 'pdf' && (
                <PdfFirstPagePreview doc={previewDoc} onThumbnailReady={handleThumbnailReady} />
              )}

              {previewDoc.downloadUrl &&
                ['png', 'jpg', 'jpeg', 'webp'].includes(previewDoc.fileExt) && (
                  <img
                    src={previewDoc.downloadUrl}
                    alt={previewDoc.name}
                    referrerPolicy="no-referrer"
                    className="max-h-80 rounded-xl border border-slate-200 dark:border-slate-800 mx-auto"
                  />
                )}

              {previewLinkedTransactions.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                  <p className="text-xs font-semibold text-[#111827] dark:text-white">
                    Linked Financial Records ({previewLinkedTransactions.length})
                  </p>
                  <div className="divide-y divide-slate-200 dark:divide-slate-800">
                    {previewLinkedTransactions.map((tx) => (
                      <div
                        key={tx.id}
                        className="py-2 flex items-center justify-between gap-3 text-xs"
                      >
                        <span className="truncate">
                          {tx.vendorName || tx.customerName || tx.category} · {tx.transactionDate}
                        </span>
                        <span className="font-mono font-semibold tabular-nums shrink-0">
                          {formatCurrency(tx.totalAmount, tx.currency)} ({tx.verificationStatus})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {previewHistory.length > 0 && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                  <p className="text-xs font-semibold text-[#111827] dark:text-white">
                    Processing History
                  </p>
                  <div className="space-y-1.5">
                    {previewHistory.map((h) => (
                      <div key={h.id} className="text-xs text-[#64748B] dark:text-slate-300">
                        <span className="font-mono text-[11px]">
                          {formatTimestamp(h.createdAt)}
                        </span>{' '}
                        · <span className="font-semibold">{h.action.replace(/_/g, ' ')}</span> —{' '}
                        {h.summary}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                {previewDoc.fileExt === 'pdf' ? (
                  <button
                    type="button"
                    onClick={() => setShowExtractedText((v) => !v)}
                    className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
                  >
                    {showExtractedText ? 'Hide Extracted Text' : 'View Extracted Document Text'}
                  </button>
                ) : (
                  <p className="text-xs font-semibold text-[#64748B] dark:text-slate-400">
                    Extracted Document Content
                  </p>
                )}

                {showExtractedText && (
                  <pre className="whitespace-pre-wrap text-xs sm:text-sm font-sans leading-relaxed text-[#111827] dark:text-slate-200 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 max-h-[42vh] overflow-y-auto">
                    {previewDoc.extractedText || previewDoc.previewSnippet}
                  </pre>
                )}
              </div>
            </div>

            <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const id = previewDoc.id;
                    setPreviewDoc(null);
                    onNavigate('/app/assistant', id);
                  }}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8] cursor-pointer"
                >
                  Chat with Document
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const id = previewDoc.id;
                    setPreviewDoc(null);
                    onNavigate('/app/analyzer', id);
                  }}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  AI Summarise
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewDoc(null);
                    onNavigate('/app/transactions');
                  }}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Transactions
                </button>
              </div>
              <button
                type="button"
                onClick={() => handleDownloadDocument(previewDoc)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rename Modal */}
      {renameTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleRenameSubmit}
            className="w-full max-w-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
          >
            <h3 className="font-display text-base font-bold text-[#111827] dark:text-white">
              Rename Document
            </h3>
            <input
              type="text"
              required
              maxLength={255}
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8]"
              >
                Save Name
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Tags Modal */}
      {tagTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveTags}
            className="w-full max-w-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
          >
            <h3 className="font-display text-base font-bold text-[#111827] dark:text-white">
              Edit Tags (comma-separated, max 10)
            </h3>
            <input
              type="text"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              placeholder="finance, q4, contract"
              className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTagTarget(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8]"
              >
                Save Tags
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete document permanently?"
        description={`"${deleteTarget?.name ?? ''}" and its indexed content will be permanently deleted from your workspace.`}
        confirmLabel="Delete Document"
        danger
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ClipboardPaste,
  FileDiff,
  FilePenLine,
  FileSearch,
  FileText,
  FolderHeart,
  Languages,
  RefreshCw,
  Scissors,
  Search,
  Star,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { formatAppError } from '../lib/appErrors';
import {
  extractClipboardImageFiles,
  readClipboardImagesFromNavigator,
  UNIVERSAL_FILE_INPUT_ACCEPT,
  uploadDocumentFast,
} from '../lib/fastUpload';
import { formatBytes, formatTimestamp } from '../types/doxora';

interface DashboardPageProps {
  onNavigate: (path: string, docId?: string) => void;
}

export function DashboardPage({ onNavigate }: DashboardPageProps) {
  const {
    profile,
    firebaseUser,
    isGuest,
    documents,
    activities,
    folders,
    addDocumentRecord,
    logActivity,
  } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const favorites = useMemo(() => documents.filter((d) => d.isFavorite), [documents]);

  const filteredRecent = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = q
      ? documents.filter(
          (d) =>
            d.name.toLowerCase().includes(q) ||
            d.previewSnippet.toLowerCase().includes(q) ||
            d.tags.some((t) => t.toLowerCase().includes(q)),
        )
      : documents;
    return list.slice(0, 6);
  }, [documents, searchQuery]);

  const recentActivities = useMemo(() => activities.slice(0, 6), [activities]);

  const storageUsed = profile?.storageUsedBytes ?? 0;
  const storageLimit = profile?.storageLimitBytes ?? 500 * 1024 * 1024;

  const firstName = isGuest
    ? 'Guest'
    : (profile?.displayName || firebaseUser?.displayName || 'there').split(' ')[0];

  const handleQuickDrop = useCallback(
    async (files: FileList | File[] | null) => {
      if (!files) return;
      const list = Array.from(files);
      if (list.length === 0) return;

      setUploadError(null);
      setUploadNotice(null);
      setUploading(true);
      try {
        const results = await Promise.all(
          list.map((file) =>
            uploadDocumentFast({
              file,
              firebaseUser,
              isGuest,
              profile,
              addDocumentRecord,
              logActivity,
            }),
          ),
        );
        if (results.length === 1) {
          setUploadNotice(`"${results[0].record.name}" uploaded to Document Library.`);
        } else {
          setUploadNotice(`${results.length} files uploaded to Document Library.`);
        }
      } catch (err) {
        setUploadError(formatAppError(err, 'Upload failed.'));
      } finally {
        setUploading(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    },
    [addDocumentRecord, firebaseUser, isGuest, logActivity, profile],
  );

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const pasted = extractClipboardImageFiles(e.clipboardData);
      if (pasted.length > 0) {
        e.preventDefault();
        void handleQuickDrop(pasted);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleQuickDrop]);

  const handleDashboardPasteClick = async () => {
    setUploadError(null);
    setUploadNotice(null);
    try {
      const images = await readClipboardImagesFromNavigator();
      if (images.length === 0) {
        setUploadNotice('No image found in clipboard. Copy a screenshot or press Ctrl+V.');
        return;
      }
      await handleQuickDrop(images);
    } catch {
      setUploadNotice('Press Ctrl+V (or Cmd+V on Mac) anywhere on the Dashboard to paste a screenshot.');
    }
  };

  return (
    <div className="space-y-8">
      {/* Welcome & Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#111827] dark:text-white">
            Welcome back, {firstName}
          </h1>
          <p className="text-sm text-[#64748B] dark:text-slate-400">
            Upload, organize into folders, favorite key files, and merge or split PDFs in one workspace.
          </p>
        </div>

        <div className="relative w-full md:w-80">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search your documents..."
            aria-label="Search your documents"
            className="w-full pl-10 pr-4 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-[#111827] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
          />
        </div>
      </div>

      {/* Inline Instant Document Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void handleQuickDrop(e.dataTransfer.files);
        }}
        className={`rounded-2xl border border-dashed p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-colors ${
          dragging
            ? 'border-[#2563EB] bg-blue-50/70 dark:bg-blue-950/30'
            : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]'
        }`}
      >
        <div className="space-y-1 min-w-0">
          <p className="font-display text-sm font-bold text-[#111827] dark:text-white">
            Drop or paste (Ctrl+V) a PDF, DOCX, TXT, spreadsheet, or screenshot
          </p>
          <p className="text-xs text-[#64748B] dark:text-slate-400">
            Files are indexed fast into your Document Library so you can preview, organize, and edit PDFs right away.
          </p>
          {uploadNotice && (
            <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{uploadNotice}</p>
          )}
          {uploadError && (
            <p className="text-xs font-medium text-red-600 dark:text-red-400">{uploadError}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={UNIVERSAL_FILE_INPUT_ACCEPT}
            onChange={(e) => void handleQuickDrop(e.target.files)}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploading}
            onClick={() => void handleDashboardPasteClick()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            <ClipboardPaste className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
            <span>Paste Screenshot</span>
          </button>
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
          >
            {uploading ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            <span>{uploading ? 'Uploading...' : 'Upload Files'}</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/app/documents')}
            className="px-3.5 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            Document Library
          </button>
        </div>
      </div>

      {/* Workspace Capacity Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-1.5">
          <p className="text-xs font-medium text-[#64748B] dark:text-slate-400">
            Total Uploaded Documents
          </p>
          <p className="font-mono text-2xl font-bold text-[#111827] dark:text-white tabular-nums">
            {documents.length}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/app/documents')}
            className="text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
          >
            Open document library
          </button>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-1.5">
          <p className="text-xs font-medium text-[#64748B] dark:text-slate-400">Storage Used</p>
          <p className="font-mono text-2xl font-bold text-[#111827] dark:text-white tabular-nums">
            {formatBytes(storageUsed)}
          </p>
          <p className="text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
            of {formatBytes(storageLimit)} ({isGuest ? 'GUEST' : profile?.plan?.toUpperCase() || 'FREE'} tier)
          </p>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-1.5">
          <p className="text-xs font-medium text-[#64748B] dark:text-slate-400">Starred Favorites</p>
          <p className="font-mono text-2xl font-bold text-[#111827] dark:text-white tabular-nums">
            {favorites.length}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/app/folders')}
            className="text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
          >
            Open favorites &amp; folders
          </button>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-1.5">
          <p className="text-xs font-medium text-[#64748B] dark:text-slate-400">Folders</p>
          <p className="font-mono text-2xl font-bold text-[#111827] dark:text-white tabular-nums">
            {folders.length}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/app/folders')}
            className="text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
          >
            Open folder workspace
          </button>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() => onNavigate('/app/documents')}
          className="flex items-center gap-3 p-4 rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] transition-colors text-left cursor-pointer"
        >
          <Upload className="w-5 h-5 shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate">Document Library</p>
            <p className="text-xs text-blue-100 truncate">PDF, DOCX, Image, CSV</p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('/app/creator')}
          className="flex items-center gap-3 p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:border-[#2563EB] transition-colors text-left cursor-pointer"
        >
          <FilePenLine className="w-5 h-5 text-[#2563EB] shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-[#111827] dark:text-white truncate">
                Document Editor &amp; Creator
              </p>
              <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300 shrink-0">
                Beta
              </span>
            </div>
            <p className="text-xs text-[#64748B] dark:text-slate-400 truncate">
              AI invoices, receipts &amp; editing
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('/app/translate')}
          className="flex items-center gap-3 p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:border-[#2563EB] transition-colors text-left cursor-pointer"
        >
          <Languages className="w-5 h-5 text-[#2563EB] shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-[#111827] dark:text-white truncate">
                Translate Documents
              </p>
              <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300 shrink-0">
                Beta
              </span>
            </div>
            <p className="text-xs text-[#64748B] dark:text-slate-400 truncate">
              Hinglish &amp; all languages
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('/app/pdf-tools')}
          className="flex items-center gap-3 p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:border-[#2563EB] transition-colors text-left cursor-pointer"
        >
          <Scissors className="w-5 h-5 text-[#2563EB] shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#111827] dark:text-white truncate">
              PDF Merge / Split / Compress
            </p>
            <p className="text-xs text-[#64748B] dark:text-slate-400 truncate">
              Real browser PDF tools
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('/app/folders')}
          className="flex items-center gap-3 p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:border-[#2563EB] transition-colors text-left cursor-pointer"
        >
          <FolderHeart className="w-5 h-5 text-[#2563EB] shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#111827] dark:text-white truncate">
              Favorites &amp; Folders
            </p>
            <p className="text-xs text-[#64748B] dark:text-slate-400 truncate">
              Open folders &amp; starred files
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('/app/compare')}
          className="flex items-center gap-3 p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:border-[#2563EB] transition-colors text-left cursor-pointer"
        >
          <FileDiff className="w-5 h-5 text-[#2563EB] shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-semibold text-[#111827] dark:text-white truncate">
                Compare Documents
              </p>
              <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300 shrink-0">
                Beta
              </span>
            </div>
            <p className="text-xs text-[#64748B] dark:text-slate-400 truncate">
              Side-by-side &amp; word diff
            </p>
          </div>
        </button>
      </div>

      {/* Main Grid: Recent Files & Favorites + Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
            <h2 className="font-display text-base font-semibold text-[#111827] dark:text-white">
              My Documents
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('/app/documents')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
            >
              <span>View all</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {filteredRecent.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <FileText className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="text-sm font-medium text-[#111827] dark:text-white">
                {searchQuery ? 'No documents match your search' : 'No documents uploaded yet'}
              </p>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Upload PDF, DOCX, TXT, Excel/CSV, or image files to preview and organize them.
              </p>
              {!searchQuery && (
                <button
                  type="button"
                  onClick={() => onNavigate('/app/documents')}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8] cursor-pointer"
                >
                  Upload First Document
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {filteredRecent.map((docItem) => (
                <div
                  key={docItem.id}
                  className="px-6 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="min-w-0 space-y-0.5">
                    <button
                      type="button"
                      onClick={() => onNavigate('/app/documents', docItem.id)}
                      className="text-sm font-medium text-[#111827] dark:text-white hover:text-[#2563EB] dark:hover:text-[#60A5FA] truncate block text-left max-w-full cursor-pointer"
                    >
                      {docItem.name}
                    </button>
                    <p className="text-xs text-[#64748B] dark:text-slate-400 tabular-nums truncate">
                      {docItem.fileExt.toUpperCase()} · {formatBytes(docItem.sizeBytes)} ·{' '}
                      {docItem.pageCount} {docItem.pageCount === 1 ? 'page' : 'pages'} ·{' '}
                      {formatTimestamp(docItem.updatedAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {docItem.isFavorite && (
                      <Star className="w-4 h-4 text-amber-500 fill-amber-500" aria-label="Favorite" />
                    )}
                    <button
                      type="button"
                      onClick={() => onNavigate('/app/documents', docItem.id)}
                      className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('/app/analyzer')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                    >
                      <FileSearch className="w-3 h-3" />
                      <span>AI · Soon</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="lg:col-span-5 space-y-6">
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#111827] dark:text-white">
                Favorites
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('/app/folders')}
                className="text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
              >
                Open Folders &amp; Favorites
              </button>
            </div>
            {favorites.length === 0 ? (
              <p className="px-6 py-5 text-xs text-[#64748B] dark:text-slate-400">
                Star important documents in My Documents to pin them here.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {favorites.slice(0, 4).map((fav) => (
                  <button
                    key={fav.id}
                    type="button"
                    onClick={() => onNavigate('/app/documents', fav.id)}
                    className="w-full px-6 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                  >
                    <span className="text-sm font-medium text-[#111827] dark:text-white truncate">
                      {fav.name}
                    </span>
                    <span className="text-xs text-[#64748B] dark:text-slate-400 shrink-0">
                      {fav.fileExt.toUpperCase()}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-[#111827] dark:text-white">
                Recent Activity
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('/app/history')}
                className="text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
              >
                Full log
              </button>
            </div>
            {recentActivities.length === 0 ? (
              <p className="px-6 py-5 text-xs text-[#64748B] dark:text-slate-400">
                Your uploads, folder updates, and PDF edits will appear here.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {recentActivities.map((act) => (
                  <div key={act.id} className="px-6 py-3 space-y-0.5">
                    <p className="text-xs font-medium text-[#111827] dark:text-white truncate">
                      {act.title}
                    </p>
                    <p className="text-[11px] text-[#64748B] dark:text-slate-400 tabular-nums truncate">
                      {act.documentName || act.actionType} · {formatTimestamp(act.createdAt)}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

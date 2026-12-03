import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardPaste,
  Clock,
  FileSearch,
  FileText,
  MessageSquareText,
  RefreshCw,
  Scissors,
  Search,
  Star,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useFinance } from '../context/FinanceContext';
import {
  extractClipboardImageFiles,
  readClipboardImagesFromNavigator,
  UNIVERSAL_FILE_INPUT_ACCEPT,
} from '../lib/fastUpload';
import { formatBytes, formatCurrency, formatTimestamp } from '../types/doxora';

interface DashboardPageProps {
  onNavigate: (path: string, docId?: string) => void;
}

export function DashboardPage({ onNavigate }: DashboardPageProps) {
  const { profile, firebaseUser, isGuest, documents, activities, folders } = useAuth();
  const { transactions, metrics, activeTasks, processSmartFiles } = useFinance();
  const [searchQuery, setSearchQuery] = useState('');
  const [dragging, setDragging] = useState(false);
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
  const recentTransactions = useMemo(() => transactions.slice(0, 6), [transactions]);

  const runningTasks = useMemo(
    () =>
      activeTasks.filter(
        (t) => !['completed', 'pending_verification', 'duplicate', 'failed'].includes(t.stage),
      ),
    [activeTasks],
  );

  const maxMonthlyPeak = useMemo(() => {
    let peak = 1;
    for (const m of metrics.monthlySeries) {
      peak = Math.max(peak, m.income, m.expense);
    }
    return peak;
  }, [metrics.monthlySeries]);

  const storageUsed = profile?.storageUsedBytes ?? 0;
  const storageLimit = profile?.storageLimitBytes ?? 500 * 1024 * 1024;
  const aiUsed = profile?.aiRequestsUsed ?? 0;
  const aiLimit = profile?.aiRequestsLimit ?? 100;

  const firstName = isGuest
    ? 'Guest'
    : (profile?.displayName || firebaseUser?.displayName || 'there').split(' ')[0];

  const [pasteNotice, setPasteNotice] = useState<string | null>(null);

  const handleQuickDrop = useCallback(
    async (files: FileList | File[] | null) => {
      if (!files) return;
      const list = Array.from(files);
      if (list.length === 0) return;
      setPasteNotice(null);
      await processSmartFiles(list);
      if (fileInputRef.current) fileInputRef.current.value = '';
    },
    [processSmartFiles],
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
    setPasteNotice(null);
    try {
      const images = await readClipboardImagesFromNavigator();
      if (images.length === 0) {
        setPasteNotice('No image found in clipboard. Copy a screenshot or press Ctrl+V.');
        return;
      }
      await handleQuickDrop(images);
    } catch {
      setPasteNotice('Press Ctrl+V (or Cmd+V on Mac) anywhere on the Dashboard to paste a screenshot.');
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
            AI document intelligence, automated transaction tracking, double-entry ledgers, and PDF tools.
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

      {/* Automatic Financial Intelligence Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-1.5">
          <p className="text-xs font-medium text-[#64748B] dark:text-slate-400">Total Income</p>
          <p className="font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatCurrency(metrics.totalIncome, metrics.primaryCurrency)}
          </p>
          <p className="text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
            {metrics.incomeCategories.length} income categor
            {metrics.incomeCategories.length === 1 ? 'y' : 'ies'}
          </p>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-1.5">
          <p className="text-xs font-medium text-[#64748B] dark:text-slate-400">Total Expenses</p>
          <p className="font-mono text-2xl font-bold text-[#111827] dark:text-white tabular-nums">
            {formatCurrency(metrics.totalExpenses, metrics.primaryCurrency)}
          </p>
          <p className="text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
            {metrics.expenseCategories.length} expense categor
            {metrics.expenseCategories.length === 1 ? 'y' : 'ies'}
          </p>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-1.5">
          <p className="text-xs font-medium text-[#64748B] dark:text-slate-400">
            Available Cash &amp; Bank Balance
          </p>
          <p className="font-mono text-2xl font-bold text-[#2563EB] dark:text-[#60A5FA] tabular-nums">
            {formatCurrency(metrics.availableBalance, metrics.primaryCurrency)}
          </p>
          <p className="text-xs font-mono text-[#64748B] dark:text-slate-400 tabular-nums">
            AR {formatCurrency(metrics.receivablesTotal, metrics.primaryCurrency)} · AP{' '}
            {formatCurrency(metrics.payablesTotal, metrics.primaryCurrency)}
          </p>
        </div>

        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-1.5">
          <p className="text-xs font-medium text-[#64748B] dark:text-slate-400">
            Net Profit &amp; Loss
          </p>
          <p
            className={`font-mono text-2xl font-bold tabular-nums ${
              metrics.netProfitLoss >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-red-600 dark:text-red-400'
            }`}
          >
            {formatCurrency(metrics.netProfitLoss, metrics.primaryCurrency)}
          </p>
          {metrics.pendingCount > 0 ? (
            <button
              type="button"
              onClick={() => onNavigate('/app/transactions')}
              className="text-xs font-semibold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
            >
              {metrics.pendingCount} pending verification
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('/app/accounting')}
              className="text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
            >
              View P&amp;L &amp; Ledgers
            </button>
          )}
        </div>
      </div>

      {/* Inline Instant AI Dropzone */}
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
            Drop or paste (Ctrl+V) an invoice, receipt, bank statement, UPI screenshot, or Excel/CSV
          </p>
          <p className="text-xs text-[#64748B] dark:text-slate-400">
            DOXORA AI automatically extracts amounts, GST, vendor/customer, checks duplicates, and updates your dashboard.
          </p>
          {pasteNotice && (
            <p className="text-xs font-medium text-amber-600 dark:text-amber-400">{pasteNotice}</p>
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
            onClick={() => void handleDashboardPasteClick()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <ClipboardPaste className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
            <span>Paste Screenshot</span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload &amp; Process</span>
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

      {runningTasks.length > 0 && (
        <div className="bg-white dark:bg-[#111827] border border-blue-200 dark:border-blue-900 rounded-2xl p-4 space-y-2">
          {runningTasks.map((t) => (
            <div key={t.taskId} className="flex items-center justify-between gap-3 text-xs">
              <span className="inline-flex items-center gap-2 font-medium text-[#111827] dark:text-white truncate">
                <RefreshCw className="w-3.5 h-3.5 text-[#2563EB] animate-spin shrink-0" />
                <span className="truncate">{t.fileName}</span>
              </span>
              <span className="text-[#64748B] dark:text-slate-400 shrink-0 font-mono tabular-nums">
                {t.stageLabel} ({t.progressPct}%)
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Workspace Capacity Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-1.5">
          <p className="text-xs font-medium text-[#64748B] dark:text-slate-400">
            Total Uploaded Documents
          </p>
          <p className="font-mono text-2xl font-bold text-[#111827] dark:text-white tabular-nums">
            {documents.length}
          </p>
          <p className="text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
            {folders.length} folder{folders.length === 1 ? '' : 's'} organized
          </p>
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
          <p className="text-xs font-medium text-[#64748B] dark:text-slate-400">AI Activity</p>
          <p className="font-mono text-2xl font-bold text-[#111827] dark:text-white tabular-nums">
            {aiUsed}
          </p>
          <p className="text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
            of {aiLimit.toLocaleString()} {isGuest ? 'guest session' : 'monthly'} operations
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
            View favorites &amp; folders
          </button>
        </div>
      </div>

      {/* Quick Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => onNavigate('/app/documents')}
          className="flex items-center gap-3 p-4 rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] transition-colors text-left cursor-pointer"
        >
          <Upload className="w-5 h-5 shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate">Document Library</p>
            <p className="text-xs text-blue-100 truncate">PDF, Image, Excel, CSV</p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('/app/assistant')}
          className="flex items-center gap-3 p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:border-[#2563EB] transition-colors text-left cursor-pointer"
        >
          <MessageSquareText className="w-5 h-5 text-[#2563EB] shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#111827] dark:text-white truncate">
              Chat with Documents
            </p>
            <p className="text-xs text-[#64748B] dark:text-slate-400 truncate">
              Cited AI Q&amp;A
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('/app/analyzer')}
          className="flex items-center gap-3 p-4 rounded-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 hover:border-[#2563EB] transition-colors text-left cursor-pointer"
        >
          <FileSearch className="w-5 h-5 text-[#2563EB] shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-[#111827] dark:text-white truncate">
              AI Summarise
            </p>
            <p className="text-xs text-[#64748B] dark:text-slate-400 truncate">
              Summaries &amp; key points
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
      </div>

      {/* Financial Reports & Recent Transactions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[#111827] dark:text-white flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-[#2563EB]" />
              <span>Monthly Income &amp; Expenses</span>
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('/app/accounting')}
              className="text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
            >
              Full P&amp;L
            </button>
          </div>
          {metrics.monthlySeries.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#64748B] dark:text-slate-400">
              Verified transactions automatically build monthly income and expense comparisons here.
            </div>
          ) : (
            <div className="p-5 space-y-4">
              {metrics.monthlySeries.slice(-6).map((m) => (
                <div key={m.month} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                    <span className="font-semibold text-[#111827] dark:text-white">{m.month}</span>
                    <span className="text-[#64748B] dark:text-slate-400">
                      In {formatCurrency(m.income, metrics.primaryCurrency)} · Out{' '}
                      {formatCurrency(m.expense, metrics.primaryCurrency)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full"
                        style={{ width: `${Math.min(100, (m.income / maxMonthlyPeak) * 100)}%` }}
                      />
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-slate-600 dark:bg-slate-400 rounded-full"
                        style={{ width: `${Math.min(100, (m.expense / maxMonthlyPeak) * 100)}%` }}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-6 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[#111827] dark:text-white">
              Recent Transactions
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('/app/transactions')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
            >
              <span>All transactions</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {recentTransactions.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#64748B] dark:text-slate-400">
              No transactions yet. Upload any invoice, receipt, or statement to record automatically.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {recentTransactions.map((tx) => {
                const party =
                  tx.vendorName || tx.customerName || tx.receiverName || tx.senderName || tx.documentName;
                return (
                  <div
                    key={tx.id}
                    className="px-6 py-3 flex items-center justify-between gap-4 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#111827] dark:text-white truncate">
                        {party}
                      </p>
                      <p className="text-[11px] text-[#64748B] dark:text-slate-400 font-mono tabular-nums truncate">
                        {tx.transactionDate || 'No date'} · {tx.category}
                      </p>
                    </div>
                    <div className="text-right shrink-0 space-y-0.5">
                      <p
                        className={`font-mono font-semibold tabular-nums ${
                          tx.incomeOrExpense === 'income'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-[#111827] dark:text-white'
                        }`}
                      >
                        {tx.incomeOrExpense === 'income' ? '+' : ''}
                        {formatCurrency(tx.totalAmount, tx.currency)}
                      </p>
                      <p className="text-[10px] inline-flex items-center gap-1 text-[#64748B] dark:text-slate-400">
                        {tx.verificationStatus === 'verified' ? (
                          <CheckCircle2 className="w-3 h-3 text-emerald-500" />
                        ) : (
                          <Clock className="w-3 h-3 text-amber-500" />
                        )}
                        <span>{tx.verificationStatus === 'verified' ? 'Verified' : 'Pending'}</span>
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Main Grid: Recent Files & Recent Activity + Favorites */}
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
                Upload PDF, DOCX, TXT, Excel/CSV, or image files to start analyzing and tracking.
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
                      onClick={() => onNavigate('/app/assistant', docItem.id)}
                      className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                    >
                      Chat
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('/app/analyzer', docItem.id)}
                      className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                    >
                      Summarise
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
                Manage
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
                    onClick={() => onNavigate('/app/analyzer', fav.id)}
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
                Your uploads, summaries, chats, and PDF edits will appear here.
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

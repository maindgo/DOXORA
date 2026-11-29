import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CreditCard,
  FileSearch,
  FileText,
  Megaphone,
  MessageSquareText,
  Rocket,
  Scissors,
  Search,
  Star,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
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
    platformConfig,
    publicNotices,
  } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');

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
  const aiUsed = profile?.aiRequestsUsed ?? 0;
  const aiLimit = profile?.aiRequestsLimit ?? 100;

  const firstName = isGuest
    ? 'Guest'
    : (profile?.displayName || firebaseUser?.displayName || 'there').split(' ')[0];

  return (
    <div className="space-y-8">
      {/* Welcome & Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#111827] dark:text-white">
            Welcome back, {firstName}
          </h1>
          <p className="text-sm text-[#64748B] dark:text-slate-400">
            Documents. Simplified. Upload files, chat with documents, summarise, and edit PDFs.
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

      {/* Real Workspace Metrics */}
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

      {/* Phase 1 Core Quick Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => onNavigate('/app/documents')}
          className="flex items-center gap-3 p-4 rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] transition-colors text-left cursor-pointer"
        >
          <Upload className="w-5 h-5 shrink-0" />
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate">Document Upload</p>
            <p className="text-xs text-blue-100 truncate">PDF, DOCX, TXT, Image</p>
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
                Upload PDF, DOCX, TXT, or image files to start chatting and summarising.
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

      {/* Upcoming Updates & Roadmap Overview (User Page) */}
      {(platformConfig.phase2Visible || publicNotices.length > 0) && (
        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA]">
                <Rocket className="w-4 h-4" />
                <span>Updates &amp; Roadmap Overview</span>
              </div>
              <h2 className="font-display text-lg font-bold text-[#111827] dark:text-white">
                What&apos;s Coming Next in MAINDGO · DOXORA
              </h2>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Preview upcoming Phase 2 document tools, subscription plans, and latest platform notices.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {platformConfig.phase2Visible && (
                <button
                  type="button"
                  onClick={() => onNavigate('/app/phase-2')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#2563EB] text-white text-xs font-semibold hover:bg-[#1D4ED8] transition-colors cursor-pointer"
                >
                  <span>Explore Phase 2 Preview</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('/app/plans')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-[#111827] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <CreditCard className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
                <span>Plans (Coming Soon)</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <button
              type="button"
              onClick={() => onNavigate('/app/phase-2')}
              className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-[#2563EB] transition-colors text-left space-y-1 cursor-pointer"
            >
              <p className="text-xs font-semibold text-[#111827] dark:text-white">
                AI Document Creator &amp; Extractor
              </p>
              <p className="text-[11px] text-[#64748B] dark:text-slate-400">
                Phase 2 · Coming Soon
              </p>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/app/phase-2')}
              className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-[#2563EB] transition-colors text-left space-y-1 cursor-pointer"
            >
              <p className="text-xs font-semibold text-[#111827] dark:text-white">
                Compare, Translate &amp; Grammar Checker
              </p>
              <p className="text-[11px] text-[#64748B] dark:text-slate-400">
                Phase 2 · Coming Soon
              </p>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/app/plans')}
              className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-[#2563EB] transition-colors text-left space-y-1 cursor-pointer"
            >
              <p className="text-xs font-semibold text-[#111827] dark:text-white">
                Plus, Pro &amp; Business Plans
              </p>
              <p className="text-[11px] text-[#64748B] dark:text-slate-400">
                Expanded storage &amp; quotas · Coming Soon
              </p>
            </button>
          </div>

          {publicNotices.length > 0 && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <p className="text-xs font-semibold text-[#111827] dark:text-white inline-flex items-center gap-1.5">
                <Megaphone className="w-3.5 h-3.5 text-[#2563EB] dark:text-[#60A5FA]" />
                <span>Latest Platform Announcements</span>
              </p>
              <div className="space-y-2">
                {publicNotices.slice(0, 3).map((notice) => (
                  <div
                    key={notice.id}
                    className="rounded-xl bg-slate-50 dark:bg-slate-900/60 px-4 py-3 text-xs space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#111827] dark:text-white">
                        {notice.title}
                      </span>
                      <span className="text-[10px] text-[#64748B] dark:text-slate-400">
                        {formatTimestamp(notice.createdAt)}
                      </span>
                    </div>
                    <p className="text-[#64748B] dark:text-slate-300">{notice.body}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

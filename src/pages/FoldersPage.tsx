import React, { useState } from 'react';
import { FolderPlus, Star, Trash2 } from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';
import { useAuth } from '../context/AuthContext';
import { triggerBlobDownload } from '../lib/apiClient';
import { formatBytes, formatTimestamp, type FolderRecord } from '../types/doxora';

export function FoldersPage({ onNavigate }: { onNavigate: (path: string, docId?: string) => void }) {
  const {
    folders,
    documents,
    drafts,
    createFolderRecord,
    deleteFolderRecord,
    deleteDraftRecord,
  } = useAuth();
  const [folderName, setFolderName] = useState('');
  const [folderColor, setFolderColor] = useState('#2563EB');
  const [creating, setCreating] = useState(false);
  const [deleteFolder, setDeleteFolder] = useState<FolderRecord | null>(null);

  const favorites = documents.filter((d) => d.isFavorite);

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderName.trim()) return;
    setCreating(true);
    try {
      await createFolderRecord(folderName.trim(), folderColor);
      setFolderName('');
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmDeleteFolder = async () => {
    if (!deleteFolder) return;
    await deleteFolderRecord(deleteFolder.id);
    setDeleteFolder(null);
  };

  return (
    <div className="space-y-8">
      <form
        onSubmit={handleCreateFolder}
        className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 flex flex-col sm:flex-row items-stretch sm:items-end gap-4"
      >
        <div className="flex-1 space-y-1">
          <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400">
            New Folder Name
          </label>
          <input
            type="text"
            required
            maxLength={80}
            value={folderName}
            onChange={(e) => setFolderName(e.target.value)}
            placeholder="e.g. Client Contracts, Semester Notes, Tax 2026"
            className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1">
            Color
          </label>
          <select
            value={folderColor}
            onChange={(e) => setFolderColor(e.target.value)}
            className="px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
          >
            <option value="#2563EB">Cobalt Blue</option>
            <option value="#0F766E">Teal</option>
            <option value="#B45309">Amber</option>
            <option value="#475569">Slate</option>
          </select>
        </div>
        <button
          type="submit"
          disabled={creating || !folderName.trim()}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer whitespace-nowrap"
        >
          <FolderPlus className="w-4 h-4" />
          <span>Create Folder</span>
        </button>
      </form>

      <section className="space-y-3">
        <h2 className="font-display text-base font-bold text-[#111827] dark:text-white">
          Folders ({folders.length})
        </h2>
        {folders.length === 0 ? (
          <p className="text-xs text-[#64748B] dark:text-slate-400">
            Create folders above to group documents by project, client, or course.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {folders.map((fld) => {
              const count = documents.filter((d) => d.folderId === fld.id).length;
              return (
                <div
                  key={fld.id}
                  className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#111827] dark:text-white truncate">
                      {fld.name}
                    </p>
                    <p className="text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
                      {count} {count === 1 ? 'document' : 'documents'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDeleteFolder(fld)}
                    aria-label={`Delete folder ${fld.name}`}
                    className="p-2 rounded-lg text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
          <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
          <h2 className="font-display text-base font-bold text-[#111827] dark:text-white">
            Starred Documents ({favorites.length})
          </h2>
        </div>
        {favorites.length === 0 ? (
          <p className="px-6 py-6 text-xs text-[#64748B] dark:text-slate-400">
            No favorite documents yet. Click the star icon on any file in My Documents.
          </p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {favorites.map((d) => (
              <div key={d.id} className="px-6 py-3.5 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => onNavigate('/app/documents', d.id)}
                    className="text-sm font-medium text-[#111827] dark:text-white hover:text-[#2563EB] truncate block cursor-pointer"
                  >
                    {d.name}
                  </button>
                  <p className="text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
                    {d.fileExt.toUpperCase()} · {formatBytes(d.sizeBytes)} · {formatTimestamp(d.updatedAt)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('/app/assistant', d.id)}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer shrink-0"
                >
                  Chat
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="font-display text-base font-bold text-[#111827] dark:text-white">
            Saved Drafts, Summaries &amp; Study Kits ({drafts.length})
          </h2>
        </div>
        {drafts.length === 0 ? (
          <p className="px-6 py-6 text-xs text-[#64748B] dark:text-slate-400">
            Saved items from AI Summarise, Document Creator, Smart Extractor, Translator, and Quiz
            Generator appear here.
          </p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {drafts.map((item) => (
              <div key={item.id} className="px-6 py-3.5 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[#111827] dark:text-white truncate">
                    {item.title}
                  </p>
                  <p className="text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
                    {item.kind} · {item.category} · {formatTimestamp(item.updatedAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      triggerBlobDownload(
                        new Blob([item.content], { type: 'text/plain;charset=utf-8' }),
                        `${item.title.replace(/\s+/g, '_')}.txt`,
                      )
                    }
                    className="px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                  >
                    Download
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteDraftRecord(item.id)}
                    aria-label="Delete saved item"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <ConfirmModal
        open={Boolean(deleteFolder)}
        title="Delete folder?"
        description={`Delete "${deleteFolder?.name ?? ''}"? Documents inside will remain in My Documents as unfiled.`}
        confirmLabel="Delete Folder"
        danger
        onConfirm={handleConfirmDeleteFolder}
        onCancel={() => setDeleteFolder(null)}
      />
    </div>
  );
}

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Download,
  Eye,
  FileText,
  Folder,
  FolderHeart,
  FolderOpen,
  FolderPlus,
  FolderX,
  Plus,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal';
import { PdfFirstPagePreview } from '../components/PdfFirstPagePreview';
import { QuickUploadButton } from '../components/QuickUploadButton';
import { useAuth } from '../context/AuthContext';
import { triggerBlobDownload } from '../lib/apiClient';
import { formatAppError } from '../lib/appErrors';
import {
  getCachedPdfThumbnailsMap,
  type CachedPdfThumbnail,
} from '../lib/pdfPreviewCache';
import {
  formatBytes,
  formatTimestamp,
  type DocumentRecord,
  type FolderRecord,
  type SavedArtifact,
} from '../types/doxora';

type OpenedSelection =
  | { kind: 'none' }
  | { kind: 'folder'; folderId: string }
  | { kind: 'favorites' };

function loadFavoriteFolderIds(uid: string): string[] {
  if (!uid) return [];
  try {
    const raw = window.localStorage.getItem(`doxora_fav_folders_${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveFavoriteFolderIds(uid: string, ids: string[]): void {
  if (!uid) return;
  try {
    window.localStorage.setItem(`doxora_fav_folders_${uid}`, JSON.stringify(ids));
  } catch {
    // ignore storage errors
  }
}

export function FoldersPage({
  onNavigate,
}: {
  onNavigate: (path: string, docId?: string) => void;
}) {
  const {
    firebaseUser,
    isGuest,
    profile,
    folders,
    documents,
    drafts,
    createFolderRecord,
    deleteFolderRecord,
    updateDocumentRecord,
    deleteDraftRecord,
  } = useAuth();

  const uid = profile?.uid || firebaseUser?.uid || (isGuest ? 'guest' : '');

  const [folderName, setFolderName] = useState('');
  const [folderColor, setFolderColor] = useState('#2563EB');
  const [creating, setCreating] = useState(false);
  const [deleteFolder, setDeleteFolder] = useState<FolderRecord | null>(null);
  const [selection, setSelection] = useState<OpenedSelection>({ kind: 'none' });
  const [favFolderIds, setFavFolderIds] = useState<string[]>(() => loadFavoriteFolderIds(uid));
  const [addDocId, setAddDocId] = useState('');
  const [folderUploadMsg, setFolderUploadMsg] = useState<string | null>(null);
  const [folderUploadErr, setFolderUploadErr] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);

  const [previewDoc, setPreviewDoc] = useState<DocumentRecord | null>(null);
  const [showExtractedText, setShowExtractedText] = useState(false);
  const [previewDraft, setPreviewDraft] = useState<SavedArtifact | null>(null);
  const [pdfThumbnails, setPdfThumbnails] = useState<Record<string, CachedPdfThumbnail>>({});

  useEffect(() => {
    setFavFolderIds(loadFavoriteFolderIds(uid));
  }, [uid]);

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

  const toggleFavoriteFolder = (folderId: string) => {
    setFavFolderIds((prev) => {
      const next = prev.includes(folderId)
        ? prev.filter((id) => id !== folderId)
        : [...prev, folderId];
      saveFavoriteFolderIds(uid, next);
      return next;
    });
  };

  const favorites = useMemo(() => documents.filter((d) => d.isFavorite), [documents]);
  const favoriteFolders = useMemo(
    () => folders.filter((f) => favFolderIds.includes(f.id)),
    [favFolderIds, folders],
  );

  const selectedFolder = useMemo(
    () =>
      selection.kind === 'folder'
        ? folders.find((f) => f.id === selection.folderId) ?? null
        : null,
    [folders, selection],
  );

  const selectedFolderDocs = useMemo(() => {
    if (selection.kind === 'favorites') return favorites;
    if (selection.kind === 'folder' && selectedFolder) {
      return documents.filter((d) => d.folderId === selectedFolder.id);
    }
    return [];
  }, [documents, favorites, selectedFolder, selection]);

  const docsAvailableToAdd = useMemo(() => {
    if (!selectedFolder) return [];
    return documents.filter((d) => d.folderId !== selectedFolder.id);
  }, [documents, selectedFolder]);

  const handleOpenPreview = useCallback((docItem: DocumentRecord) => {
    setShowExtractedText(docItem.fileExt !== 'pdf');
    setPreviewDoc(docItem);
  }, []);

  const handleThumbnailReady = useCallback((docId: string, thumb: CachedPdfThumbnail) => {
    setPdfThumbnails((prev) => ({ ...prev, [docId]: thumb }));
  }, []);

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderName.trim()) return;
    setCreating(true);
    setActionErr(null);
    try {
      await createFolderRecord(folderName.trim(), folderColor);
      setFolderName('');
    } catch (err) {
      setActionErr(formatAppError(err, 'Unable to create folder.'));
    } finally {
      setCreating(false);
    }
  };

  const handleConfirmDeleteFolder = async () => {
    if (!deleteFolder) return;
    const deletedId = deleteFolder.id;
    setActionErr(null);
    try {
      await deleteFolderRecord(deletedId);
      if (selection.kind === 'folder' && selection.folderId === deletedId) {
        setSelection({ kind: 'none' });
      }
      setDeleteFolder(null);
    } catch (err) {
      setActionErr(formatAppError(err, 'Unable to delete folder.'));
      setDeleteFolder(null);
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

  const handleAddExistingDocToFolder = async () => {
    if (!selectedFolder || !addDocId) return;
    setFolderUploadErr(null);
    try {
      await updateDocumentRecord(addDocId, { folderId: selectedFolder.id });
      setAddDocId('');
    } catch (err) {
      setFolderUploadErr(formatAppError(err, 'Unable to add document to folder.'));
    }
  };

  const handleSafeUpdateDoc = async (
    docId: string,
    updates: Parameters<typeof updateDocumentRecord>[1],
    fallbackMsg: string,
  ) => {
    setActionErr(null);
    try {
      await updateDocumentRecord(docId, updates);
    } catch (err) {
      setActionErr(formatAppError(err, fallbackMsg));
    }
  };

  const handleSafeDeleteDraft = async (draftId: string) => {
    setActionErr(null);
    try {
      await deleteDraftRecord(draftId);
    } catch (err) {
      setActionErr(formatAppError(err, 'Unable to delete saved item.'));
    }
  };

  const renderDocRow = (docItem: DocumentRecord, allowRemoveFromFolder: boolean) => {
    const cachedThumb = docItem.fileExt === 'pdf' ? pdfThumbnails[docItem.id] : undefined;
    return (
      <div
        key={docItem.id}
        className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
      >
        <div className="min-w-0 flex items-center gap-3 flex-1">
          <button
            type="button"
            onClick={() =>
              void handleSafeUpdateDoc(
                docItem.id,
                { isFavorite: !docItem.isFavorite },
                'Unable to update favorite status.',
              )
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
              aria-label={`Preview ${docItem.name}`}
              className="w-8 h-10 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 overflow-hidden flex items-center justify-center shrink-0 cursor-pointer"
            >
              {cachedThumb ? (
                <img
                  src={cachedThumb.dataUrl}
                  alt={docItem.name}
                  className="w-full h-full object-cover"
                />
              ) : (
                <FileText className="w-4 h-4 text-[#2563EB] dark:text-[#60A5FA]" />
              )}
            </button>
          )}

          <div className="min-w-0">
            <button
              type="button"
              onClick={() => handleOpenPreview(docItem)}
              className="text-sm font-semibold text-[#111827] dark:text-white hover:text-[#2563EB] dark:hover:text-[#60A5FA] truncate block text-left max-w-full cursor-pointer"
            >
              {docItem.name}
            </button>
            <p className="text-xs text-[#64748B] dark:text-slate-400 tabular-nums truncate">
              {docItem.fileExt.toUpperCase()} · {formatBytes(docItem.sizeBytes)} ·{' '}
              {formatTimestamp(docItem.updatedAt)}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 pl-8 sm:pl-0">
          <button
            type="button"
            onClick={() => handleOpenPreview(docItem)}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8] cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Open</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/app/creator', docItem.id)}
            className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 hover:bg-amber-100/70 dark:hover:bg-amber-950/50 cursor-pointer whitespace-nowrap"
          >
            Edit · Beta
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/app/translate', docItem.id)}
            className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 hover:bg-amber-100/70 dark:hover:bg-amber-950/50 cursor-pointer whitespace-nowrap"
          >
            Translate · Beta
          </button>
          <button
            type="button"
            onClick={() => handleDownloadDocument(docItem)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download</span>
          </button>
          {allowRemoveFromFolder && (
            <button
              type="button"
              onClick={() =>
                void handleSafeUpdateDoc(
                  docItem.id,
                  { folderId: '' },
                  'Unable to remove document from folder.',
                )
              }
              title="Remove from this folder"
              aria-label="Remove from this folder"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <FolderX className="w-3.5 h-3.5" />
              <span>Unfile</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-8">
      {actionErr && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-700 dark:text-red-300"
        >
          {actionErr}
        </div>
      )}

      {/* Create Folder Bar */}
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
            placeholder="e.g. Client Contracts, Semester Notes, Study PDFs"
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

      {/* Opened Selected Folder or Favorites Folder View */}
      {(selection.kind === 'favorites' || selectedFolder) && (
        <section className="bg-white dark:bg-[#111827] border border-[#2563EB]/40 rounded-2xl overflow-hidden shadow-xs">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-blue-50/40 dark:bg-blue-950/20">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setSelection({ kind: 'none' });
                  setFolderUploadMsg(null);
                  setFolderUploadErr(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>All Folders</span>
              </button>

              <div className="flex items-center gap-2.5 min-w-0">
                {selection.kind === 'favorites' ? (
                  <FolderHeart className="w-5 h-5 text-amber-500 shrink-0" />
                ) : (
                  <FolderOpen
                    className="w-5 h-5 shrink-0"
                    style={{ color: selectedFolder?.color || '#2563EB' }}
                  />
                )}
                <div className="min-w-0">
                  <h2 className="font-display text-base font-bold text-[#111827] dark:text-white truncate">
                    {selection.kind === 'favorites'
                      ? 'Starred Favorites'
                      : selectedFolder?.name}
                  </h2>
                  <p className="text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
                    {selectedFolderDocs.length}{' '}
                    {selectedFolderDocs.length === 1 ? 'document' : 'documents'}
                  </p>
                </div>
              </div>
            </div>

            {selectedFolder && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => toggleFavoriteFolder(selectedFolder.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Star
                    className={`w-3.5 h-3.5 ${
                      favFolderIds.includes(selectedFolder.id)
                        ? 'text-amber-500 fill-amber-500'
                        : 'text-slate-400'
                    }`}
                  />
                  <span>
                    {favFolderIds.includes(selectedFolder.id)
                      ? 'Favorited Folder'
                      : 'Favorite Folder'}
                  </span>
                </button>

                {docsAvailableToAdd.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <select
                      value={addDocId}
                      onChange={(e) => setAddDocId(e.target.value)}
                      aria-label="Select existing document to add"
                      className="px-2.5 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 max-w-[180px]"
                    >
                      <option value="">Add existing file...</option>
                      {docsAvailableToAdd.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!addDocId}
                      onClick={() => void handleAddExistingDocToFolder()}
                      className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add</span>
                    </button>
                  </div>
                )}

                <QuickUploadButton
                  label="Upload Here"
                  uploadingLabel="Uploading..."
                  folderId={selectedFolder.id}
                  onError={(msg) => {
                    setFolderUploadErr(msg);
                    setFolderUploadMsg(null);
                  }}
                  onUploaded={(_id, meta) => {
                    setFolderUploadErr(null);
                    setFolderUploadMsg(`Added "${meta.name}" to ${selectedFolder.name}.`);
                  }}
                />
              </div>
            )}
          </div>

          {folderUploadErr && (
            <div className="mx-6 mt-4 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-2.5 text-xs text-red-700 dark:text-red-300">
              {folderUploadErr}
            </div>
          )}
          {folderUploadMsg && (
            <div className="mx-6 mt-4 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
              {folderUploadMsg}
            </div>
          )}

          {selectedFolderDocs.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <FolderOpen className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="text-sm font-medium text-[#111827] dark:text-white">
                {selection.kind === 'favorites'
                  ? 'No favorite documents yet'
                  : 'This folder is empty'}
              </p>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                {selection.kind === 'favorites'
                  ? 'Click the star icon on any document to pin it into Starred Favorites.'
                  : 'Upload a file directly into this folder or add an existing file above.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {selectedFolderDocs.map((d) =>
                renderDocRow(d, selection.kind === 'folder'),
              )}
            </div>
          )}
        </section>
      )}

      {/* Favorite Folders Quick Section (when user starred folders) */}
      {favoriteFolders.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
            <h2 className="font-display text-base font-bold text-[#111827] dark:text-white">
              Favorite Folders ({favoriteFolders.length})
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {favoriteFolders.map((fld) => {
              const count = documents.filter((d) => d.folderId === fld.id).length;
              const isOpen = selection.kind === 'folder' && selection.folderId === fld.id;
              return (
                <div
                  key={`fav_${fld.id}`}
                  onClick={() => setSelection({ kind: 'folder', folderId: fld.id })}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelection({ kind: 'folder', folderId: fld.id });
                    }
                  }}
                  className={`bg-white dark:bg-[#111827] border rounded-xl p-4 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                    isOpen
                      ? 'border-[#2563EB] ring-1 ring-[#2563EB]'
                      : 'border-slate-200 dark:border-slate-800 hover:border-[#2563EB]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                      style={{ backgroundColor: `${fld.color}18`, color: fld.color }}
                    >
                      <FolderOpen className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#111827] dark:text-white truncate">
                        {fld.name}
                      </p>
                      <p className="text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
                        {count} {count === 1 ? 'document' : 'documents'} · Open
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleFavoriteFolder(fld.id);
                    }}
                    aria-label={`Remove ${fld.name} from favorite folders`}
                    className="p-2 rounded-lg text-amber-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                  >
                    <Star className="w-4 h-4 fill-amber-500" />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* All Folders + Openable Favorites Folder */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-[#111827] dark:text-white">
            Folders ({folders.length})
          </h2>
          <p className="text-xs text-[#64748B] dark:text-slate-400">
            Click any folder to open and view its documents
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* Openable Starred Favorites Folder Card */}
          <div
            onClick={() => setSelection({ kind: 'favorites' })}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setSelection({ kind: 'favorites' });
              }
            }}
            className={`bg-white dark:bg-[#111827] border rounded-xl p-4 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
              selection.kind === 'favorites'
                ? 'border-amber-500 ring-1 ring-amber-500'
                : 'border-slate-200 dark:border-slate-800 hover:border-amber-400'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-500 flex items-center justify-center shrink-0">
                <FolderHeart className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#111827] dark:text-white truncate">
                  Starred Favorites
                </p>
                <p className="text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
                  {favorites.length} {favorites.length === 1 ? 'document' : 'documents'} · Open
                </p>
              </div>
            </div>
            <span className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 shrink-0">
              Open
            </span>
          </div>

          {folders.map((fld) => {
            const count = documents.filter((d) => d.folderId === fld.id).length;
            const isOpen = selection.kind === 'folder' && selection.folderId === fld.id;
            const isFavFolder = favFolderIds.includes(fld.id);
            return (
              <div
                key={fld.id}
                onClick={() => setSelection({ kind: 'folder', folderId: fld.id })}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelection({ kind: 'folder', folderId: fld.id });
                  }
                }}
                className={`bg-white dark:bg-[#111827] border rounded-xl p-4 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                  isOpen
                    ? 'border-[#2563EB] ring-1 ring-[#2563EB]'
                    : 'border-slate-200 dark:border-slate-800 hover:border-[#2563EB]'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                    style={{ backgroundColor: `${fld.color}18`, color: fld.color }}
                  >
                    <Folder className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#111827] dark:text-white truncate">
                      {fld.name}
                    </p>
                    <p className="text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
                      {count} {count === 1 ? 'document' : 'documents'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleFavoriteFolder(fld.id);
                    }}
                    title={isFavFolder ? 'Remove folder from favorites' : 'Favorite this folder'}
                    aria-label={isFavFolder ? `Unfavorite folder ${fld.name}` : `Favorite folder ${fld.name}`}
                    className="p-2 rounded-lg text-slate-400 hover:text-amber-500 cursor-pointer"
                  >
                    <Star
                      className={`w-4 h-4 ${isFavFolder ? 'text-amber-500 fill-amber-500' : ''}`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeleteFolder(fld);
                    }}
                    aria-label={`Delete folder ${fld.name}`}
                    className="p-2 rounded-lg text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Starred Documents Section (Directly Openable) */}
      <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Star className="w-4 h-4 text-amber-500 fill-amber-500" />
            <h2 className="font-display text-base font-bold text-[#111827] dark:text-white">
              Starred Documents ({favorites.length})
            </h2>
          </div>
          {favorites.length > 0 && (
            <button
              type="button"
              onClick={() => setSelection({ kind: 'favorites' })}
              className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
            >
              Open Favorites View
            </button>
          )}
        </div>
        {favorites.length === 0 ? (
          <p className="px-6 py-6 text-xs text-[#64748B] dark:text-slate-400">
            No favorite documents yet. Click the star icon on any file in Document Library.
          </p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {favorites.map((d) => renderDocRow(d, false))}
          </div>
        )}
      </section>

      {/* Saved Items (preserved for any existing saved items) */}
      {drafts.length > 0 && (
        <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
            <h2 className="font-display text-base font-bold text-[#111827] dark:text-white">
              Saved Summaries &amp; Drafts ({drafts.length})
            </h2>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {drafts.map((item) => (
              <div key={item.id} className="px-6 py-3.5 flex items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={() => setPreviewDraft(item)}
                  className="min-w-0 text-left cursor-pointer"
                >
                  <p className="text-sm font-medium text-[#111827] dark:text-white hover:text-[#2563EB] truncate">
                    {item.title}
                  </p>
                  <p className="text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
                    {item.kind} · {item.category} · {formatTimestamp(item.updatedAt)}
                  </p>
                </button>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPreviewDraft(item)}
                    className="px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
                  >
                    Open
                  </button>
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
                    onClick={() => void handleSafeDeleteDraft(item.id)}
                    aria-label="Delete saved item"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Document Open / Preview Modal */}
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
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                aria-label="Close preview"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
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
                    Document Content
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
                    onNavigate('/app/documents', id);
                  }}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Manage in Document Library
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const id = previewDoc.id;
                    setPreviewDoc(null);
                    onNavigate('/app/compare', id);
                  }}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 hover:bg-amber-100/70 dark:hover:bg-amber-950/50 cursor-pointer"
                >
                  Compare · Beta
                </button>
              </div>
              <button
                type="button"
                onClick={() => handleDownloadDocument(previewDoc)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Saved Draft Open Modal */}
      {previewDraft && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl max-h-[85vh] bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <h3 className="font-display text-base font-bold text-[#111827] dark:text-white truncate">
                {previewDraft.title}
              </h3>
              <button
                type="button"
                onClick={() => setPreviewDraft(null)}
                aria-label="Close saved item"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6">
              <pre className="whitespace-pre-wrap text-xs sm:text-sm font-sans leading-relaxed text-[#111827] dark:text-slate-200">
                {previewDraft.content}
              </pre>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteFolder)}
        title="Delete folder?"
        description={`Delete "${deleteFolder?.name ?? ''}"? Documents inside will remain in Document Library as unfiled.`}
        confirmLabel="Delete Folder"
        danger
        onConfirm={handleConfirmDeleteFolder}
        onCancel={() => setDeleteFolder(null)}
      />
    </div>
  );
}

import React, { useState } from 'react';
import JSZip from 'jszip';
import {
  ArrowDown,
  ArrowUp,
  Download,
  FilePlus2,
  Scissors,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { triggerBlobDownload } from '../lib/apiClient';
import { formatAppError } from '../lib/appErrors';
import {
  compressPdfBuffer,
  mergePdfBuffers,
  renderPdfThumbnails,
  splitPdfByGroups,
  type PdfPagePreview,
} from '../lib/pdfTools';
import { formatBytes } from '../types/doxora';

type PdfToolMode = 'merge' | 'split' | 'compress' | 'rotate' | 'reorder' | 'extract';

const TOOLS: { id: PdfToolMode; label: string; desc: string; comingSoon?: boolean }[] = [
  { id: 'merge', label: 'Merge PDFs', desc: 'Combine multiple PDFs in custom order' },
  { id: 'split', label: 'Split PDF', desc: 'Split by page groups or every single page' },
  { id: 'compress', label: 'Compress PDF', desc: 'Optimize streams or rasterize to reduce size' },
  { id: 'rotate', label: 'Rotate Pages', desc: 'Coming soon · Phase 2', comingSoon: true },
  { id: 'reorder', label: 'Reorder Pages', desc: 'Coming soon · Phase 2', comingSoon: true },
  { id: 'extract', label: 'Extract Pages', desc: 'Coming soon · Phase 2', comingSoon: true },
];

export function PdfToolsPage() {
  const { logActivity } = useAuth();
  const [mode, setMode] = useState<PdfToolMode>('merge');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultMsg, setResultMsg] = useState<string | null>(null);

  // Merge queue state
  const [mergeFiles, setMergeFiles] = useState<{ name: string; buffer: ArrayBuffer; size: number }[]>([]);
  const [mergeOutputName, setMergeOutputName] = useState('');

  // Single-PDF workspace state (split, compress)
  const [activeFileName, setActiveFileName] = useState('');
  const [activeBuffer, setActiveBuffer] = useState<ArrayBuffer | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [previews, setPreviews] = useState<PdfPagePreview[]>([]);

  // Tool-specific options
  const [splitExpr, setSplitExpr] = useState('');
  const [compressMode, setCompressMode] = useState<'lossless' | 'raster_medium' | 'raster_compact'>(
    'lossless',
  );

  const sanitizeFilenamePart = (raw: string) =>
    raw
      .replace(/\.pdf$/i, '')
      .trim()
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'document';

  const handleAddMergeFiles = async (files: FileList | null) => {
    if (!files) return;
    setError(null);
    setResultMsg(null);
    const validFiles: File[] = [];
    for (const f of Array.from(files)) {
      if (!f.name.toLowerCase().endsWith('.pdf') && f.type !== 'application/pdf') {
        setError('Only PDF files can be added to the merge queue.');
        continue;
      }
      validFiles.push(f);
    }
    const added = await Promise.all(
      validFiles.map(async (f) => ({
        name: f.name,
        buffer: await f.arrayBuffer(),
        size: f.size,
      })),
    );
    if (added.length > 0 && !mergeOutputName.trim()) {
      setMergeOutputName(`${sanitizeFilenamePart(added[0].name)}_merged`);
    }
    setMergeFiles((prev) => [...prev, ...added]);
  };

  const handleLoadSinglePdf = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      setError('Please select a valid .pdf file.');
      return;
    }
    setError(null);
    setResultMsg(null);
    setBusy(true);
    try {
      const buffer = await file.arrayBuffer();
      setActiveFileName(file.name);
      setActiveBuffer(buffer);
      setPreviews([]);
      setBusy(false);

      const rendered = await renderPdfThumbnails(buffer, 50, 0.42, (total, batch) => {
        setPageCount(total);
        setPreviews(batch);
      });
      setPageCount(rendered.pageCount);
      setPreviews(rendered.previews);
    } catch (err) {
      setError(formatAppError(err, 'Unable to read PDF file.'));
      setBusy(false);
    }
  };

  const downloadUint8Pdf = (bytes: Uint8Array, filename: string) => {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], { type: 'application/pdf' });
    triggerBlobDownload(blob, filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
  };

  const runMerge = async () => {
    if (mergeFiles.length < 2) {
      setError('Add at least 2 PDF files to merge.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const merged = await mergePdfBuffers(mergeFiles.map((f) => f.buffer.slice(0)));
      const cleanName = sanitizeFilenamePart(
        mergeOutputName || `${sanitizeFilenamePart(mergeFiles[0].name)}_merged`,
      );
      const pdfFileName = `doxora_${cleanName}.pdf`;
      const zipFileName = `doxora_${cleanName}.zip`;

      const zip = new JSZip();
      const folder = zip.folder('doxora');
      folder?.file(pdfFileName, merged);
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      triggerBlobDownload(zipBlob, zipFileName);

      setResultMsg(
        `Merged ${mergeFiles.length} PDFs (${formatBytes(merged.byteLength)}) into ${zipFileName} (folder: doxora/${pdfFileName}).`,
      );
      await logActivity('pdf_tool', `Merged ${mergeFiles.length} PDFs`, '', zipFileName);
    } catch (err) {
      setError(formatAppError(err, 'PDF merge failed.'));
    } finally {
      setBusy(false);
    }
  };

  const runSplit = async () => {
    if (!activeBuffer) return;
    setBusy(true);
    setError(null);
    try {
      const parts = await splitPdfByGroups(activeBuffer.slice(0), splitExpr);
      const base = sanitizeFilenamePart(activeFileName);
      const zipFileName = `doxora_${base}_split.zip`;

      const zip = new JSZip();
      const folder = zip.folder('doxora');
      for (const p of parts) {
        folder?.file(`doxora_${base}_${p.label}.pdf`, p.bytes);
      }
      const zipBlob = await zip.generateAsync({ type: 'blob' });
      triggerBlobDownload(zipBlob, zipFileName);

      setResultMsg(
        `Split into ${parts.length} PDF file(s) inside the doxora/ folder (${zipFileName}).`,
      );
      await logActivity('pdf_tool', `Split ${activeFileName} into ${parts.length} parts`, '', zipFileName);
    } catch (err) {
      setError(formatAppError(err, 'PDF split failed.'));
    } finally {
      setBusy(false);
    }
  };

  const runCompress = async () => {
    if (!activeBuffer) return;
    setBusy(true);
    setError(null);
    try {
      const compressed = await compressPdfBuffer(activeBuffer.slice(0), compressMode);
      const base = sanitizeFilenamePart(activeFileName);
      downloadUint8Pdf(compressed, `doxora_${base}_compressed.pdf`);
      const origSize = activeBuffer.byteLength;
      const newSize = compressed.byteLength;
      const pct = Math.round(((origSize - newSize) / Math.max(1, origSize)) * 100);
      setResultMsg(
        `Original: ${formatBytes(origSize)} -> Compressed: ${formatBytes(newSize)} (${pct >= 0 ? `${pct}% smaller` : 'stream optimized'}).`,
      );
      await logActivity('pdf_tool', `Compressed ${activeFileName}`, '', activeFileName);
    } catch (err) {
      setError(formatAppError(err, 'PDF compression failed.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Tool Selector Tabs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setMode(t.id);
              setError(null);
              setResultMsg(null);
            }}
            className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
              mode === t.id
                ? 'border-[#2563EB] bg-[#2563EB] text-white'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] text-[#111827] dark:text-white hover:border-[#2563EB]'
            }`}
          >
            <p className="text-xs font-bold truncate">{t.label}</p>
            <p
              className={`text-[11px] mt-0.5 line-clamp-2 ${
                mode === t.id ? 'text-blue-100' : 'text-[#64748B] dark:text-slate-400'
              }`}
            >
              {t.desc}
            </p>
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {resultMsg && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">
          {resultMsg}
        </div>
      )}

      {/* MERGE PDF */}
      {mode === 'rotate' || mode === 'reorder' || mode === 'extract' ? (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 sm:p-10 text-center space-y-3">
          <p className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA]">
            Phase 2 · Coming Soon
          </p>
          <h2 className="font-display text-xl font-bold text-[#111827] dark:text-white">
            {TOOLS.find((t) => t.id === mode)?.label}
          </h2>
          <p className="text-sm text-[#64748B] dark:text-slate-400 max-w-md mx-auto">
            This PDF tool is not part of Phase 1. Use Merge PDFs, Split PDF, or Compress PDF right
            now.
          </p>
          <button
            type="button"
            onClick={() => setMode('merge')}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8] cursor-pointer"
          >
            Open Merge PDFs
          </button>
        </div>
      ) : mode === 'merge' ? (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-bold text-[#111827] dark:text-white">
                Merge PDF Files
              </h2>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Add two or more PDFs, arrange their order, and download the combined document.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] cursor-pointer whitespace-nowrap">
              <FilePlus2 className="w-4 h-4" />
              <span>Add PDF Files</span>
              <input
                type="file"
                accept=".pdf,application/pdf"
                multiple
                onChange={(e) => handleAddMergeFiles(e.target.files)}
                className="hidden"
              />
            </label>
          </div>

          {mergeFiles.length === 0 ? (
            <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-10 text-center text-xs text-[#64748B] dark:text-slate-400">
              No PDFs queued yet. Click &ldquo;Add PDF Files&rdquo; to begin.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl">
              {mergeFiles.map((f, idx) => (
                <div key={`${f.name}-${idx}`} className="px-4 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#111827] dark:text-white truncate">
                      {idx + 1}. {f.name}
                    </p>
                    <p className="text-xs text-[#64748B] font-mono tabular-nums">
                      {formatBytes(f.size)}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => {
                        const copy = [...mergeFiles];
                        [copy[idx - 1], copy[idx]] = [copy[idx], copy[idx - 1]];
                        setMergeFiles(copy);
                      }}
                      aria-label="Move up"
                      className="p-1.5 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === mergeFiles.length - 1}
                      onClick={() => {
                        const copy = [...mergeFiles];
                        [copy[idx + 1], copy[idx]] = [copy[idx], copy[idx + 1]];
                        setMergeFiles(copy);
                      }}
                      aria-label="Move down"
                      className="p-1.5 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-30 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setMergeFiles((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="Remove from queue"
                      className="p-1.5 rounded border border-slate-200 dark:border-slate-700 text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-2">
            <div className="flex-1 max-w-sm space-y-1">
              <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400">
                Output File Name (saved inside doxora/ folder)
              </label>
              <input
                type="text"
                value={mergeOutputName}
                onChange={(e) => setMergeOutputName(e.target.value)}
                placeholder="e.g. contract_merged"
                className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <button
              type="button"
              disabled={busy || mergeFiles.length < 2}
              onClick={runMerge}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span>{busy ? 'Merging...' : 'Merge & Download Folder'}</span>
            </button>
          </div>
        </div>
      ) : (
        /* SINGLE-PDF WORKSPACE FOR SPLIT, COMPRESS, ROTATE, REORDER, EXTRACT */
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div>
              <h2 className="font-display text-base font-bold text-[#111827] dark:text-white">
                {activeFileName || 'Select a PDF file'}
              </h2>
              <p className="text-xs text-[#64748B] dark:text-slate-400 tabular-nums">
                {activeBuffer
                  ? `${pageCount} pages · ${formatBytes(activeBuffer.byteLength)}`
                  : 'Processed locally in your browser with pdf-lib'}
              </p>
            </div>
            <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] cursor-pointer whitespace-nowrap">
              <Scissors className="w-4 h-4" />
              <span>{activeBuffer ? 'Choose Another PDF' : 'Select PDF File'}</span>
              <input
                type="file"
                accept=".pdf,application/pdf"
                onChange={(e) => handleLoadSinglePdf(e.target.files)}
                className="hidden"
              />
            </label>
          </div>

          {!activeBuffer ? (
            <div className="border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-10 text-center text-xs text-[#64748B] dark:text-slate-400">
              Select a PDF above to preview its pages and run {TOOLS.find((t) => t.id === mode)?.label}.
            </div>
          ) : (
            <>
              {/* Tool Controls */}
              {mode === 'split' && (
                <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
                  <div className="flex-1">
                    <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1">
                      Page Groups (separate groups with semicolons, e.g. 1-2; 3-5 — leave blank to split every page)
                    </label>
                    <input
                      type="text"
                      value={splitExpr}
                      onChange={(e) => setSplitExpr(e.target.value)}
                      placeholder="1-2; 3-4 (or leave empty for 1 PDF per page)"
                      className="w-full px-3.5 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={runSplit}
                    className="px-5 py-2.5 text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] cursor-pointer whitespace-nowrap"
                  >
                    Split &amp; Download
                  </button>
                </div>
              )}

              {mode === 'compress' && (
                <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
                  <div className="flex-1">
                    <label className="block text-xs font-medium text-[#64748B] dark:text-slate-400 mb-1">
                      Compression Profile
                    </label>
                    <select
                      value={compressMode}
                      onChange={(e) => setCompressMode(e.target.value as typeof compressMode)}
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="lossless">Lossless Stream Optimization (preserves vector text)</option>
                      <option value="raster_medium">Balanced Image Compression (smaller file size)</option>
                      <option value="raster_compact">Compact Compression (maximum size reduction)</option>
                    </select>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={runCompress}
                    className="px-5 py-2.5 text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] cursor-pointer whitespace-nowrap"
                  >
                    {busy ? 'Compressing...' : 'Compress & Download'}
                  </button>
                </div>
              )}

              {/* Visual Page Thumbnails Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
                {previews.map((preview) => (
                  <div
                    key={preview.pageIndex}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-2.5 space-y-2"
                  >
                    <div className="aspect-[3/4] rounded-lg overflow-hidden bg-white flex items-center justify-center border border-slate-200 dark:border-slate-800">
                      <img
                        src={preview.thumbnailDataUrl}
                        alt={`Page ${preview.pageNumber}`}
                        className="max-w-full max-h-full object-contain"
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-[#64748B] dark:text-slate-400 tabular-nums">
                        Page {preview.pageNumber}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

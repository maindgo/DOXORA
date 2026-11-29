import React, { useEffect, useState } from 'react';
import { FileText, Loader2, Maximize2, Minimize2 } from 'lucide-react';
import { getAuthHeaders } from '../lib/apiClient';
import {
  getCachedPdfThumbnail,
  setCachedPdfThumbnail,
  type CachedPdfThumbnail,
} from '../lib/pdfPreviewCache';
import { renderPdfFirstPageThumbnail } from '../lib/pdfTools';
import { type DocumentRecord } from '../types/doxora';

interface PdfFirstPagePreviewProps {
  doc: DocumentRecord;
  onThumbnailReady?: (docId: string, thumb: CachedPdfThumbnail) => void;
}

export function PdfFirstPagePreview({ doc, onThumbnailReady }: PdfFirstPagePreviewProps) {
  const [thumb, setThumb] = useState<CachedPdfThumbnail | null>(null);
  const [loading, setLoading] = useState(true);
  const [sourceNote, setSourceNote] = useState('Loading Page 1 preview...');
  const [expanded, setExpanded] = useState(false);
  const [fallbackToSheet, setFallbackToSheet] = useState(false);

  useEffect(() => {
    let active = true;

    async function loadFirstPage() {
      setLoading(true);
      setFallbackToSheet(false);
      setSourceNote('Loading Page 1 preview...');

      try {
        // 1. Check lightweight IndexedDB / memory thumbnail cache first (0 network bytes)
        const cached = await getCachedPdfThumbnail(doc.id);
        if (cached) {
          if (!active) return;
          setThumb(cached);
          setSourceNote('Page 1 thumbnail · Instant cache (no download)');
          setLoading(false);
          onThumbnailReady?.(doc.id, cached);
          return;
        }

        // 2. If no binary URL exists, fall back cleanly to Page 1 extracted sheet
        if (!doc.downloadUrl) {
          if (!active) return;
          setFallbackToSheet(true);
          setSourceNote('Page 1 text preview · Indexed content');
          setLoading(false);
          return;
        }

        // 3. Render only Page 1 via blob URL or partial HTTP range requests (disableAutoFetch: true)
        let rendered;
        try {
          rendered = await renderPdfFirstPageThumbnail({ url: doc.downloadUrl }, 760);
        } catch {
          if (doc.downloadUrl.startsWith('https://firebasestorage.googleapis.com/')) {
            const headers = await getAuthHeaders();
            const proxyUrl = `/api/documents/pdf-preview-proxy?url=${encodeURIComponent(doc.downloadUrl)}`;
            rendered = await renderPdfFirstPageThumbnail(
              { url: proxyUrl, httpHeaders: headers },
              760,
            );
          } else {
            throw new Error('Preview stream unavailable');
          }
        }

        const saved = await setCachedPdfThumbnail(doc.id, rendered);
        if (!active) return;
        setThumb(saved);
        setSourceNote('Page 1 rendered · Partial stream (no full download)');
        onThumbnailReady?.(doc.id, saved);
      } catch {
        if (!active) return;
        setFallbackToSheet(true);
        setSourceNote('Page 1 text preview · Indexed content');
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadFirstPage();
    return () => {
      active = false;
    };
  }, [doc.id, doc.downloadUrl, onThumbnailReady]);

  const pageOneText = (doc.extractedText || doc.previewSnippet || 'No preview text extracted for this PDF.')
    .slice(0, 2200)
    .trim();

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B] dark:text-slate-400">
        <div className="flex items-center gap-2 tabular-nums">
          <span className="font-semibold text-[#111827] dark:text-white">
            Page 1 {thumb?.pageCount || doc.pageCount ? `of ${thumb?.pageCount || doc.pageCount}` : ''}
          </span>
          <span aria-hidden="true">·</span>
          <span>{sourceNote}</span>
        </div>

        {thumb && !loading && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-[#111827] dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span>{expanded ? 'Fit View' : 'Actual Width'}</span>
          </button>
        )}
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 p-10 flex flex-col items-center justify-center gap-3 min-h-[280px]">
          <Loader2 className="w-6 h-6 text-[#2563EB] animate-spin" />
          <p className="text-xs font-medium text-[#64748B] dark:text-slate-400">
            Rendering first page without downloading full file...
          </p>
        </div>
      ) : thumb && !fallbackToSheet ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900/90 p-4 flex justify-center overflow-auto max-h-[52vh]">
          <img
            src={thumb.dataUrl}
            alt={`Page 1 preview of ${doc.name}`}
            referrerPolicy="no-referrer"
            className={`rounded-lg bg-white shadow-sm border border-slate-200 dark:border-slate-700 object-contain ${
              expanded ? 'w-full max-w-none' : 'max-h-[46vh] w-auto'
            }`}
          />
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900/80 p-4 sm:p-6">
          <div className="max-w-lg mx-auto bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 rounded-lg shadow-xs p-5 sm:p-7 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="w-4 h-4 text-[#2563EB] shrink-0" />
                <span className="text-xs font-semibold text-[#111827] dark:text-white truncate">
                  {doc.name}
                </span>
              </div>
              <span className="text-[11px] font-mono text-[#64748B] dark:text-slate-400 shrink-0">
                Page 1
              </span>
            </div>
            <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-700 dark:text-slate-300 max-h-[34vh] overflow-y-auto">
              {pageOneText}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

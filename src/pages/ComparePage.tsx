import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileDiff,
  FlaskConical,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { triggerBlobDownload } from '../lib/apiClient';
import {
  buildComparisonReportMarkdown,
  computeDocumentDiff,
  type WordSegment,
} from '../lib/compareEngine';
import {
  extractFileFast,
  UNIVERSAL_FILE_INPUT_ACCEPT,
} from '../lib/fastUpload';
import { formatBytes } from '../types/doxora';

interface ComparePageProps {
  initialDocId?: string;
}

const MAX_COMPARE_FILE_BYTES = 25 * 1024 * 1024; // 25 MB
const MAX_RENDERED_ALL_LINES = 1500;

function renderWordSegments(segments: WordSegment[] | undefined, fallbackText: string, mode: 'added' | 'removed') {
  if (!segments || segments.length === 0) {
    return fallbackText || '\u00A0';
  }
  return segments.map((seg, i) => {
    if (mode === 'added' && seg.added) {
      return (
        <mark
          key={i}
          className="bg-emerald-200/90 dark:bg-emerald-700/70 text-emerald-950 dark:text-emerald-50 rounded-xs px-0.5"
        >
          {seg.text}
        </mark>
      );
    }
    if (mode === 'removed' && seg.removed) {
      return (
        <mark
          key={i}
          className="bg-red-200/90 dark:bg-red-700/70 text-red-950 dark:text-red-50 rounded-xs px-0.5 line-through"
        >
          {seg.text}
        </mark>
      );
    }
    return <React.Fragment key={i}>{seg.text}</React.Fragment>;
  });
}

export function ComparePage({ initialDocId }: ComparePageProps) {
  const { documents, logActivity } = useAuth();

  const [leftDocId, setLeftDocId] = useState<string>('');
  const [rightDocId, setRightDocId] = useState<string>('');
  const [leftText, setLeftText] = useState<string>('');
  const [rightText, setRightText] = useState<string>('');
  const [leftLabel, setLeftLabel] = useState<string>('Document A (Baseline)');
  const [rightLabel, setRightLabel] = useState<string>('Document B (Revised)');
  const [leftTouched, setLeftTouched] = useState(false);
  const [rightTouched, setRightTouched] = useState(false);

  const [loadingSide, setLoadingSide] = useState<'left' | 'right' | null>(null);
  const [dragSide, setDragSide] = useState<'left' | 'right' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [compared, setCompared] = useState(false);
  const [viewMode, setViewMode] = useState<'side_by_side' | 'unified'>('side_by_side');
  const [changesOnly, setChangesOnly] = useState(false);
  const [ignoreWhitespace, setIgnoreWhitespace] = useState(true);
  const [ignoreCase, setIgnoreCase] = useState(false);
  const [smartPdfSentenceSplit, setSmartPdfSentenceSplit] = useState(true);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const leftFileRef = useRef<HTMLInputElement | null>(null);
  const rightFileRef = useRef<HTMLInputElement | null>(null);

  // Sync initial selection cleanly when documents load or initialDocId is passed
  useEffect(() => {
    if (documents.length === 0) return;

    if (initialDocId && !leftTouched) {
      const target = documents.find((d) => d.id === initialDocId);
      if (target) {
        setLeftDocId(target.id);
        setLeftLabel(target.name);
        setLeftText(target.extractedText || '');
        setLeftTouched(true);
        if (!rightTouched) {
          const other = documents.find((d) => d.id !== target.id);
          if (other) {
            setRightDocId(other.id);
            setRightLabel(other.name);
            setRightText(other.extractedText || '');
            setRightTouched(true);
          }
        }
        return;
      }
    }

    if (!leftTouched && !leftDocId && documents[0]) {
      setLeftDocId(documents[0].id);
      setLeftLabel(documents[0].name);
      setLeftText(documents[0].extractedText || '');
      setLeftTouched(true);
    }
    if (!rightTouched && !rightDocId && documents[1]) {
      setRightDocId(documents[1].id);
      setRightLabel(documents[1].name);
      setRightText(documents[1].extractedText || '');
      setRightTouched(true);
    }
  }, [documents, initialDocId, leftDocId, leftTouched, rightDocId, rightTouched]);

  const handleSelectLibraryDoc = (side: 'left' | 'right', docId: string) => {
    setError(null);
    setNotice(null);
    const found = documents.find((d) => d.id === docId);
    if (!found) {
      if (side === 'left') {
        setLeftDocId('');
        setLeftTouched(true);
      } else {
        setRightDocId('');
        setRightTouched(true);
      }
      return;
    }

    if (side === 'left') {
      setLeftDocId(found.id);
      setLeftLabel(found.name);
      setLeftText(found.extractedText || '');
      setLeftTouched(true);
    } else {
      setRightDocId(found.id);
      setRightLabel(found.name);
      setRightText(found.extractedText || '');
      setRightTouched(true);
    }

    if (!found.extractedText?.trim()) {
      setNotice(
        `"${found.name}" has no extracted text available to compare. Try uploading a text-based PDF, DOCX, CSV, Excel, or TXT file, or paste text directly.`,
      );
    }
    setCompared(false);
  };

  const handleUploadSide = useCallback(
    async (side: 'left' | 'right', files: FileList | File[] | null) => {
      if (!files || files.length === 0) return;
      const file = files[0];

      setError(null);
      setNotice(null);

      if (file.size === 0) {
        setError(`"${file.name}" is empty (0 bytes) and cannot be compared.`);
        return;
      }
      if (file.size > MAX_COMPARE_FILE_BYTES) {
        setError(
          `"${file.name}" (${formatBytes(file.size)}) exceeds the 25 MB comparison file limit.`,
        );
        return;
      }

      setLoadingSide(side);
      try {
        const res = await extractFileFast(file, { renderPdfThumb: false });
        const extracted = res.extractedText || '';

        if (side === 'left') {
          setLeftDocId('');
          setLeftText(extracted);
          setLeftLabel(file.name);
          setLeftTouched(true);
        } else {
          setRightDocId('');
          setRightText(extracted);
          setRightLabel(file.name);
          setRightTouched(true);
        }

        if (!extracted.trim()) {
          setNotice(
            `Loaded "${file.name}", but no readable text was detected. If it is a scanned PDF or image without OCR text, paste text manually or try a clearer file.`,
          );
        } else {
          setNotice(`Extracted ${extracted.length.toLocaleString()} characters from "${file.name}".`);
        }
        setCompared(false);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : `Unable to read "${file.name}" for comparison.`,
        );
      } finally {
        setLoadingSide(null);
        if (side === 'left' && leftFileRef.current) leftFileRef.current.value = '';
        if (side === 'right' && rightFileRef.current) rightFileRef.current.value = '';
      }
    },
    [],
  );

  const handleSwapSides = () => {
    setError(null);
    setNotice(null);
    setLeftDocId(rightDocId);
    setRightDocId(leftDocId);
    setLeftText(rightText);
    setRightText(leftText);
    setLeftLabel(rightLabel === 'Document B (Revised)' ? 'Document A (Baseline)' : rightLabel);
    setRightLabel(leftLabel === 'Document A (Baseline)' ? 'Document B (Revised)' : leftLabel);
    setLeftTouched(true);
    setRightTouched(true);
  };

  const handleClearSide = (side: 'left' | 'right') => {
    setError(null);
    setNotice(null);
    if (side === 'left') {
      setLeftDocId('');
      setLeftText('');
      setLeftLabel('Document A (Baseline)');
      setLeftTouched(true);
    } else {
      setRightDocId('');
      setRightText('');
      setRightLabel('Document B (Revised)');
      setRightTouched(true);
    }
    setCompared(false);
  };

  const handleResetAll = () => {
    setError(null);
    setNotice(null);
    setLeftDocId('');
    setRightDocId('');
    setLeftText('');
    setRightText('');
    setLeftLabel('Document A (Baseline)');
    setRightLabel('Document B (Revised)');
    setLeftTouched(true);
    setRightTouched(true);
    setCompared(false);
  };

  const diffResult = useMemo(() => {
    if (!compared) return null;
    try {
      return computeDocumentDiff(leftText, rightText, {
        ignoreWhitespace,
        ignoreCase,
        smartPdfSentenceSplit,
      });
    } catch {
      return null;
    }
  }, [compared, ignoreCase, ignoreWhitespace, leftText, rightText, smartPdfSentenceSplit]);

  const displayedUnifiedLines = useMemo(() => {
    if (!diffResult) return [];
    const list = changesOnly
      ? diffResult.unifiedLines.filter((l) => l.type !== 'unchanged')
      : diffResult.unifiedLines;
    return list.slice(0, MAX_RENDERED_ALL_LINES);
  }, [changesOnly, diffResult]);

  const displayedSideRows = useMemo(() => {
    if (!diffResult) return [];
    const list = changesOnly
      ? diffResult.sideBySideRows.filter((r) => r.rowType !== 'unchanged')
      : diffResult.sideBySideRows;
    return list.slice(0, MAX_RENDERED_ALL_LINES);
  }, [changesOnly, diffResult]);

  const totalViewCount = diffResult
    ? viewMode === 'side_by_side'
      ? changesOnly
        ? diffResult.sideBySideRows.filter((r) => r.rowType !== 'unchanged').length
        : diffResult.sideBySideRows.length
      : changesOnly
        ? diffResult.unifiedLines.filter((l) => l.type !== 'unchanged').length
        : diffResult.unifiedLines.length
    : 0;

  const handleRunCompare = () => {
    setError(null);
    setNotice(null);
    if (!leftText.trim() && !rightText.trim()) {
      setError('Add text or upload a file in Document A or Document B before comparing.');
      return;
    }
    setCompared(true);
    // Activity logging must never block or throw an error during document comparison
    void logActivity(
      'compare',
      `Compared ${leftLabel} vs ${rightLabel}`.slice(0, 200),
      leftDocId || rightDocId || '',
      `${leftLabel} vs ${rightLabel}`.slice(0, 255),
    ).catch(() => undefined);
  };

  const handleDownloadReport = () => {
    if (!diffResult) return;
    const md = buildComparisonReportMarkdown({
      leftLabel,
      rightLabel,
      result: diffResult,
    });
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    triggerBlobDownload(blob, 'doxora_comparison_report.md');
  };

  const handleCopySummary = async () => {
    if (!diffResult) return;
    const summary = [
      `Comparison: ${leftLabel} vs ${rightLabel}`,
      `Similarity: ${diffResult.similarityPct}%`,
      `Added lines: +${diffResult.addedLines}`,
      `Removed lines: -${diffResult.removedLines}`,
      `Unchanged lines: ${diffResult.unchangedLines}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(summary);
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 1800);
    } catch {
      setError('Clipboard access was blocked by your browser.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Inputs Card */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-[#2563EB] dark:text-[#60A5FA] flex items-center justify-center shrink-0">
              <FileDiff className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-lg font-bold text-[#111827] dark:text-white">
                  Document Comparison
                </h1>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-[11px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                  <FlaskConical className="w-3 h-3" />
                  <span>Beta</span>
                </span>
              </div>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Compare PDF, DOCX, TXT, CSV, Excel, or image files side by side with inline word
                highlighting and downloadable diff reports.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleSwapSides}
              disabled={!leftText && !rightText}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 text-[#111827] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>Swap A ↔ B</span>
            </button>

            <button
              type="button"
              onClick={handleResetAll}
              disabled={!leftText && !rightText && !compared}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 text-[#64748B] dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>

            <button
              type="button"
              disabled={loadingSide !== null || (!leftText.trim() && !rightText.trim())}
              onClick={handleRunCompare}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] disabled:opacity-40 cursor-pointer whitespace-nowrap"
            >
              <FileDiff className="w-4 h-4" />
              <span>Compare Documents</span>
            </button>
          </div>
        </div>

        {/* Comparison Options Bar */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 text-xs text-[#64748B] dark:text-slate-300">
          <span className="font-semibold text-[#111827] dark:text-white">Compare Options:</span>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={ignoreWhitespace}
              onChange={(e) => setIgnoreWhitespace(e.target.checked)}
              className="rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
            />
            <span>Ignore whitespace changes</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={ignoreCase}
              onChange={(e) => setIgnoreCase(e.target.checked)}
              className="rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
            />
            <span>Ignore letter case</span>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={smartPdfSentenceSplit}
              onChange={(e) => setSmartPdfSentenceSplit(e.target.checked)}
              className="rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
            />
            <span>Smart sentence split for long PDF pages</span>
          </label>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-700 dark:text-red-300"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => setError(null)}
              aria-label="Dismiss error"
              className="p-0.5 rounded hover:bg-red-100 dark:hover:bg-red-900/50 shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {notice && !error && (
          <div className="flex items-start justify-between gap-3 rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 px-4 py-3 text-xs text-blue-900 dark:text-blue-200">
            <span>{notice}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss notice"
              className="p-0.5 rounded hover:bg-blue-100 dark:hover:bg-blue-900/50 shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Document A & B Panels */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Left Source */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragSide('left');
            }}
            onDragLeave={() => setDragSide((prev) => (prev === 'left' ? null : prev))}
            onDrop={(e) => {
              e.preventDefault();
              setDragSide(null);
              void handleUploadSide('left', e.dataTransfer.files);
            }}
            className={`rounded-xl border p-3.5 space-y-2.5 transition-colors ${
              dragSide === 'left'
                ? 'border-[#2563EB] bg-blue-50/50 dark:bg-blue-950/20'
                : 'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/30'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-xs font-semibold text-[#111827] dark:text-white block truncate">
                  Document A · {leftLabel}
                </span>
                <span className="text-[11px] text-[#64748B] dark:text-slate-400">
                  {leftText ? `${leftText.length.toLocaleString()} chars` : 'Empty · Drop a file or paste text'}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:border-[#2563EB] cursor-pointer">
                  {loadingSide === 'left' ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>{loadingSide === 'left' ? 'Reading...' : 'Upload File'}</span>
                  <input
                    ref={leftFileRef}
                    type="file"
                    accept={UNIVERSAL_FILE_INPUT_ACCEPT}
                    onChange={(e) => void handleUploadSide('left', e.target.files)}
                    className="hidden"
                  />
                </label>
                {leftText && (
                  <button
                    type="button"
                    onClick={() => handleClearSide('left')}
                    title="Clear Document A"
                    aria-label="Clear Document A"
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {documents.length > 0 && (
              <select
                value={leftDocId}
                onChange={(e) => handleSelectLibraryDoc('left', e.target.value)}
                aria-label="Pick Document A from Library"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white"
              >
                <option value="">Pick from Document Library...</option>
                {documents.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.fileExt.toUpperCase()})
                  </option>
                ))}
              </select>
            )}

            <textarea
              rows={8}
              value={leftText}
              onChange={(e) => {
                setLeftDocId('');
                setLeftText(e.target.value);
                if (!leftTouched || leftLabel === 'Document A (Baseline)') {
                  setLeftLabel('Pasted Text A');
                }
                setLeftTouched(true);
                setCompared(false);
              }}
              placeholder="Drop a file here, pick from your Document Library, or paste baseline text..."
              className="w-full p-3 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
          </div>

          {/* Right Source */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragSide('right');
            }}
            onDragLeave={() => setDragSide((prev) => (prev === 'right' ? null : prev))}
            onDrop={(e) => {
              e.preventDefault();
              setDragSide(null);
              void handleUploadSide('right', e.dataTransfer.files);
            }}
            className={`rounded-xl border p-3.5 space-y-2.5 transition-colors ${
              dragSide === 'right'
                ? 'border-[#2563EB] bg-blue-50/50 dark:bg-blue-950/20'
                : 'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/30'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-xs font-semibold text-[#111827] dark:text-white block truncate">
                  Document B · {rightLabel}
                </span>
                <span className="text-[11px] text-[#64748B] dark:text-slate-400">
                  {rightText ? `${rightText.length.toLocaleString()} chars` : 'Empty · Drop a file or paste text'}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-[#2563EB] dark:text-[#60A5FA] hover:border-[#2563EB] cursor-pointer">
                  {loadingSide === 'right' ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>{loadingSide === 'right' ? 'Reading...' : 'Upload File'}</span>
                  <input
                    ref={rightFileRef}
                    type="file"
                    accept={UNIVERSAL_FILE_INPUT_ACCEPT}
                    onChange={(e) => void handleUploadSide('right', e.target.files)}
                    className="hidden"
                  />
                </label>
                {rightText && (
                  <button
                    type="button"
                    onClick={() => handleClearSide('right')}
                    title="Clear Document B"
                    aria-label="Clear Document B"
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-400 hover:text-red-600 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {documents.length > 0 && (
              <select
                value={rightDocId}
                onChange={(e) => handleSelectLibraryDoc('right', e.target.value)}
                aria-label="Pick Document B from Library"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white"
              >
                <option value="">Pick from Document Library...</option>
                {documents.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.fileExt.toUpperCase()})
                  </option>
                ))}
              </select>
            )}

            <textarea
              rows={8}
              value={rightText}
              onChange={(e) => {
                setRightDocId('');
                setRightText(e.target.value);
                if (!rightTouched || rightLabel === 'Document B (Revised)') {
                  setRightLabel('Pasted Text B');
                }
                setRightTouched(true);
                setCompared(false);
              }}
              placeholder="Drop a file here, pick from your Document Library, or paste revised text..."
              className="w-full p-3 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
            />
          </div>
        </div>
      </div>

      {/* Diff Results */}
      {diffResult && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[#111827] dark:text-white">
                {leftLabel} vs {rightLabel}
              </p>
              <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
                <span className="font-semibold text-[#2563EB] dark:text-[#60A5FA]">
                  {diffResult.similarityPct}% match
                </span>
                <span className="text-emerald-600 dark:text-emerald-400">
                  +{diffResult.addedLines} added
                </span>
                <span className="text-red-600 dark:text-red-400">
                  -{diffResult.removedLines} removed
                </span>
                <span className="text-[#64748B] dark:text-slate-400">
                  {diffResult.unchangedLines} unchanged
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => setViewMode('side_by_side')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                    viewMode === 'side_by_side'
                      ? 'bg-white dark:bg-slate-800 text-[#111827] dark:text-white shadow-xs'
                      : 'text-[#64748B] dark:text-slate-400'
                  }`}
                >
                  Side-by-Side
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('unified')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                    viewMode === 'unified'
                      ? 'bg-white dark:bg-slate-800 text-[#111827] dark:text-white shadow-xs'
                      : 'text-[#64748B] dark:text-slate-400'
                  }`}
                >
                  Unified
                </button>
              </div>

              <button
                type="button"
                onClick={() => setChangesOnly((v) => !v)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                  changesOnly
                    ? 'border-[#2563EB] bg-blue-50 dark:bg-blue-950/40 text-[#2563EB] dark:text-[#60A5FA]'
                    : 'border-slate-200 dark:border-slate-700 text-[#64748B] dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {changesOnly ? 'Showing Changes Only' : 'Changes Only'}
              </button>

              <button
                type="button"
                onClick={handleCopySummary}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-[#111827] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                {copiedSummary ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedSummary ? 'Copied' : 'Copy Summary'}</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadReport}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Report</span>
              </button>
            </div>
          </div>

          {(diffResult.truncatedWarning || diffResult.fallbackNotice) && (
            <div className="px-6 py-2.5 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-200 space-y-0.5">
              {diffResult.truncatedWarning && <p>{diffResult.truncatedWarning}</p>}
              {diffResult.fallbackNotice && <p>{diffResult.fallbackNotice}</p>}
            </div>
          )}

          {diffResult.isIdentical ? (
            <div className="p-10 text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto" />
              <p className="text-sm font-semibold text-[#111827] dark:text-white">
                Both documents match completely
              </p>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                No additions or removals were found under your current comparison options.
              </p>
            </div>
          ) : viewMode === 'side_by_side' ? (
            <div className="overflow-x-auto max-h-[560px] overflow-y-auto">
              <div className="min-w-[680px] divide-y divide-slate-100 dark:divide-slate-800/80 font-mono text-xs">
                <div className="grid grid-cols-2 bg-slate-50 dark:bg-slate-900/90 sticky top-0 z-10 border-b border-slate-200 dark:border-slate-800 text-[11px] font-sans font-semibold text-[#64748B] dark:text-slate-400">
                  <div className="px-4 py-2 border-r border-slate-200 dark:border-slate-800 truncate">
                    A · {leftLabel}
                  </div>
                  <div className="px-4 py-2 truncate">B · {rightLabel}</div>
                </div>

                {displayedSideRows.map((row) => {
                  const leftChanged = row.rowType === 'removed' || row.rowType === 'modified';
                  const rightChanged = row.rowType === 'added' || row.rowType === 'modified';

                  return (
                    <div key={row.index} className="grid grid-cols-2">
                      {/* Left Cell */}
                      <div
                        className={`flex items-start gap-2.5 px-3 py-1.5 border-r border-slate-200 dark:border-slate-800 ${
                          leftChanged
                            ? 'bg-red-50/80 dark:bg-red-950/35 text-red-900 dark:text-red-200'
                            : row.rowType === 'added'
                              ? 'bg-slate-50/50 dark:bg-slate-900/40 text-slate-400'
                              : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <span className="w-8 text-right select-none text-[11px] text-slate-400 tabular-nums shrink-0">
                          {row.leftLineNum ?? ''}
                        </span>
                        <span className="w-3 select-none font-bold shrink-0">
                          {leftChanged ? '-' : ''}
                        </span>
                        <span className="whitespace-pre-wrap break-words min-w-0 flex-1">
                          {row.rowType === 'modified'
                            ? renderWordSegments(row.leftSegments, row.leftText, 'removed')
                            : row.leftText || '\u00A0'}
                        </span>
                      </div>

                      {/* Right Cell */}
                      <div
                        className={`flex items-start gap-2.5 px-3 py-1.5 ${
                          rightChanged
                            ? 'bg-emerald-50/80 dark:bg-emerald-950/35 text-emerald-900 dark:text-emerald-200'
                            : row.rowType === 'removed'
                              ? 'bg-slate-50/50 dark:bg-slate-900/40 text-slate-400'
                              : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <span className="w-8 text-right select-none text-[11px] text-slate-400 tabular-nums shrink-0">
                          {row.rightLineNum ?? ''}
                        </span>
                        <span className="w-3 select-none font-bold shrink-0">
                          {rightChanged ? '+' : ''}
                        </span>
                        <span className="whitespace-pre-wrap break-words min-w-0 flex-1">
                          {row.rowType === 'modified'
                            ? renderWordSegments(row.rightSegments, row.rightText, 'added')
                            : row.rightText || '\u00A0'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="p-3 overflow-x-auto font-mono text-xs leading-relaxed space-y-0.5 max-h-[560px] overflow-y-auto">
              {displayedUnifiedLines.map((line) => (
                <div
                  key={line.index}
                  className={`flex items-start gap-2.5 px-3 py-1 rounded ${
                    line.type === 'added'
                      ? 'bg-emerald-50 dark:bg-emerald-950/45 text-emerald-900 dark:text-emerald-200'
                      : line.type === 'removed'
                        ? 'bg-red-50 dark:bg-red-950/45 text-red-900 dark:text-red-200'
                        : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <span className="w-8 text-right select-none text-[11px] text-slate-400 tabular-nums shrink-0">
                    {line.leftLineNum ?? ''}
                  </span>
                  <span className="w-8 text-right select-none text-[11px] text-slate-400 tabular-nums shrink-0">
                    {line.rightLineNum ?? ''}
                  </span>
                  <span className="w-3 select-none font-bold shrink-0">
                    {line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' '}
                  </span>
                  <span className="whitespace-pre-wrap break-words min-w-0 flex-1">
                    {line.segments
                      ? renderWordSegments(
                          line.segments,
                          line.text,
                          line.type === 'added' ? 'added' : 'removed',
                        )
                      : line.text || '\u00A0'}
                  </span>
                </div>
              ))}
            </div>
          )}

          {totalViewCount > MAX_RENDERED_ALL_LINES && (
            <div className="px-6 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-xs text-[#64748B] dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
              <span>
                Displaying first {MAX_RENDERED_ALL_LINES.toLocaleString()} of{' '}
                {totalViewCount.toLocaleString()} rows.
              </span>
              {!changesOnly && (
                <button
                  type="button"
                  onClick={() => setChangesOnly(true)}
                  className="font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
                >
                  Switch to Changes Only
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

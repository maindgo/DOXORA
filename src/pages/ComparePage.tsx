import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  FileDiff,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  UnfoldVertical,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { triggerBlobDownload } from '../lib/apiClient';
import {
  buildComparisonPlainTextDiff,
  buildComparisonReportCsv,
  buildComparisonReportMarkdown,
  computeDocumentDiff,
  countWords,
  type SideBySideDiffRow,
  type UnifiedDiffLine,
  type WordSegment,
} from '../lib/compareEngine';
import {
  generateComparisonDocxBlob,
  generateComparisonPdfBytes,
} from '../lib/comparePdfExport';
import {
  EXTRA_TEXT_INPUT_ACCEPT,
  extractAnyTextDocument,
  formatAppError,
} from '../lib/appErrors';
import { formatBytes } from '../types/doxora';

interface ComparePageProps {
  initialDocId?: string;
}

type LineFilterMode = 'all' | 'changes' | 'modified' | 'added' | 'removed';

const MAX_COMPARE_FILE_BYTES = 25 * 1024 * 1024; // 25 MB
const MAX_RENDERED_ALL_LINES = 2000;
const COLLAPSE_MIN_RUN = 7;
const COLLAPSE_CONTEXT_KEEP = 2;

const SAMPLE_DOC_A = `DOXORA SERVICE AGREEMENT — v1.0
Effective Date: January 15, 2026

1. Scope of Services
Provider agrees to deliver cloud document indexing and compliance archiving for up to 5,000 files per month.
Support hours are Monday through Friday, 9:00 AM to 5:00 PM IST.

2. Payment Terms
Client shall pay a monthly subscription fee of INR 12,000 within 15 days of invoice date.
Late payments incur a 1.5% monthly service charge.

3. Confidentiality
Both parties agree to keep proprietary technical specifications confidential for 2 years after termination.

4. Termination
Either party may terminate this agreement with 30 days written notice.`;

const SAMPLE_DOC_B = `DOXORA SERVICE AGREEMENT — v2.1
Effective Date: March 01, 2026

1. Scope of Services
Provider agrees to deliver cloud document indexing, OCR extraction, and compliance archiving for up to 25,000 files per month.
Support hours are Monday through Saturday, 8:00 AM to 8:00 PM IST.
Priority onboarding and dedicated Slack support are included at no extra charge.

2. Payment Terms
Client shall pay a monthly subscription fee of INR 14,500 within 30 days of invoice date.

3. Confidentiality
Both parties agree to keep proprietary technical specifications confidential for 3 years after termination.

4. Termination
Either party may terminate this agreement with 60 days written notice.`;

function renderWordSegments(
  segments: WordSegment[] | undefined,
  fallbackText: string,
  mode: 'added' | 'removed',
) {
  if (!segments || segments.length === 0) {
    return fallbackText || '\u00A0';
  }
  return segments.map((seg, i) => {
    if (mode === 'added' && seg.added) {
      return (
        <mark
          key={i}
          className="bg-emerald-200/95 dark:bg-emerald-700/75 text-emerald-950 dark:text-emerald-50 rounded-xs px-0.5 font-medium"
        >
          {seg.text}
        </mark>
      );
    }
    if (mode === 'removed' && seg.removed) {
      return (
        <mark
          key={i}
          className="bg-red-200/95 dark:bg-red-700/75 text-red-950 dark:text-red-50 rounded-xs px-0.5 line-through"
        >
          {seg.text}
        </mark>
      );
    }
    return <React.Fragment key={i}>{seg.text}</React.Fragment>;
  });
}

function buildSafeBaseFilename(leftLabel: string, rightLabel: string): string {
  const clean = (s: string) =>
    s
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 24);
  const a = clean(leftLabel) || 'doc_a';
  const b = clean(rightLabel) || 'doc_b';
  return `doxora_compare_${a}_vs_${b}`;
}

type CollapsedChunk<T> =
  | { kind: 'item'; item: T }
  | { kind: 'collapsed'; key: string; count: number; items: T[]; startLine: number | null; endLine: number | null };

function collapseUnchangedRuns<T extends { leftLineNum: number | null }>(
  items: T[],
  isUnchanged: (item: T) => boolean,
  expandedKeys: Set<string>,
  enabled: boolean,
): CollapsedChunk<T>[] {
  if (!enabled || items.length === 0) {
    return items.map((item) => ({ kind: 'item', item }));
  }

  const out: CollapsedChunk<T>[] = [];
  let idx = 0;

  while (idx < items.length) {
    if (!isUnchanged(items[idx])) {
      out.push({ kind: 'item', item: items[idx] });
      idx += 1;
      continue;
    }

    let runEnd = idx;
    while (runEnd < items.length && isUnchanged(items[runEnd])) {
      runEnd += 1;
    }

    const runLength = runEnd - idx;
    const atStart = idx === 0;
    const atEnd = runEnd === items.length;
    const leadKeep = atStart ? 0 : COLLAPSE_CONTEXT_KEEP;
    const tailKeep = atEnd ? 0 : COLLAPSE_CONTEXT_KEEP;
    const hiddenCount = runLength - leadKeep - tailKeep;

    if (runLength < COLLAPSE_MIN_RUN || hiddenCount < 3) {
      for (let k = idx; k < runEnd; k += 1) {
        out.push({ kind: 'item', item: items[k] });
      }
    } else {
      for (let k = idx; k < idx + leadKeep; k += 1) {
        out.push({ kind: 'item', item: items[k] });
      }

      const hiddenStart = idx + leadKeep;
      const hiddenEnd = runEnd - tailKeep;
      const hiddenItems = items.slice(hiddenStart, hiddenEnd);
      const chunkKey = `fold_${hiddenStart}_${hiddenEnd}`;

      if (expandedKeys.has(chunkKey)) {
        for (const h of hiddenItems) {
          out.push({ kind: 'item', item: h });
        }
      } else {
        out.push({
          kind: 'collapsed',
          key: chunkKey,
          count: hiddenItems.length,
          items: hiddenItems,
          startLine: hiddenItems[0]?.leftLineNum ?? null,
          endLine: hiddenItems[hiddenItems.length - 1]?.leftLineNum ?? null,
        });
      }

      for (let k = hiddenEnd; k < runEnd; k += 1) {
        out.push({ kind: 'item', item: items[k] });
      }
    }

    idx = runEnd;
  }

  return out;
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
  const [sourcesCollapsed, setSourcesCollapsed] = useState(false);
  const [viewMode, setViewMode] = useState<'side_by_side' | 'unified'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'unified' : 'side_by_side',
  );
  const [lineFilter, setLineFilter] = useState<LineFilterMode>('all');
  const [collapseContext, setCollapseContext] = useState(true);
  const [expandedFoldKeys, setExpandedFoldKeys] = useState<Set<string>>(() => new Set());
  const [diffSearch, setDiffSearch] = useState('');
  const [activeChangeCursor, setActiveChangeCursor] = useState<number>(0);

  const [ignoreWhitespace, setIgnoreWhitespace] = useState(true);
  const [ignoreCase, setIgnoreCase] = useState(false);
  const [smartPdfSentenceSplit, setSmartPdfSentenceSplit] = useState(true);

  const [copiedType, setCopiedType] = useState<'summary' | 'diff' | null>(null);
  const [exportingType, setExportingType] = useState<string | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);

  const leftFileRef = useRef<HTMLInputElement | null>(null);
  const rightFileRef = useRef<HTMLInputElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const diffContainerRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  // Close export dropdown on outside click/touch
  useEffect(() => {
    if (!exportMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [exportMenuOpen]);

  const scrollDiffIntoView = () => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        diffContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
  };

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
        if (!target.extractedText?.trim()) {
          setNotice(
            `"${target.name}" has no selectable text available to compare. Upload a text-based PDF, DOCX, TXT, or MD file, or paste text directly.`,
          );
        }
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
        const res = await extractAnyTextDocument(file);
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
          formatAppError(err, `Unable to read "${file.name}" for comparison.`),
        );
      } finally {
        setLoadingSide(null);
        if (side === 'left' && leftFileRef.current) leftFileRef.current.value = '';
        if (side === 'right' && rightFileRef.current) rightFileRef.current.value = '';
      }
    },
    [],
  );

  const handleTextareaPaste = (side: 'left' | 'right', e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i += 1) {
      if (items[i].kind === 'file') {
        const file = items[i].getAsFile();
        if (file) {
          e.preventDefault();
          void handleUploadSide(side, [file]);
          return;
        }
      }
    }
  };

  const handleLoadSampleDocs = () => {
    setError(null);
    setNotice('Loaded sample Service Agreement v1.0 and v2.1 to preview line-by-line comparison.');
    setLeftDocId('');
    setRightDocId('');
    setLeftLabel('Agreement_v1.0.txt');
    setRightLabel('Agreement_v2.1.txt');
    setLeftText(SAMPLE_DOC_A);
    setRightText(SAMPLE_DOC_B);
    setLeftTouched(true);
    setRightTouched(true);
    setExpandedFoldKeys(new Set());
    setActiveChangeCursor(0);
    setCompared(true);
    setSourcesCollapsed(true);
    scrollDiffIntoView();
  };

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
    setExpandedFoldKeys(new Set());
    setActiveChangeCursor(0);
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
    setSourcesCollapsed(false);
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
    setSourcesCollapsed(false);
    setDiffSearch('');
    setLineFilter('all');
    setExpandedFoldKeys(new Set());
  };

  const diffOptions = useMemo(
    () => ({
      ignoreWhitespace,
      ignoreCase,
      smartPdfSentenceSplit,
    }),
    [ignoreCase, ignoreWhitespace, smartPdfSentenceSplit],
  );

  const diffResult = useMemo(() => {
    if (!compared) return null;
    try {
      return computeDocumentDiff(leftText, rightText, diffOptions);
    } catch {
      return null;
    }
  }, [compared, diffOptions, leftText, rightText]);

  const normalizedSearch = diffSearch.trim().toLowerCase();

  const filteredSideRows = useMemo(() => {
    if (!diffResult) return [];
    return diffResult.sideBySideRows.filter((row) => {
      if (lineFilter === 'changes' && row.rowType === 'unchanged') return false;
      if (lineFilter === 'modified' && row.rowType !== 'modified') return false;
      if (lineFilter === 'added' && row.rowType !== 'added') return false;
      if (lineFilter === 'removed' && row.rowType !== 'removed') return false;
      if (normalizedSearch) {
        const matchLeft = row.leftText.toLowerCase().includes(normalizedSearch);
        const matchRight = row.rightText.toLowerCase().includes(normalizedSearch);
        if (!matchLeft && !matchRight) return false;
      }
      return true;
    });
  }, [diffResult, lineFilter, normalizedSearch]);

  const filteredUnifiedLines = useMemo(() => {
    if (!diffResult) return [];
    return diffResult.unifiedLines.filter((line) => {
      if (lineFilter === 'changes' && line.type === 'unchanged') return false;
      if (lineFilter === 'modified' && !line.isModifiedPair) return false;
      if (lineFilter === 'added' && (line.type !== 'added' || line.isModifiedPair)) return false;
      if (lineFilter === 'removed' && (line.type !== 'removed' || line.isModifiedPair)) return false;
      if (normalizedSearch && !line.text.toLowerCase().includes(normalizedSearch)) {
        return false;
      }
      return true;
    });
  }, [diffResult, lineFilter, normalizedSearch]);

  const shouldCollapseUnchanged =
    collapseContext && lineFilter === 'all' && !normalizedSearch;

  const allSideChunks = useMemo(
    () =>
      collapseUnchangedRuns<SideBySideDiffRow>(
        filteredSideRows,
        (r) => r.rowType === 'unchanged',
        expandedFoldKeys,
        shouldCollapseUnchanged,
      ),
    [filteredSideRows, expandedFoldKeys, shouldCollapseUnchanged],
  );

  const allUnifiedChunks = useMemo(
    () =>
      collapseUnchangedRuns<UnifiedDiffLine>(
        filteredUnifiedLines,
        (l) => l.type === 'unchanged',
        expandedFoldKeys,
        shouldCollapseUnchanged,
      ),
    [filteredUnifiedLines, expandedFoldKeys, shouldCollapseUnchanged],
  );

  const sideChunks = useMemo(
    () => allSideChunks.slice(0, MAX_RENDERED_ALL_LINES),
    [allSideChunks],
  );

  const unifiedChunks = useMemo(
    () => allUnifiedChunks.slice(0, MAX_RENDERED_ALL_LINES),
    [allUnifiedChunks],
  );

  const activeChunkCount =
    viewMode === 'side_by_side' ? allSideChunks.length : allUnifiedChunks.length;

  // Ordered list of changed row indices for Prev / Next Change navigation
  const changeAnchorIndices = useMemo(() => {
    if (viewMode === 'side_by_side') {
      return sideChunks
        .filter((c): c is { kind: 'item'; item: SideBySideDiffRow } => c.kind === 'item' && c.item.rowType !== 'unchanged')
        .map((c) => c.item.index);
    }
    return unifiedChunks
      .filter((c): c is { kind: 'item'; item: UnifiedDiffLine } => c.kind === 'item' && c.item.type !== 'unchanged')
      .map((c) => c.item.index);
  }, [sideChunks, unifiedChunks, viewMode]);

  const safeActiveCursor =
    changeAnchorIndices.length > 0
      ? Math.min(activeChangeCursor, changeAnchorIndices.length - 1)
      : 0;

  const activeRowIndex =
    changeAnchorIndices.length > 0 ? changeAnchorIndices[safeActiveCursor] : null;

  const jumpToChange = (direction: 'prev' | 'next') => {
    if (changeAnchorIndices.length === 0) return;
    const nextCursor =
      direction === 'next'
        ? (safeActiveCursor + 1) % changeAnchorIndices.length
        : (safeActiveCursor - 1 + changeAnchorIndices.length) % changeAnchorIndices.length;
    setActiveChangeCursor(nextCursor);
    const targetRowIdx = changeAnchorIndices[nextCursor];
    const el = rowRefs.current.get(targetRowIdx);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const totalViewCount =
    viewMode === 'side_by_side' ? filteredSideRows.length : filteredUnifiedLines.length;

  const handleRunCompare = () => {
    setError(null);
    setNotice(null);
    if (!leftText.trim() && !rightText.trim()) {
      setError('Add text or upload a file in Document A or Document B before comparing.');
      return;
    }
    setExpandedFoldKeys(new Set());
    setActiveChangeCursor(0);
    setCompared(true);
    setSourcesCollapsed(true);
    scrollDiffIntoView();

    void logActivity(
      'compare',
      `Compared ${leftLabel} vs ${rightLabel}`.slice(0, 200),
      leftDocId || rightDocId || '',
      `${leftLabel} vs ${rightLabel}`.slice(0, 255),
    ).catch(() => undefined);
  };

  const handleExportPdf = async (changesOnlyReport: boolean) => {
    if (!diffResult) return;
    const tag = changesOnlyReport ? 'pdf_changes' : 'pdf_full';
    setExportingType(tag);
    setExportMenuOpen(false);
    setError(null);
    try {
      const pdfBytes = await generateComparisonPdfBytes({
        leftLabel,
        rightLabel,
        result: diffResult,
        options: diffOptions,
        changesOnly: changesOnlyReport,
      });
      const safeBytes = new Uint8Array(pdfBytes.byteLength);
      safeBytes.set(pdfBytes);
      const blob = new Blob([safeBytes], { type: 'application/pdf' });
      const baseName = buildSafeBaseFilename(leftLabel, rightLabel);
      triggerBlobDownload(
        blob,
        `${baseName}${changesOnlyReport ? '_changes' : '_full'}.pdf`,
      );
      setNotice(
        `Exported ${changesOnlyReport ? 'Changes Only' : 'Full Line-by-Line'} PDF comparison report.`,
      );
    } catch (err) {
      setError(formatAppError(err, 'Unable to generate PDF comparison report.'));
    } finally {
      setExportingType(null);
    }
  };

  const handleExportDocx = async () => {
    if (!diffResult) return;
    setExportingType('docx');
    setExportMenuOpen(false);
    setError(null);
    try {
      const changesOnlyScope = lineFilter === 'changes';
      const blob = await generateComparisonDocxBlob({
        leftLabel,
        rightLabel,
        result: diffResult,
        changesOnly: changesOnlyScope,
      });
      triggerBlobDownload(blob, `${buildSafeBaseFilename(leftLabel, rightLabel)}.docx`);
      setNotice('Exported Word (.docx) comparison report.');
    } catch (err) {
      setError(formatAppError(err, 'Unable to generate Word comparison report.'));
    } finally {
      setExportingType(null);
    }
  };

  const handleExportCsv = () => {
    if (!diffResult) return;
    setExportMenuOpen(false);
    const csv = buildComparisonReportCsv({
      leftLabel,
      rightLabel,
      result: diffResult,
      includeUnchanged: lineFilter === 'all',
    });
    const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' });
    triggerBlobDownload(blob, `${buildSafeBaseFilename(leftLabel, rightLabel)}.csv`);
  };

  const handleExportMarkdown = () => {
    if (!diffResult) return;
    setExportMenuOpen(false);
    const md = buildComparisonReportMarkdown({
      leftLabel,
      rightLabel,
      result: diffResult,
    });
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    triggerBlobDownload(blob, `${buildSafeBaseFilename(leftLabel, rightLabel)}.md`);
  };

  const handleExportPlainText = () => {
    if (!diffResult) return;
    setExportMenuOpen(false);
    const txt = buildComparisonPlainTextDiff({
      leftLabel,
      rightLabel,
      result: diffResult,
    });
    const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
    triggerBlobDownload(blob, `${buildSafeBaseFilename(leftLabel, rightLabel)}.txt`);
  };

  const handleCopyText = async (mode: 'summary' | 'diff') => {
    if (!diffResult) return;
    setExportMenuOpen(false);
    const payload =
      mode === 'summary'
        ? [
            `Comparison: ${leftLabel} vs ${rightLabel}`,
            `Similarity: ${diffResult.similarityPct}%`,
            `Modified lines: ~${diffResult.modifiedLines}`,
            `Added lines: +${diffResult.pureAddedLines}`,
            `Removed lines: -${diffResult.pureRemovedLines}`,
            `Unchanged lines: ${diffResult.unchangedLines}`,
          ].join('\n')
        : buildComparisonPlainTextDiff({
            leftLabel,
            rightLabel,
            result: diffResult,
          });

    try {
      await navigator.clipboard.writeText(payload);
      setCopiedType(mode);
      setTimeout(() => setCopiedType(null), 1800);
    } catch {
      setError('Clipboard access was blocked by your browser.');
    }
  };

  const leftLiveLines = useMemo(() => (leftText ? leftText.split('\n').length : 0), [leftText]);
  const rightLiveLines = useMemo(() => (rightText ? rightText.split('\n').length : 0), [rightText]);
  const leftLiveWords = useMemo(() => countWords(leftText), [leftText]);
  const rightLiveWords = useMemo(() => countWords(rightText), [rightText]);

  const setRowRef = (rowIndex: number, el: HTMLDivElement | null) => {
    if (el) {
      rowRefs.current.set(rowIndex, el);
    } else {
      rowRefs.current.delete(rowIndex);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Inputs Panel */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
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
                Line-by-line comparison for PDF, DOCX, TXT, CSV, Excel, or pasted text &amp; screenshots with PDF, Word, and CSV report export.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleLoadSampleDocs}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 text-[#2563EB] dark:text-[#60A5FA] hover:bg-blue-50/70 dark:hover:bg-blue-950/30 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Try Sample Docs</span>
            </button>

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

            {compared && (
              <button
                type="button"
                onClick={() => setSourcesCollapsed((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-xl border border-slate-200 dark:border-slate-700 text-[#111827] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                {sourcesCollapsed ? (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" />
                    <span>Edit Sources</span>
                  </>
                ) : (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" />
                    <span>Hide Sources</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              disabled={loadingSide !== null || (!leftText.trim() && !rightText.trim())}
              onClick={handleRunCompare}
              className="inline-flex items-center gap-2 px-5 py-2 text-xs sm:text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] disabled:opacity-40 cursor-pointer whitespace-nowrap"
            >
              <FileDiff className="w-4 h-4" />
              <span>Compare Line-by-Line</span>
            </button>
          </div>
        </div>

        {/* Comparison Options Bar */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 text-xs text-[#64748B] dark:text-slate-300">
          <span className="font-semibold text-[#111827] dark:text-white">Line Options:</span>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={ignoreWhitespace}
              onChange={(e) => setIgnoreWhitespace(e.target.checked)}
              className="rounded border-slate-300 text-[#2563EB] focus:ring-[#2563EB]"
            />
            <span>Ignore whitespace</span>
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
            <span>Smart PDF sentence &amp; clause split</span>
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
          <div className="flex items-start justify-between gap-3 rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 px-4 py-2.5 text-xs text-blue-900 dark:text-blue-200">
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

        {/* Compact Collapsed Source Strip when viewing diff */}
        {sourcesCollapsed && compared ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 text-xs">
              <div className="min-w-0">
                <span className="font-semibold text-[#111827] dark:text-white block truncate">
                  A · {leftLabel}
                </span>
                <span className="text-[11px] font-mono tabular-nums text-[#64748B] dark:text-slate-400">
                  {leftLiveLines.toLocaleString()} lines · {leftLiveWords.toLocaleString()} words
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSourcesCollapsed(false)}
                className="text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline shrink-0 cursor-pointer"
              >
                Change
              </button>
            </div>
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 text-xs">
              <div className="min-w-0">
                <span className="font-semibold text-[#111827] dark:text-white block truncate">
                  B · {rightLabel}
                </span>
                <span className="text-[11px] font-mono tabular-nums text-[#64748B] dark:text-slate-400">
                  {rightLiveLines.toLocaleString()} lines · {rightLiveWords.toLocaleString()} words
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSourcesCollapsed(false)}
                className="text-[11px] font-medium text-[#2563EB] dark:text-[#60A5FA] hover:underline shrink-0 cursor-pointer"
              >
                Change
              </button>
            </div>
          </div>
        ) : (
          /* Document A & B Panels */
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
                  <span className="text-[11px] font-mono tabular-nums text-[#64748B] dark:text-slate-400">
                    {leftText
                      ? `${leftLiveLines.toLocaleString()} lines · ${leftLiveWords.toLocaleString()} words · ${leftText.length.toLocaleString()} chars`
                      : 'Empty · Drop file, paste text, or paste screenshot'}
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
                      accept={EXTRA_TEXT_INPUT_ACCEPT}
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
                rows={7}
                value={leftText}
                onPaste={(e) => handleTextareaPaste('left', e)}
                onChange={(e) => {
                  setLeftDocId('');
                  setLeftText(e.target.value);
                  if (!leftTouched || leftLabel === 'Document A (Baseline)') {
                    setLeftLabel('Pasted Text A');
                  }
                  setLeftTouched(true);
                  setCompared(false);
                }}
                placeholder="Drop a file here, pick from your Document Library, or paste baseline text / screenshot..."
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
                  <span className="text-[11px] font-mono tabular-nums text-[#64748B] dark:text-slate-400">
                    {rightText
                      ? `${rightLiveLines.toLocaleString()} lines · ${rightLiveWords.toLocaleString()} words · ${rightText.length.toLocaleString()} chars`
                      : 'Empty · Drop file, paste text, or paste screenshot'}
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
                      accept={EXTRA_TEXT_INPUT_ACCEPT}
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
                rows={7}
                value={rightText}
                onPaste={(e) => handleTextareaPaste('right', e)}
                onChange={(e) => {
                  setRightDocId('');
                  setRightText(e.target.value);
                  if (!rightTouched || rightLabel === 'Document B (Revised)') {
                    setRightLabel('Pasted Text B');
                  }
                  setRightTouched(true);
                  setCompared(false);
                }}
                placeholder="Drop a file here, pick from your Document Library, or paste revised text / screenshot..."
                className="w-full p-3 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
            </div>
          </div>
        )}
      </div>

      {/* Line-by-Line Diff Viewer */}
      {diffResult && (
        <div
          ref={diffContainerRef}
          className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl"
        >
          {/* Summary Metrics & Export Bar */}
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[#111827] dark:text-white">
                <span className="truncate max-w-[240px] sm:max-w-[320px]">{leftLabel}</span>
                <span className="text-[#64748B] dark:text-slate-400 font-normal">vs</span>
                <span className="truncate max-w-[240px] sm:max-w-[320px]">{rightLabel}</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono tabular-nums">
                <span className="font-semibold text-[#2563EB] dark:text-[#60A5FA]">
                  {diffResult.similarityPct}% match
                </span>
                <span className="text-amber-700 dark:text-amber-400">
                  ~{diffResult.modifiedLines} modified
                </span>
                <span className="text-emerald-600 dark:text-emerald-400">
                  +{diffResult.pureAddedLines} added
                </span>
                <span className="text-red-600 dark:text-red-400">
                  -{diffResult.pureRemovedLines} removed
                </span>
                <span className="text-[#64748B] dark:text-slate-400">
                  {diffResult.unchangedLines} unchanged
                </span>
                <span className="text-[#64748B] dark:text-slate-400">
                  {diffResult.totalDiffBlocks} diff {diffResult.totalDiffBlocks === 1 ? 'block' : 'blocks'}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleCopyText('summary')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-[#111827] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                {copiedType === 'summary' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedType === 'summary' ? 'Copied' : 'Copy Summary'}</span>
              </button>

              {/* Primary Export PDF + Format Menu */}
              <div className="relative inline-flex" ref={exportMenuRef}>
                <button
                  type="button"
                  disabled={exportingType !== null}
                  onClick={() => void handleExportPdf(lineFilter === 'changes')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-l-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  {exportingType?.startsWith('pdf') ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {exportingType?.startsWith('pdf')
                      ? 'Building PDF...'
                      : lineFilter === 'changes'
                        ? 'Export PDF (Changes)'
                        : 'Export PDF'}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label="More export formats"
                  aria-expanded={exportMenuOpen}
                  disabled={exportingType !== null}
                  onClick={() => setExportMenuOpen((v) => !v)}
                  className="inline-flex items-center px-2 py-1.5 text-xs font-semibold rounded-r-lg bg-[#1D4ED8] text-white hover:bg-[#1E40AF] border-l border-blue-400/40 disabled:opacity-60 cursor-pointer"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>

                {exportMenuOpen && (
                  <div className="absolute left-0 sm:left-auto sm:right-0 top-full mt-1.5 w-60 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] shadow-lg py-1.5 z-30 text-xs">
                    <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                      PDF Reports
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleExportPdf(false)}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-[#111827] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 text-[#2563EB]" />
                      <span>PDF — Full Line-by-Line</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExportPdf(true)}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-[#111827] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <FileDiff className="w-3.5 h-3.5 text-[#2563EB]" />
                      <span>PDF — Changes Only</span>
                    </button>

                    <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                    <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                      Document &amp; Data Formats
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleExportDocx()}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-[#111827] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                      <span>Word Document (.docx)</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-[#111827] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>Spreadsheet Table (.csv)</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportMarkdown}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-[#111827] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-slate-500" />
                      <span>Markdown Diff (.md)</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportPlainText}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-[#111827] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 text-slate-500" />
                      <span>Plain Text Redline (.txt)</span>
                    </button>

                    <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                    <button
                      type="button"
                      onClick={() => void handleCopyText('diff')}
                      className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-[#111827] dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5 text-slate-500" />
                      <span>{copiedType === 'diff' ? 'Copied Redline!' : 'Copy Line-by-Line Diff'}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Interactive Line Filter & Navigation Toolbar */}
          {!diffResult.isIdentical && (
            <div className="px-5 py-2.5 bg-slate-50/70 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {/* Side-by-Side / Unified Toggle */}
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-white dark:bg-slate-900">
                  <button
                    type="button"
                    onClick={() => {
                      setViewMode('side_by_side');
                      setActiveChangeCursor(0);
                    }}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                      viewMode === 'side_by_side'
                        ? 'bg-[#2563EB] text-white'
                        : 'text-[#64748B] dark:text-slate-400 hover:text-[#111827] dark:hover:text-white'
                    }`}
                  >
                    Side-by-Side
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setViewMode('unified');
                      setActiveChangeCursor(0);
                    }}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                      viewMode === 'unified'
                        ? 'bg-[#2563EB] text-white'
                        : 'text-[#64748B] dark:text-slate-400 hover:text-[#111827] dark:hover:text-white'
                    }`}
                  >
                    Unified
                  </button>
                </div>

                {/* Line Status Filter */}
                <div className="inline-flex flex-wrap rounded-lg border border-slate-200 dark:border-slate-700 p-0.5 bg-white dark:bg-slate-900">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'changes', label: 'Changes Only' },
                      { id: 'modified', label: `Modified (${diffResult.modifiedLines})` },
                      { id: 'added', label: `Added (${diffResult.pureAddedLines})` },
                      { id: 'removed', label: `Removed (${diffResult.pureRemovedLines})` },
                    ] as Array<{ id: LineFilterMode; label: string }>
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setLineFilter(tab.id);
                        setActiveChangeCursor(0);
                      }}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer tabular-nums ${
                        lineFilter === tab.id
                          ? 'bg-slate-100 dark:bg-slate-800 text-[#111827] dark:text-white font-semibold'
                          : 'text-[#64748B] dark:text-slate-400 hover:text-[#111827] dark:hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {lineFilter === 'all' && !normalizedSearch && (
                  <button
                    type="button"
                    onClick={() => {
                      setCollapseContext((v) => !v);
                      setExpandedFoldKeys(new Set());
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                      collapseContext
                        ? 'border-[#2563EB]/40 bg-blue-50/70 dark:bg-blue-950/30 text-[#2563EB] dark:text-[#60A5FA]'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#64748B] dark:text-slate-300'
                    }`}
                  >
                    <UnfoldVertical className="w-3.5 h-3.5" />
                    <span>{collapseContext ? 'Fold Long Context' : 'Full Context'}</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Search inside diff */}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={diffSearch}
                    onChange={(e) => {
                      setDiffSearch(e.target.value);
                      setActiveChangeCursor(0);
                    }}
                    placeholder="Filter lines..."
                    aria-label="Filter comparison lines"
                    className="pl-8 pr-7 py-1.5 text-xs w-44 sm:w-52 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[#111827] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
                  />
                  {diffSearch && (
                    <button
                      type="button"
                      onClick={() => setDiffSearch('')}
                      aria-label="Clear line filter"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Prev / Next Change Jump */}
                {changeAnchorIndices.length > 0 && (
                  <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden text-xs">
                    <button
                      type="button"
                      onClick={() => jumpToChange('prev')}
                      title="Previous change"
                      aria-label="Previous change"
                      className="px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#111827] dark:text-slate-200 cursor-pointer"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-2.5 py-1 border-x border-slate-200 dark:border-slate-700 font-mono tabular-nums text-[11px] text-[#64748B] dark:text-slate-300">
                      {safeActiveCursor + 1} / {changeAnchorIndices.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => jumpToChange('next')}
                      title="Next change"
                      aria-label="Next change"
                      className="px-2 py-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 text-[#111827] dark:text-slate-200 cursor-pointer"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {(diffResult.truncatedWarning || diffResult.fallbackNotice) && (
            <div className="px-5 py-2.5 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-900 text-xs text-amber-800 dark:text-amber-200 space-y-0.5">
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
                No line additions, edits, or removals were detected under your current comparison options.
              </p>
            </div>
          ) : totalViewCount === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-[#111827] dark:text-white">
                No lines match the current filter
              </p>
              <button
                type="button"
                onClick={() => {
                  setLineFilter('all');
                  setDiffSearch('');
                }}
                className="text-xs font-semibold text-[#2563EB] dark:text-[#60A5FA] hover:underline cursor-pointer"
              >
                Clear filters
              </button>
            </div>
          ) : viewMode === 'side_by_side' ? (
            <div className="overflow-x-auto max-h-[680px] overflow-y-auto rounded-b-2xl">
              <div className="min-w-[720px] divide-y divide-slate-100 dark:divide-slate-800/80 font-mono text-[12.5px] leading-[1.6]">
                <div className="grid grid-cols-2 bg-slate-50 dark:bg-slate-900 sticky top-0 z-10 border-b border-slate-200 dark:border-slate-800 text-[11px] font-sans font-semibold text-[#64748B] dark:text-slate-400">
                  <div className="px-4 py-2 border-r border-slate-200 dark:border-slate-800 truncate">
                    A · {leftLabel}
                  </div>
                  <div className="px-4 py-2 truncate">B · {rightLabel}</div>
                </div>

                {sideChunks.map((chunk) => {
                  if (chunk.kind === 'collapsed') {
                    return (
                      <button
                        key={chunk.key}
                        type="button"
                        onClick={() =>
                          setExpandedFoldKeys((prev) => {
                            const next = new Set(prev);
                            next.add(chunk.key);
                            return next;
                          })
                        }
                        className="w-full flex items-center justify-center gap-2 px-4 py-1.5 bg-slate-50/90 dark:bg-slate-900/70 hover:bg-blue-50/60 dark:hover:bg-blue-950/30 text-[11px] font-sans font-medium text-[#64748B] dark:text-slate-400 hover:text-[#2563EB] dark:hover:text-[#60A5FA] cursor-pointer"
                      >
                        <UnfoldVertical className="w-3.5 h-3.5" />
                        <span>
                          Show {chunk.count} unchanged lines
                          {chunk.startLine && chunk.endLine
                            ? ` (Lines ${chunk.startLine}–${chunk.endLine})`
                            : ''}
                        </span>
                      </button>
                    );
                  }

                  const row = chunk.item;
                  const isActiveJump = activeRowIndex === row.index;
                  const leftChanged = row.rowType === 'removed' || row.rowType === 'modified';
                  const rightChanged = row.rowType === 'added' || row.rowType === 'modified';

                  return (
                    <div
                      key={row.index}
                      ref={(el) => setRowRef(row.index, el)}
                      className={`grid grid-cols-2 ${
                        isActiveJump ? 'ring-2 ring-inset ring-[#2563EB]/70' : ''
                      }`}
                    >
                      {/* Left Cell */}
                      <div
                        className={`flex items-start gap-2.5 px-3 py-1.5 border-r border-slate-200 dark:border-slate-800 ${
                          row.rowType === 'modified'
                            ? 'bg-red-50/75 dark:bg-red-950/35 text-red-950 dark:text-red-100'
                            : row.rowType === 'removed'
                              ? 'bg-red-50/90 dark:bg-red-950/45 text-red-950 dark:text-red-100'
                              : row.rowType === 'added'
                                ? 'bg-slate-50/70 dark:bg-slate-900/45 text-slate-400'
                                : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <span className="w-9 text-right select-none text-[11px] text-slate-400 tabular-nums shrink-0 pt-0.5">
                          {row.leftLineNum ?? ''}
                        </span>
                        <span
                          className={`w-4 text-center select-none font-bold shrink-0 pt-0.5 ${
                            row.rowType === 'modified'
                              ? 'text-amber-700 dark:text-amber-400'
                              : leftChanged
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-transparent'
                          }`}
                        >
                          {row.rowType === 'modified' ? '~' : leftChanged ? '-' : ''}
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
                          row.rowType === 'modified'
                            ? 'bg-emerald-50/75 dark:bg-emerald-950/35 text-emerald-950 dark:text-emerald-100'
                            : row.rowType === 'added'
                              ? 'bg-emerald-50/90 dark:bg-emerald-950/45 text-emerald-950 dark:text-emerald-100'
                              : row.rowType === 'removed'
                                ? 'bg-slate-50/70 dark:bg-slate-900/45 text-slate-400'
                                : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <span className="w-9 text-right select-none text-[11px] text-slate-400 tabular-nums shrink-0 pt-0.5">
                          {row.rightLineNum ?? ''}
                        </span>
                        <span
                          className={`w-4 text-center select-none font-bold shrink-0 pt-0.5 ${
                            row.rowType === 'modified'
                              ? 'text-amber-700 dark:text-amber-400'
                              : rightChanged
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-transparent'
                          }`}
                        >
                          {row.rowType === 'modified' ? '~' : rightChanged ? '+' : ''}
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
            <div className="overflow-x-auto max-h-[680px] overflow-y-auto rounded-b-2xl font-mono text-[12.5px] leading-[1.6] divide-y divide-slate-100 dark:divide-slate-800/70">
              <div className="flex items-center gap-2.5 px-3 py-2 bg-slate-50 dark:bg-slate-900 sticky top-0 z-10 border-b border-slate-200 dark:border-slate-800 text-[11px] font-sans font-semibold text-[#64748B] dark:text-slate-400">
                <span className="w-9 text-right shrink-0">A #</span>
                <span className="w-9 text-right shrink-0">B #</span>
                <span className="w-5 text-center shrink-0">Δ</span>
                <span>Line Content</span>
              </div>

              {unifiedChunks.map((chunk) => {
                if (chunk.kind === 'collapsed') {
                  return (
                    <button
                      key={chunk.key}
                      type="button"
                      onClick={() =>
                        setExpandedFoldKeys((prev) => {
                          const next = new Set(prev);
                          next.add(chunk.key);
                          return next;
                        })
                      }
                      className="w-full flex items-center justify-center gap-2 px-4 py-1.5 bg-slate-50/90 dark:bg-slate-900/70 hover:bg-blue-50/60 dark:hover:bg-blue-950/30 text-[11px] font-sans font-medium text-[#64748B] dark:text-slate-400 hover:text-[#2563EB] dark:hover:text-[#60A5FA] cursor-pointer"
                    >
                      <UnfoldVertical className="w-3.5 h-3.5" />
                      <span>
                        Show {chunk.count} unchanged lines
                        {chunk.startLine && chunk.endLine
                          ? ` (Lines ${chunk.startLine}–${chunk.endLine})`
                          : ''}
                      </span>
                    </button>
                  );
                }

                const line = chunk.item;
                const isActiveJump = activeRowIndex === line.index;

                return (
                  <div
                    key={line.index}
                    ref={(el) => setRowRef(line.index, el)}
                    className={`flex items-start gap-2.5 px-3 py-1.5 ${
                      isActiveJump ? 'ring-2 ring-inset ring-[#2563EB]/70 ' : ''
                    }${
                      line.type === 'added'
                        ? 'bg-emerald-50/90 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-100'
                        : line.type === 'removed'
                          ? 'bg-red-50/90 dark:bg-red-950/40 text-red-950 dark:text-red-100'
                          : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <span className="w-9 text-right select-none text-[11px] text-slate-400 tabular-nums shrink-0 pt-0.5">
                      {line.leftLineNum ?? ''}
                    </span>
                    <span className="w-9 text-right select-none text-[11px] text-slate-400 tabular-nums shrink-0 pt-0.5">
                      {line.rightLineNum ?? ''}
                    </span>
                    <span
                      className={`w-5 text-center select-none font-bold shrink-0 pt-0.5 ${
                        line.type === 'added'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : line.type === 'removed'
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-transparent'
                      }`}
                    >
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
                );
              })}
            </div>
          )}

          {activeChunkCount > MAX_RENDERED_ALL_LINES && (
            <div className="px-5 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 rounded-b-2xl text-xs text-[#64748B] dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
              <span>
                Displaying first {MAX_RENDERED_ALL_LINES.toLocaleString()} of{' '}
                {activeChunkCount.toLocaleString()} visible diff blocks/rows ({totalViewCount.toLocaleString()} total lines).
              </span>
              {lineFilter !== 'changes' && (
                <button
                  type="button"
                  onClick={() => setLineFilter('changes')}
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

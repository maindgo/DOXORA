import React, { useMemo, useState } from 'react';
import { diffLines } from 'diff';
import { FileDiff, Upload } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { extractFileFast } from '../lib/fastUpload';

export function ComparePage() {
  const { documents, logActivity } = useAuth();
  const [leftText, setLeftText] = useState(documents[0]?.extractedText || '');
  const [rightText, setRightText] = useState(documents[1]?.extractedText || '');
  const [leftLabel, setLeftLabel] = useState(documents[0]?.name || 'Original Document');
  const [rightLabel, setRightLabel] = useState(documents[1]?.name || 'Revised Document');
  const [loadingSide, setLoadingSide] = useState<'left' | 'right' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [compared, setCompared] = useState(false);

  const handleUploadSide = async (side: 'left' | 'right', files: FileList | null) => {
    if (!files || files.length === 0) return;
    setError(null);
    setLoadingSide(side);
    try {
      const res = await extractFileFast(files[0], { renderPdfThumb: false });
      if (side === 'left') {
        setLeftText(res.extractedText);
        setLeftLabel(files[0].name);
      } else {
        setRightText(res.extractedText);
        setRightLabel(files[0].name);
      }
      setCompared(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to extract file for comparison.');
    } finally {
      setLoadingSide(null);
    }
  };

  const diffResult = useMemo(() => {
    if (!compared) return null;
    const chunks = diffLines(leftText, rightText);
    let added = 0;
    let removed = 0;
    chunks.forEach((part) => {
      const lines = part.value.split('\n').filter((l) => l.length > 0).length;
      if (part.added) added += lines;
      else if (part.removed) removed += lines;
    });
    return { chunks, added, removed };
  }, [compared, leftText, rightText]);

  const handleRunCompare = async () => {
    setCompared(true);
    await logActivity('compare', `Compared ${leftLabel} vs ${rightLabel}`, '', `${leftLabel} vs ${rightLabel}`);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FileDiff className="w-5 h-5 text-[#2563EB]" />
            <div>
              <h1 className="font-display text-lg font-bold text-[#111827] dark:text-white">
                Document Comparison
              </h1>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Select library documents, upload two files directly, or paste text to inspect
                additions and removals.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={!leftText.trim() && !rightText.trim()}
            onClick={handleRunCompare}
            className="px-5 py-2.5 text-sm font-semibold rounded-xl bg-[#2563EB] text-white hover:bg-[#1D4ED8] disabled:opacity-40 cursor-pointer whitespace-nowrap"
          >
            Compare Documents
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Left Source */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#64748B] dark:text-slate-400">
                Document A (Baseline)
              </span>
              <label className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>{loadingSide === 'left' ? 'Extracting...' : 'Upload File'}</span>
                <input
                  type="file"
                  accept=".pdf,.docx,.txt,.png,.jpg,.jpeg,.webp"
                  onChange={(e) => handleUploadSide('left', e.target.files)}
                  className="hidden"
                />
              </label>
            </div>

            {documents.length > 0 && (
              <select
                onChange={(e) => {
                  const found = documents.find((d) => d.id === e.target.value);
                  if (found) {
                    setLeftText(found.extractedText);
                    setLeftLabel(found.name);
                    setCompared(false);
                  }
                }}
                defaultValue=""
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="" disabled>
                  Pick from My Documents...
                </option>
                {documents.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            )}

            <textarea
              rows={8}
              value={leftText}
              onChange={(e) => {
                setLeftText(e.target.value);
                setCompared(false);
              }}
              placeholder="Paste or upload baseline document content..."
              className="w-full p-3 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-[#111827] dark:text-slate-100"
            />
          </div>

          {/* Right Source */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#64748B] dark:text-slate-400">
                Document B (Revised)
              </span>
              <label className="inline-flex items-center gap-1 text-xs font-medium text-[#2563EB] cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>{loadingSide === 'right' ? 'Extracting...' : 'Upload File'}</span>
                <input
                  type="file"
                  accept=".pdf,.docx,.txt,.png,.jpg,.jpeg,.webp"
                  onChange={(e) => handleUploadSide('right', e.target.files)}
                  className="hidden"
                />
              </label>
            </div>

            {documents.length > 0 && (
              <select
                onChange={(e) => {
                  const found = documents.find((d) => d.id === e.target.value);
                  if (found) {
                    setRightText(found.extractedText);
                    setRightLabel(found.name);
                    setCompared(false);
                  }
                }}
                defaultValue=""
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="" disabled>
                  Pick from My Documents...
                </option>
                {documents.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            )}

            <textarea
              rows={8}
              value={rightText}
              onChange={(e) => {
                setRightText(e.target.value);
                setCompared(false);
              }}
              placeholder="Paste or upload revised document content..."
              className="w-full p-3 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-[#111827] dark:text-slate-100"
            />
          </div>
        </div>
      </div>

      {/* Diff Viewer */}
      {diffResult && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm font-semibold text-[#111827] dark:text-white">
              {leftLabel} vs {rightLabel}
            </p>
            <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
              <span className="text-emerald-600 dark:text-emerald-400">
                +{diffResult.added} added lines
              </span>
              <span className="text-red-600 dark:text-red-400">
                -{diffResult.removed} removed lines
              </span>
            </div>
          </div>

          <div className="p-4 overflow-x-auto font-mono text-xs leading-relaxed space-y-0.5 max-h-[520px] overflow-y-auto">
            {diffResult.chunks.map((part, idx) => (
              <pre
                key={idx}
                className={`whitespace-pre-wrap px-3 py-1 rounded ${
                  part.added
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200'
                    : part.removed
                      ? 'bg-red-50 dark:bg-red-950/50 text-red-900 dark:text-red-200 line-through'
                      : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                {part.added ? '+ ' : part.removed ? '- ' : '  '}
                {part.value}
              </pre>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

import {
  diffArrays,
  diffWordsWithSpace,
  type ArrayChange,
  type Change,
} from 'diff';

export interface CompareOptions {
  ignoreWhitespace: boolean;
  ignoreCase: boolean;
  smartPdfSentenceSplit: boolean;
}

export interface WordSegment {
  text: string;
  added?: boolean;
  removed?: boolean;
}

export interface UnifiedDiffLine {
  index: number;
  type: 'unchanged' | 'added' | 'removed';
  isModifiedPair?: boolean;
  blockId: number | null;
  leftLineNum: number | null;
  rightLineNum: number | null;
  text: string;
  segments?: WordSegment[];
}

export interface SideBySideDiffRow {
  index: number;
  rowType: 'unchanged' | 'modified' | 'added' | 'removed';
  blockId: number | null;
  leftLineNum: number | null;
  rightLineNum: number | null;
  leftText: string;
  rightText: string;
  leftSegments?: WordSegment[];
  rightSegments?: WordSegment[];
}

export interface DocumentComparisonResult {
  unifiedLines: UnifiedDiffLine[];
  sideBySideRows: SideBySideDiffRow[];
  /** Total unified '+' lines (includes modified right lines + pure additions) */
  addedLines: number;
  /** Total unified '-' lines (includes modified left lines + pure deletions) */
  removedLines: number;
  /** Paired lines changed in place */
  modifiedLines: number;
  /** Purely added lines with no removed counterpart */
  pureAddedLines: number;
  /** Purely removed lines with no added counterpart */
  pureRemovedLines: number;
  unchangedLines: number;
  leftLineCount: number;
  rightLineCount: number;
  leftWordCount: number;
  rightWordCount: number;
  totalDiffBlocks: number;
  similarityPct: number;
  isIdentical: boolean;
  truncatedWarning: string | null;
  fallbackNotice: string | null;
}

const MAX_LINES_PER_SIDE = 10000;
const MAX_LINE_LENGTH_FOR_WORD_DIFF = 1800;
const MAX_HUNK_DP_CELLS = 1600; // e.g., 40 x 40 hunk alignment budget

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

const ABBREV_PROTECT_REGEX =
  /\b(Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|No|Vs|vs|Pvt|Ltd|Inc|Co|Corp|Rs|Jan|Feb|Mar|Apr|Aug|Sept|Oct|Nov|Dec|e\.g|i\.e|etc)\./g;

export function normalizeComparableText(raw: string, smartPdfSentenceSplit: boolean): string {
  const base = (raw || '')
    .replace(/\u0000/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  if (!smartPdfSentenceSplit) return base;

  const lines = base.split('\n');
  const wrapped: string[] = [];

  for (const rawLine of lines) {
    // Separate inline page markers like "[Page 2]" or "--- Page 2 ---" onto their own line
    const pageSplit = rawLine
      .replace(/\s+(\[Page\s+\d+\]|---\s*Page\s+\d+\s*---)\s*/gi, '\n$1\n')
      .split('\n');

    for (const part of pageSplit) {
      // Split glued bullet characters onto clean individual lines
      const bulletSplit = part
        .replace(/\s+([•◦▪■])\s+/g, '\n$1 ')
        .split('\n');

      for (const segment of bulletSplit) {
        if (segment.length > 140) {
          // Protect common abbreviations (Dr., Pvt., Ltd., No., Rs., etc.) before sentence splitting
          const protectedSeg = segment.replace(ABBREV_PROTECT_REGEX, '$1\uFFF0');
          // Break at sentence ends or numbered clauses (e.g. " 2.1 Payment Terms")
          const sentences = protectedSeg.split(
            /(?<=[.!?])\s+(?=[A-Z0-9[(])|\s+(?=\d{1,2}\.\d{0,2}\s+[A-Z])/g,
          );
          for (const s of sentences) {
            const restored = s.replace(/\uFFF0/g, '.');
            if (restored.trim()) {
              wrapped.push(restored.trimEnd());
            }
          }
        } else {
          wrapped.push(segment);
        }
      }
    }
  }

  return wrapped.join('\n');
}

function toLineArray(text: string): { lines: string[]; wasTruncated: boolean } {
  if (!text) return { lines: [], wasTruncated: false };
  const split = text.split('\n');
  if (split.length > 0 && split[split.length - 1] === '') {
    split.pop();
  }
  if (split.length <= MAX_LINES_PER_SIDE) {
    return { lines: split, wasTruncated: false };
  }
  return {
    lines: split.slice(0, MAX_LINES_PER_SIDE),
    wasTruncated: true,
  };
}

function normalizeLineForCompare(line: string, options: CompareOptions): string {
  let out = line;
  if (options.ignoreWhitespace) {
    out = out.trim().replace(/\s+/g, ' ');
  }
  if (options.ignoreCase) {
    out = out.toLowerCase();
  }
  return out;
}

function bigramSet(text: string): string[] {
  if (text.length < 2) return text ? [text] : [];
  const res: string[] = [];
  for (let i = 0; i < text.length - 1; i += 1) {
    res.push(text.slice(i, i + 2));
  }
  return res;
}

function computeLineSimilarity(aRaw: string, bRaw: string, ignoreCase: boolean): number {
  const a = (ignoreCase ? aRaw.toLowerCase() : aRaw).trim().replace(/\s+/g, ' ');
  const b = (ignoreCase ? bRaw.toLowerCase() : bRaw).trim().replace(/\s+/g, ' ');
  if (!a && !b) return 1;
  if (!a || !b) return 0;
  if (a === b) return 1;

  const bigramsA = bigramSet(a);
  const bigramsB = bigramSet(b);
  if (bigramsA.length === 0 || bigramsB.length === 0) return 0;

  const counts = new Map<string, number>();
  for (const bg of bigramsA) {
    counts.set(bg, (counts.get(bg) ?? 0) + 1);
  }

  let intersection = 0;
  for (const bg of bigramsB) {
    const count = counts.get(bg) ?? 0;
    if (count > 0) {
      intersection += 1;
      counts.set(bg, count - 1);
    }
  }

  return (2 * intersection) / (bigramsA.length + bigramsB.length);
}

interface HunkAlignedPair {
  type: 'modified' | 'removed' | 'added';
  leftIdx: number | null;
  rightIdx: number | null;
}

/**
 * Align removed and added lines inside a single diff hunk by line similarity so
 * insertions/deletions stay cleanly separated and edited lines pair with their real counterpart.
 */
function alignHunkLines(
  remLines: string[],
  addLines: string[],
  ignoreCase: boolean,
): HunkAlignedPair[] {
  const m = remLines.length;
  const n = addLines.length;

  if (m === 0) {
    return addLines.map((_, idx) => ({ type: 'added', leftIdx: null, rightIdx: idx }));
  }
  if (n === 0) {
    return remLines.map((_, idx) => ({ type: 'removed', leftIdx: idx, rightIdx: null }));
  }

  if (m * n > MAX_HUNK_DP_CELLS) {
    // Large diverging hunk fallback: emit removed then added cleanly
    const fallback: HunkAlignedPair[] = [];
    for (let i = 0; i < m; i += 1) {
      fallback.push({ type: 'removed', leftIdx: i, rightIdx: null });
    }
    for (let j = 0; j < n; j += 1) {
      fallback.push({ type: 'added', leftIdx: null, rightIdx: j });
    }
    return fallback;
  }

  const SIM_THRESHOLD = 0.34;
  const GAP_PENALTY = -0.05;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  const trace: Uint8Array[] = Array.from({ length: m + 1 }, () => new Uint8Array(n + 1)); // 1=diag, 2=up(rem), 3=left(add)

  for (let i = 1; i <= m; i += 1) {
    dp[i][0] = i * GAP_PENALTY;
    trace[i][0] = 2;
  }
  for (let j = 1; j <= n; j += 1) {
    dp[0][j] = j * GAP_PENALTY;
    trace[0][j] = 3;
  }

  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const sim = computeLineSimilarity(remLines[i - 1], addLines[j - 1], ignoreCase);
      const matchReward = sim >= SIM_THRESHOLD ? sim * 2.2 : -1.5;

      const diagScore = dp[i - 1][j - 1] + matchReward;
      const upScore = dp[i - 1][j] + GAP_PENALTY;
      const leftScore = dp[i][j - 1] + GAP_PENALTY;

      if (diagScore >= upScore && diagScore >= leftScore && sim >= SIM_THRESHOLD) {
        dp[i][j] = diagScore;
        trace[i][j] = 1;
      } else if (upScore >= leftScore) {
        dp[i][j] = upScore;
        trace[i][j] = 2;
      } else {
        dp[i][j] = leftScore;
        trace[i][j] = 3;
      }
    }
  }

  const alignedReversed: HunkAlignedPair[] = [];
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    const dir = trace[i][j];
    if (dir === 1 && i > 0 && j > 0) {
      alignedReversed.push({ type: 'modified', leftIdx: i - 1, rightIdx: j - 1 });
      i -= 1;
      j -= 1;
    } else if (dir === 2 || j === 0) {
      alignedReversed.push({ type: 'removed', leftIdx: i - 1, rightIdx: null });
      i -= 1;
    } else {
      alignedReversed.push({ type: 'added', leftIdx: null, rightIdx: j - 1 });
      j -= 1;
    }
  }

  return alignedReversed.reverse();
}

function computeInlineWordSegments(
  leftLine: string,
  rightLine: string,
  ignoreCase: boolean,
): { leftSegments: WordSegment[]; rightSegments: WordSegment[] } | null {
  if (
    !leftLine ||
    !rightLine ||
    leftLine.length + rightLine.length > MAX_LINE_LENGTH_FOR_WORD_DIFF
  ) {
    return null;
  }

  try {
    const wordDiff: Change[] | undefined = diffWordsWithSpace(leftLine, rightLine, {
      ignoreCase,
      maxEditLength: 3000,
    });
    if (!wordDiff || wordDiff.length === 0) return null;

    const leftSegments: WordSegment[] = [];
    const rightSegments: WordSegment[] = [];
    for (const part of wordDiff) {
      if (part.added) {
        rightSegments.push({ text: part.value, added: true });
      } else if (part.removed) {
        leftSegments.push({ text: part.value, removed: true });
      } else {
        leftSegments.push({ text: part.value });
        rightSegments.push({ text: part.value });
      }
    }
    return { leftSegments, rightSegments };
  } catch {
    return null;
  }
}

export function computeDocumentDiff(
  leftRaw: string,
  rightRaw: string,
  options: CompareOptions,
): DocumentComparisonResult {
  const leftPreparedFull = normalizeComparableText(leftRaw, options.smartPdfSentenceSplit);
  const rightPreparedFull = normalizeComparableText(rightRaw, options.smartPdfSentenceSplit);

  const leftCapped = toLineArray(leftPreparedFull);
  const rightCapped = toLineArray(rightPreparedFull);
  const truncatedWarning =
    leftCapped.wasTruncated || rightCapped.wasTruncated
      ? `Documents exceed ${MAX_LINES_PER_SIDE.toLocaleString()} lines; comparison reflects the first ${MAX_LINES_PER_SIDE.toLocaleString()} lines per file for responsiveness.`
      : null;

  let chunks: ArrayChange<string>[] | undefined;
  let fallbackNotice: string | null = null;

  try {
    chunks = diffArrays(leftCapped.lines, rightCapped.lines, {
      maxEditLength: 25000,
      comparator: (a: string, b: string) =>
        normalizeLineForCompare(a, options) === normalizeLineForCompare(b, options),
    });
  } catch {
    chunks = undefined;
  }

  if (!chunks) {
    fallbackNotice =
      'Documents differ substantially across many lines; displaying simplified block comparison.';
    chunks = [];
    if (leftCapped.lines.length > 0) {
      chunks.push({
        value: leftCapped.lines,
        added: false,
        removed: true,
        count: leftCapped.lines.length,
      });
    }
    if (rightCapped.lines.length > 0) {
      chunks.push({
        value: rightCapped.lines,
        added: true,
        removed: false,
        count: rightCapped.lines.length,
      });
    }
  }

  const unifiedLines: UnifiedDiffLine[] = [];
  const sideBySideRows: SideBySideDiffRow[] = [];

  let leftLineCursor = 1;
  let rightLineCursor = 1;
  let addedLines = 0;
  let removedLines = 0;
  let modifiedLines = 0;
  let pureAddedLines = 0;
  let pureRemovedLines = 0;
  let unchangedLines = 0;
  let totalDiffBlocks = 0;

  let i = 0;
  while (i < chunks.length) {
    const current = chunks[i];
    const next = i + 1 < chunks.length ? chunks[i + 1] : null;

    if (!current.added && !current.removed) {
      for (const line of current.value) {
        unifiedLines.push({
          index: unifiedLines.length,
          type: 'unchanged',
          blockId: null,
          leftLineNum: leftLineCursor,
          rightLineNum: rightLineCursor,
          text: line,
        });
        sideBySideRows.push({
          index: sideBySideRows.length,
          rowType: 'unchanged',
          blockId: null,
          leftLineNum: leftLineCursor,
          rightLineNum: rightLineCursor,
          leftText: line,
          rightText: line,
        });
        leftLineCursor += 1;
        rightLineCursor += 1;
        unchangedLines += 1;
      }
      i += 1;
      continue;
    }

    let remLines: string[] = [];
    let addLines: string[] = [];

    if (current.removed && next?.added) {
      remLines = current.value;
      addLines = next.value;
      i += 2;
    } else if (current.added && next?.removed) {
      addLines = current.value;
      remLines = next.value;
      i += 2;
    } else if (current.removed) {
      remLines = current.value;
      i += 1;
    } else {
      addLines = current.value;
      i += 1;
    }

    const currentBlockId =
      remLines.length > 0 || addLines.length > 0 ? totalDiffBlocks + 1 : null;
    if (currentBlockId !== null) {
      totalDiffBlocks += 1;
    }

    const aligned = alignHunkLines(remLines, addLines, options.ignoreCase);
    const leftInlineByIndex = new Map<number, WordSegment[]>();
    const rightInlineByIndex = new Map<number, WordSegment[]>();

    for (const pair of aligned) {
      if (pair.type === 'modified' && pair.leftIdx !== null && pair.rightIdx !== null) {
        const lText = remLines[pair.leftIdx];
        const rText = addLines[pair.rightIdx];
        const inline = computeInlineWordSegments(lText, rText, options.ignoreCase);
        if (inline) {
          leftInlineByIndex.set(pair.leftIdx, inline.leftSegments);
          rightInlineByIndex.set(pair.rightIdx, inline.rightSegments);
        }
        sideBySideRows.push({
          index: sideBySideRows.length,
          rowType: 'modified',
          blockId: currentBlockId,
          leftLineNum: leftLineCursor + pair.leftIdx,
          rightLineNum: rightLineCursor + pair.rightIdx,
          leftText: lText,
          rightText: rText,
          leftSegments: inline?.leftSegments,
          rightSegments: inline?.rightSegments,
        });
        modifiedLines += 1;
      } else if (pair.type === 'removed' && pair.leftIdx !== null) {
        sideBySideRows.push({
          index: sideBySideRows.length,
          rowType: 'removed',
          blockId: currentBlockId,
          leftLineNum: leftLineCursor + pair.leftIdx,
          rightLineNum: null,
          leftText: remLines[pair.leftIdx],
          rightText: '',
        });
        pureRemovedLines += 1;
      } else if (pair.type === 'added' && pair.rightIdx !== null) {
        sideBySideRows.push({
          index: sideBySideRows.length,
          rowType: 'added',
          blockId: currentBlockId,
          leftLineNum: null,
          rightLineNum: rightLineCursor + pair.rightIdx,
          leftText: '',
          rightText: addLines[pair.rightIdx],
        });
        pureAddedLines += 1;
      }
    }

    // Emit unified lines in clean line-wise order following aligned pairs so modified lines sit adjacent
    for (const pair of aligned) {
      if (pair.type === 'modified' && pair.leftIdx !== null && pair.rightIdx !== null) {
        unifiedLines.push({
          index: unifiedLines.length,
          type: 'removed',
          isModifiedPair: true,
          blockId: currentBlockId,
          leftLineNum: leftLineCursor + pair.leftIdx,
          rightLineNum: null,
          text: remLines[pair.leftIdx],
          segments: leftInlineByIndex.get(pair.leftIdx),
        });
        unifiedLines.push({
          index: unifiedLines.length,
          type: 'added',
          isModifiedPair: true,
          blockId: currentBlockId,
          leftLineNum: null,
          rightLineNum: rightLineCursor + pair.rightIdx,
          text: addLines[pair.rightIdx],
          segments: rightInlineByIndex.get(pair.rightIdx),
        });
      } else if (pair.type === 'removed' && pair.leftIdx !== null) {
        unifiedLines.push({
          index: unifiedLines.length,
          type: 'removed',
          isModifiedPair: false,
          blockId: currentBlockId,
          leftLineNum: leftLineCursor + pair.leftIdx,
          rightLineNum: null,
          text: remLines[pair.leftIdx],
        });
      } else if (pair.type === 'added' && pair.rightIdx !== null) {
        unifiedLines.push({
          index: unifiedLines.length,
          type: 'added',
          isModifiedPair: false,
          blockId: currentBlockId,
          leftLineNum: null,
          rightLineNum: rightLineCursor + pair.rightIdx,
          text: addLines[pair.rightIdx],
        });
      }
    }

    leftLineCursor += remLines.length;
    rightLineCursor += addLines.length;
    removedLines += remLines.length;
    addedLines += addLines.length;
  }

  const totalCompared = unchangedLines + modifiedLines + Math.max(pureAddedLines, pureRemovedLines);
  const isIdentical = addedLines === 0 && removedLines === 0;
  const similarityPct =
    totalCompared === 0
      ? 100
      : isIdentical
        ? 100
        : Math.max(0, Math.min(99, Math.round((unchangedLines / totalCompared) * 100)));

  return {
    unifiedLines,
    sideBySideRows,
    addedLines,
    removedLines,
    modifiedLines,
    pureAddedLines,
    pureRemovedLines,
    unchangedLines,
    leftLineCount: leftCapped.lines.length,
    rightLineCount: rightCapped.lines.length,
    leftWordCount: countWords(leftRaw),
    rightWordCount: countWords(rightRaw),
    totalDiffBlocks,
    similarityPct,
    isIdentical,
    truncatedWarning,
    fallbackNotice,
  };
}

export function buildComparisonReportMarkdown(params: {
  leftLabel: string;
  rightLabel: string;
  result: DocumentComparisonResult;
}): string {
  const { leftLabel, rightLabel, result } = params;
  const header = [
    `# DOXORA Document Comparison Report (Beta)`,
    ``,
    `- **Document A (Baseline):** ${leftLabel} (${result.leftLineCount} lines, ${result.leftWordCount} words)`,
    `- **Document B (Revised):** ${rightLabel} (${result.rightLineCount} lines, ${result.rightWordCount} words)`,
    `- **Match Similarity:** ${result.similarityPct}%`,
    `- **Modified Lines:** ~${result.modifiedLines}`,
    `- **Added Lines:** +${result.pureAddedLines}`,
    `- **Removed Lines:** -${result.pureRemovedLines}`,
    `- **Unchanged Lines:** ${result.unchangedLines}`,
    ``,
    `## Line-by-Line Differences`,
    ``,
    '```diff',
  ];

  const diffBody = result.unifiedLines
    .filter((line) => line.type !== 'unchanged')
    .slice(0, 2500)
    .map((line) => {
      const lineNum = line.leftLineNum ?? line.rightLineNum ?? '';
      return `${line.type === 'added' ? '+' : '-'} [L${lineNum}] ${line.text}`;
    });

  if (diffBody.length === 0) {
    diffBody.push('No differences detected.');
  }

  return [...header, ...diffBody, '```', ''].join('\n');
}

export function buildComparisonReportCsv(params: {
  leftLabel: string;
  rightLabel: string;
  result: DocumentComparisonResult;
  includeUnchanged?: boolean;
}): string {
  const { leftLabel, rightLabel, result, includeUnchanged = false } = params;
  const escapeCsv = (val: string) => `"${val.replace(/"/g, '""')}"`;

  const rows = result.sideBySideRows.filter((row) =>
    includeUnchanged ? true : row.rowType !== 'unchanged',
  );

  const lines: string[] = [
    [
      'Row',
      'Status',
      'Block',
      `Line A (${leftLabel})`,
      `Line B (${rightLabel})`,
      `Text A (${leftLabel})`,
      `Text B (${rightLabel})`,
    ]
      .map(escapeCsv)
      .join(','),
  ];

  rows.slice(0, 5000).forEach((row, idx) => {
    lines.push(
      [
        String(idx + 1),
        row.rowType.toUpperCase(),
        row.blockId ? String(row.blockId) : '',
        row.leftLineNum ? String(row.leftLineNum) : '',
        row.rightLineNum ? String(row.rightLineNum) : '',
        row.leftText,
        row.rightText,
      ]
        .map(escapeCsv)
        .join(','),
    );
  });

  return lines.join('\n');
}

export function buildComparisonPlainTextDiff(params: {
  leftLabel: string;
  rightLabel: string;
  result: DocumentComparisonResult;
}): string {
  const { leftLabel, rightLabel, result } = params;
  const lines = [
    `DOXORA Document Comparison`,
    `A: ${leftLabel}`,
    `B: ${rightLabel}`,
    `Similarity: ${result.similarityPct}% | Modified: ${result.modifiedLines} | Added: +${result.pureAddedLines} | Removed: -${result.pureRemovedLines} | Unchanged: ${result.unchangedLines}`,
    `------------------------------------------------------------`,
  ];

  const changedRows = result.sideBySideRows.filter((r) => r.rowType !== 'unchanged');
  if (changedRows.length === 0) {
    lines.push('No line differences found.');
    return lines.join('\n');
  }

  for (const row of changedRows.slice(0, 2000)) {
    if (row.rowType === 'modified') {
      lines.push(`[~ L${row.leftLineNum} -> L${row.rightLineNum}]`);
      lines.push(`  - A: ${row.leftText}`);
      lines.push(`  + B: ${row.rightText}`);
    } else if (row.rowType === 'removed') {
      lines.push(`[- L${row.leftLineNum}] ${row.leftText}`);
    } else if (row.rowType === 'added') {
      lines.push(`[+ L${row.rightLineNum}] ${row.rightText}`);
    }
  }

  return lines.join('\n');
}

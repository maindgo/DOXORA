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
  leftLineNum: number | null;
  rightLineNum: number | null;
  text: string;
  segments?: WordSegment[];
}

export interface SideBySideDiffRow {
  index: number;
  rowType: 'unchanged' | 'modified' | 'added' | 'removed';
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
  addedLines: number;
  removedLines: number;
  unchangedLines: number;
  totalDiffBlocks: number;
  similarityPct: number;
  isIdentical: boolean;
  truncatedWarning: string | null;
  fallbackNotice: string | null;
}

const MAX_LINES_PER_SIDE = 10000;
const MAX_LINE_LENGTH_FOR_WORD_DIFF = 1800;

export function normalizeComparableText(raw: string, smartPdfSentenceSplit: boolean): string {
  const base = (raw || '')
    .replace(/\u0000/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  if (!smartPdfSentenceSplit) return base;

  const lines = base.split('\n');
  const wrapped: string[] = [];
  for (const line of lines) {
    if (line.length > 180) {
      // PDF extraction often joins an entire page onto one line; break at sentence ends for readable diffs
      const sentences = line.split(/(?<=[.!?])\s+(?=[A-Z0-9[(])/g);
      for (const s of sentences) {
        wrapped.push(s);
      }
    } else {
      wrapped.push(line);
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
    // Graceful fallback when two documents diverge beyond Myers edit threshold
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
          leftLineNum: leftLineCursor,
          rightLineNum: rightLineCursor,
          text: line,
        });
        sideBySideRows.push({
          index: sideBySideRows.length,
          rowType: 'unchanged',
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

    // Group adjacent removed + added chunks so we can pair lines and compute inline word diffs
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

    if (remLines.length > 0 || addLines.length > 0) {
      totalDiffBlocks += 1;
    }

    const pairCount = Math.max(remLines.length, addLines.length);
    const pairedSegments: Array<{ leftSegments?: WordSegment[]; rightSegments?: WordSegment[] }> = [];

    for (let k = 0; k < pairCount; k += 1) {
      const lText = remLines[k];
      const rText = addLines[k];
      if (lText !== undefined && rText !== undefined) {
        const inline = computeInlineWordSegments(lText, rText, options.ignoreCase);
        pairedSegments[k] = inline ?? {};
        sideBySideRows.push({
          index: sideBySideRows.length,
          rowType: 'modified',
          leftLineNum: leftLineCursor + k,
          rightLineNum: rightLineCursor + k,
          leftText: lText,
          rightText: rText,
          leftSegments: inline?.leftSegments,
          rightSegments: inline?.rightSegments,
        });
      } else if (lText !== undefined) {
        pairedSegments[k] = {};
        sideBySideRows.push({
          index: sideBySideRows.length,
          rowType: 'removed',
          leftLineNum: leftLineCursor + k,
          rightLineNum: null,
          leftText: lText,
          rightText: '',
        });
      } else if (rText !== undefined) {
        pairedSegments[k] = {};
        sideBySideRows.push({
          index: sideBySideRows.length,
          rowType: 'added',
          leftLineNum: null,
          rightLineNum: rightLineCursor + k,
          leftText: '',
          rightText: rText,
        });
      }
    }

    for (let k = 0; k < remLines.length; k += 1) {
      unifiedLines.push({
        index: unifiedLines.length,
        type: 'removed',
        leftLineNum: leftLineCursor,
        rightLineNum: null,
        text: remLines[k],
        segments: pairedSegments[k]?.leftSegments,
      });
      leftLineCursor += 1;
      removedLines += 1;
    }

    for (let k = 0; k < addLines.length; k += 1) {
      unifiedLines.push({
        index: unifiedLines.length,
        type: 'added',
        leftLineNum: null,
        rightLineNum: rightLineCursor,
        text: addLines[k],
        segments: pairedSegments[k]?.rightSegments,
      });
      rightLineCursor += 1;
      addedLines += 1;
    }
  }

  const totalCompared = unchangedLines + Math.max(addedLines, removedLines);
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
    unchangedLines,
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
    `- **Baseline (Document A):** ${leftLabel}`,
    `- **Revised (Document B):** ${rightLabel}`,
    `- **Similarity:** ${result.similarityPct}%`,
    `- **Added Lines:** +${result.addedLines}`,
    `- **Removed Lines:** -${result.removedLines}`,
    `- **Unchanged Lines:** ${result.unchangedLines}`,
    ``,
    `## Line-by-Line Differences`,
    ``,
    '```diff',
  ];

  const diffBody = result.unifiedLines
    .filter((line) => line.type !== 'unchanged')
    .slice(0, 2000)
    .map((line) => `${line.type === 'added' ? '+' : '-'} ${line.text}`);

  if (diffBody.length === 0) {
    diffBody.push('No differences detected.');
  }

  return [...header, ...diffBody, '```', ''].join('\n');
}

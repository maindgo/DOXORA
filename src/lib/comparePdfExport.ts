import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { CompareOptions, DocumentComparisonResult, SideBySideDiffRow } from './compareEngine';

export interface ComparisonPdfExportParams {
  leftLabel: string;
  rightLabel: string;
  result: DocumentComparisonResult;
  options: CompareOptions;
  changesOnly: boolean;
}

const MAX_PDF_EXPORT_ROWS = 2500;

/**
 * pdf-lib StandardFonts only support WinAnsi encoding (0x20-0x7E, 0xA0-0xFF).
 * Transliterate common Unicode punctuation/currency/symbols so export never throws.
 */
export function toWinAnsiSafe(input: string): string {
  const replaced = (input || '')
    .replace(/\u00A0/g, ' ')
    .replace(/\t/g, '  ')
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/[\u2022\u25E6\u25AA\u25AB\u25CF]/g, '*')
    .replace(/\u2026/g, '...')
    .replace(/\u2194/g, '<->')
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/\u20B9/g, 'INR ')
    .replace(/\u20AC/g, 'EUR ')
    .replace(/\u00A3/g, 'GBP ')
    .replace(/\u00A5/g, 'JPY ')
    .replace(/\u2264/g, '<=')
    .replace(/\u2265/g, '>=')
    .replace(/\u2260/g, '!=')
    .replace(/\u2713|\u2714/g, '[ok]')
    .replace(/\u2715|\u2717/g, '[x]');

  let safe = '';
  for (let i = 0; i < replaced.length; i += 1) {
    const code = replaced.charCodeAt(i);
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff)) {
      safe += replaced[i];
    } else if (code === 0x0a || code === 0x0d) {
      safe += ' ';
    } else {
      safe += '?';
    }
  }
  return safe;
}

function wrapTextToWidth(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const clean = toWinAnsiSafe(text).trimEnd();
  if (!clean) return [' '];

  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  const pushWrappedToken = (token: string) => {
    let chunk = '';
    for (let i = 0; i < token.length; i += 1) {
      const candidate = chunk + token[i];
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth || chunk.length === 0) {
        chunk = candidate;
      } else {
        lines.push(chunk);
        chunk = token[i];
      }
    }
    if (chunk) {
      current = chunk;
    }
  };

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        current = '';
      }
      if (font.widthOfTextAtSize(word, fontSize) <= maxWidth) {
        current = word;
      } else {
        pushWrappedToken(word);
      }
    }
  }

  if (current) {
    lines.push(current);
  }

  return lines.length > 0 ? lines : [' '];
}

const MAPPED_UNICODE_SYMBOLS_REGEX =
  /[\u00A0\u2018\u2019\u201A\u2032\u201C\u201D\u201E\u2033\u2013\u2014\u2212\u2022\u25E6\u25AA\u25AB\u25CF\u2026\u2194\u2192\u2190\u20B9\u20AC\u00A3\u00A5\u2264\u2265\u2260\u2713\u2714\u2715\u2717]/g;

function hasUnmappableComparisonChars(text: string): boolean {
  const cleaned = (text || '').replace(MAPPED_UNICODE_SYMBOLS_REGEX, '');
  for (let i = 0; i < cleaned.length; i += 1) {
    const code = cleaned.charCodeAt(i);
    if (code === 0x0a || code === 0x0d || code === 0x09) continue;
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff)) continue;
    return true;
  }
  return false;
}

function wrapComparisonCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const clean = (text || '').trimEnd();
  if (!clean) return [' '];
  const words = clean.split(' ');
  const out: string[] = [];
  let current = '';

  for (const w of words) {
    const cand = current ? `${current} ${w}` : w;
    if (ctx.measureText(cand).width <= maxWidth) {
      current = cand;
    } else {
      if (current) {
        out.push(current);
        current = '';
      }
      if (ctx.measureText(w).width <= maxWidth) {
        current = w;
      } else {
        let chunk = '';
        for (let i = 0; i < w.length; i += 1) {
          const next = chunk + w[i];
          if (ctx.measureText(next).width <= maxWidth || chunk.length === 0) {
            chunk = next;
          } else {
            out.push(chunk);
            chunk = w[i];
          }
        }
        if (chunk) current = chunk;
      }
    }
  }
  if (current) out.push(current);
  return out.length > 0 ? out : [' '];
}

async function comparisonCanvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png'),
  );
  if (blob) {
    return new Uint8Array(await blob.arrayBuffer());
  }
  const url = canvas.toDataURL('image/png');
  const base64 = url.split(',')[1] || '';
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function generateUnicodeComparisonPdfBytes(
  params: ComparisonPdfExportParams,
): Promise<Uint8Array> {
  const { leftLabel, rightLabel, result, changesOnly } = params;
  const PAGE_W = 595.28;
  const PAGE_H = 841.89;
  const SCALE = 2;
  const CANVAS_W = Math.round(PAGE_W * SCALE);
  const CANVAS_H = Math.round(PAGE_H * SCALE);
  const MARGIN_X = 36 * SCALE;
  const CONTENT_W = CANVAS_W - MARGIN_X * 2;
  const COL_LA_W = 36 * SCALE;
  const COL_LB_W = 36 * SCALE;
  const COL_STATUS_W = 56 * SCALE;
  const COL_TEXT_X = MARGIN_X + COL_LA_W + COL_LB_W + COL_STATUS_W + 8 * SCALE;
  const COL_TEXT_W = CONTENT_W - (COL_LA_W + COL_LB_W + COL_STATUS_W + 14 * SCALE);
  const BOTTOM_Y = CANVAS_H - 46 * SCALE;
  const BODY_PX = 8.4 * SCALE;
  const LINE_H = 12 * SCALE;
  const FONT_FAMILY = '"Noto Sans", "Nirmala UI", "Segoe UI", system-ui, sans-serif';

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(toWinAnsiSafe(`DOXORA Comparison - ${leftLabel} vs ${rightLabel}`));
  pdfDoc.setCreator('DOXORA Document Comparison');

  const drawHeader = (ctx: CanvasRenderingContext2D, y: number): number => {
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(MARGIN_X, y, CONTENT_W, 20 * SCALE);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 0.75 * SCALE;
    ctx.strokeRect(MARGIN_X, y, CONTENT_W, 20 * SCALE);

    ctx.font = `bold ${7.5 * SCALE}px ${FONT_FAMILY}`;
    ctx.fillStyle = '#334155';
    ctx.fillText('Line A', MARGIN_X + 4 * SCALE, y + 13 * SCALE);
    ctx.fillText('Line B', MARGIN_X + COL_LA_W + 4 * SCALE, y + 13 * SCALE);
    ctx.fillText('Type', MARGIN_X + COL_LA_W + COL_LB_W + 4 * SCALE, y + 13 * SCALE);
    ctx.fillText('Line-by-Line Content', COL_TEXT_X, y + 13 * SCALE);
    return y + 20 * SCALE;
  };

  const createPage = (isFirst: boolean) => {
    const canvas = document.createElement('canvas');
    canvas.width = CANVAS_W;
    canvas.height = CANVAS_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Unable to initialize canvas for comparison PDF export.');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    if (!isFirst) {
      return { canvas, ctx, y: drawHeader(ctx, 38 * SCALE) };
    }

    let y = 36 * SCALE;
    ctx.fillStyle = '#111827';
    ctx.fillRect(MARGIN_X, y, CONTENT_W, 50 * SCALE);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `bold ${11.5 * SCALE}px ${FONT_FAMILY}`;
    ctx.fillText('DOXORA  |  DOCUMENT COMPARISON REPORT', MARGIN_X + 14 * SCALE, y + 21 * SCALE);
    ctx.fillStyle = '#CBD5E1';
    ctx.font = `${8.5 * SCALE}px ${FONT_FAMILY}`;
    ctx.fillText(
      `Generated ${new Date().toLocaleString()}  ·  ${changesOnly ? 'CHANGES ONLY' : 'FULL COMPARISON'}`,
      MARGIN_X + 14 * SCALE,
      y + 38 * SCALE,
    );
    y += 58 * SCALE;

    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(MARGIN_X, y, CONTENT_W, 38 * SCALE);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 0.75 * SCALE;
    ctx.strokeRect(MARGIN_X, y, CONTENT_W, 38 * SCALE);

    ctx.font = `bold ${8.2 * SCALE}px ${FONT_FAMILY}`;
    ctx.fillStyle = '#0F172A';
    ctx.fillText(`A: ${leftLabel}`.slice(0, 44), MARGIN_X + 10 * SCALE, y + 16 * SCALE);
    ctx.fillText(`B: ${rightLabel}`.slice(0, 44), MARGIN_X + CONTENT_W / 2 + 8 * SCALE, y + 16 * SCALE);
    ctx.font = `${7.8 * SCALE}px ${FONT_FAMILY}`;
    ctx.fillStyle = '#475569';
    ctx.fillText(
      `Match: ${result.similarityPct}%   |   Modified: ~${result.modifiedLines}   |   Added: +${result.pureAddedLines}   |   Removed: -${result.pureRemovedLines}   |   Unchanged: ${result.unchangedLines}`,
      MARGIN_X + 10 * SCALE,
      y + 31 * SCALE,
    );
    y += 48 * SCALE;

    return { canvas, ctx, y: drawHeader(ctx, y) };
  };

  const flushCanvasPage = async (canvas: HTMLCanvasElement) => {
    try {
      const pngBytes = await comparisonCanvasToPngBytes(canvas);
      const png = await pdfDoc.embedPng(pngBytes);
      const page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      page.drawImage(png, { x: 0, y: 0, width: PAGE_W, height: PAGE_H });
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  };

  let { canvas: activeCanvas, ctx: activeCtx, y: cursorY } = createPage(true);

  const ensureSpace = async (needed: number) => {
    if (cursorY + needed > BOTTOM_Y) {
      await flushCanvasPage(activeCanvas);
      const next = createPage(false);
      activeCanvas = next.canvas;
      activeCtx = next.ctx;
      cursorY = next.y;
    }
  };

  try {
    const rows: SideBySideDiffRow[] = (
      changesOnly ? result.sideBySideRows.filter((r) => r.rowType !== 'unchanged') : result.sideBySideRows
    ).slice(0, MAX_PDF_EXPORT_ROWS);

    if (rows.length === 0) {
      await ensureSpace(30 * SCALE);
      activeCtx.fillStyle = '#ECFDF5';
      activeCtx.fillRect(MARGIN_X, cursorY, CONTENT_W, 30 * SCALE);
      activeCtx.font = `bold ${9.5 * SCALE}px ${FONT_FAMILY}`;
      activeCtx.fillStyle = '#065F46';
      activeCtx.fillText(
        'No differences found between Document A and Document B.',
        MARGIN_X + 12 * SCALE,
        cursorY + 19 * SCALE,
      );
    } else {
      for (const row of rows) {
        activeCtx.font = `${BODY_PX}px ${FONT_FAMILY}`;
        const styledLines: Array<{ text: string; color: string }> = [];
        if (row.rowType === 'modified') {
          wrapComparisonCanvasText(activeCtx, `- ${row.leftText}`, COL_TEXT_W).forEach((l) =>
            styledLines.push({ text: l, color: '#B91C1C' }),
          );
          wrapComparisonCanvasText(activeCtx, `+ ${row.rightText}`, COL_TEXT_W).forEach((l) =>
            styledLines.push({ text: l, color: '#15803D' }),
          );
        } else if (row.rowType === 'removed') {
          wrapComparisonCanvasText(activeCtx, `- ${row.leftText}`, COL_TEXT_W).forEach((l) =>
            styledLines.push({ text: l, color: '#B91C1C' }),
          );
        } else if (row.rowType === 'added') {
          wrapComparisonCanvasText(activeCtx, `+ ${row.rightText}`, COL_TEXT_W).forEach((l) =>
            styledLines.push({ text: l, color: '#15803D' }),
          );
        } else {
          wrapComparisonCanvasText(activeCtx, row.leftText || ' ', COL_TEXT_W).forEach((l) =>
            styledLines.push({ text: l, color: '#334155' }),
          );
        }

        const rowH = Math.max(17 * SCALE, styledLines.length * LINE_H + 6 * SCALE);
        await ensureSpace(rowH);

        activeCtx.fillStyle =
          row.rowType === 'modified'
            ? '#FFFBEB'
            : row.rowType === 'removed'
              ? '#FEF2F2'
              : row.rowType === 'added'
                ? '#ECFDF5'
                : '#FFFFFF';
        activeCtx.fillRect(MARGIN_X, cursorY, CONTENT_W, rowH);
        activeCtx.strokeStyle = '#E2E8F0';
        activeCtx.lineWidth = 0.5 * SCALE;
        activeCtx.strokeRect(MARGIN_X, cursorY, CONTENT_W, rowH);

        const textTopY = cursorY + 11.5 * SCALE;
        activeCtx.font = `${7.5 * SCALE}px ${FONT_FAMILY}`;
        activeCtx.fillStyle = '#64748B';
        activeCtx.fillText(row.leftLineNum ? String(row.leftLineNum) : '-', MARGIN_X + 5 * SCALE, textTopY);
        activeCtx.fillText(
          row.rightLineNum ? String(row.rightLineNum) : '-',
          MARGIN_X + COL_LA_W + 5 * SCALE,
          textTopY,
        );

        activeCtx.font = `bold ${7.2 * SCALE}px ${FONT_FAMILY}`;
        activeCtx.fillStyle =
          row.rowType === 'modified'
            ? '#B45309'
            : row.rowType === 'added'
              ? '#15803D'
              : row.rowType === 'removed'
                ? '#B91C1C'
                : '#64748B';
        activeCtx.fillText(
          row.rowType === 'modified'
            ? '[~] MOD'
            : row.rowType === 'added'
              ? '[+] ADD'
              : row.rowType === 'removed'
                ? '[-] DEL'
                : '[ ] SAME',
          MARGIN_X + COL_LA_W + COL_LB_W + 4 * SCALE,
          textTopY,
        );

        activeCtx.font = `${BODY_PX}px ${FONT_FAMILY}`;
        styledLines.forEach((lineObj, lIdx) => {
          activeCtx.fillStyle = lineObj.color;
          activeCtx.fillText(lineObj.text, COL_TEXT_X, textTopY + lIdx * LINE_H);
        });

        cursorY += rowH;
      }
    }

    await flushCanvasPage(activeCanvas);
  } finally {
    activeCanvas.width = 0;
    activeCanvas.height = 0;
  }

  // Stamp clean vector footers across all pages
  const footerFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const pages = pdfDoc.getPages();
  const totalPages = pages.length;
  const PT_MARGIN_X = 36;
  pages.forEach((page, idx) => {
    page.drawLine({
      start: { x: PT_MARGIN_X, y: 30 },
      end: { x: PAGE_W - PT_MARGIN_X, y: 30 },
      thickness: 0.5,
      color: rgb(0.86, 0.89, 0.93),
    });
    page.drawText(toWinAnsiSafe(`DOXORA Comparison  |  ${leftLabel} vs ${rightLabel}`).slice(0, 90), {
      x: PT_MARGIN_X,
      y: 18,
      size: 7.2,
      font: footerFont,
      color: rgb(0.4, 0.46, 0.54),
    });
    const numLabel = `Page ${idx + 1} of ${totalPages}`;
    const numW = footerFont.widthOfTextAtSize(numLabel, 7.2);
    page.drawText(numLabel, {
      x: PAGE_W - PT_MARGIN_X - numW,
      y: 18,
      size: 7.2,
      font: footerFont,
      color: rgb(0.4, 0.46, 0.54),
    });
  });

  return pdfDoc.save();
}

export async function generateComparisonPdfBytes(
  params: ComparisonPdfExportParams,
): Promise<Uint8Array> {
  const { leftLabel, rightLabel, result, options, changesOnly } = params;

  const sampleText = [
    leftLabel,
    rightLabel,
    ...result.sideBySideRows
      .slice(0, 400)
      .map((r) => `${r.leftText}\n${r.rightText}`),
  ].join('\n');
  if (hasUnmappableComparisonChars(sampleText) && typeof document !== 'undefined') {
    return generateUnicodeComparisonPdfBytes(params);
  }

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(toWinAnsiSafe(`DOXORA Comparison - ${leftLabel} vs ${rightLabel}`));
  pdfDoc.setSubject('Line-by-Line Document Comparison Report');
  pdfDoc.setCreator('DOXORA Document Comparison');

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);

  const PAGE_W = 595.28; // A4 width pt
  const PAGE_H = 841.89; // A4 height pt
  const MARGIN_X = 36;
  const CONTENT_W = PAGE_W - MARGIN_X * 2;
  const BOTTOM_MARGIN = 44;

  // Table column geometry
  const COL_LA_W = 36;
  const COL_LB_W = 36;
  const COL_STATUS_W = 54;
  const COL_TEXT_X = MARGIN_X + COL_LA_W + COL_LB_W + COL_STATUS_W + 8;
  const COL_TEXT_W = CONTENT_W - (COL_LA_W + COL_LB_W + COL_STATUS_W + 14);
  const BODY_FONT_SIZE = 8.4;
  const LINE_H = 11.5;

  const C_SLATE_900 = rgb(0.07, 0.09, 0.15);
  const C_SLATE_700 = rgb(0.22, 0.27, 0.34);
  const C_SLATE_500 = rgb(0.4, 0.46, 0.54);
  const C_BORDER = rgb(0.86, 0.89, 0.93);
  const C_BRAND = rgb(0.15, 0.39, 0.92);
  const C_BG_HEADER = rgb(0.96, 0.97, 0.99);
  const C_BG_ADD = rgb(0.93, 0.99, 0.95);
  const C_FG_ADD = rgb(0.05, 0.43, 0.22);
  const C_BG_REM = rgb(0.99, 0.94, 0.94);
  const C_FG_REM = rgb(0.68, 0.11, 0.14);
  const C_BG_MOD = rgb(1, 0.98, 0.92);
  const C_FG_MOD = rgb(0.66, 0.38, 0.04);

  const pages: PDFPage[] = [];
  let page = pdfDoc.addPage([PAGE_W, PAGE_H]);
  pages.push(page);
  let cursorY = PAGE_H - 36;

  const drawTableHeader = () => {
    page.drawRectangle({
      x: MARGIN_X,
      y: cursorY - 20,
      width: CONTENT_W,
      height: 20,
      color: C_BG_HEADER,
      borderColor: C_BORDER,
      borderWidth: 0.75,
    });

    const headerY = cursorY - 13.5;
    page.drawText('Line A', { x: MARGIN_X + 4, y: headerY, size: 7.5, font: fontBold, color: C_SLATE_700 });
    page.drawText('Line B', {
      x: MARGIN_X + COL_LA_W + 4,
      y: headerY,
      size: 7.5,
      font: fontBold,
      color: C_SLATE_700,
    });
    page.drawText('Type', {
      x: MARGIN_X + COL_LA_W + COL_LB_W + 4,
      y: headerY,
      size: 7.5,
      font: fontBold,
      color: C_SLATE_700,
    });
    page.drawText('Line-by-Line Content', {
      x: COL_TEXT_X,
      y: headerY,
      size: 7.5,
      font: fontBold,
      color: C_SLATE_700,
    });
    cursorY -= 20;
  };

  const ensureSpace = (neededHeight: number) => {
    if (cursorY - neededHeight < BOTTOM_MARGIN) {
      page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      pages.push(page);
      cursorY = PAGE_H - 38;
      drawTableHeader();
    }
  };

  // 1. Report Title Banner
  page.drawRectangle({
    x: MARGIN_X,
    y: cursorY - 50,
    width: CONTENT_W,
    height: 50,
    color: C_SLATE_900,
  });

  page.drawText('DOXORA  |  DOCUMENT COMPARISON REPORT', {
    x: MARGIN_X + 14,
    y: cursorY - 21,
    size: 11.5,
    font: fontBold,
    color: rgb(1, 1, 1),
  });

  const dateStr = toWinAnsiSafe(
    new Date().toLocaleString('en-US', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }),
  );
  page.drawText(`Generated ${dateStr}`, {
    x: MARGIN_X + 14,
    y: cursorY - 38,
    size: 8.5,
    font: fontRegular,
    color: rgb(0.75, 0.81, 0.9),
  });

  const scopeBadge = changesOnly ? 'CHANGES ONLY' : 'FULL LINE COMPARISON';
  const badgeW = fontBold.widthOfTextAtSize(scopeBadge, 7.5) + 12;
  page.drawRectangle({
    x: MARGIN_X + CONTENT_W - badgeW - 12,
    y: cursorY - 29,
    width: badgeW,
    height: 16,
    color: C_BRAND,
  });
  page.drawText(scopeBadge, {
    x: MARGIN_X + CONTENT_W - badgeW - 6,
    y: cursorY - 23.5,
    size: 7.5,
    font: fontBold,
    color: rgb(1, 1, 1),
  });

  cursorY -= 62;

  // 2. Document A & Document B Metadata Box
  const safeLeftLabel = wrapTextToWidth(leftLabel, fontBold, 8.5, CONTENT_W / 2 - 20)[0];
  const safeRightLabel = wrapTextToWidth(rightLabel, fontBold, 8.5, CONTENT_W / 2 - 20)[0];

  page.drawRectangle({
    x: MARGIN_X,
    y: cursorY - 42,
    width: CONTENT_W,
    height: 42,
    color: C_BG_HEADER,
    borderColor: C_BORDER,
    borderWidth: 0.75,
  });

  page.drawText('DOCUMENT A (BASELINE)', {
    x: MARGIN_X + 10,
    y: cursorY - 13,
    size: 7,
    font: fontBold,
    color: C_SLATE_500,
  });
  page.drawText(safeLeftLabel, {
    x: MARGIN_X + 10,
    y: cursorY - 25,
    size: 8.8,
    font: fontBold,
    color: C_SLATE_900,
  });
  page.drawText(`${result.leftLineCount} lines | ${result.leftWordCount} words`, {
    x: MARGIN_X + 10,
    y: cursorY - 36,
    size: 7.5,
    font: fontRegular,
    color: C_SLATE_500,
  });

  const midX = MARGIN_X + CONTENT_W / 2;
  page.drawLine({
    start: { x: midX, y: cursorY },
    end: { x: midX, y: cursorY - 42 },
    thickness: 0.75,
    color: C_BORDER,
  });

  page.drawText('DOCUMENT B (REVISED)', {
    x: midX + 10,
    y: cursorY - 13,
    size: 7,
    font: fontBold,
    color: C_SLATE_500,
  });
  page.drawText(safeRightLabel, {
    x: midX + 10,
    y: cursorY - 25,
    size: 8.8,
    font: fontBold,
    color: C_SLATE_900,
  });
  page.drawText(`${result.rightLineCount} lines | ${result.rightWordCount} words`, {
    x: midX + 10,
    y: cursorY - 36,
    size: 7.5,
    font: fontRegular,
    color: C_SLATE_500,
  });

  cursorY -= 52;

  // 3. Five Metric Summary Tiles
  const metrics = [
    { label: 'MATCH RATE', value: `${result.similarityPct}%`, color: C_BRAND },
    { label: 'MODIFIED', value: `~${result.modifiedLines}`, color: C_FG_MOD },
    { label: 'ADDED', value: `+${result.pureAddedLines}`, color: C_FG_ADD },
    { label: 'REMOVED', value: `-${result.pureRemovedLines}`, color: C_FG_REM },
    { label: 'UNCHANGED', value: `${result.unchangedLines}`, color: C_SLATE_700 },
  ];

  const tileGap = 6;
  const tileW = (CONTENT_W - tileGap * (metrics.length - 1)) / metrics.length;
  metrics.forEach((m, idx) => {
    const tx = MARGIN_X + idx * (tileW + tileGap);
    page.drawRectangle({
      x: tx,
      y: cursorY - 36,
      width: tileW,
      height: 36,
      color: rgb(1, 1, 1),
      borderColor: C_BORDER,
      borderWidth: 0.75,
    });
    page.drawText(m.label, {
      x: tx + 8,
      y: cursorY - 12,
      size: 6.8,
      font: fontBold,
      color: C_SLATE_500,
    });
    page.drawText(m.value, {
      x: tx + 8,
      y: cursorY - 28,
      size: 12,
      font: fontBold,
      color: m.color,
    });
  });

  cursorY -= 44;

  const activeOpts = [
    `Ignore whitespace: ${options.ignoreWhitespace ? 'Yes' : 'No'}`,
    `Ignore case: ${options.ignoreCase ? 'Yes' : 'No'}`,
    `Smart line split: ${options.smartPdfSentenceSplit ? 'Yes' : 'No'}`,
    `Diff blocks: ${result.totalDiffBlocks}`,
  ].join('   |   ');
  page.drawText(activeOpts, {
    x: MARGIN_X,
    y: cursorY - 8,
    size: 7.4,
    font: fontRegular,
    color: C_SLATE_500,
  });

  cursorY -= 20;

  // 4. Line-by-Line Comparison Rows
  const allRows: SideBySideDiffRow[] = changesOnly
    ? result.sideBySideRows.filter((r) => r.rowType !== 'unchanged')
    : result.sideBySideRows;

  drawTableHeader();

  if (allRows.length === 0) {
    ensureSpace(36);
    page.drawRectangle({
      x: MARGIN_X,
      y: cursorY - 30,
      width: CONTENT_W,
      height: 30,
      color: C_BG_ADD,
      borderColor: C_BORDER,
      borderWidth: 0.5,
    });
    page.drawText('No differences found between Document A and Document B.', {
      x: MARGIN_X + 12,
      y: cursorY - 19,
      size: 9.5,
      font: fontBold,
      color: C_FG_ADD,
    });
    cursorY -= 30;
  } else {
    const cappedRows = allRows.slice(0, MAX_PDF_EXPORT_ROWS);

    for (const row of cappedRows) {
      interface StyledLine {
        text: string;
        color: ReturnType<typeof rgb>;
      }

      const contentLines: StyledLine[] = [];

      if (row.rowType === 'modified') {
        const leftWrapped = wrapTextToWidth(`- ${row.leftText}`, fontMono, BODY_FONT_SIZE, COL_TEXT_W);
        const rightWrapped = wrapTextToWidth(`+ ${row.rightText}`, fontMono, BODY_FONT_SIZE, COL_TEXT_W);
        leftWrapped.forEach((line) => contentLines.push({ text: line, color: C_FG_REM }));
        rightWrapped.forEach((line) => contentLines.push({ text: line, color: C_FG_ADD }));
      } else if (row.rowType === 'removed') {
        const wrapped = wrapTextToWidth(`- ${row.leftText}`, fontMono, BODY_FONT_SIZE, COL_TEXT_W);
        wrapped.forEach((line) => contentLines.push({ text: line, color: C_FG_REM }));
      } else if (row.rowType === 'added') {
        const wrapped = wrapTextToWidth(`+ ${row.rightText}`, fontMono, BODY_FONT_SIZE, COL_TEXT_W);
        wrapped.forEach((line) => contentLines.push({ text: line, color: C_FG_ADD }));
      } else {
        const wrapped = wrapTextToWidth(row.leftText || ' ', fontMono, BODY_FONT_SIZE, COL_TEXT_W);
        wrapped.forEach((line) => contentLines.push({ text: line, color: C_SLATE_700 }));
      }

      const rowHeight = Math.max(17, contentLines.length * LINE_H + 6);
      ensureSpace(rowHeight);

      const bgColor =
        row.rowType === 'modified'
          ? C_BG_MOD
          : row.rowType === 'removed'
            ? C_BG_REM
            : row.rowType === 'added'
              ? C_BG_ADD
              : rgb(1, 1, 1);

      page.drawRectangle({
        x: MARGIN_X,
        y: cursorY - rowHeight,
        width: CONTENT_W,
        height: rowHeight,
        color: bgColor,
        borderColor: C_BORDER,
        borderWidth: 0.4,
      });

      const firstLineY = cursorY - 11.5;
      page.drawText(row.leftLineNum ? String(row.leftLineNum) : '-', {
        x: MARGIN_X + 5,
        y: firstLineY,
        size: 7.5,
        font: fontMono,
        color: C_SLATE_500,
      });
      page.drawText(row.rightLineNum ? String(row.rightLineNum) : '-', {
        x: MARGIN_X + COL_LA_W + 5,
        y: firstLineY,
        size: 7.5,
        font: fontMono,
        color: C_SLATE_500,
      });

      const statusLabel =
        row.rowType === 'modified'
          ? '[~] MOD'
          : row.rowType === 'added'
            ? '[+] ADD'
            : row.rowType === 'removed'
              ? '[-] DEL'
              : '[ ] SAME';
      const statusColor =
        row.rowType === 'modified'
          ? C_FG_MOD
          : row.rowType === 'added'
            ? C_FG_ADD
            : row.rowType === 'removed'
              ? C_FG_REM
              : C_SLATE_500;

      page.drawText(statusLabel, {
        x: MARGIN_X + COL_LA_W + COL_LB_W + 4,
        y: firstLineY,
        size: 7.2,
        font: fontBold,
        color: statusColor,
      });

      contentLines.forEach((lineObj, lineIdx) => {
        page.drawText(lineObj.text, {
          x: COL_TEXT_X,
          y: firstLineY - lineIdx * LINE_H,
          size: BODY_FONT_SIZE,
          font: fontMono,
          color: lineObj.color,
        });
      });

      cursorY -= rowHeight;
    }

    if (allRows.length > MAX_PDF_EXPORT_ROWS) {
      ensureSpace(24);
      page.drawText(
        `Note: Output truncated to ${MAX_PDF_EXPORT_ROWS.toLocaleString()} rows out of ${allRows.length.toLocaleString()} total rows. Export as CSV or Changes Only PDF for concise review.`,
        {
          x: MARGIN_X + 4,
          y: cursorY - 14,
          size: 7.5,
          font: fontBold,
          color: C_FG_MOD,
        },
      );
    }
  }

  // 5. Add clean footer + Page numbers across every page
  const totalPages = pages.length;
  pages.forEach((p, idx) => {
    p.drawLine({
      start: { x: MARGIN_X, y: 30 },
      end: { x: PAGE_W - MARGIN_X, y: 30 },
      thickness: 0.5,
      color: C_BORDER,
    });
    p.drawText(toWinAnsiSafe(`DOXORA Comparison  |  ${leftLabel} vs ${rightLabel}`).slice(0, 90), {
      x: MARGIN_X,
      y: 18,
      size: 7.2,
      font: fontRegular,
      color: C_SLATE_500,
    });
    const pageNumText = `Page ${idx + 1} of ${totalPages}`;
    const numW = fontRegular.widthOfTextAtSize(pageNumText, 7.2);
    p.drawText(pageNumText, {
      x: PAGE_W - MARGIN_X - numW,
      y: 18,
      size: 7.2,
      font: fontRegular,
      color: C_SLATE_500,
    });
  });

  return pdfDoc.save();
}

export async function generateComparisonDocxBlob(params: {
  leftLabel: string;
  rightLabel: string;
  result: DocumentComparisonResult;
  changesOnly: boolean;
}): Promise<Blob> {
  const { leftLabel, rightLabel, result, changesOnly } = params;
  const rows = (changesOnly
    ? result.sideBySideRows.filter((r) => r.rowType !== 'unchanged')
    : result.sideBySideRows
  ).slice(0, 2000);

  const paragraphs: Paragraph[] = [
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      children: [new TextRun({ text: 'DOXORA Document Comparison Report', bold: true })],
      spacing: { after: 160 },
    }),
    new Paragraph({
      children: [
        new TextRun({ text: 'Document A (Baseline): ', bold: true }),
        new TextRun({ text: `${leftLabel} (${result.leftLineCount} lines, ${result.leftWordCount} words)` }),
      ],
    }),
    new Paragraph({
      children: [
        new TextRun({ text: 'Document B (Revised): ', bold: true }),
        new TextRun({ text: `${rightLabel} (${result.rightLineCount} lines, ${result.rightWordCount} words)` }),
      ],
      spacing: { after: 120 },
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Similarity: ${result.similarityPct}%   |   Modified: ~${result.modifiedLines}   |   Added: +${result.pureAddedLines}   |   Removed: -${result.pureRemovedLines}   |   Unchanged: ${result.unchangedLines}`,
          bold: true,
        }),
      ],
      spacing: { after: 220 },
    }),
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      children: [new TextRun({ text: changesOnly ? 'Changed Lines' : 'Line-by-Line Comparison', bold: true })],
      spacing: { after: 120 },
    }),
  ];

  if (rows.length === 0) {
    paragraphs.push(new Paragraph({ text: 'No differences detected.' }));
  } else {
    for (const row of rows) {
      if (row.rowType === 'modified') {
        paragraphs.push(
          new Paragraph({
            children: [
              new TextRun({
                text: `[L${row.leftLineNum} -> L${row.rightLineNum}] `,
                bold: true,
                color: 'B45309',
                size: 18,
              }),
              new TextRun({
                text: `- ${row.leftText}`,
                color: 'B91C1C',
                strike: true,
                size: 20,
              }),
              new TextRun({ text: '   ', size: 20 }),
              new TextRun({
                text: `+ ${row.rightText}`,
                color: '15803D',
                bold: true,
                size: 20,
              }),
            ],
            spacing: { after: 60 },
          }),
        );
      } else if (row.rowType === 'removed') {
        paragraphs.push(
          new Paragraph({
            children: [
              new TextRun({ text: `[- L${row.leftLineNum}] `, bold: true, color: 'B91C1C', size: 18 }),
              new TextRun({ text: row.leftText, color: 'B91C1C', strike: true, size: 20 }),
            ],
            spacing: { after: 40 },
          }),
        );
      } else if (row.rowType === 'added') {
        paragraphs.push(
          new Paragraph({
            children: [
              new TextRun({ text: `[+ L${row.rightLineNum}] `, bold: true, color: '15803D', size: 18 }),
              new TextRun({ text: row.rightText, color: '15803D', bold: true, size: 20 }),
            ],
            spacing: { after: 40 },
          }),
        );
      } else {
        paragraphs.push(
          new Paragraph({
            children: [
              new TextRun({
                text: `[L${row.leftLineNum}] ${row.leftText}`,
                color: '475569',
                size: 18,
              }),
            ],
            spacing: { after: 20 },
          }),
        );
      }
    }
  }

  const doc = new Document({
    sections: [{ properties: {}, children: paragraphs }],
  });

  return Packer.toBlob(doc);
}

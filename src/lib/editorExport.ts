import {
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import JSZip from 'jszip';
import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import { toWinAnsiSafe } from './comparePdfExport';

export type EditorExportFormat = 'pdf' | 'docx' | 'md' | 'txt' | 'html' | 'rtf' | 'zip';

export interface EditorExportInput {
  title: string;
  templateType: string;
  content: string;
}

export interface InlineSegment {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
}

export type MarkdownBlock =
  | { type: 'h1' | 'h2' | 'h3'; text: string }
  | { type: 'hr' }
  | { type: 'bullet' | 'numbered'; text: string; num?: string }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'paragraph'; text: string }
  | { type: 'blank' };

function isTableSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  return /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(trimmed);
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

export function stripInlineMarkdown(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(^|[\s(])\*([^*\n]+)\*(?=$|[\s.,;:!?)]|$)/g, '$1$2');
}

export function parseInlineMarkdownSegments(text: string): InlineSegment[] {
  if (!text) return [{ text: '' }];
  const segments: InlineSegment[] = [];
  const tokenRegex = /(\*\*[^*\n]+?\*\*|__[^_\n]+?__|`[^`\n]+?`|\*[^*\n]+?\*)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      segments.push({ text: text.slice(lastIdx, match.index) });
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      segments.push({ text: token.slice(2, -2), bold: true });
    } else if (token.startsWith('__') && token.endsWith('__') && token.length > 4) {
      segments.push({ text: token.slice(2, -2), bold: true });
    } else if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      segments.push({ text: token.slice(1, -1), code: true });
    } else if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
      segments.push({ text: token.slice(1, -1), italic: true });
    } else {
      segments.push({ text: token });
    }
    lastIdx = match.index + token.length;
  }

  if (lastIdx < text.length) {
    segments.push({ text: text.slice(lastIdx) });
  }
  return segments.length > 0 ? segments : [{ text }];
}

export function parseMarkdownBlocks(markdown: string = ''): MarkdownBlock[] {
  const safeMarkdown = typeof markdown === 'string' ? markdown : '';
  const lines = safeMarkdown.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (!trimmed) {
      blocks.push({ type: 'blank' });
      i += 1;
      continue;
    }

    // Markdown Table detection (header + |---| separator + rows)
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      isTableSeparatorLine(lines[i + 1])
    ) {
      const headers = splitTableRow(raw);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().includes('|') && !isTableSeparatorLine(lines[i])) {
        const cols = splitTableRow(lines[i]);
        while (cols.length < headers.length) cols.push('');
        rows.push(cols.slice(0, headers.length));
        i += 1;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    if (/^---+$/.test(trimmed) || /^\*\*\*+$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    if (trimmed.startsWith('### ')) {
      blocks.push({ type: 'h3', text: trimmed.slice(4) });
      i += 1;
      continue;
    }
    if (trimmed.startsWith('## ')) {
      blocks.push({ type: 'h2', text: trimmed.slice(3) });
      i += 1;
      continue;
    }
    if (trimmed.startsWith('# ')) {
      blocks.push({ type: 'h1', text: trimmed.slice(2) });
      i += 1;
      continue;
    }

    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      blocks.push({ type: 'bullet', text: trimmed.slice(2) });
      i += 1;
      continue;
    }

    const numMatch = /^(\d+\.)\s+(.*)$/.exec(trimmed);
    if (numMatch) {
      blocks.push({
        type: 'numbered',
        num: numMatch[1],
        text: numMatch[2],
      });
      i += 1;
      continue;
    }

    blocks.push({ type: 'paragraph', text: raw });
    i += 1;
  }

  return blocks;
}

const TRANSLITERATED_SYMBOLS_REGEX =
  /[\u00A0\u2018\u2019\u201A\u2032\u201C\u201D\u201E\u2033\u2013\u2014\u2212\u2022\u25E6\u25AA\u25AB\u25CF\u2026\u2194\u2192\u2190\u20B9\u20AC\u00A3\u00A5\u2264\u2265\u2260\u2713\u2714\u2715\u2717]/g;

/**
 * Checks whether characters exist that STILL cannot be represented after `toWinAnsiSafe`.
 * Currency symbols like `₹`, `€`, `£`, `¥`, arrows, and smart quotes are normalized
 * into clean WinAnsi so invoices with `₹` use crisp vector PDF tables!
 */
export function hasUnmappableUnicodeChars(text: string): boolean {
  const withoutMapped = (text || '').replace(TRANSLITERATED_SYMBOLS_REGEX, '');
  for (let i = 0; i < withoutMapped.length; i += 1) {
    const code = withoutMapped.charCodeAt(i);
    if (code === 0x0a || code === 0x0d || code === 0x09) continue;
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff)) continue;
    return true;
  }
  return false;
}

function wrapFontLines(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number,
): string[] {
  const clean = toWinAnsiSafe(stripInlineMarkdown(text)).trimEnd();
  if (!clean) return [''];
  const words = clean.split(' ');
  const out: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        out.push(current);
        current = '';
      }
      if (font.widthOfTextAtSize(word, fontSize) <= maxWidth) {
        current = word;
      } else {
        let chunk = '';
        for (let i = 0; i < word.length; i += 1) {
          const next = chunk + word[i];
          if (font.widthOfTextAtSize(next, fontSize) <= maxWidth || chunk.length === 0) {
            chunk = next;
          } else {
            out.push(chunk);
            chunk = word[i];
          }
        }
        if (chunk) current = chunk;
      }
    }
  }
  if (current) out.push(current);
  return out.length > 0 ? out : [''];
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const clean = stripInlineMarkdown(text).trimEnd();
  if (!clean) return [''];
  const words = clean.split(/\s+/);
  const out: string[] = [];
  let current = '';

  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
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
  return out.length > 0 ? out : [''];
}

async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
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

async function generateUnicodeCanvasDocumentPdfBytes(input: EditorExportInput): Promise<Uint8Array> {
  const PAGE_W = 595.28;
  const PAGE_H = 841.89;
  const SCALE = 2;
  const CANVAS_W = Math.round(PAGE_W * SCALE);
  const CANVAS_H = Math.round(PAGE_H * SCALE);
  const MARGIN_X = 42 * SCALE;
  const CONTENT_W = CANVAS_W - MARGIN_X * 2;
  const BOTTOM_Y = CANVAS_H - 54 * SCALE;
  const FONT_FAMILY = '"Noto Sans", "Nirmala UI", "Segoe UI", system-ui, sans-serif';

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(toWinAnsiSafe(input.title || 'DOXORA Document'));
  pdfDoc.setCreator('DOXORA Document Editor & Creator (Beta)');

  const createPageCanvas = (
    isFirst: boolean,
  ): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; startY: number } => {
    const canvas = document.createElement('canvas');
    canvas.width = CANVAS_W;
    canvas.height = CANVAS_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Unable to initialize canvas for PDF rendering.');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    if (isFirst) {
      ctx.fillStyle = '#111827';
      ctx.fillRect(MARGIN_X, 40 * SCALE, CONTENT_W, 48 * SCALE);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `bold ${12 * SCALE}px ${FONT_FAMILY}`;
      ctx.fillText((input.title || 'DOXORA Document').slice(0, 56), MARGIN_X + 14 * SCALE, 62 * SCALE);
      ctx.fillStyle = '#CBD5E1';
      ctx.font = `${8.5 * SCALE}px ${FONT_FAMILY}`;
      ctx.fillText(
        `DOXORA Editor & Creator (Beta)  ·  ${input.templateType}`,
        MARGIN_X + 14 * SCALE,
        78 * SCALE,
      );
      return { canvas, ctx, startY: 108 * SCALE };
    }
    return { canvas, ctx, startY: 48 * SCALE };
  };

  const flushCanvasPage = async (canvas: HTMLCanvasElement) => {
    try {
      const pngBytes = await canvasToPngBytes(canvas);
      const png = await pdfDoc.embedPng(pngBytes);
      const page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      page.drawImage(png, { x: 0, y: 0, width: PAGE_W, height: PAGE_H });
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  };

  let { canvas: activeCanvas, ctx: activeCtx, startY: cursorY } = createPageCanvas(true);

  const ensureSpace = async (needed: number) => {
    if (cursorY + needed > BOTTOM_Y) {
      await flushCanvasPage(activeCanvas);
      const next = createPageCanvas(false);
      activeCanvas = next.canvas;
      activeCtx = next.ctx;
      cursorY = next.startY;
    }
  };

  try {
    const blocks = parseMarkdownBlocks(input.content);
    for (const block of blocks) {
      if (block.type === 'blank') {
        cursorY += 8 * SCALE;
        continue;
      }

      if (block.type === 'hr') {
        await ensureSpace(14 * SCALE);
        activeCtx.strokeStyle = '#CBD5E1';
        activeCtx.lineWidth = 1 * SCALE;
        activeCtx.beginPath();
        activeCtx.moveTo(MARGIN_X, cursorY + 4 * SCALE);
        activeCtx.lineTo(MARGIN_X + CONTENT_W, cursorY + 4 * SCALE);
        activeCtx.stroke();
        cursorY += 14 * SCALE;
        continue;
      }

      if (block.type === 'h1' || block.type === 'h2' || block.type === 'h3') {
        const sizePt = block.type === 'h1' ? 14 : block.type === 'h2' ? 12 : 10.8;
        const fontPx = sizePt * SCALE;
        const lineH = (sizePt + 5) * SCALE;
        activeCtx.font = `bold ${fontPx}px ${FONT_FAMILY}`;
        activeCtx.fillStyle = '#0F172A';
        const lines = wrapCanvasText(activeCtx, block.text, CONTENT_W);
        cursorY += 4 * SCALE;
        for (const line of lines) {
          await ensureSpace(lineH);
          activeCtx.font = `bold ${fontPx}px ${FONT_FAMILY}`;
          activeCtx.fillStyle = '#0F172A';
          activeCtx.fillText(line, MARGIN_X, cursorY + fontPx);
          cursorY += lineH;
        }
        cursorY += 2 * SCALE;
        continue;
      }

      if (block.type === 'bullet' || block.type === 'numbered') {
        const prefix = block.type === 'numbered' ? `${block.num || '1.'} ` : '• ';
        const fontPx = 10 * SCALE;
        const lineH = 14.5 * SCALE;
        activeCtx.font = `${fontPx}px ${FONT_FAMILY}`;
        const lines = wrapCanvasText(activeCtx, block.text, CONTENT_W - 18 * SCALE);
        for (let idx = 0; idx < lines.length; idx += 1) {
          const line = lines[idx];
          await ensureSpace(lineH);
          if (idx === 0) {
            activeCtx.font = `bold ${fontPx}px ${FONT_FAMILY}`;
            activeCtx.fillStyle = '#2563EB';
            activeCtx.fillText(prefix, MARGIN_X + 4 * SCALE, cursorY + fontPx);
          }
          activeCtx.font = `${fontPx}px ${FONT_FAMILY}`;
          activeCtx.fillStyle = '#1E293B';
          activeCtx.fillText(line, MARGIN_X + 18 * SCALE, cursorY + fontPx);
          cursorY += lineH;
        }
        continue;
      }

      if (block.type === 'table') {
        const colCount = Math.max(1, block.headers.length);
        const colW = CONTENT_W / colCount;
        const padX = 5 * SCALE;
        const fontPx = 8.8 * SCALE;
        const cellLineH = 12 * SCALE;

        const drawRow = async (cells: string[], isHeader: boolean, rowIdx: number) => {
          activeCtx.font = `${isHeader ? 'bold ' : ''}${fontPx}px ${FONT_FAMILY}`;
          const wrappedCells = cells.map((c) => wrapCanvasText(activeCtx, c || ' ', colW - padX * 2));
          const maxLines = Math.max(1, ...wrappedCells.map((l) => l.length));
          const rowH = maxLines * cellLineH + 8 * SCALE;
          await ensureSpace(rowH);

          activeCtx.fillStyle = isHeader
            ? '#2563EB'
            : rowIdx % 2 === 0
              ? '#F8FAFC'
              : '#FFFFFF';
          activeCtx.fillRect(MARGIN_X, cursorY, CONTENT_W, rowH);

          activeCtx.strokeStyle = isHeader ? '#1D4ED8' : '#CBD5E1';
          activeCtx.lineWidth = 0.7 * SCALE;
          activeCtx.strokeRect(MARGIN_X, cursorY, CONTENT_W, rowH);

          wrappedCells.forEach((cellLines, cIdx) => {
            const cellLeft = MARGIN_X + cIdx * colW;
            if (cIdx > 0) {
              activeCtx.beginPath();
              activeCtx.moveTo(cellLeft, cursorY);
              activeCtx.lineTo(cellLeft, cursorY + rowH);
              activeCtx.stroke();
            }
            const isBoldCell = isHeader || /\*\*[^*]+\*\*/.test(cells[cIdx] || '');
            activeCtx.font = `${isBoldCell ? 'bold ' : ''}${fontPx}px ${FONT_FAMILY}`;
            activeCtx.fillStyle = isHeader ? '#FFFFFF' : '#1E293B';
            cellLines.forEach((l, lIdx) => {
              activeCtx.fillText(l, cellLeft + padX, cursorY + 12 * SCALE + lIdx * cellLineH);
            });
          });

          cursorY += rowH;
        };

        cursorY += 4 * SCALE;
        await drawRow(block.headers, true, 0);
        for (let idx = 0; idx < block.rows.length; idx += 1) {
          await drawRow(block.rows[idx], false, idx);
        }
        cursorY += 8 * SCALE;
        continue;
      }

      const fontPx = 10 * SCALE;
      const lineH = 14.5 * SCALE;
      const isBoldParagraph = /^\*\*[^*]+\*\*/.test(block.text.trim()) && !block.text.includes('\n');
      activeCtx.font = `${isBoldParagraph ? 'bold ' : ''}${fontPx}px ${FONT_FAMILY}`;
      const lines = wrapCanvasText(activeCtx, block.text, CONTENT_W);
      for (const line of lines) {
        await ensureSpace(lineH);
        activeCtx.font = `${isBoldParagraph ? 'bold ' : ''}${fontPx}px ${FONT_FAMILY}`;
        activeCtx.fillStyle = '#1E293B';
        activeCtx.fillText(line, MARGIN_X, cursorY + fontPx);
        cursorY += lineH;
      }
    }

    await flushCanvasPage(activeCanvas);
  } finally {
    activeCanvas.width = 0;
    activeCanvas.height = 0;
  }

  // Stamp crisp vector footers across all pages
  const footerFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const pages = pdfDoc.getPages();
  const totalPages = pages.length;
  const PT_MARGIN_X = 42;
  pages.forEach((page, idx) => {
    page.drawLine({
      start: { x: PT_MARGIN_X, y: 32 },
      end: { x: PAGE_W - PT_MARGIN_X, y: 32 },
      thickness: 0.5,
      color: rgb(0.86, 0.89, 0.93),
    });
    page.drawText(
      toWinAnsiSafe(`DOXORA Editor & Creator (Beta) | ${input.title || 'Document'}`).slice(0, 80),
      {
        x: PT_MARGIN_X,
        y: 19,
        size: 7.5,
        font: footerFont,
        color: rgb(0.4, 0.46, 0.54),
      },
    );
    const pageLabel = `Page ${idx + 1} of ${totalPages}`;
    const labelW = footerFont.widthOfTextAtSize(pageLabel, 7.5);
    page.drawText(pageLabel, {
      x: PAGE_W - PT_MARGIN_X - labelW,
      y: 19,
      size: 7.5,
      font: footerFont,
      color: rgb(0.4, 0.46, 0.54),
    });
  });

  return pdfDoc.save();
}

export async function generateEditorDocumentPdfBytes(
  input: EditorExportInput,
): Promise<Uint8Array> {
  const combined = `${input.title}\n${input.templateType}\n${input.content}`;
  if (hasUnmappableUnicodeChars(combined) && typeof document !== 'undefined') {
    return generateUnicodeCanvasDocumentPdfBytes(input);
  }

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(toWinAnsiSafe(input.title || 'DOXORA Document'));
  pdfDoc.setCreator('DOXORA Document Editor & Creator (Beta)');

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const PAGE_W = 595.28;
  const PAGE_H = 841.89;
  const MARGIN_X = 42;
  const CONTENT_W = PAGE_W - MARGIN_X * 2;
  const BOTTOM_Y = 48;

  const pages = [pdfDoc.addPage([PAGE_W, PAGE_H])];
  let page = pages[0];
  let cursorY = PAGE_H - 42;

  const ensureSpace = (needed: number) => {
    if (cursorY - needed < BOTTOM_Y) {
      page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      pages.push(page);
      cursorY = PAGE_H - 44;
    }
  };

  // Header Banner
  page.drawRectangle({
    x: MARGIN_X,
    y: cursorY - 48,
    width: CONTENT_W,
    height: 48,
    color: rgb(0.07, 0.09, 0.15),
  });

  page.drawText(toWinAnsiSafe(input.title || 'DOXORA Document').slice(0, 68), {
    x: MARGIN_X + 14,
    y: cursorY - 21,
    size: 11.5,
    font: fontBold,
    color: rgb(1, 1, 1),
  });

  page.drawText(
    toWinAnsiSafe(`DOXORA Document Editor & Creator (Beta)  |  Format: ${input.templateType}`).slice(0, 88),
    {
      x: MARGIN_X + 14,
      y: cursorY - 37,
      size: 8.2,
      font: fontRegular,
      color: rgb(0.78, 0.84, 0.92),
    },
  );

  cursorY -= 66;

  const blocks = parseMarkdownBlocks(input.content);
  for (const block of blocks) {
    if (block.type === 'blank') {
      cursorY -= 6;
      continue;
    }
    if (block.type === 'hr') {
      ensureSpace(14);
      page.drawLine({
        start: { x: MARGIN_X, y: cursorY - 4 },
        end: { x: PAGE_W - MARGIN_X, y: cursorY - 4 },
        thickness: 0.75,
        color: rgb(0.82, 0.86, 0.91),
      });
      cursorY -= 14;
      continue;
    }
    if (block.type === 'h1' || block.type === 'h2' || block.type === 'h3') {
      const size = block.type === 'h1' ? 14 : block.type === 'h2' ? 12 : 10.8;
      const lineH = size + 5;
      const lines = wrapFontLines(block.text, fontBold, size, CONTENT_W);
      cursorY -= 4;
      for (const line of lines) {
        ensureSpace(lineH);
        page.drawText(line, {
          x: MARGIN_X,
          y: cursorY - size,
          size,
          font: fontBold,
          color: rgb(0.07, 0.09, 0.15),
        });
        cursorY -= lineH;
      }
      cursorY -= 2;
      continue;
    }
    if (block.type === 'bullet' || block.type === 'numbered') {
      const prefix = block.type === 'numbered' ? `${block.num || '1.'} ` : '- ';
      const lines = wrapFontLines(block.text, fontRegular, 10, CONTENT_W - 18);
      lines.forEach((line, idx) => {
        ensureSpace(14);
        if (idx === 0) {
          page.drawText(toWinAnsiSafe(prefix), {
            x: MARGIN_X + 4,
            y: cursorY - 10,
            size: 10,
            font: fontBold,
            color: rgb(0.15, 0.39, 0.92),
          });
        }
        page.drawText(line, {
          x: MARGIN_X + 18,
          y: cursorY - 10,
          size: 10,
          font: fontRegular,
          color: rgb(0.12, 0.16, 0.23),
        });
        cursorY -= 14;
      });
      continue;
    }
    if (block.type === 'table') {
      const colCount = Math.max(1, block.headers.length);
      const colW = CONTENT_W / colCount;
      const padX = 5;
      const renderTableRow = (cells: string[], isHeader: boolean, rowIdx: number) => {
        const size = 8.8;
        const cellFontForCell = (cellText: string) =>
          isHeader || /\*\*[^*]+\*\*/.test(cellText) ? fontBold : fontRegular;
        const wrappedCells = cells.map((c) =>
          wrapFontLines(c || ' ', cellFontForCell(c || ''), size, colW - padX * 2),
        );
        const maxLines = Math.max(1, ...wrappedCells.map((l) => l.length));
        const rowH = maxLines * 12 + 8;
        ensureSpace(rowH);

        page.drawRectangle({
          x: MARGIN_X,
          y: cursorY - rowH,
          width: CONTENT_W,
          height: rowH,
          color: isHeader
            ? rgb(0.15, 0.39, 0.92)
            : rowIdx % 2 === 0
              ? rgb(0.97, 0.98, 1)
              : rgb(1, 1, 1),
          borderColor: rgb(0.84, 0.87, 0.92),
          borderWidth: 0.5,
        });

        wrappedCells.forEach((cellLines, cIdx) => {
          const cellX = MARGIN_X + cIdx * colW + padX;
          const cellFont = cellFontForCell(cells[cIdx] || '');
          if (cIdx > 0) {
            page.drawLine({
              start: { x: MARGIN_X + cIdx * colW, y: cursorY },
              end: { x: MARGIN_X + cIdx * colW, y: cursorY - rowH },
              thickness: 0.4,
              color: isHeader ? rgb(0.35, 0.55, 0.96) : rgb(0.86, 0.89, 0.93),
            });
          }
          cellLines.forEach((l, lIdx) => {
            page.drawText(l, {
              x: cellX,
              y: cursorY - 12 - lIdx * 12,
              size,
              font: cellFont,
              color: isHeader ? rgb(1, 1, 1) : rgb(0.12, 0.16, 0.23),
            });
          });
        });
        cursorY -= rowH;
      };

      cursorY -= 4;
      renderTableRow(block.headers, true, 0);
      block.rows.forEach((r, idx) => renderTableRow(r, false, idx));
      cursorY -= 8;
      continue;
    }

    const isBoldLine = /^\*\*[^*]+\*\*/.test(block.text.trim());
    const pFont = isBoldLine ? fontBold : fontRegular;
    const lines = wrapFontLines(block.text, pFont, 10, CONTENT_W);
    for (const line of lines) {
      ensureSpace(14);
      page.drawText(line, {
        x: MARGIN_X,
        y: cursorY - 10,
        size: 10,
        font: pFont,
        color: rgb(0.12, 0.16, 0.23),
      });
      cursorY -= 14;
    }
  }

  const totalPages = pages.length;
  pages.forEach((p, idx) => {
    p.drawLine({
      start: { x: MARGIN_X, y: 32 },
      end: { x: PAGE_W - MARGIN_X, y: 32 },
      thickness: 0.5,
      color: rgb(0.86, 0.89, 0.93),
    });
    p.drawText(
      toWinAnsiSafe(`DOXORA Editor & Creator (Beta) | ${input.title}`).slice(0, 80),
      {
        x: MARGIN_X,
        y: 19,
        size: 7.5,
        font: fontRegular,
        color: rgb(0.4, 0.46, 0.54),
      },
    );
    const pageText = `Page ${idx + 1} of ${totalPages}`;
    const w = fontRegular.widthOfTextAtSize(pageText, 7.5);
    p.drawText(pageText, {
      x: PAGE_W - MARGIN_X - w,
      y: 19,
      size: 7.5,
      font: fontRegular,
      color: rgb(0.4, 0.46, 0.54),
    });
  });

  return pdfDoc.save();
}

function buildDocxTextRuns(
  text: string,
  options: { size?: number; bold?: boolean; color?: string } = {},
): TextRun[] {
  const segs = parseInlineMarkdownSegments(text);
  return segs.map(
    (s) =>
      new TextRun({
        text: s.text,
        bold: Boolean(options.bold || s.bold),
        italics: Boolean(s.italic),
        font: s.code ? 'Courier New' : undefined,
        size: options.size,
        color: options.color,
      }),
  );
}

export async function generateEditorDocxBlob(input: EditorExportInput): Promise<Blob> {
  const children: Array<Paragraph | Table> = [
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      children: [new TextRun({ text: input.title || 'DOXORA Document', bold: true })],
      spacing: { after: 100 },
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Created with DOXORA Document Editor & Creator (Beta) · ${input.templateType}`,
          color: '64748B',
          size: 18,
        }),
      ],
      spacing: { after: 200 },
    }),
  ];

  const blocks = parseMarkdownBlocks(input.content);
  for (const block of blocks) {
    if (block.type === 'blank') {
      children.push(new Paragraph({ text: '' }));
    } else if (block.type === 'hr') {
      children.push(new Paragraph({ text: '────────────────────────────────────────' }));
    } else if (block.type === 'h1') {
      children.push(
        new Paragraph({
          children: buildDocxTextRuns(block.text, { bold: true, size: 30 }),
          spacing: { before: 220, after: 100 },
        }),
      );
    } else if (block.type === 'h2') {
      children.push(
        new Paragraph({
          children: buildDocxTextRuns(block.text, { bold: true, size: 26 }),
          spacing: { before: 180, after: 80 },
        }),
      );
    } else if (block.type === 'h3') {
      children.push(
        new Paragraph({
          children: buildDocxTextRuns(block.text, { bold: true, size: 23 }),
          spacing: { before: 140, after: 60 },
        }),
      );
    } else if (block.type === 'bullet') {
      children.push(
        new Paragraph({
          children: buildDocxTextRuns(block.text, { size: 22 }),
          bullet: { level: 0 },
        }),
      );
    } else if (block.type === 'numbered') {
      children.push(
        new Paragraph({
          children: [
            new TextRun({ text: `${block.num || '1.'} `, bold: true, size: 22 }),
            ...buildDocxTextRuns(block.text, { size: 22 }),
          ],
          spacing: { after: 70 },
        }),
      );
    } else if (block.type === 'table') {
      const makeRow = (cells: string[], isHeader: boolean) =>
        new TableRow({
          children: cells.map(
            (c) =>
              new TableCell({
                shading: isHeader ? { fill: '2563EB' } : undefined,
                borders: {
                  top: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                  bottom: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                  left: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                  right: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
                },
                children: [
                  new Paragraph({
                    children: buildDocxTextRuns(c || ' ', {
                      bold: isHeader,
                      color: isHeader ? 'FFFFFF' : '111827',
                      size: 20,
                    }),
                  }),
                ],
              }),
          ),
        });
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [makeRow(block.headers, true), ...block.rows.map((r) => makeRow(r, false))],
        }),
      );
      children.push(new Paragraph({ text: '' }));
    } else {
      children.push(
        new Paragraph({
          children: buildDocxTextRuns(block.text, { size: 22 }),
          spacing: { after: 90 },
        }),
      );
    }
  }

  const doc = new Document({ sections: [{ properties: {}, children }] });
  return Packer.toBlob(doc);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderInlineHtml(text: string): string {
  return parseInlineMarkdownSegments(text)
    .map((seg) => {
      const escaped = escapeHtml(seg.text);
      if (seg.bold) return `<strong>${escaped}</strong>`;
      if (seg.italic) return `<em>${escaped}</em>`;
      if (seg.code) return `<code>${escaped}</code>`;
      return escaped;
    })
    .join('');
}

export function buildEditorDocumentHtml(input: EditorExportInput): string {
  const blocks = parseMarkdownBlocks(input.content);
  const parts: string[] = [];

  for (let i = 0; i < blocks.length; i += 1) {
    const b = blocks[i];
    if (b.type === 'blank') {
      parts.push('<div class="spacer"></div>');
    } else if (b.type === 'hr') {
      parts.push('<hr />');
    } else if (b.type === 'h1') {
      parts.push(`<h1>${renderInlineHtml(b.text)}</h1>`);
    } else if (b.type === 'h2') {
      parts.push(`<h2>${renderInlineHtml(b.text)}</h2>`);
    } else if (b.type === 'h3') {
      parts.push(`<h3>${renderInlineHtml(b.text)}</h3>`);
    } else if (b.type === 'bullet') {
      const listItems: string[] = [`<li>${renderInlineHtml(b.text)}</li>`];
      while (i + 1 < blocks.length && blocks[i + 1].type === 'bullet') {
        i += 1;
        const nextB = blocks[i] as { type: 'bullet'; text: string };
        listItems.push(`<li>${renderInlineHtml(nextB.text)}</li>`);
      }
      parts.push(`<ul>${listItems.join('')}</ul>`);
    } else if (b.type === 'numbered') {
      parts.push(`<p><strong>${escapeHtml(b.num || '1.')}</strong> ${renderInlineHtml(b.text)}</p>`);
    } else if (b.type === 'table') {
      const th = b.headers.map((h) => `<th>${renderInlineHtml(h)}</th>`).join('');
      const trs = b.rows
        .map((r) => `<tr>${r.map((c) => `<td>${renderInlineHtml(c)}</td>`).join('')}</tr>`)
        .join('');
      parts.push(`<table><thead><tr>${th}</tr></thead><tbody>${trs}</tbody></table>`);
    } else {
      parts.push(`<p>${renderInlineHtml(b.text)}</p>`);
    }
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(input.title || 'DOXORA Document')}</title>
  <style>
    body { font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #0F172A; background: #F8FAFC; margin: 0; padding: 32px 16px; line-height: 1.6; }
    .sheet { max-width: 820px; margin: 0 auto; background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 12px; padding: 36px 40px; }
    .top { border-bottom: 1px solid #E2E8F0; padding-bottom: 14px; margin-bottom: 20px; }
    .meta { font-size: 12px; color: #64748B; }
    h1 { font-size: 22px; margin: 12px 0 8px; }
    h2 { font-size: 17px; margin: 16px 0 6px; }
    h3 { font-size: 14px; margin: 12px 0 4px; }
    p { margin: 0 0 8px; }
    ul { margin: 4px 0 10px 20px; padding: 0; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.9em; background: #F1F5F9; padding: 1px 4px; border-radius: 4px; }
    hr { border: none; border-top: 1px solid #E2E8F0; margin: 14px 0; }
    table { width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 13px; }
    th { background: #2563EB; color: #FFFFFF; text-align: left; padding: 8px 10px; border: 1px solid #1D4ED8; }
    td { padding: 8px 10px; border: 1px solid #E2E8F0; }
    tr:nth-child(even) td { background: #F8FAFC; }
    .spacer { height: 8px; }
  </style>
</head>
<body>
  <article class="sheet">
    <header class="top">
      <h1>${escapeHtml(input.title || 'DOXORA Document')}</h1>
      <div class="meta">DOXORA Document Editor &amp; Creator (Beta) · ${escapeHtml(input.templateType)}</div>
    </header>
    ${parts.join('\n    ')}
  </article>
</body>
</html>`;
}

export function buildEditorDocumentPlainText(content: string): string {
  return parseMarkdownBlocks(content)
    .map((b) => {
      if (b.type === 'blank') return '';
      if (b.type === 'hr') return '----------------------------------------';
      if (b.type === 'bullet') return `- ${stripInlineMarkdown(b.text)}`;
      if (b.type === 'numbered') return `${b.num || '1.'} ${stripInlineMarkdown(b.text)}`;
      if (b.type === 'table') {
        return [
          b.headers.map(stripInlineMarkdown).join(' | '),
          ...b.rows.map((r) => r.map(stripInlineMarkdown).join(' | ')),
        ].join('\n');
      }
      return stripInlineMarkdown(b.text);
    })
    .join('\n');
}

export function buildEditorDocumentRtf(input: EditorExportInput): string {
  const plain = buildEditorDocumentPlainText(input.content);
  const encodeRtf = (str: string) => {
    let out = '';
    for (let i = 0; i < str.length; i += 1) {
      const code = str.charCodeAt(i);
      if (str[i] === '\\' || str[i] === '{' || str[i] === '}') out += `\\${str[i]}`;
      else if (str[i] === '\n') out += '\\par\n';
      else if (str[i] === '\r') continue;
      else if (code >= 0x20 && code <= 0x7e) out += str[i];
      else out += `\\u${code > 32767 ? code - 65536 : code}?`;
    }
    return out;
  };
  return [
    '{\\rtf1\\ansi\\deff0',
    '{\\fonttbl{\\f0\\fnil\\fcharset0 Segoe UI;}}',
    '\\uc1\\pard\\f0\\fs24\\b ',
    encodeRtf(`${input.title} (${input.templateType})`),
    '\\b0\\par\\par ',
    encodeRtf(plain),
    '}',
  ].join('');
}

export async function generateEditorAllFormatsZip(input: EditorExportInput): Promise<Blob> {
  const safeBase =
    (input.title || input.templateType || 'document')
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 45) || 'document';

  const [pdfBytes, docxBlob] = await Promise.all([
    generateEditorDocumentPdfBytes(input),
    generateEditorDocxBlob(input),
  ]);

  const zip = new JSZip();
  zip.file(`${safeBase}.pdf`, pdfBytes);
  zip.file(`${safeBase}.docx`, await docxBlob.arrayBuffer());
  zip.file(`${safeBase}.md`, input.content);
  zip.file(`${safeBase}.txt`, buildEditorDocumentPlainText(input.content));
  zip.file(`${safeBase}.html`, buildEditorDocumentHtml(input));
  zip.file(`${safeBase}.rtf`, buildEditorDocumentRtf(input));
  return zip.generateAsync({ type: 'blob' });
}

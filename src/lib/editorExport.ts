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

type MarkdownBlock =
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

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(^|\s)\*([^*\n]+)\*(?=\s|[.,;:!?]|$)/g, '$1$2');
}

export function parseMarkdownBlocks(markdown: string): MarkdownBlock[] {
  const lines = markdown.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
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
      const headers = splitTableRow(raw).map(stripInlineMarkdown);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().includes('|') && !isTableSeparatorLine(lines[i])) {
        const cols = splitTableRow(lines[i]).map(stripInlineMarkdown);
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
      blocks.push({ type: 'h3', text: stripInlineMarkdown(trimmed.slice(4)) });
      i += 1;
      continue;
    }
    if (trimmed.startsWith('## ')) {
      blocks.push({ type: 'h2', text: stripInlineMarkdown(trimmed.slice(3)) });
      i += 1;
      continue;
    }
    if (trimmed.startsWith('# ')) {
      blocks.push({ type: 'h1', text: stripInlineMarkdown(trimmed.slice(2)) });
      i += 1;
      continue;
    }

    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      blocks.push({ type: 'bullet', text: stripInlineMarkdown(trimmed.slice(2)) });
      i += 1;
      continue;
    }

    const numMatch = /^(\d+\.)\s+(.*)$/.exec(trimmed);
    if (numMatch) {
      blocks.push({
        type: 'numbered',
        num: numMatch[1],
        text: stripInlineMarkdown(numMatch[2]),
      });
      i += 1;
      continue;
    }

    blocks.push({ type: 'paragraph', text: stripInlineMarkdown(raw) });
    i += 1;
  }

  return blocks;
}

function hasNonWinAnsiChars(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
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
  const clean = toWinAnsiSafe(text).trimEnd();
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

async function generateUnicodeCanvasDocumentPdfBytes(input: EditorExportInput): Promise<Uint8Array> {
  const PAGE_W = 595.28;
  const PAGE_H = 841.89;
  const SCALE = 2;
  const CANVAS_W = Math.round(PAGE_W * SCALE);
  const CANVAS_H = Math.round(PAGE_H * SCALE);
  const MARGIN_X = 44 * SCALE;
  const CONTENT_W = CANVAS_W - MARGIN_X * 2;
  const BOTTOM_Y = CANVAS_H - 52 * SCALE;
  const FONT_PX = 10.5 * SCALE;
  const LINE_H = 15.5 * SCALE;

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(toWinAnsiSafe(input.title || 'DOXORA Document'));
  pdfDoc.setCreator('DOXORA Document Editor & Creator (Beta)');

  const pagesData: string[] = [];
  let canvas = document.createElement('canvas');
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const initialCtx = canvas.getContext('2d');
  if (!initialCtx) throw new Error('Unable to initialize canvas for PDF rendering.');
  let activeCtx: CanvasRenderingContext2D = initialCtx;

  const paintPageFrame = (c: CanvasRenderingContext2D, isFirst: boolean) => {
    c.fillStyle = '#FFFFFF';
    c.fillRect(0, 0, CANVAS_W, CANVAS_H);
    if (isFirst) {
      c.fillStyle = '#111827';
      c.fillRect(MARGIN_X, 40 * SCALE, CONTENT_W, 48 * SCALE);
      c.fillStyle = '#FFFFFF';
      c.font = `bold ${12 * SCALE}px "Noto Sans", "Segoe UI", sans-serif`;
      c.fillText((input.title || 'DOXORA Document').slice(0, 56), MARGIN_X + 14 * SCALE, 62 * SCALE);
      c.fillStyle = '#CBD5E1';
      c.font = `${8.5 * SCALE}px "Noto Sans", "Segoe UI", sans-serif`;
      c.fillText(
        `DOXORA Editor & Creator (Beta)  ·  ${input.templateType}`,
        MARGIN_X + 14 * SCALE,
        78 * SCALE,
      );
      return 108 * SCALE;
    }
    return 48 * SCALE;
  };

  let cursorY = paintPageFrame(activeCtx, true);
  activeCtx.font = `${FONT_PX}px "Noto Sans", "Nirmala UI", "Segoe UI", sans-serif`;
  activeCtx.fillStyle = '#1E293B';

  const lines = input.content.replace(/\r\n/g, '\n').split('\n');
  for (const rawLine of lines) {
    const clean = stripInlineMarkdown(rawLine);
    if (!clean.trim()) {
      cursorY += LINE_H * 0.65;
      continue;
    }
    const words = clean.split(/\s+/);
    let current = '';
    const wrapped: string[] = [];
    for (const w of words) {
      const next = current ? `${current} ${w}` : w;
      if (activeCtx.measureText(next).width <= CONTENT_W) {
        current = next;
      } else {
        if (current) wrapped.push(current);
        current = w;
      }
    }
    if (current) wrapped.push(current);

    for (const line of wrapped) {
      if (cursorY + LINE_H > BOTTOM_Y) {
        pagesData.push(canvas.toDataURL('image/png'));
        canvas = document.createElement('canvas');
        canvas.width = CANVAS_W;
        canvas.height = CANVAS_H;
        const nextCtx = canvas.getContext('2d');
        if (!nextCtx) break;
        activeCtx = nextCtx;
        cursorY = paintPageFrame(activeCtx, false);
        activeCtx.font = `${FONT_PX}px "Noto Sans", "Nirmala UI", "Segoe UI", sans-serif`;
        activeCtx.fillStyle = '#1E293B';
      }
      activeCtx.fillText(line, MARGIN_X, cursorY);
      cursorY += LINE_H;
    }
  }
  pagesData.push(canvas.toDataURL('image/png'));

  for (const url of pagesData) {
    const base64 = url.split(',')[1] || '';
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    const png = await pdfDoc.embedPng(bytes);
    const page = pdfDoc.addPage([PAGE_W, PAGE_H]);
    page.drawImage(png, { x: 0, y: 0, width: PAGE_W, height: PAGE_H });
  }

  return pdfDoc.save();
}

export async function generateEditorDocumentPdfBytes(
  input: EditorExportInput,
): Promise<Uint8Array> {
  const combined = `${input.title}\n${input.templateType}\n${input.content}`;
  if (hasNonWinAnsiChars(combined) && typeof document !== 'undefined') {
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
        const font = isHeader ? fontBold : fontRegular;
        const size = 8.8;
        const wrappedCells = cells.map((c) => wrapFontLines(c || ' ', font, size, colW - padX * 2));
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
              font,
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

    // Paragraph (check for bold "Label: Value" formatting)
    const lines = wrapFontLines(block.text, fontRegular, 10, CONTENT_W);
    for (const line of lines) {
      ensureSpace(14);
      page.drawText(line, {
        x: MARGIN_X,
        y: cursorY - 10,
        size: 10,
        font: fontRegular,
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
          children: [new TextRun({ text: block.text, bold: true, size: 30 })],
          spacing: { before: 220, after: 100 },
        }),
      );
    } else if (block.type === 'h2') {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: block.text, bold: true, size: 26 })],
          spacing: { before: 180, after: 80 },
        }),
      );
    } else if (block.type === 'h3') {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: block.text, bold: true, size: 23 })],
          spacing: { before: 140, after: 60 },
        }),
      );
    } else if (block.type === 'bullet') {
      children.push(new Paragraph({ text: block.text, bullet: { level: 0 } }));
    } else if (block.type === 'numbered') {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: `${block.num || '1.'} ${block.text}`, size: 22 })],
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
                    children: [
                      new TextRun({
                        text: c || ' ',
                        bold: isHeader,
                        color: isHeader ? 'FFFFFF' : '111827',
                        size: 20,
                      }),
                    ],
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
          children: [new TextRun({ text: block.text, size: 22 })],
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
      parts.push(`<h1>${escapeHtml(b.text)}</h1>`);
    } else if (b.type === 'h2') {
      parts.push(`<h2>${escapeHtml(b.text)}</h2>`);
    } else if (b.type === 'h3') {
      parts.push(`<h3>${escapeHtml(b.text)}</h3>`);
    } else if (b.type === 'bullet') {
      parts.push(`<ul><li>${escapeHtml(b.text)}</li></ul>`);
    } else if (b.type === 'numbered') {
      parts.push(`<p><strong>${escapeHtml(b.num || '1.')}</strong> ${escapeHtml(b.text)}</p>`);
    } else if (b.type === 'table') {
      const th = b.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('');
      const trs = b.rows
        .map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`)
        .join('');
      parts.push(`<table><thead><tr>${th}</tr></thead><tbody>${trs}</tbody></table>`);
    } else {
      parts.push(`<p>${escapeHtml(b.text)}</p>`);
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
    ul { margin: 4px 0 8px 20px; padding: 0; }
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
      if (b.type === 'bullet') return `- ${b.text}`;
      if (b.type === 'numbered') return `${b.num || '1.'} ${b.text}`;
      if (b.type === 'table') {
        return [b.headers.join(' | '), ...b.rows.map((r) => r.join(' | '))].join('\n');
      }
      return b.text;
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

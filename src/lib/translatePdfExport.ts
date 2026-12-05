import { Document, HeadingLevel, Packer, Paragraph, TextRun } from 'docx';
import JSZip from 'jszip';
import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import { toWinAnsiSafe } from './comparePdfExport';

export type TranslationExportFormat =
  | 'pdf'
  | 'docx'
  | 'txt'
  | 'md'
  | 'html'
  | 'rtf'
  | 'csv'
  | 'json'
  | 'zip';

export interface TranslationExportInput {
  documentName: string;
  sourceLanguage: string;
  targetLanguage: string;
  tone: string;
  originalText: string;
  translatedText: string;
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

function wrapVectorLines(
  paragraph: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number,
): string[] {
  const clean = toWinAnsiSafe(paragraph).trimEnd();
  if (!clean) return [''];

  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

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
        let chunk = '';
        for (let i = 0; i < word.length; i += 1) {
          const next = chunk + word[i];
          if (font.widthOfTextAtSize(next, fontSize) <= maxWidth || chunk.length === 0) {
            chunk = next;
          } else {
            lines.push(chunk);
            chunk = word[i];
          }
        }
        if (chunk) current = chunk;
      }
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

function wrapCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const rawParagraphs = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const out: string[] = [];

  for (const para of rawParagraphs) {
    if (!para.trim()) {
      out.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) {
          out.push(current);
          current = '';
        }
        if (ctx.measureText(word).width <= maxWidth) {
          current = word;
        } else {
          let chunk = '';
          for (const ch of word) {
            const next = chunk + ch;
            if (ctx.measureText(next).width <= maxWidth || chunk.length === 0) {
              chunk = next;
            } else {
              out.push(chunk);
              chunk = ch;
            }
          }
          if (chunk) current = chunk;
        }
      }
    }
    if (current) out.push(current);
  }

  return out.length > 0 ? out : [''];
}

async function generateCanvasRenderedPdfBytes(params: {
  documentName: string;
  targetLanguage: string;
  translatedText: string;
}): Promise<Uint8Array> {
  const { documentName, targetLanguage, translatedText } = params;
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(toWinAnsiSafe(`${documentName} - ${targetLanguage}`));
  pdfDoc.setCreator('DOXORA Document Translator (Beta)');

  // 2x A4 resolution canvas (595.28 x 841.89 pt -> 1190 x 1684 px)
  const W = 1190;
  const H = 1684;
  const PAD_X = 76;
  const MAX_TEXT_W = W - PAD_X * 2;
  const LINE_H = 34;

  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = 16;
  measureCanvas.height = 16;
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) {
    measureCanvas.width = 0;
    measureCanvas.height = 0;
    throw new Error('Canvas 2D context unavailable.');
  }

  let wrappedLines: string[];
  try {
    mCtx.font = '22px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    wrappedLines = wrapCanvasLines(mCtx, translatedText, MAX_TEXT_W);
  } finally {
    measureCanvas.width = 0;
    measureCanvas.height = 0;
  }

  const HEADER_H = 148;
  const FOOTER_H = 72;
  const firstPageCap = Math.floor((H - HEADER_H - FOOTER_H - 40) / LINE_H);
  const nextPageCap = Math.floor((H - 80 - FOOTER_H) / LINE_H);

  const chunks: string[][] = [];
  if (wrappedLines.length <= firstPageCap) {
    chunks.push(wrappedLines);
  } else {
    chunks.push(wrappedLines.slice(0, firstPageCap));
    let cursor = firstPageCap;
    while (cursor < wrappedLines.length) {
      chunks.push(wrappedLines.slice(cursor, cursor + nextPageCap));
      cursor += nextPageCap;
    }
  }

  const totalPages = chunks.length;

  for (let p = 0; p < totalPages; p += 1) {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    try {
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, W, H);

      let y = 76;
      if (p === 0) {
        ctx.fillStyle = '#0F172A';
        ctx.fillRect(PAD_X, 54, MAX_TEXT_W, 88);

        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 24px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
        ctx.fillText('DOXORA  |  TRANSLATED DOCUMENT (BETA)', PAD_X + 24, 92);

        ctx.fillStyle = '#CBD5E1';
        ctx.font = '18px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
        const meta = `${documentName}  •  Language: ${targetLanguage}`.slice(0, 88);
        ctx.fillText(meta, PAD_X + 24, 124);
        y = HEADER_H + 40;
      }

      ctx.fillStyle = '#1E293B';
      ctx.font = '22px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      for (const line of chunks[p]) {
        if (line) {
          ctx.fillText(line, PAD_X, y);
        }
        y += LINE_H;
      }

      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(PAD_X, H - 58);
      ctx.lineTo(W - PAD_X, H - 58);
      ctx.stroke();

      ctx.fillStyle = '#64748B';
      ctx.font = '17px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
      ctx.fillText(`DOXORA Translator (Beta) • ${targetLanguage}`, PAD_X, H - 30);
      const pageStr = `Page ${p + 1} of ${totalPages}`;
      const pageW = ctx.measureText(pageStr).width;
      ctx.fillText(pageStr, W - PAD_X - pageW, H - 30);

      let pngBytes: Uint8Array;
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png'),
      );
      if (blob) {
        pngBytes = new Uint8Array(await blob.arrayBuffer());
      } else {
        const url = canvas.toDataURL('image/png');
        const base64 = url.split(',')[1] || '';
        const bin = atob(base64);
        pngBytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i += 1) pngBytes[i] = bin.charCodeAt(i);
      }
      const embedded = await pdfDoc.embedPng(pngBytes);
      const pdfPage = pdfDoc.addPage([595.28, 841.89]);
      pdfPage.drawImage(embedded, { x: 0, y: 0, width: 595.28, height: 841.89 });
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  return pdfDoc.save();
}

export async function generateTranslatedDocumentPdfBytes(params: {
  documentName: string;
  targetLanguage: string;
  translatedText: string;
}): Promise<Uint8Array> {
  const { documentName, targetLanguage, translatedText } = params;

  const needsUnicodeCanvas =
    (hasNonWinAnsiChars(translatedText) || hasNonWinAnsiChars(targetLanguage)) &&
    typeof document !== 'undefined';

  if (needsUnicodeCanvas) {
    return generateCanvasRenderedPdfBytes(params);
  }

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(toWinAnsiSafe(`${documentName} (${targetLanguage})`));
  pdfDoc.setCreator('DOXORA Document Translator (Beta)');

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const PAGE_W = 595.28;
  const PAGE_H = 841.89;
  const MARGIN_X = 42;
  const CONTENT_W = PAGE_W - MARGIN_X * 2;
  const BOTTOM_Y = 48;
  const LINE_H = 14.5;
  const FONT_SIZE = 10.2;

  const pages = [pdfDoc.addPage([PAGE_W, PAGE_H])];
  let page = pages[0];
  let cursorY = PAGE_H - 42;

  // Header Banner
  page.drawRectangle({
    x: MARGIN_X,
    y: cursorY - 46,
    width: CONTENT_W,
    height: 46,
    color: rgb(0.07, 0.09, 0.15),
  });

  page.drawText('DOXORA  |  TRANSLATED DOCUMENT (BETA)', {
    x: MARGIN_X + 14,
    y: cursorY - 20,
    size: 11,
    font: fontBold,
    color: rgb(1, 1, 1),
  });

  page.drawText(
    toWinAnsiSafe(`${documentName}  |  Target Language: ${targetLanguage}`).slice(0, 92),
    {
      x: MARGIN_X + 14,
      y: cursorY - 36,
      size: 8.5,
      font: fontRegular,
      color: rgb(0.78, 0.84, 0.92),
    },
  );

  cursorY -= 64;

  const paragraphs = translatedText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  for (const para of paragraphs) {
    const lines = wrapVectorLines(para, fontRegular, FONT_SIZE, CONTENT_W);
    for (const line of lines) {
      if (cursorY - LINE_H < BOTTOM_Y) {
        page = pdfDoc.addPage([PAGE_W, PAGE_H]);
        pages.push(page);
        cursorY = PAGE_H - 44;
      }
      if (line) {
        page.drawText(line, {
          x: MARGIN_X,
          y: cursorY - FONT_SIZE,
          size: FONT_SIZE,
          font: fontRegular,
          color: rgb(0.12, 0.16, 0.23),
        });
      }
      cursorY -= line ? LINE_H : LINE_H * 0.65;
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
    p.drawText(toWinAnsiSafe(`DOXORA Translator (Beta) | ${targetLanguage}`).slice(0, 80), {
      x: MARGIN_X,
      y: 19,
      size: 7.5,
      font: fontRegular,
      color: rgb(0.4, 0.46, 0.54),
    });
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

export async function generateTranslatedDocxBlob(params: {
  documentName: string;
  targetLanguage: string;
  translatedText: string;
}): Promise<Blob> {
  const { documentName, targetLanguage, translatedText } = params;
  const paragraphs: Paragraph[] = [
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      children: [new TextRun({ text: `${documentName} (${targetLanguage})`, bold: true })],
      spacing: { after: 140 },
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Translated via DOXORA Document Translator (Beta) · Target Language: ${targetLanguage}`,
          color: '64748B',
          size: 18,
        }),
      ],
      spacing: { after: 220 },
    }),
  ];

  const lines = translatedText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line.trim()) {
      paragraphs.push(new Paragraph({ text: '' }));
    } else if (line.startsWith('### ')) {
      paragraphs.push(
        new Paragraph({
          children: [new TextRun({ text: line.slice(4), bold: true, size: 24 })],
          spacing: { before: 160, after: 80 },
        }),
      );
    } else if (line.startsWith('## ')) {
      paragraphs.push(
        new Paragraph({
          children: [new TextRun({ text: line.slice(3), bold: true, size: 26 })],
          spacing: { before: 200, after: 100 },
        }),
      );
    } else if (line.startsWith('# ')) {
      paragraphs.push(
        new Paragraph({
          children: [new TextRun({ text: line.slice(2), bold: true, size: 30 })],
          spacing: { before: 220, after: 120 },
        }),
      );
    } else if (line.startsWith('- ') || line.startsWith('* ')) {
      paragraphs.push(
        new Paragraph({
          text: line.slice(2).replace(/\*\*/g, ''),
          bullet: { level: 0 },
        }),
      );
    } else {
      paragraphs.push(
        new Paragraph({
          children: [new TextRun({ text: line.replace(/\*\*/g, ''), size: 22 })],
          spacing: { after: 90 },
        }),
      );
    }
  }

  const doc = new Document({
    sections: [{ properties: {}, children: paragraphs }],
  });
  return Packer.toBlob(doc);
}

export function buildTranslatedMarkdown(params: TranslationExportInput): string {
  return [
    `# ${params.documentName} (${params.targetLanguage})`,
    ``,
    `- **Source Language:** ${params.sourceLanguage}`,
    `- **Target Language:** ${params.targetLanguage}`,
    `- **Style:** ${params.tone}`,
    `- **Generator:** DOXORA Document Translator (Beta)`,
    ``,
    `---`,
    ``,
    params.translatedText.trim(),
    ``,
  ].join('\n');
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildTranslatedHtml(params: TranslationExportInput): string {
  const escapedTitle = escapeHtml(`${params.documentName} — ${params.targetLanguage}`);
  const escapedMeta = escapeHtml(
    `Source: ${params.sourceLanguage} · Target: ${params.targetLanguage} · Style: ${params.tone} · DOXORA Translator (Beta)`,
  );
  const bodyHtml = params.translatedText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => (line.trim() ? `<p>${escapeHtml(line)}</p>` : '<div class="spacer"></div>'))
    .join('\n      ');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapedTitle}</title>
  <style>
    body { font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #0F172A; background: #F8FAFC; margin: 0; padding: 32px 16px; line-height: 1.65; }
    .doc { max-width: 820px; margin: 0 auto; background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 12px; padding: 36px 40px; }
    header { border-bottom: 1px solid #E2E8F0; padding-bottom: 16px; margin-bottom: 24px; }
    h1 { font-size: 20px; margin: 0 0 6px; }
    .meta { font-size: 12px; color: #64748B; margin: 0; }
    p { margin: 0 0 10px; white-space: pre-wrap; }
    .spacer { height: 10px; }
  </style>
</head>
<body>
  <article class="doc">
    <header>
      <h1>${escapedTitle}</h1>
      <p class="meta">${escapedMeta}</p>
    </header>
    <section>
      ${bodyHtml}
    </section>
  </article>
</body>
</html>`;
}

function encodeRtfUnicode(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (text[i] === '\\' || text[i] === '{' || text[i] === '}') {
      out += `\\${text[i]}`;
    } else if (text[i] === '\n') {
      out += '\\par\n';
    } else if (text[i] === '\r') {
      // skip CR
    } else if (code >= 0x20 && code <= 0x7e) {
      out += text[i];
    } else {
      const signed = code > 32767 ? code - 65536 : code;
      out += `\\u${signed}?`;
    }
  }
  return out;
}

export function buildTranslatedRtf(params: TranslationExportInput): string {
  const header = `${params.documentName} (${params.targetLanguage}) - DOXORA Translator (Beta)`;
  return [
    '{\\rtf1\\ansi\\deff0',
    '{\\fonttbl{\\f0\\fnil\\fcharset0 Segoe UI;}}',
    '\\uc1\\pard\\f0\\fs24\\b ',
    encodeRtfUnicode(header),
    '\\b0\\par\\par ',
    encodeRtfUnicode(params.translatedText),
    '}',
  ].join('');
}

export function buildTranslatedBilingualCsv(params: TranslationExportInput): string {
  const escapeCsv = (val: string) => `"${(val || '').replace(/"/g, '""')}"`;
  const origLines = (params.originalText || '').replace(/\r\n/g, '\n').split('\n');
  const transLines = (params.translatedText || '').replace(/\r\n/g, '\n').split('\n');
  const maxLen = Math.max(origLines.length, transLines.length);

  const rows: string[] = [
    ['Line #', `Original (${params.sourceLanguage})`, `Translated (${params.targetLanguage})`]
      .map(escapeCsv)
      .join(','),
  ];

  for (let i = 0; i < maxLen; i += 1) {
    rows.push(
      [String(i + 1), origLines[i] ?? '', transLines[i] ?? '']
        .map(escapeCsv)
        .join(','),
    );
  }
  return rows.join('\n');
}

export function buildTranslatedJson(params: TranslationExportInput): string {
  return JSON.stringify(
    {
      documentName: params.documentName,
      sourceLanguage: params.sourceLanguage,
      targetLanguage: params.targetLanguage,
      tone: params.tone,
      translatorVersion: 'beta',
      exportedAt: new Date().toISOString(),
      translatedText: params.translatedText,
    },
    null,
    2,
  );
}

function sanitizeSafeFilePart(name: string): string {
  return (
    name
      .replace(/\.[^.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'document'
  );
}

export async function generateTranslatedAllFormatsZip(
  items: TranslationExportInput[],
): Promise<Blob> {
  const zip = new JSZip();

  for (const item of items) {
    const docPart = sanitizeSafeFilePart(item.documentName);
    const langPart = sanitizeSafeFilePart(item.targetLanguage);
    const prefix = items.length > 1 ? `${langPart}/${docPart}_${langPart}` : `${docPart}_${langPart}`;

    const [pdfBytes, docxBlob] = await Promise.all([
      generateTranslatedDocumentPdfBytes({
        documentName: item.documentName,
        targetLanguage: item.targetLanguage,
        translatedText: item.translatedText,
      }),
      generateTranslatedDocxBlob({
        documentName: item.documentName,
        targetLanguage: item.targetLanguage,
        translatedText: item.translatedText,
      }),
    ]);

    zip.file(`${prefix}.pdf`, pdfBytes);
    zip.file(`${prefix}.docx`, await docxBlob.arrayBuffer());
    zip.file(`${prefix}.txt`, item.translatedText);
    zip.file(`${prefix}.md`, buildTranslatedMarkdown(item));
    zip.file(`${prefix}.html`, buildTranslatedHtml(item));
    zip.file(`${prefix}.rtf`, buildTranslatedRtf(item));
    zip.file(`${prefix}.csv`, buildTranslatedBilingualCsv(item));
    zip.file(`${prefix}.json`, buildTranslatedJson(item));
  }

  return zip.generateAsync({ type: 'blob' });
}

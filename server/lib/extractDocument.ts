import { ThinkingLevel } from '@google/genai';
import mammoth from 'mammoth';
import { parseCsvText, parseXlsFallbackBytes, parseXlsxBytes } from '../../src/lib/spreadsheetParser.ts';
import { GEMINI_MODEL, generateContentWithRetry, isGeminiConfigured } from './geminiClient.ts';

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB
export const MAX_EXTRACTED_CHARS = 200000;

export const ALLOWED_EXTENSIONS = [
  'pdf',
  'docx',
  'txt',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'csv',
  'xlsx',
  'xls',
] as const;
export type AllowedExtension = (typeof ALLOWED_EXTENSIONS)[number];

export interface ExtractionResult {
  extractedText: string;
  pageCount: number;
  previewSnippet: string;
  fileExt: AllowedExtension;
  ocrUsed: boolean;
}

export function getExtensionFromFilename(filename: string): AllowedExtension | null {
  const parts = filename.toLowerCase().split('.');
  if (parts.length < 2) return null;
  const ext = parts[parts.length - 1];
  return (ALLOWED_EXTENSIONS as readonly string[]).includes(ext) ? (ext as AllowedExtension) : null;
}

export function getExtensionFromFilenameOrMime(
  filename: string,
  mimeType: string,
): AllowedExtension | null {
  const byName = getExtensionFromFilename(filename);
  if (byName) return byName;
  const m = (mimeType || '').toLowerCase().split(';')[0].trim();
  if (m === 'application/pdf') return 'pdf';
  if (m === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return 'docx';
  if (m === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') return 'xlsx';
  if (m === 'application/vnd.ms-excel' || m === 'application/excel' || m === 'application/x-excel') return 'xls';
  if (m === 'text/csv' || m === 'application/csv') return 'csv';
  if (m.startsWith('text/')) return 'txt';
  if (m === 'image/png' || m === 'image/x-png') return 'png';
  if (m === 'image/jpeg' || m === 'image/jpg' || m === 'image/pjpeg' || m === 'image/jfif') return 'jpg';
  if (m === 'image/webp') return 'webp';
  return null;
}

export function isValidMimeForExt(ext: AllowedExtension, mimeType: string): boolean {
  const m = (mimeType || '').toLowerCase().trim();
  if (!m || m === 'application/octet-stream') return true;
  if (ext === 'pdf') return m === 'application/pdf';
  if (ext === 'docx') {
    return (
      m === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      m === 'application/zip'
    );
  }
  if (ext === 'txt') return m.startsWith('text/');
  if (ext === 'csv') return m === 'text/csv' || m === 'application/csv' || m === 'text/plain' || m === 'application/vnd.ms-excel';
  if (ext === 'xlsx') {
    return (
      m === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
      m === 'application/zip' ||
      m === 'application/vnd.ms-excel'
    );
  }
  if (ext === 'xls') {
    return (
      m === 'application/vnd.ms-excel' ||
      m === 'application/excel' ||
      m === 'application/x-excel' ||
      m === 'text/html' ||
      m === 'text/xml' ||
      m === 'application/xml'
    );
  }
  if (ext === 'png') return m === 'image/png' || m === 'image/x-png';
  if (ext === 'jpg' || ext === 'jpeg') {
    return m === 'image/jpeg' || m === 'image/jpg' || m === 'image/pjpeg' || m === 'image/jfif';
  }
  if (ext === 'webp') return m === 'image/webp';
  return false;
}

function truncateText(text: string): string {
  const cleaned = text.replace(/\u0000/g, '').trim();
  if (cleaned.length <= MAX_EXTRACTED_CHARS) return cleaned;
  return cleaned.slice(0, MAX_EXTRACTED_CHARS);
}

function makeSnippet(text: string): string {
  const singleLine = text.replace(/\s+/g, ' ').trim();
  if (!singleLine) return 'No selectable text detected in this file.';
  return singleLine.length <= 240 ? singleLine : `${singleLine.slice(0, 237)}...`;
}

async function extractTextFromPdfBuffer(buffer: Buffer): Promise<{ text: string; pageCount: number }> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useWorkerFetch: false,
    disableFontFace: true,
  });

  const pdfDoc = await loadingTask.promise;
  try {
    const pageCount = pdfDoc.numPages;
    const pages: string[] = new Array(pageCount).fill('');
    const batchSize = 16;
    let totalChars = 0;

    for (let start = 1; start <= pageCount; start += batchSize) {
      if (totalChars >= MAX_EXTRACTED_CHARS) break;
      const end = Math.min(pageCount, start + batchSize - 1);
      const batch = Array.from({ length: end - start + 1 }, (_, idx) => start + idx);
      const results = await Promise.all(
        batch.map(async (pageNum) => {
          const page = await pdfDoc.getPage(pageNum);
          const content = await page.getTextContent();
          const strings = content.items
            .map((item) => ('str' in item ? item.str : ''))
            .filter(Boolean);
          const pageText = strings.join(' ').replace(/\s+/g, ' ').trim();
          return { pageNum, formatted: pageText ? `[Page ${pageNum}]\n${pageText}` : '' };
        }),
      );
      for (const r of results) {
        if (r.formatted) {
          pages[r.pageNum - 1] = r.formatted;
          totalChars += r.formatted.length + 2;
        }
      }
    }

    return { text: pages.filter(Boolean).join('\n\n'), pageCount };
  } finally {
    await pdfDoc.cleanup().catch(() => undefined);
    await loadingTask.destroy().catch(() => undefined);
  }
}

async function extractTextWithGeminiVision(
  buffer: Buffer,
  mimeType: string,
  instruction: string,
): Promise<string> {
  if (!isGeminiConfigured()) {
    return '';
  }
  const base64Data = buffer.toString('base64');
  const response = await generateContentWithRetry({
    model: GEMINI_MODEL,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType,
            data: base64Data,
          },
        },
        {
          text: instruction,
        },
      ],
    },
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });
  const text = (response.text ?? '').trim();
  if (!text || text.includes('[NO_READABLE_TEXT]')) {
    return '';
  }
  return text;
}

export async function extractDocumentContent(
  buffer: Buffer,
  filename: string,
  mimeType: string,
): Promise<ExtractionResult> {
  const fileExt = getExtensionFromFilenameOrMime(filename, mimeType);
  if (!fileExt || !isValidMimeForExt(fileExt, mimeType)) {
    throw new Error(
      'Unsupported file type. Allowed formats: PDF, DOCX, TXT, CSV, XLSX, XLS, PNG, JPG, WEBP.',
    );
  }

  if (fileExt === 'txt') {
    const raw = truncateText(buffer.toString('utf-8'));
    const linePages = Math.max(1, Math.ceil(raw.split('\n').length / 45));
    return {
      extractedText: raw,
      pageCount: linePages,
      previewSnippet: makeSnippet(raw),
      fileExt,
      ocrUsed: false,
    };
  }

  if (fileExt === 'csv') {
    const parsed = parseCsvText(buffer.toString('utf-8'));
    const finalText = truncateText(parsed.text);
    return {
      extractedText: finalText,
      pageCount: Math.max(1, Math.ceil(parsed.rowCount / 40)),
      previewSnippet: makeSnippet(finalText),
      fileExt,
      ocrUsed: false,
    };
  }

  if (fileExt === 'xlsx') {
    const parsed = await parseXlsxBytes(new Uint8Array(buffer));
    const finalText = truncateText(parsed.text);
    return {
      extractedText: finalText,
      pageCount: parsed.sheetCount,
      previewSnippet: makeSnippet(finalText),
      fileExt,
      ocrUsed: false,
    };
  }

  if (fileExt === 'xls') {
    const parsed = await parseXlsFallbackBytes(new Uint8Array(buffer));
    const finalText = truncateText(parsed.text);
    return {
      extractedText: finalText,
      pageCount: parsed.sheetCount,
      previewSnippet: makeSnippet(finalText),
      fileExt,
      ocrUsed: false,
    };
  }

  if (fileExt === 'docx') {
    const result = await mammoth.extractRawText({ buffer });
    const raw = truncateText(result.value ?? '');
    const approxPages = Math.max(1, Math.ceil(raw.length / 2800));
    return {
      extractedText: raw,
      pageCount: approxPages,
      previewSnippet: makeSnippet(raw),
      fileExt,
      ocrUsed: false,
    };
  }

  if (fileExt === 'pdf') {
    const { text, pageCount } = await extractTextFromPdfBuffer(buffer);
    let finalText = truncateText(text);
    let ocrUsed = false;

    if (!finalText && buffer.byteLength <= 10 * 1024 * 1024 && isGeminiConfigured()) {
      const ocrText = await extractTextWithGeminiVision(
        buffer,
        'application/pdf',
        'Perform accurate OCR on this PDF document. Preserve headings, tables, numbers, dates, tax fields, transaction IDs, and page order. Return only the extracted document text without commentary. If there is no readable text at all, return EXACTLY [NO_READABLE_TEXT].',
      );
      if (ocrText) {
        finalText = truncateText(ocrText);
        ocrUsed = true;
      }
    }

    return {
      extractedText: finalText,
      pageCount: Math.max(1, pageCount),
      previewSnippet: makeSnippet(finalText),
      fileExt,
      ocrUsed,
    };
  }

  // Image files: PNG, JPG, JPEG, WEBP
  let ocrText = '';
  let ocrUsed = false;
  const resolvedMime =
    fileExt === 'jpg' || fileExt === 'jpeg'
      ? 'image/jpeg'
      : fileExt === 'png'
        ? 'image/png'
        : 'image/webp';
  if (isGeminiConfigured()) {
    ocrText = await extractTextWithGeminiVision(
      buffer,
      resolvedMime,
      'Transcribe all visible text, tables, dates, transaction IDs, UTR/reference numbers, invoice numbers, names, amounts, GST/CGST/SGST/IGST figures, payment method, and status accurately. Return ONLY the visible text. If the image is blank or contains no readable text, return EXACTLY [NO_READABLE_TEXT] and do NOT invent any text.',
    );
    ocrUsed = Boolean(ocrText);
  }
  const finalText = truncateText(ocrText);
  return {
    extractedText: finalText,
    pageCount: 1,
    previewSnippet: makeSnippet(finalText || `Image uploaded (${fileExt.toUpperCase()}).`),
    fileExt,
    ocrUsed,
  };
}

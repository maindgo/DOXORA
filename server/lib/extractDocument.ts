import mammoth from 'mammoth';
import { GEMINI_MODEL, getGeminiClient, isGeminiConfigured } from './geminiClient.ts';

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB
export const MAX_EXTRACTED_CHARS = 380000;

export const ALLOWED_EXTENSIONS = ['pdf', 'docx', 'txt', 'png', 'jpg', 'jpeg', 'webp'] as const;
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

export function isValidMimeForExt(ext: AllowedExtension, mimeType: string): boolean {
  const m = mimeType.toLowerCase();
  if (ext === 'pdf') return m === 'application/pdf' || m === 'application/octet-stream';
  if (ext === 'docx') {
    return (
      m === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      m === 'application/zip' ||
      m === 'application/octet-stream'
    );
  }
  if (ext === 'txt') return m.startsWith('text/') || m === 'application/octet-stream';
  if (ext === 'png') return m === 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return m === 'image/jpeg' || m === 'image/jpg';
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
  const pageCount = pdfDoc.numPages;
  const pages: string[] = [];

  for (let pageNum = 1; pageNum <= pageCount; pageNum += 1) {
    const page = await pdfDoc.getPage(pageNum);
    const content = await page.getTextContent();
    const strings = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .filter(Boolean);
    const pageText = strings.join(' ').replace(/\s+/g, ' ').trim();
    if (pageText) {
      pages.push(`[Page ${pageNum}]\n${pageText}`);
    }
  }

  return { text: pages.join('\n\n'), pageCount };
}

async function extractTextWithGeminiVision(
  buffer: Buffer,
  mimeType: string,
  instruction: string,
): Promise<string> {
  if (!isGeminiConfigured()) {
    return '';
  }
  const ai = getGeminiClient();
  const base64Data = buffer.toString('base64');
  const response = await ai.models.generateContent({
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
  });
  return (response.text ?? '').trim();
}

export async function extractDocumentContent(
  buffer: Buffer,
  filename: string,
  mimeType: string,
): Promise<ExtractionResult> {
  const fileExt = getExtensionFromFilename(filename);
  if (!fileExt || !isValidMimeForExt(fileExt, mimeType)) {
    throw new Error('Unsupported file type. Allowed formats: PDF, DOCX, TXT, PNG, JPG, WEBP.');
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
        'Perform accurate OCR on this PDF document. Preserve headings, tables, numbers, dates, and page order. Return only the extracted document text without commentary.',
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
  const resolvedMime = fileExt === 'jpg' ? 'image/jpeg' : mimeType;
  if (isGeminiConfigured()) {
    ocrText = await extractTextWithGeminiVision(
      buffer,
      resolvedMime,
      'Transcribe all visible text, tables, dates, names, amounts, and key document structure from this image accurately. If there is little text, provide a concise factual description of the visible document.',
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

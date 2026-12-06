import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { type User } from 'firebase/auth';
import { apiExtractFile } from './apiClient';
import { db, storage } from './firebase';
import { setCachedPdfThumbnail, type CachedPdfThumbnail } from './pdfPreviewCache';
import {
  extractPdfTextAndThumbnailClient,
  renderPdfFirstPageThumbnail,
  type PdfFirstPageResult,
} from './pdfTools';
import { parseCsvText, parseXlsFallbackBytes, parseXlsxBytes } from './spreadsheetParser';
import {
  createSafeId,
  formatBytes,
  PLAN_CONFIGS,
  type ActivityActionType,
  type DocumentExtension,
  type DocumentProcessingStatus,
  type DocumentRecord,
  type FinancialDocumentCategory,
  type UserProfile,
} from '../types/doxora';

export const ALLOWED_UPLOAD_EXTENSIONS: DocumentExtension[] = [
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
];

export const SCREENSHOT_IMAGE_EXTENSIONS = [
  'png',
  'jpg',
  'jpeg',
  'webp',
  'bmp',
  'gif',
  'jfif',
  'avif',
  'tif',
  'tiff',
  'heic',
  'heif',
] as const;

export const UNIVERSAL_FILE_INPUT_ACCEPT =
  'image/*,.pdf,.docx,.txt,.csv,.xlsx,.xls,.bmp,.gif,.jfif,.avif,.tif,.tiff,.heic,.heif';

const MAX_EXTRACTED_CHARS = 180000;

// Session circuit breaker: if Firebase Storage is unprovisioned/CORS-blocked, skip background attempts
let storageUnavailable = false;

export interface FastExtractionResult {
  extractedText: string;
  pageCount: number;
  previewSnippet: string;
  fileExt: DocumentExtension;
  ocrUsed: boolean;
  firstPageThumbnail?: PdfFirstPageResult;
}

function truncateText(text: string): string {
  const cleaned = text.replace(/\u0000/g, '').trim();
  return cleaned.length <= MAX_EXTRACTED_CHARS ? cleaned : cleaned.slice(0, MAX_EXTRACTED_CHARS);
}

function makeSnippet(text: string, fallback = 'No selectable text detected in this file.'): string {
  const singleLine = text.replace(/\s+/g, ' ').trim();
  if (!singleLine) return fallback;
  return singleLine.length <= 240 ? singleLine : `${singleLine.slice(0, 237)}...`;
}

export function getDocumentExtension(filename: string, mimeType?: string): DocumentExtension | null {
  const ext = filename.split('.').pop()?.toLowerCase() as DocumentExtension | undefined;
  if (ext && ALLOWED_UPLOAD_EXTENSIONS.includes(ext)) return ext;
  const mime = (mimeType || '').toLowerCase().split(';')[0].trim();
  if (mime === 'application/pdf') return 'pdf';
  if (mime === 'text/plain') return 'txt';
  if (mime === 'text/csv') return 'csv';
  if (mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return 'docx';
  if (mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') return 'xlsx';
  if (mime === 'application/vnd.ms-excel') return 'xls';
  if (mime === 'image/png') return 'png';
  if (mime === 'image/jpeg' || mime === 'image/jpg') return 'jpg';
  if (mime === 'image/webp') return 'webp';
  return null;
}

export function isImageOrScreenshotFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  if (mime.startsWith('image/')) return true;
  const parts = file.name.toLowerCase().split('.');
  const rawExt = parts.length > 1 ? parts[parts.length - 1] : '';
  return (SCREENSHOT_IMAGE_EXTENSIONS as readonly string[]).includes(rawExt);
}

export function sniffImageMimeFromBytes(
  bytes: Uint8Array,
): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

function normalizeImageMimeAlias(mime: string): string {
  const m = (mime || '').toLowerCase().trim();
  if (m === 'image/jpg' || m === 'image/pjpeg' || m === 'image/jfif') return 'image/jpeg';
  if (m === 'image/x-png') return 'image/png';
  return m;
}

function buildScreenshotFileName(originalName: string, targetExt: 'png' | 'jpg' | 'webp'): string {
  const trimmed = (originalName || '').trim();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  if (!trimmed || /^image(\.[a-z0-9]+)?$/i.test(trimmed) || /^blob$/i.test(trimmed)) {
    return `screenshot_${stamp}.${targetExt}`;
  }
  const hasExt = /\.[a-z0-9]{2,5}$/i.test(trimmed);
  const base = hasExt ? trimmed.replace(/\.[^.]+$/, '') : trimmed;
  return `${base.slice(0, 230)}.${targetExt}`;
}

async function decodeImageToCanvasBlob(
  file: File,
  maxDim: number,
  targetMime: 'image/jpeg' | 'image/png',
  quality: number,
): Promise<Blob | null> {
  if (typeof document === 'undefined') return null;

  const drawSourceToBlob = (
    source: CanvasImageSource,
    naturalW: number,
    naturalH: number,
  ): Promise<Blob | null> => {
    const scale = Math.min(1, maxDim / Math.max(1, naturalW, naturalH));
    const width = Math.max(1, Math.round(naturalW * scale));
    const height = Math.max(1, Math.round(naturalH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      canvas.width = 0;
      canvas.height = 0;
      return Promise.resolve(null);
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(source, 0, 0, width, height);
    return new Promise<Blob | null>((resolve) =>
      canvas.toBlob(
        (b) => {
          canvas.width = 0;
          canvas.height = 0;
          resolve(b);
        },
        targetMime,
        quality,
      ),
    );
  };

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      try {
        const blob = await drawSourceToBlob(bitmap, bitmap.width, bitmap.height);
        if (blob) return blob;
      } finally {
        bitmap.close();
      }
    } catch {
      // Fallback to <img> element decoding below
    }
  }

  return await new Promise<Blob | null>((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      void drawSourceToBlob(img, img.naturalWidth || img.width, img.naturalHeight || img.height)
        .then((blob) => {
          URL.revokeObjectURL(url);
          resolve(blob);
        })
        .catch(() => {
          URL.revokeObjectURL(url);
          resolve(null);
        });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

/**
 * Normalizes any uploaded image or OS/mobile/clipboard screenshot into a verified
 * PNG/JPG/WEBP File whose filename extension, MIME type, binary header, and dimensions
 * work reliably with Gemini Vision and Firestore rules.
 */
export async function normalizeScreenshotOrFile(file: File): Promise<File> {
  if (!isImageOrScreenshotFile(file)) {
    return file;
  }

  const headSlice = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  const sniffedMime = sniffImageMimeFromBytes(headSlice);
  const declaredMime = normalizeImageMimeAlias(file.type);
  const rawExt = file.name.includes('.') ? file.name.split('.').pop()?.toLowerCase() || '' : '';

  const needsReencode =
    !sniffedMime ||
    !['png', 'jpg', 'jpeg', 'webp'].includes(rawExt) ||
    file.size > 1.8 * 1024 * 1024;

  if (needsReencode) {
    const targetMime: 'image/jpeg' | 'image/png' =
      sniffedMime === 'image/png' && file.size <= 1.2 * 1024 * 1024 ? 'image/png' : 'image/jpeg';
    const blob = await decodeImageToCanvasBlob(file, 1800, targetMime, 0.86);
    if (blob && blob.size > 0) {
      const targetExt = targetMime === 'image/png' ? 'png' : 'jpg';
      return new File([blob], buildScreenshotFileName(file.name, targetExt), {
        type: targetMime,
        lastModified: file.lastModified || Date.now(),
      });
    }
    if (!sniffedMime) {
      throw new Error(
        `Could not decode "${file.name}". Convert HEIC/TIFF screenshots to PNG or JPG, or paste the screenshot directly with Ctrl+V.`,
      );
    }
  }

  const finalMime = sniffedMime || declaredMime || 'image/jpeg';
  const finalExt: 'png' | 'jpg' | 'webp' =
    finalMime === 'image/png' ? 'png' : finalMime === 'image/webp' ? 'webp' : 'jpg';
  const safeName =
    ['png', 'jpg', 'jpeg', 'webp'].includes(rawExt) &&
    ((rawExt === 'png' && finalMime === 'image/png') ||
      ((rawExt === 'jpg' || rawExt === 'jpeg') && finalMime === 'image/jpeg') ||
      (rawExt === 'webp' && finalMime === 'image/webp'))
      ? file.name
      : buildScreenshotFileName(file.name, finalExt);

  if (file.type === finalMime && file.name === safeName) {
    return file;
  }
  return new File([file], safeName, {
    type: finalMime,
    lastModified: file.lastModified || Date.now(),
  });
}

export function extractClipboardImageFiles(clipboardData: DataTransfer | null): File[] {
  if (!clipboardData) return [];
  const files: File[] = [];
  const items = Array.from(clipboardData.items || []);
  for (const item of items) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const f = item.getAsFile();
      if (f) {
        const ext =
          f.type === 'image/webp' ? 'webp' : f.type === 'image/jpeg' ? 'jpg' : 'png';
        files.push(
          new File([f], buildScreenshotFileName(f.name, ext), {
            type: f.type || 'image/png',
            lastModified: Date.now(),
          }),
        );
      }
    }
  }
  if (files.length === 0 && clipboardData.files?.length) {
    for (const f of Array.from(clipboardData.files)) {
      if (isImageOrScreenshotFile(f)) {
        files.push(f);
      }
    }
  }
  return files;
}

export async function readClipboardImagesFromNavigator(): Promise<File[]> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.read) {
    throw new Error('DIRECT_CLIPBOARD_UNSUPPORTED');
  }
  const clipboardItems = await navigator.clipboard.read();
  const files: File[] = [];
  for (const item of clipboardItems) {
    const imgType = item.types.find((t) => t.startsWith('image/'));
    if (!imgType) continue;
    const blob = await item.getType(imgType);
    const ext =
      imgType === 'image/webp' ? 'webp' : imgType === 'image/jpeg' ? 'jpg' : 'png';
    files.push(
      new File([blob], buildScreenshotFileName('', ext), {
        type: imgType,
        lastModified: Date.now(),
      }),
    );
  }
  return files;
}

export function dataUrlToBase64Payload(
  dataUrl: string,
): { base64: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp' } | null {
  const match = /^data:([^;]+);base64,(.+)$/i.exec((dataUrl || '').trim());
  if (!match) return null;
  const rawMime = normalizeImageMimeAlias(match[1]);
  const mimeType =
    rawMime === 'image/png'
      ? 'image/png'
      : rawMime === 'image/webp'
        ? 'image/webp'
        : 'image/jpeg';
  return { base64: match[2], mimeType };
}

export async function computeFileSha256(file: File): Promise<string> {
  try {
    const buffer = await file.arrayBuffer();
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
    }
  } catch {
    // Fallback deterministic fingerprint if crypto.subtle is unavailable
  }
  return `fp_${file.name.toLowerCase()}_${file.size}_${file.lastModified}`;
}

async function extractDocxClient(file: File): Promise<string> {
  const [{ default: JSZip }, buffer] = await Promise.all([
    import('jszip'),
    file.arrayBuffer(),
  ]);
  const zip = await JSZip.loadAsync(buffer);
  const xmlFiles = Object.keys(zip.files)
    .filter((name) => /^word\/(document|header\d+|footer\d+)\.xml$/i.test(name))
    .sort((a, b) => {
      if (a === 'word/document.xml') return -1;
      if (b === 'word/document.xml') return 1;
      return a.localeCompare(b);
    });

  if (xmlFiles.length === 0) return '';

  const parser = new DOMParser();
  const sections: string[] = [];

  for (const name of xmlFiles) {
    const entry = zip.file(name);
    if (!entry) continue;
    const xmlStr = await entry.async('string');
    const xmlDoc = parser.parseFromString(xmlStr, 'application/xml');
    const paragraphs = Array.from(xmlDoc.getElementsByTagName('w:p'));
    const lines: string[] = [];

    if (paragraphs.length > 0) {
      for (const p of paragraphs) {
        const textNodes = Array.from(p.getElementsByTagName('w:t'));
        const line = textNodes.map((n) => n.textContent ?? '').join('').trim();
        if (line) lines.push(line);
      }
    } else {
      const textNodes = Array.from(xmlDoc.getElementsByTagName('w:t'));
      const raw = textNodes.map((n) => n.textContent ?? '').join(' ').trim();
      if (raw) lines.push(raw);
    }

    if (lines.length > 0) {
      sections.push(lines.join('\n'));
    }
  }

  return truncateText(sections.join('\n\n'));
}

export async function prepareImageForFastOcr(file: File): Promise<File> {
  return normalizeScreenshotOrFile(file);
}

export async function fileToBase64Data(file: File): Promise<{ base64: string; mimeType: string }> {
  const prepared = await normalizeScreenshotOrFile(file);
  const buf = await prepared.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const sniffed = sniffImageMimeFromBytes(bytes);
  return {
    base64: btoa(binary),
    mimeType: sniffed || normalizeImageMimeAlias(prepared.type) || 'image/jpeg',
  };
}

export async function fetchUrlAsImagePayload(
  url: string,
  authHeaders?: Record<string, string>,
): Promise<{ base64: string; mimeType: string } | null> {
  try {
    if (!url) return null;
    const isFirebaseStorage = url.startsWith('https://firebasestorage.googleapis.com/');
    const targetUrl =
      isFirebaseStorage && authHeaders
        ? `/api/documents/pdf-preview-proxy?url=${encodeURIComponent(url)}`
        : url;
    const res = await fetch(targetUrl, isFirebaseStorage && authHeaders ? { headers: authHeaders } : undefined);
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.size) return null;
    const contentType = (blob.type || res.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('pdf')) {
      const thumb = await renderPdfFirstPageThumbnail(await blob.arrayBuffer(), 1400);
      return dataUrlToBase64Payload(thumb.dataUrl);
    }
    const tempFile = new File([blob], 'retry_screenshot.png', {
      type: contentType || 'image/png',
    });
    return await fileToBase64Data(tempFile);
  } catch {
    return null;
  }
}

export async function extractFileFast(
  file: File,
  options?: { renderPdfThumb?: boolean; skipServerOcrForImages?: boolean },
): Promise<FastExtractionResult> {
  const workingFile = await normalizeScreenshotOrFile(file);
  const ext = getDocumentExtension(workingFile.name, workingFile.type);
  if (!ext) {
    throw new Error(
      'Unsupported file format. Upload PDF, DOCX, TXT, CSV, XLSX, XLS, or any image/screenshot (PNG, JPG, WEBP, BMP, GIF, AVIF).',
    );
  }

  if (ext === 'txt') {
    const raw = truncateText(await workingFile.text());
    const pageCount = Math.max(1, Math.ceil(raw.split('\n').length / 45));
    return {
      extractedText: raw,
      pageCount,
      previewSnippet: makeSnippet(raw),
      fileExt: ext,
      ocrUsed: false,
    };
  }

  if (ext === 'csv') {
    const parsed = parseCsvText(await workingFile.text());
    const raw = truncateText(parsed.text);
    return {
      extractedText: raw,
      pageCount: Math.max(1, Math.ceil(parsed.rowCount / 40)),
      previewSnippet: makeSnippet(raw),
      fileExt: ext,
      ocrUsed: false,
    };
  }

  if (ext === 'xlsx') {
    try {
      const buf = await workingFile.arrayBuffer();
      const parsed = await parseXlsxBytes(buf);
      const raw = truncateText(parsed.text);
      if (raw) {
        return {
          extractedText: raw,
          pageCount: parsed.sheetCount,
          previewSnippet: makeSnippet(raw),
          fileExt: ext,
          ocrUsed: false,
        };
      }
    } catch {
      // Fallback to server parser
    }
    const serverRes = await apiExtractFile(workingFile);
    return {
      extractedText: truncateText(serverRes.extractedText),
      pageCount: serverRes.pageCount,
      previewSnippet: serverRes.previewSnippet,
      fileExt: ext,
      ocrUsed: serverRes.ocrUsed,
    };
  }

  if (ext === 'xls') {
    try {
      const buf = await workingFile.arrayBuffer();
      const parsed = await parseXlsFallbackBytes(buf);
      const raw = truncateText(parsed.text);
      if (raw) {
        return {
          extractedText: raw,
          pageCount: parsed.sheetCount,
          previewSnippet: makeSnippet(raw),
          fileExt: ext,
          ocrUsed: false,
        };
      }
    } catch {
      // Fallback to server parser
    }
    const serverRes = await apiExtractFile(workingFile);
    return {
      extractedText: truncateText(serverRes.extractedText),
      pageCount: serverRes.pageCount,
      previewSnippet: serverRes.previewSnippet,
      fileExt: ext,
      ocrUsed: serverRes.ocrUsed,
    };
  }

  if (ext === 'docx') {
    try {
      const text = await extractDocxClient(workingFile);
      if (text) {
        const approxPages = Math.max(1, Math.ceil(text.length / 2800));
        return {
          extractedText: text,
          pageCount: approxPages,
          previewSnippet: makeSnippet(text),
          fileExt: ext,
          ocrUsed: false,
        };
      }
    } catch {
      // Fall back to server mammoth extraction
    }
    const serverRes = await apiExtractFile(workingFile);
    return {
      extractedText: truncateText(serverRes.extractedText),
      pageCount: serverRes.pageCount,
      previewSnippet: serverRes.previewSnippet,
      fileExt: ext,
      ocrUsed: serverRes.ocrUsed,
    };
  }

  if (ext === 'pdf') {
    let firstPageThumbnail: PdfFirstPageResult | undefined;
    try {
      const pdfBytes = await workingFile.arrayBuffer();
      const clientPdf = await extractPdfTextAndThumbnailClient(pdfBytes, {
        renderFirstPage: options?.renderPdfThumb ?? false,
        targetWidth: 520,
        maxChars: MAX_EXTRACTED_CHARS,
      });
      firstPageThumbnail = clientPdf.firstPageThumbnail;

      if (clientPdf.extractedText) {
        return {
          extractedText: clientPdf.extractedText,
          pageCount: clientPdf.pageCount,
          previewSnippet: makeSnippet(clientPdf.extractedText),
          fileExt: ext,
          ocrUsed: false,
          firstPageThumbnail,
        };
      }

      // Scanned PDF (no selectable text): fall back to server OCR if under 10 MB
      if (workingFile.size <= 10 * 1024 * 1024) {
        const serverRes = await apiExtractFile(workingFile);
        return {
          extractedText: truncateText(serverRes.extractedText),
          pageCount: Math.max(clientPdf.pageCount, serverRes.pageCount),
          previewSnippet: serverRes.previewSnippet,
          fileExt: ext,
          ocrUsed: serverRes.ocrUsed,
          firstPageThumbnail,
        };
      }

      return {
        extractedText: '',
        pageCount: clientPdf.pageCount,
        previewSnippet: makeSnippet(''),
        fileExt: ext,
        ocrUsed: false,
        firstPageThumbnail,
      };
    } catch {
      const serverRes = await apiExtractFile(workingFile);
      return {
        extractedText: truncateText(serverRes.extractedText),
        pageCount: serverRes.pageCount,
        previewSnippet: serverRes.previewSnippet,
        fileExt: ext,
        ocrUsed: serverRes.ocrUsed,
        firstPageThumbnail,
      };
    }
  }

  // Image / screenshot files: PNG, JPG, JPEG, WEBP
  if (options?.skipServerOcrForImages) {
    return {
      extractedText: '',
      pageCount: 1,
      previewSnippet: `Screenshot / Image (${ext.toUpperCase()}) ready for AI Vision.`,
      fileExt: ext,
      ocrUsed: true,
    };
  }

  const serverRes = await apiExtractFile(workingFile);
  return {
    extractedText: truncateText(serverRes.extractedText),
    pageCount: serverRes.pageCount,
    previewSnippet: serverRes.previewSnippet,
    fileExt: ext,
    ocrUsed: serverRes.ocrUsed,
  };
}

function uploadToFirebaseStorageBackground(file: File, uid: string, docId: string): void {
  if (storageUnavailable || !storage || !db || file.size > 15 * 1024 * 1024) {
    return;
  }

  const storagePath = `users/${uid}/documents/${docId}/${file.name}`;
  const storageRef = ref(storage, storagePath);
  const metadata = { contentType: file.type || 'application/octet-stream' };

  void (async () => {
    try {
      await Promise.race([
        uploadBytes(storageRef, file, metadata),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Storage upload timeout')), 4500),
        ),
      ]);
      const downloadUrl = await Promise.race([
        getDownloadURL(storageRef),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Storage URL timeout')), 2500),
        ),
      ]);
      await updateDoc(doc(db, 'users', uid, 'documents', docId), {
        storagePath: storagePath.slice(0, 512),
        downloadUrl: downloadUrl.slice(0, 2048),
        storageProvider: 'firebase_storage',
        updatedAt: serverTimestamp(),
      });
    } catch {
      storageUnavailable = true;
    }
  })();
}

export interface UploadDocumentFastParams {
  file: File;
  firebaseUser: User | null;
  isGuest: boolean;
  profile: UserProfile | null;
  folderId?: string;
  initialStatus?: DocumentProcessingStatus;
  initialCategory?: FinancialDocumentCategory;
  skipServerOcrForImages?: boolean;
  skipPersist?: boolean;
  addDocumentRecord: (
    record: Omit<DocumentRecord, 'ownerId' | 'createdAt' | 'updatedAt'>,
  ) => Promise<void>;
  logActivity: (
    actionType: ActivityActionType,
    title: string,
    documentId?: string,
    documentName?: string,
    details?: string,
  ) => Promise<void>;
  onStageChange?: (stage: string) => void;
  onProgress?: (pct: number | null) => void;
  onExtracted?: (record: Omit<DocumentRecord, 'ownerId' | 'createdAt' | 'updatedAt'>) => void;
  onThumbnailReady?: (docId: string, thumb: CachedPdfThumbnail) => void;
}

export interface UploadDocumentFastResult {
  record: Omit<DocumentRecord, 'ownerId' | 'createdAt' | 'updatedAt'>;
  normalizedFile: File;
  cachedThumbnail?: CachedPdfThumbnail;
  elapsedMs: number;
}

export async function uploadDocumentFast({
  file,
  firebaseUser,
  isGuest,
  profile,
  folderId = '',
  initialStatus = 'completed',
  initialCategory = 'general_document',
  skipServerOcrForImages = false,
  skipPersist = false,
  addDocumentRecord,
  logActivity,
  onStageChange,
  onProgress,
  onExtracted,
  onThumbnailReady,
}: UploadDocumentFastParams): Promise<UploadDocumentFastResult> {
  if (!firebaseUser && !isGuest) {
    throw new Error('Please sign in or enter Guest Mode to upload files.');
  }

  const workingFile = await normalizeScreenshotOrFile(file);
  const ext = getDocumentExtension(workingFile.name, workingFile.type);
  if (!ext) {
    throw new Error(
      'Unsupported file format. Upload PDF, DOCX, TXT, CSV, XLSX, XLS, or any image/screenshot (PNG, JPG, WEBP, BMP, GIF, AVIF).',
    );
  }

  const maxFileBytes =
    PLAN_CONFIGS[profile?.plan ?? 'free']?.maxFileSizeBytes ?? 15 * 1024 * 1024;
  if (workingFile.size > maxFileBytes) {
    throw new Error(`File exceeds your plan's ${formatBytes(maxFileBytes)} per-file limit.`);
  }

  const currentUsed = profile?.storageUsedBytes ?? 0;
  const currentLimit = profile?.storageLimitBytes ?? 500 * 1024 * 1024;
  if (currentUsed + workingFile.size > currentLimit) {
    throw new Error('Uploading this file would exceed your workspace storage quota.');
  }

  const startTime = performance.now();
  const docId = createSafeId('doc');

  const isImage = ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp';
  onStageChange?.(
    isImage && !skipServerOcrForImages
      ? 'Running fast OCR & preparing file...'
      : 'Reading document content...',
  );
  onProgress?.(25);

  const [docHash, extracted] = await Promise.all([
    computeFileSha256(workingFile),
    extractFileFast(workingFile, { renderPdfThumb: false, skipServerOcrForImages }),
  ]);
  onProgress?.(85);

  const record: Omit<DocumentRecord, 'ownerId' | 'createdAt' | 'updatedAt'> = {
    id: docId,
    name: workingFile.name.slice(0, 255),
    mimeType: (workingFile.type || 'application/octet-stream').slice(0, 128),
    sizeBytes: workingFile.size,
    fileExt: ext,
    folderId,
    tags: [],
    isFavorite: false,
    storagePath: '',
    downloadUrl: isGuest || isImage ? URL.createObjectURL(workingFile) : '',
    storageProvider: 'inline_preview',
    extractedText: extracted.extractedText.slice(0, MAX_EXTRACTED_CHARS),
    pageCount: extracted.pageCount,
    previewSnippet: extracted.previewSnippet.slice(0, 480),
    docHash,
    processingStatus: initialStatus,
    documentCategory: initialCategory,
  };

  onExtracted?.(record);

  if (!skipPersist) {
    onStageChange?.(isGuest ? 'Adding to workspace...' : 'Saving to workspace...');
    await addDocumentRecord(record);
    onProgress?.(100);

    if (ext === 'pdf') {
      void (async () => {
        try {
          const buf = await workingFile.arrayBuffer();
          const thumb = await renderPdfFirstPageThumbnail(buf, 480);
          const cached = await setCachedPdfThumbnail(docId, thumb);
          onThumbnailReady?.(docId, cached);
        } catch {
          // ignore background thumbnail rendering failure
        }
      })();
    }

    if (!isGuest && firebaseUser && firebaseUser.emailVerified) {
      uploadToFirebaseStorageBackground(workingFile, firebaseUser.uid, docId);
    }

    void logActivity(
      'upload',
      `Uploaded ${workingFile.name}`,
      docId,
      workingFile.name,
      `${extracted.pageCount} pages · ${isGuest ? 'Guest Session' : 'Indexed in Workspace'}`,
    ).catch(() => undefined);
  }

  return {
    record,
    normalizedFile: workingFile,
    elapsedMs: Math.round(performance.now() - startTime),
  };
}

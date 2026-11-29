import { getDownloadURL, ref, uploadBytes, uploadBytesResumable } from 'firebase/storage';
import { type User } from 'firebase/auth';
import { apiExtractFile } from './apiClient';
import { storage } from './firebase';
import { setCachedPdfThumbnail, type CachedPdfThumbnail } from './pdfPreviewCache';
import { extractPdfTextAndThumbnailClient, type PdfFirstPageResult } from './pdfTools';
import {
  createSafeId,
  formatBytes,
  PLAN_CONFIGS,
  type ActivityActionType,
  type DocumentExtension,
  type DocumentRecord,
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
];

const MAX_EXTRACTED_CHARS = 380000;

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

export function getDocumentExtension(filename: string): DocumentExtension | null {
  const ext = filename.split('.').pop()?.toLowerCase() as DocumentExtension | undefined;
  return ext && ALLOWED_UPLOAD_EXTENSIONS.includes(ext) ? ext : null;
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
    const doc = parser.parseFromString(xmlStr, 'application/xml');
    const paragraphs = Array.from(doc.getElementsByTagName('w:p'));
    const lines: string[] = [];

    if (paragraphs.length > 0) {
      for (const p of paragraphs) {
        const textNodes = Array.from(p.getElementsByTagName('w:t'));
        const line = textNodes.map((n) => n.textContent ?? '').join('').trim();
        if (line) lines.push(line);
      }
    } else {
      const textNodes = Array.from(doc.getElementsByTagName('w:t'));
      const raw = textNodes.map((n) => n.textContent ?? '').join(' ').trim();
      if (raw) lines.push(raw);
    }

    if (lines.length > 0) {
      sections.push(lines.join('\n'));
    }
  }

  return truncateText(sections.join('\n\n'));
}

async function prepareImageForFastOcr(file: File): Promise<File> {
  // Small images upload near-instantly already
  if (file.size <= 450 * 1024) {
    return file;
  }
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
    return file;
  }

  try {
    const bitmap = await createImageBitmap(file);
    try {
      const maxDim = 1800;
      const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
      if (scale >= 1 && file.size <= 900 * 1024) {
        return file;
      }

      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(bitmap, 0, 0, width, height);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.85),
      );
      if (!blob || blob.size >= file.size) {
        return file;
      }
      const baseName = file.name.replace(/\.[^.]+$/, '');
      return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
    } finally {
      bitmap.close();
    }
  } catch {
    return file;
  }
}

export async function extractFileFast(
  file: File,
  options?: { renderPdfThumb?: boolean },
): Promise<FastExtractionResult> {
  const ext = getDocumentExtension(file.name);
  if (!ext) {
    throw new Error('Unsupported file format. Upload PDF, DOCX, TXT, PNG, JPG, or WEBP.');
  }

  if (ext === 'txt') {
    const raw = truncateText(await file.text());
    const pageCount = Math.max(1, Math.ceil(raw.split('\n').length / 45));
    return {
      extractedText: raw,
      pageCount,
      previewSnippet: makeSnippet(raw),
      fileExt: ext,
      ocrUsed: false,
    };
  }

  if (ext === 'docx') {
    try {
      const text = await extractDocxClient(file);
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
    const serverRes = await apiExtractFile(file);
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
      const pdfBytes = await file.arrayBuffer();
      const clientPdf = await extractPdfTextAndThumbnailClient(pdfBytes, {
        renderFirstPage: options?.renderPdfThumb ?? true,
        targetWidth: 680,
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
      if (file.size <= 10 * 1024 * 1024) {
        const serverRes = await apiExtractFile(file);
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
      const serverRes = await apiExtractFile(file);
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

  // Image files: PNG, JPG, JPEG, WEBP — compress oversized image before OCR upload
  const ocrPayload = await prepareImageForFastOcr(file);
  const serverRes = await apiExtractFile(ocrPayload);
  return {
    extractedText: truncateText(serverRes.extractedText),
    pageCount: serverRes.pageCount,
    previewSnippet: serverRes.previewSnippet,
    fileExt: ext,
    ocrUsed: serverRes.ocrUsed,
  };
}

async function uploadToFirebaseStorageFast(
  file: File,
  uid: string,
  docId: string,
  onProgress?: (pct: number | null) => void,
): Promise<{
  storagePath: string;
  downloadUrl: string;
  storageProvider: 'firebase_storage' | 'inline_preview';
}> {
  if (!storage) {
    return { storagePath: '', downloadUrl: '', storageProvider: 'inline_preview' };
  }

  const storagePath = `users/${uid}/documents/${docId}/${file.name}`;
  const storageRef = ref(storage, storagePath);
  const metadata = { contentType: file.type || 'application/octet-stream' };

  try {
    // Single-request uploadBytes is notably faster than uploadBytesResumable for files <= 5 MB
    if (file.size <= 5 * 1024 * 1024) {
      await Promise.race([
        uploadBytes(storageRef, file, metadata),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Storage upload timeout')), 7500),
        ),
      ]);
      const downloadUrl = await Promise.race([
        getDownloadURL(storageRef),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Storage URL timeout')), 3000),
        ),
      ]);
      onProgress?.(100);
      return { storagePath, downloadUrl, storageProvider: 'firebase_storage' };
    }

    // Resumable upload with progress & stall guard for larger files (> 5 MB)
    await new Promise<void>((resolve, reject) => {
      const task = uploadBytesResumable(storageRef, file, metadata);
      const timer = setTimeout(() => {
        try {
          task.cancel();
        } catch {
          // ignore cancel error
        }
        reject(new Error('Storage upload timeout'));
      }, 15000);

      task.on(
        'state_changed',
        (snapshot) => {
          if (snapshot.totalBytes > 0) {
            onProgress?.(Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
          }
        },
        (err) => {
          clearTimeout(timer);
          reject(err);
        },
        () => {
          clearTimeout(timer);
          resolve();
        },
      );
    });
    const downloadUrl = await getDownloadURL(storageRef);
    return { storagePath, downloadUrl, storageProvider: 'firebase_storage' };
  } catch {
    return { storagePath: '', downloadUrl: '', storageProvider: 'inline_preview' };
  }
}

export interface UploadDocumentFastParams {
  file: File;
  firebaseUser: User | null;
  isGuest: boolean;
  profile: UserProfile | null;
  folderId?: string;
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
}

export interface UploadDocumentFastResult {
  record: Omit<DocumentRecord, 'ownerId' | 'createdAt' | 'updatedAt'>;
  cachedThumbnail?: CachedPdfThumbnail;
  elapsedMs: number;
}

export async function uploadDocumentFast({
  file,
  firebaseUser,
  isGuest,
  profile,
  folderId = '',
  addDocumentRecord,
  logActivity,
  onStageChange,
  onProgress,
}: UploadDocumentFastParams): Promise<UploadDocumentFastResult> {
  if (!firebaseUser && !isGuest) {
    throw new Error('Please sign in or enter Guest Mode to upload files.');
  }

  const ext = getDocumentExtension(file.name);
  if (!ext) {
    throw new Error('Unsupported file format. Upload PDF, DOCX, TXT, PNG, JPG, or WEBP.');
  }

  const maxFileBytes =
    PLAN_CONFIGS[profile?.plan ?? 'free']?.maxFileSizeBytes ?? 15 * 1024 * 1024;
  if (file.size > maxFileBytes) {
    throw new Error(`File exceeds your plan's ${formatBytes(maxFileBytes)} per-file limit.`);
  }

  const currentUsed = profile?.storageUsedBytes ?? 0;
  const currentLimit = profile?.storageLimitBytes ?? 500 * 1024 * 1024;
  if (currentUsed + file.size > currentLimit) {
    throw new Error('Uploading this file would exceed your workspace storage quota.');
  }

  const startTime = performance.now();
  const docId = createSafeId('doc');

  onStageChange?.(
    ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp'
      ? 'Running fast OCR & preparing file...'
      : 'Extracting content & uploading...',
  );

  const storagePromise =
    !isGuest && firebaseUser && storage
      ? uploadToFirebaseStorageFast(file, firebaseUser.uid, docId, onProgress)
      : Promise.resolve({
          storagePath: '',
          downloadUrl: isGuest ? URL.createObjectURL(file) : '',
          storageProvider: 'inline_preview' as const,
        });

  const [extracted, storageRes] = await Promise.all([
    extractFileFast(file, { renderPdfThumb: ext === 'pdf' }),
    storagePromise,
  ]);

  let cachedThumbnail: CachedPdfThumbnail | undefined;
  if (ext === 'pdf' && extracted.firstPageThumbnail) {
    try {
      cachedThumbnail = await setCachedPdfThumbnail(docId, extracted.firstPageThumbnail);
    } catch {
      // ignore IndexedDB cache error
    }
  }

  const record: Omit<DocumentRecord, 'ownerId' | 'createdAt' | 'updatedAt'> = {
    id: docId,
    name: file.name.slice(0, 255),
    mimeType: (file.type || 'application/octet-stream').slice(0, 128),
    sizeBytes: file.size,
    fileExt: ext,
    folderId,
    tags: [],
    isFavorite: false,
    storagePath: storageRes.storagePath.slice(0, 512),
    downloadUrl: storageRes.downloadUrl.slice(0, 2048),
    storageProvider: storageRes.storageProvider,
    extractedText: extracted.extractedText.slice(0, MAX_EXTRACTED_CHARS),
    pageCount: extracted.pageCount,
    previewSnippet: extracted.previewSnippet.slice(0, 480),
  };

  onStageChange?.(isGuest ? 'Adding to workspace...' : 'Saving to workspace...');

  await addDocumentRecord(record);
  void logActivity(
    'upload',
    `Uploaded ${file.name}`,
    docId,
    file.name,
    `${extracted.pageCount} pages · ${
      isGuest
        ? 'Guest Session'
        : storageRes.storageProvider === 'firebase_storage'
          ? 'Saved to Firebase Storage'
          : 'Indexed in Firestore'
    }`,
  ).catch(() => undefined);

  return {
    record,
    cachedThumbnail,
    elapsedMs: Math.round(performance.now() - startTime),
  };
}

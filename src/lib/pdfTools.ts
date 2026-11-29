import { degrees, PDFDocument } from 'pdf-lib';

type PdfJsModule = typeof import('pdfjs-dist');
let pdfjsPromise: Promise<PdfJsModule> | null = null;

function ensurePdfJsPolyfills(): void {
  const promiseWithHelpers = Promise as unknown as {
    withResolvers?: <T>() => {
      promise: Promise<T>;
      resolve: (value: T | PromiseLike<T>) => void;
      reject: (reason?: unknown) => void;
    };
    try?: <T, Args extends unknown[]>(
      fn: (...args: Args) => T | PromiseLike<T>,
      ...args: Args
    ) => Promise<T>;
  };

  if (typeof promiseWithHelpers.withResolvers !== 'function') {
    promiseWithHelpers.withResolvers = function <T>() {
      let resolve!: (value: T | PromiseLike<T>) => void;
      let reject!: (reason?: unknown) => void;
      const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    };
  }

  if (typeof promiseWithHelpers.try !== 'function') {
    promiseWithHelpers.try = function <T, Args extends unknown[]>(
      fn: (...args: Args) => T | PromiseLike<T>,
      ...args: Args
    ) {
      return new Promise<T>((resolve) => resolve(fn(...args)));
    };
  }

  const mapProto = Map.prototype as unknown as {
    getOrInsert?: (key: unknown, defaultValue: unknown) => unknown;
    getOrInsertComputed?: (key: unknown, callbackFn: (key: unknown) => unknown) => unknown;
  };
  if (typeof mapProto.getOrInsert !== 'function') {
    Object.defineProperty(Map.prototype, 'getOrInsert', {
      configurable: true,
      writable: true,
      value: function (this: Map<unknown, unknown>, key: unknown, defaultValue: unknown) {
        if (this.has(key)) return this.get(key);
        this.set(key, defaultValue);
        return defaultValue;
      },
    });
  }
  if (typeof mapProto.getOrInsertComputed !== 'function') {
    Object.defineProperty(Map.prototype, 'getOrInsertComputed', {
      configurable: true,
      writable: true,
      value: function (
        this: Map<unknown, unknown>,
        key: unknown,
        callbackFn: (key: unknown) => unknown,
      ) {
        if (this.has(key)) return this.get(key);
        const value = callbackFn(key);
        this.set(key, value);
        return value;
      },
    });
  }

  const urlWithParse = URL as unknown as {
    parse?: (url: string, base?: string) => URL | null;
  };
  if (typeof urlWithParse.parse !== 'function') {
    urlWithParse.parse = function (url: string, base?: string) {
      try {
        return base !== undefined ? new URL(url, base) : new URL(url);
      } catch {
        return null;
      }
    };
  }
}

async function getPdfJs(): Promise<PdfJsModule> {
  ensurePdfJsPolyfills();
  if (!pdfjsPromise) {
    pdfjsPromise = Promise.all([
      import('pdfjs-dist'),
      import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
    ]).then(([mod, workerMod]) => {
      mod.GlobalWorkerOptions.workerSrc = workerMod.default;
      return mod;
    });
  }
  return pdfjsPromise;
}

export interface PdfPagePreview {
  pageIndex: number; // 0-based
  pageNumber: number; // 1-based
  thumbnailDataUrl: string;
  width: number;
  height: number;
}

export async function renderPdfThumbnails(
  bytes: ArrayBuffer | Uint8Array,
  maxPages = 40,
  scale = 0.45,
): Promise<{ pageCount: number; previews: PdfPagePreview[] }> {
  const pdfjsLib = await getPdfJs();
  const copy = new Uint8Array(bytes instanceof ArrayBuffer ? bytes.slice(0) : bytes);
  const loadingTask = pdfjsLib.getDocument({ data: copy });
  const pdf = await loadingTask.promise;
  const pageCount = pdf.numPages;
  const limit = Math.min(pageCount, maxPages);
  const previews: PdfPagePreview[] = [];

  for (let i = 1; i <= limit; i += 1) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    }
    previews.push({
      pageIndex: i - 1,
      pageNumber: i,
      thumbnailDataUrl: canvas.toDataURL('image/jpeg', 0.8),
      width: canvas.width,
      height: canvas.height,
    });
  }

  return { pageCount, previews };
}

export interface PdfFirstPageResult {
  dataUrl: string;
  pageCount: number;
  width: number;
  height: number;
}

export async function renderPdfFirstPageThumbnail(
  source: ArrayBuffer | Uint8Array | { url: string; httpHeaders?: Record<string, string> },
  targetWidth = 760,
): Promise<PdfFirstPageResult> {
  const pdfjsLib = await getPdfJs();
  const loadingTask =
    source instanceof ArrayBuffer || source instanceof Uint8Array
      ? pdfjsLib.getDocument({
          data: new Uint8Array(source instanceof ArrayBuffer ? source.slice(0) : source),
        })
      : pdfjsLib.getDocument({
          url: source.url,
          httpHeaders: source.httpHeaders,
          disableAutoFetch: true,
          disableStream: false,
          rangeChunkSize: 65536,
        });

  const pdf = await loadingTask.promise;
  try {
    const pageCount = pdf.numPages;
    const page = await pdf.getPage(1);
    const baseViewport = page.getViewport({ scale: 1 });
    const scale = Math.min(2.0, Math.max(0.45, targetWidth / Math.max(1, baseViewport.width)));
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    }

    return {
      dataUrl: canvas.toDataURL('image/jpeg', 0.82),
      pageCount,
      width: canvas.width,
      height: canvas.height,
    };
  } finally {
    try {
      await pdf.cleanup();
    } catch {
      // ignore cleanup error
    }
    try {
      await loadingTask.destroy();
    } catch {
      // ignore destroy error
    }
  }
}

export async function mergePdfBuffers(buffers: ArrayBuffer[]): Promise<Uint8Array> {
  const merged = await PDFDocument.create();
  for (const buf of buffers) {
    const src = await PDFDocument.load(buf);
    const copied = await merged.copyPages(src, src.getPageIndices());
    for (const page of copied) {
      merged.addPage(page);
    }
  }
  return merged.save({ useObjectStreams: true });
}

export function parsePageRangeExpression(expr: string, totalPages: number): number[] {
  const indices = new Set<number>();
  const tokens = expr
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  for (const token of tokens) {
    if (token.includes('-')) {
      const [startStr, endStr] = token.split('-').map((s) => s.trim());
      const start = Number(startStr);
      const end = Number(endStr);
      if (Number.isInteger(start) && Number.isInteger(end) && start >= 1 && end >= start) {
        for (let p = start; p <= Math.min(end, totalPages); p += 1) {
          indices.add(p - 1);
        }
      }
    } else {
      const pageNum = Number(token);
      if (Number.isInteger(pageNum) && pageNum >= 1 && pageNum <= totalPages) {
        indices.add(pageNum - 1);
      }
    }
  }

  return Array.from(indices).sort((a, b) => a - b);
}

export async function extractPdfPages(
  buffer: ArrayBuffer,
  zeroBasedIndices: number[],
): Promise<Uint8Array> {
  const src = await PDFDocument.load(buffer);
  const out = await PDFDocument.create();
  const validIndices = zeroBasedIndices.filter((idx) => idx >= 0 && idx < src.getPageCount());
  if (validIndices.length === 0) {
    throw new Error('Select at least one valid page.');
  }
  const copied = await out.copyPages(src, validIndices);
  for (const page of copied) {
    out.addPage(page);
  }
  return out.save({ useObjectStreams: true });
}

export async function splitPdfByGroups(
  buffer: ArrayBuffer,
  groupsExpression: string,
): Promise<{ label: string; bytes: Uint8Array }[]> {
  const src = await PDFDocument.load(buffer);
  const totalPages = src.getPageCount();
  const segments = groupsExpression
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0) {
    // Split every single page
    const results: { label: string; bytes: Uint8Array }[] = [];
    for (let i = 0; i < totalPages; i += 1) {
      const out = await PDFDocument.create();
      const [copied] = await out.copyPages(src, [i]);
      out.addPage(copied);
      results.push({
        label: `page_${i + 1}`,
        bytes: await out.save({ useObjectStreams: true }),
      });
    }
    return results;
  }

  const results: { label: string; bytes: Uint8Array }[] = [];
  for (let idx = 0; idx < segments.length; idx += 1) {
    const indices = parsePageRangeExpression(segments[idx], totalPages);
    if (indices.length === 0) continue;
    const out = await PDFDocument.create();
    const copied = await out.copyPages(src, indices);
    for (const page of copied) {
      out.addPage(page);
    }
    results.push({
      label: `part_${idx + 1}`,
      bytes: await out.save({ useObjectStreams: true }),
    });
  }

  if (results.length === 0) {
    throw new Error('No valid page ranges matched this PDF.');
  }
  return results;
}

export async function rotatePdfPages(
  buffer: ArrayBuffer,
  rotationsByZeroIndex: Record<number, number>,
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(buffer);
  const pages = doc.getPages();
  pages.forEach((page, idx) => {
    const extra = rotationsByZeroIndex[idx] ?? 0;
    if (extra !== 0) {
      const current = page.getRotation().angle;
      page.setRotation(degrees((current + extra) % 360));
    }
  });
  return doc.save({ useObjectStreams: true });
}

export async function reorderPdfPages(
  buffer: ArrayBuffer,
  newZeroBasedOrder: number[],
): Promise<Uint8Array> {
  const src = await PDFDocument.load(buffer);
  const out = await PDFDocument.create();
  const copied = await out.copyPages(src, newZeroBasedOrder);
  for (const page of copied) {
    out.addPage(page);
  }
  return out.save({ useObjectStreams: true });
}

export async function compressPdfBuffer(
  buffer: ArrayBuffer,
  mode: 'lossless' | 'raster_medium' | 'raster_compact',
): Promise<Uint8Array> {
  if (mode === 'lossless') {
    const src = await PDFDocument.load(buffer, { ignoreEncryption: true });
    const out = await PDFDocument.create();
    const copied = await out.copyPages(src, src.getPageIndices());
    for (const page of copied) {
      out.addPage(page);
    }
    out.setTitle('');
    out.setAuthor('');
    out.setSubject('');
    out.setCreator('DOXORA');
    out.setProducer('DOXORA');
    return out.save({ useObjectStreams: true, addDefaultPage: false });
  }

  const quality = mode === 'raster_compact' ? 0.55 : 0.75;
  const renderScale = mode === 'raster_compact' ? 1.15 : 1.5;

  const pdfjsLib = await getPdfJs();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer.slice(0)) });
  const pdf = await loadingTask.promise;
  const out = await PDFDocument.create();

  for (let i = 1; i <= pdf.numPages; i += 1) {
    const page = await pdf.getPage(i);
    const baseViewport = page.getViewport({ scale: 1 });
    const renderViewport = page.getViewport({ scale: renderScale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(renderViewport.width));
    canvas.height = Math.max(1, Math.floor(renderViewport.height));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: renderViewport, canvas }).promise;
    }

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const jpegBytes = await fetch(dataUrl).then((r) => r.arrayBuffer());
    const embeddedImage = await out.embedJpg(jpegBytes);
    const newPage = out.addPage([baseViewport.width, baseViewport.height]);
    newPage.drawImage(embeddedImage, {
      x: 0,
      y: 0,
      width: baseViewport.width,
      height: baseViewport.height,
    });
  }

  return out.save({ useObjectStreams: true });
}

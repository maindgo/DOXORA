export interface CachedPdfThumbnail {
  docId: string;
  dataUrl: string;
  pageCount: number;
  width: number;
  height: number;
  updatedAt: number;
}

const DB_NAME = 'doxora_pdf_thumbs_v1';
const STORE_NAME = 'thumbnails';
const memoryCache = new Map<string, CachedPdfThumbnail>();

function openThumbDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'docId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function getCachedPdfThumbnail(docId: string): Promise<CachedPdfThumbnail | null> {
  const mem = memoryCache.get(docId);
  if (mem) return mem;

  const db = await openThumbDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(docId);
      req.onsuccess = () => {
        const result = (req.result as CachedPdfThumbnail | undefined) ?? null;
        if (result) memoryCache.set(docId, result);
        resolve(result);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function getCachedPdfThumbnailsMap(
  docIds: string[],
): Promise<Record<string, CachedPdfThumbnail>> {
  const map: Record<string, CachedPdfThumbnail> = {};
  if (docIds.length === 0) return map;

  await Promise.all(
    docIds.map(async (id) => {
      const entry = await getCachedPdfThumbnail(id);
      if (entry) map[id] = entry;
    }),
  );
  return map;
}

export async function setCachedPdfThumbnail(
  docId: string,
  entry: Omit<CachedPdfThumbnail, 'docId' | 'updatedAt'>,
): Promise<CachedPdfThumbnail> {
  const record: CachedPdfThumbnail = {
    docId,
    dataUrl: entry.dataUrl,
    pageCount: entry.pageCount,
    width: entry.width,
    height: entry.height,
    updatedAt: Date.now(),
  };
  memoryCache.set(docId, record);

  const db = await openThumbDb();
  if (!db) return record;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(record);
      tx.oncomplete = () => resolve(record);
      tx.onerror = () => resolve(record);
    } catch {
      resolve(record);
    }
  });
}

export async function deleteCachedPdfThumbnail(docId: string): Promise<void> {
  memoryCache.delete(docId);
  const db = await openThumbDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(docId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

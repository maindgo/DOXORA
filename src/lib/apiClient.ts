import { Document, Packer, Paragraph, TextRun } from 'docx';
import { auth } from './firebase';

let guestTokenGetter: (() => string | null) | null = null;
let guestTokenRefresher: (() => Promise<string | null>) | null = null;

export function setGuestTokenGetter(getter: (() => string | null) | null): void {
  guestTokenGetter = getter;
}

export function setGuestTokenRefresher(refresher: (() => Promise<string | null>) | null): void {
  guestTokenRefresher = refresher;
}

function getVerifiedFirebaseUser() {
  const user = auth?.currentUser;
  if (!user) return null;
  if (user.emailVerified || user.isAnonymous) return user;
  return null;
}

async function fetchWithTimeout(input: string, init: RequestInit, timeoutMs = 90000): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timer);
  }
}

export async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = getVerifiedFirebaseUser();
  if (user) {
    try {
      const token = await user.getIdToken();
      if (token) {
        return {
          Authorization: `Bearer ${token}`,
        };
      }
    } catch {
      // Retry once with forced refresh when waking from mobile/browser sleep
      try {
        const forced = await user.getIdToken(true);
        if (forced) {
          return {
            Authorization: `Bearer ${forced}`,
          };
        }
      } catch {
        // Fall through to guest token or explicit error below
      }
    }
  } else if (auth?.currentUser && !auth.currentUser.isAnonymous && !auth.currentUser.emailVerified) {
    throw new Error('Please verify your email address before accessing AI document tools.');
  }

  const guestToken = guestTokenGetter?.();
  if (guestToken && !guestToken.startsWith('local_guest_')) {
    return {
      Authorization: `Bearer ${guestToken}`,
    };
  }
  if (guestTokenRefresher) {
    let refreshed = await guestTokenRefresher();
    if (!refreshed) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      refreshed = await guestTokenRefresher();
    }
    if (refreshed) {
      return {
        Authorization: `Bearer ${refreshed}`,
      };
    }
  }
  if (guestToken?.startsWith('local_guest_')) {
    throw new Error(
      'Unable to reach server to activate guest AI session. Please refresh the page or check your internet connection.',
    );
  }
  throw new Error('Please sign in or enter Guest Mode to access workspace tools.');
}

export function resolveApiUrl(url: string): string {
  const base = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (!base || /^https?:\/\//i.test(url)) return url;
  return `${base}${url.startsWith('/') ? url : `/${url}`}`;
}

async function parseApiResponse<TResponse>(res: Response, fallbackLabel: string): Promise<TResponse> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const isJson = contentType.includes('application/json');
  const rawText = await res.text().catch(() => '');

  let parsed: Record<string, unknown> | null = null;
  if (rawText && (isJson || rawText.trim().startsWith('{'))) {
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      parsed = null;
    }
  }

  if (res.status === 405) {
    throw new Error(
      'AI server endpoint returned HTTP 405 (Method Not Allowed). Please refresh the page or redeploy the app so the /api backend is active.',
    );
  }

  if (!res.ok) {
    const errMsg = typeof parsed?.error === 'string' && parsed.error.trim() ? parsed.error.trim() : '';
    if (errMsg) {
      throw new Error(errMsg);
    }
    if (contentType.includes('text/html')) {
      throw new Error(
        'Server session check interrupted this request. Please reload the page and try again.',
      );
    }
    throw new Error(`${fallbackLabel} (${res.status})`);
  }

  if (!parsed) {
    throw new Error(
      contentType.includes('text/html')
        ? 'Your browser session needs to be refreshed. Please reload the page and try again.'
        : 'Server returned an unexpected response format. Please refresh and try again.',
    );
  }

  return parsed as TResponse;
}

async function fetchWithGuestRefresh(
  input: string,
  buildInit: (headers: Record<string, string>) => RequestInit,
): Promise<Response> {
  const targetUrl = resolveApiUrl(input);
  const headers = await getAuthHeaders();
  let res: Response;
  try {
    res = await fetchWithTimeout(targetUrl, buildInit(headers));
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    if (isAbort) {
      throw new Error('AI request timed out on slow connection. Please try again with a shorter section or retry.');
    }
    // Retry once after a short delay for transient mobile/network hiccups
    await new Promise((resolve) => setTimeout(resolve, 450));
    try {
      res = await fetchWithTimeout(targetUrl, buildInit(headers));
    } catch (retryErr) {
      const retryAbort = retryErr instanceof DOMException && retryErr.name === 'AbortError';
      if (retryAbort) {
        throw new Error('AI request timed out. Please check your connection and try again.');
      }
      throw new Error('Network error while connecting to DOXORA AI server. Please check your connection and retry.');
    }
  }

  if (res.status === 401) {
    const activeUser = getVerifiedFirebaseUser();
    if (activeUser) {
      try {
        const freshToken = await activeUser.getIdToken(true);
        if (freshToken) {
          res = await fetchWithTimeout(targetUrl, buildInit({ Authorization: `Bearer ${freshToken}` }));
          return res;
        }
      } catch {
        // Fall through to original 401 response
      }
    } else if (guestTokenRefresher) {
      const body = (await res.clone().json().catch(() => ({}))) as { code?: string };
      if (body.code === 'GUEST_TOKEN_EXPIRED' || guestTokenGetter?.()) {
        const nextToken = await guestTokenRefresher();
        if (nextToken) {
          try {
            res = await fetchWithTimeout(targetUrl, buildInit({ Authorization: `Bearer ${nextToken}` }));
          } catch {
            throw new Error(
              'Network error while connecting to DOXORA AI server. Please check your connection and retry.',
            );
          }
        }
      }
    }
  }
  return res;
}

export async function apiGetJson<TResponse>(url: string): Promise<TResponse> {
  const res = await fetchWithGuestRefresh(url, (authHeaders) => ({
    method: 'GET',
    headers: authHeaders,
  }));
  return parseApiResponse<TResponse>(res, 'Request failed');
}

export async function apiPostJson<TResponse>(
  url: string,
  payload: Record<string, unknown>,
): Promise<TResponse> {
  const res = await fetchWithGuestRefresh(url, (authHeaders) => ({
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify(payload),
  }));
  return parseApiResponse<TResponse>(res, 'Request failed');
}

export async function apiExtractFile(file: File): Promise<{
  extractedText: string;
  pageCount: number;
  previewSnippet: string;
  fileExt: string;
  mimeType: string;
  sizeBytes: number;
  ocrUsed: boolean;
}> {
  const res = await fetchWithGuestRefresh('/api/documents/extract', (authHeaders) => {
    const formData = new FormData();
    formData.append('file', file);
    return {
      method: 'POST',
      headers: authHeaders,
      body: formData,
    };
  });

  return parseApiResponse(res, 'File extraction failed');
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Keep blob URL alive long enough for Android/iOS mobile download managers
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function exportMarkdownToDocx(title: string, markdownText: string, filename: string): Promise<void> {
  const lines = markdownText.split('\n');
  const paragraphs: Paragraph[] = [
    new Paragraph({
      children: [new TextRun({ text: title, bold: true, size: 32 })],
      spacing: { after: 240 },
    }),
  ];

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line.trim()) {
      paragraphs.push(new Paragraph({ text: '' }));
      continue;
    }
    if (line.startsWith('### ')) {
      paragraphs.push(
        new Paragraph({
          children: [new TextRun({ text: line.slice(4), bold: true, size: 24 })],
          spacing: { before: 180, after: 100 },
        }),
      );
    } else if (line.startsWith('## ')) {
      paragraphs.push(
        new Paragraph({
          children: [new TextRun({ text: line.slice(3), bold: true, size: 26 })],
          spacing: { before: 220, after: 120 },
        }),
      );
    } else if (line.startsWith('# ')) {
      paragraphs.push(
        new Paragraph({
          children: [new TextRun({ text: line.slice(2), bold: true, size: 30 })],
          spacing: { before: 240, after: 140 },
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
          spacing: { after: 100 },
        }),
      );
    }
  }

  const doc = new Document({
    sections: [{ properties: {}, children: paragraphs }],
  });
  const blob = await Packer.toBlob(doc);
  triggerBlobDownload(blob, filename.endsWith('.docx') ? filename : `${filename}.docx`);
}

export function exportRowsToCsv(headers: string[], rows: string[][], filename: string): void {
  const escapeCell = (cell: string) => {
    const val = String(cell ?? '');
    if (val.includes(',') || val.includes('"') || val.includes('\n')) {
      return `"${val.replace(/"/g, '""')}"`;
    }
    return val;
  };
  const csvLines = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(',')),
  ];
  const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  triggerBlobDownload(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`);
}

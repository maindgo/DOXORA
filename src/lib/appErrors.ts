import { extractFileFast, UNIVERSAL_FILE_INPUT_ACCEPT } from './fastUpload';

export const EXTRA_TEXT_INPUT_ACCEPT = `${UNIVERSAL_FILE_INPUT_ACCEPT},.md,.markdown,.html,.htm,.rtf,.json,.log,.xml,.yaml,.yml`;

const MAX_LOCAL_TEXT_CHARS = 180_000;

/**
 * Formats unknown errors (including serialized FirestoreErrorInfo JSON payloads)
 * into clean, user-friendly plain-language error messages without raw JSON leaks.
 */
export function formatAppError(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (!err) return fallback;

  let raw = '';
  if (typeof err === 'string') {
    raw = err;
  } else if (err instanceof Error) {
    raw = err.message || fallback;
  } else if (typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    raw = String((err as { message: string }).message);
  } else {
    return fallback;
  }

  const trimmed = raw.trim();
  if (!trimmed) return fallback;

  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: unknown; operationType?: unknown };
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        const inner = parsed.error.trim();
        if (/permission|insufficient|denied/i.test(inner)) {
          return 'Database permission denied for this action. Please make sure you are signed in with an active account.';
        }
        return inner;
      }
    } catch {
      // fall through
    }
  }

  if (/missing or insufficient permissions/i.test(trimmed)) {
    return 'Permission denied for this workspace operation. Please check your session or sign in again.';
  }
  if (/failed to fetch|networkerror|load failed/i.test(trimmed)) {
    return 'Unable to reach the server right now. Check your connection and try again.';
  }
  return trimmed;
}

/**
 * Safely converts Firestore Timestamps, Date objects, ISO strings (post JSON round-trip),
 * or epoch numbers into epoch milliseconds for reliable sorting.
 */
export function getTimestampMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isNaN(ms) ? 0 : ms;
  }
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    return Number.isNaN(ms) ? 0 : ms;
  }
  if (typeof value === 'object') {
    const maybeTs = value as { toMillis?: () => number; toDate?: () => Date; seconds?: number };
    if (typeof maybeTs.toMillis === 'function') {
      return maybeTs.toMillis();
    }
    if (typeof maybeTs.toDate === 'function') {
      const d = maybeTs.toDate();
      return d instanceof Date && !Number.isNaN(d.getTime()) ? d.getTime() : 0;
    }
    if (typeof maybeTs.seconds === 'number') {
      return maybeTs.seconds * 1000;
    }
  }
  return 0;
}

const LOCAL_TEXT_EXTENSIONS = new Set([
  'md',
  'markdown',
  'html',
  'htm',
  'rtf',
  'json',
  'log',
  'xml',
  'yaml',
  'yml',
]);

function stripHtmlToReadableText(html: string): string {
  const withoutScripts = html
    .replace(/<style[\s\S]*?<\/style>/gi, '\n')
    .replace(/<script[\s\S]*?<\/script>/gi, '\n')
    .replace(/<\/(p|div|h1|h2|h3|h4|h5|h6|li|tr|blockquote|article|section|header|footer|br)\s*>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/t[dh]\s*>/gi, ' | ')
    .replace(/<[^>]+>/g, '');
  return withoutScripts
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function stripRtfToReadableText(rtf: string): string {
  // Decode RTF Unicode escapes like \u8377? and hex \'xx before stripping control words
  const decoded = rtf
    .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info)[\s\S]*?\}/g, '')
    .replace(/\\par\b/g, '\n')
    .replace(/\\line\b/g, '\n')
    .replace(/\\tab\b/g, '\t')
    .replace(/\\u(-?\d+)\??/g, (_m, n) => {
      const code = Number(n);
      const unsigned = code < 0 ? code + 65536 : code;
      return unsigned > 0 ? String.fromCharCode(unsigned) : '';
    })
    .replace(/\\'([0-9a-fA-F]{2})/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\[{}\\]/g, (m) => m[1])
    .replace(/\\[a-zA-Z]+-?\d* ?/g, '')
    .replace(/[{}]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return decoded;
}

function resolveLocalTextExtension(filename: string, mimeType: string): string {
  const parts = filename.toLowerCase().split('.');
  const byName = parts.length > 1 ? parts[parts.length - 1] : '';
  if (LOCAL_TEXT_EXTENSIONS.has(byName)) return byName;
  const m = (mimeType || '').toLowerCase().split(';')[0].trim();
  if (m === 'text/markdown' || m === 'text/x-markdown') return 'md';
  if (m === 'text/html') return 'html';
  if (m === 'application/rtf' || m === 'text/rtf') return 'rtf';
  if (m === 'application/json') return 'json';
  if (m === 'application/xml' || m === 'text/xml') return 'xml';
  if (m === 'application/x-yaml' || m === 'text/yaml') return 'yaml';
  return '';
}

/**
 * Extracts readable text from any DOXORA-supported upload file PLUS exported text formats
 * (.md, .html, .rtf, .json, .log, .xml, .yaml) so users can round-trip exported documents
 * smoothly inside Creator, Compare, and Translator.
 */
export async function extractAnyTextDocument(
  file: File,
): Promise<{ extractedText: string; pageCount: number }> {
  const ext = resolveLocalTextExtension(file.name, file.type);
  if (ext && LOCAL_TEXT_EXTENSIONS.has(ext)) {
    const raw = (await file.text()).replace(/\u0000/g, '');
    let cleaned = raw;
    if (ext === 'html' || ext === 'htm') {
      cleaned = stripHtmlToReadableText(raw);
    } else if (ext === 'rtf') {
      cleaned = stripRtfToReadableText(raw);
    }
    const text = cleaned.slice(0, MAX_LOCAL_TEXT_CHARS).trim();
    const pageCount = Math.max(1, Math.ceil((text.split('\n').length || 1) / 45));
    return { extractedText: text, pageCount };
  }

  const res = await extractFileFast(file, { renderPdfThumb: false });
  return {
    extractedText: res.extractedText || '',
    pageCount: res.pageCount || 1,
  };
}

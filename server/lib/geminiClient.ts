import {
  GoogleGenAI,
  ThinkingLevel,
  type GenerateContentParameters,
  type GenerateContentResponse,
} from '@google/genai';

export const GEMINI_MODEL = 'gemini-4-hydrogen';
export const GEMINI_FALLBACK_MODEL = 'gemini-3.1-flash-lite';

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey: string | undefined;

function resolveGeminiApiKey(): string | undefined {
  const candidates = [
    process.env.GEMINI_API_KEY,
    process.env.GOOGLE_API_KEY,
    process.env.API_KEY,
  ];
  for (const raw of candidates) {
    const trimmed = raw?.trim();
    if (
      trimmed &&
      trimmed !== 'MY_GEMINI_API_KEY' &&
      !trimmed.startsWith('PLACEHOLDER')
    ) {
      return trimmed;
    }
  }
  return undefined;
}

export function isGeminiConfigured(): boolean {
  return Boolean(resolveGeminiApiKey());
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = resolveGeminiApiKey();
  if (!apiKey) {
    throw new GeminiConfigurationError(
      'GEMINI_API_KEY is not configured. Add GEMINI_API_KEY in Settings > Secrets to enable AI features.',
    );
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedApiKey = apiKey;
  }
  return cachedClient;
}

export class GeminiConfigurationError extends Error {
  statusCode: number;
  constructor(message: string) {
    super(message);
    this.name = 'GeminiConfigurationError';
    this.statusCode = 503;
  }
}

function isAuthOrKeyFailure(rawMessage: string): boolean {
  const lower = rawMessage.toLowerCase();
  return (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('api key expired') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthenticated')
  );
}

function isRetryableOrFallbackFailure(rawMessage: string): boolean {
  if (isAuthOrKeyFailure(rawMessage)) return false;
  const lower = rawMessage.toLowerCase();
  return (
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('500') ||
    lower.includes('internal') ||
    lower.includes('504') ||
    lower.includes('deadline_exceeded') ||
    lower.includes('timeout') ||
    lower.includes('timed out') ||
    lower.includes('not_found') ||
    lower.includes('fetch failed') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout')
  );
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function generateContentWithRetry(
  params: Omit<GenerateContentParameters, 'model'> & { model?: string },
): Promise<GenerateContentResponse> {
  const ai = getGeminiClient();
  const primaryModel = params.model || GEMINI_MODEL;

  let lastError: unknown;
  try {
    return await withTimeout(
      ai.models.generateContent({
        ...params,
        model: primaryModel,
      }),
      18000,
      primaryModel,
    );
  } catch (err) {
    lastError = err;
    const msg = err instanceof Error ? err.message : String(err);
    if (!isRetryableOrFallbackFailure(msg)) {
      throw err;
    }
  }

  // Fallback immediately to fast flash-lite model when primary model is slow or congested
  if (primaryModel !== GEMINI_FALLBACK_MODEL) {
    const fallbackConfig = params.config ? { ...params.config } : undefined;
    if (fallbackConfig?.thinkingConfig) {
      fallbackConfig.thinkingConfig = { thinkingLevel: ThinkingLevel.MINIMAL };
    }
    try {
      return await withTimeout(
        ai.models.generateContent({
          ...params,
          model: GEMINI_FALLBACK_MODEL,
          config: fallbackConfig,
        }),
        25000,
        GEMINI_FALLBACK_MODEL,
      );
    } catch (fallbackErr) {
      lastError = fallbackErr;
      const fallbackMsg = fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr);
      if (isRetryableOrFallbackFailure(fallbackMsg)) {
        await new Promise((resolve) => setTimeout(resolve, 600));
        return await withTimeout(
          ai.models.generateContent({
            ...params,
            model: GEMINI_FALLBACK_MODEL,
            config: fallbackConfig,
          }),
          25000,
          GEMINI_FALLBACK_MODEL,
        );
      }
      throw fallbackErr;
    }
  }

  throw lastError;
}

function extractReadableApiMessage(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const jsonStart = trimmed.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(trimmed.slice(jsonStart)) as {
        error?: { message?: string; status?: string };
        message?: string;
      };
      const nested = parsed?.error?.message || parsed?.message;
      if (typeof nested === 'string' && nested.trim()) {
        return nested.trim();
      }
    } catch {
      // fall through
    }
  }
  return trimmed;
}

export function formatGeminiError(error: unknown): { status: number; message: string } {
  if (error instanceof GeminiConfigurationError) {
    return { status: error.statusCode, message: error.message };
  }
  const rawMessage = error instanceof Error ? error.message : String(error);
  const readable = extractReadableApiMessage(rawMessage);
  const lower = rawMessage.toLowerCase();

  if (isAuthOrKeyFailure(rawMessage)) {
    return {
      status: 403,
      message: 'Gemini API key was rejected or expired. Please check GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429')) {
    return {
      status: 429,
      message: 'Gemini API rate or quota limit reached. Please wait a moment and try again.',
    };
  }
  if (lower.includes('503') || lower.includes('unavailable') || lower.includes('high demand')) {
    return {
      status: 503,
      message: 'AI model is temporarily busy due to high demand. Please click retry in a few seconds.',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 502,
      message: 'Requested Gemini model is currently unavailable. Please try again.',
    };
  }
  return {
    status: 502,
    message: readable || 'AI service encountered an unexpected error.',
  };
}

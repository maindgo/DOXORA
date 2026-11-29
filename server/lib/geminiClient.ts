import { GoogleGenAI } from '@google/genai';

export const GEMINI_MODEL = 'gemini-4-hydrogen';

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey: string | undefined;

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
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

export function formatGeminiError(error: unknown): { status: number; message: string } {
  if (error instanceof GeminiConfigurationError) {
    return { status: error.statusCode, message: error.message };
  }
  const rawMessage = error instanceof Error ? error.message : String(error);
  if (rawMessage.includes('API_KEY_INVALID') || rawMessage.includes('PERMISSION_DENIED')) {
    return {
      status: 403,
      message: 'Gemini API key was rejected. Please verify GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (rawMessage.includes('RESOURCE_EXHAUSTED') || rawMessage.includes('429')) {
    return {
      status: 429,
      message: 'Gemini API rate or quota limit reached. Please wait a moment and try again.',
    };
  }
  return {
    status: 502,
    message: rawMessage || 'AI service encountered an unexpected error.',
  };
}

import { createHash } from 'node:crypto';
import { GoogleGenAI } from '@google/genai';

const PLACEHOLDER_KEY = 'MY_GEMINI_API_KEY';

export type GeminiConfigErrorCode = 'SERVER_ONLY_MODULE' | 'GEMINI_NOT_CONFIGURED';

export class GeminiConfigError extends Error {
  readonly code: GeminiConfigErrorCode;

  constructor(code: GeminiConfigErrorCode, message: string) {
    super(message);
    this.name = 'GeminiConfigError';
    this.code = code;
  }
}

let cachedClient: GoogleGenAI | null = null;
let cachedKeyHash: string | null = null;

function assertServerEnvironment(): void {
  if (typeof window !== 'undefined' || typeof process === 'undefined') {
    throw new GeminiConfigError(
      'SERVER_ONLY_MODULE',
      'Gemini client can only be initialized in a server-side Node.js environment.'
    );
  }
}

function readServerApiKey(): string | null {
  assertServerEnvironment();
  const rawKey = process.env.GEMINI_API_KEY;
  if (typeof rawKey !== 'string') {
    return null;
  }
  const trimmed = rawKey.trim();
  if (trimmed.length === 0 || trimmed === PLACEHOLDER_KEY) {
    return null;
  }
  return trimmed;
}

/**
 * Returns whether a non-empty server-side GEMINI_API_KEY is configured.
 * Never returns, logs, or exposes the key value or its length.
 */
export function isGeminiConfigured(): boolean {
  return readServerApiKey() !== null;
}

/**
 * Lazily initializes and returns a reusable server-side GoogleGenAI client.
 * Reads exclusively from process.env.GEMINI_API_KEY and makes no network requests.
 */
export function getGeminiClient(): GoogleGenAI {
  const apiKey = readServerApiKey();
  if (!apiKey) {
    throw new GeminiConfigError(
      'GEMINI_NOT_CONFIGURED',
      'Gemini API is not configured on the server. Set GEMINI_API_KEY in server secrets before calling AI endpoints.'
    );
  }

  const keyHash = createHash('sha256').update(apiKey).digest('hex');
  if (cachedClient && cachedKeyHash === keyHash) {
    return cachedClient;
  }

  cachedClient = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  cachedKeyHash = keyHash;

  return cachedClient;
}

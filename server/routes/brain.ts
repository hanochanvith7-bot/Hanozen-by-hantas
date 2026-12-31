import express, { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import {
  GeminiConfigError,
  getGeminiClient,
  isGeminiConfigured,
} from '../geminiClient.ts';
import {
  BRAIN_GEMINI_SCHEMA,
  BRAIN_SYSTEM_INSTRUCTION,
  buildBrainUserPrompt,
  resolveBrainModel,
} from '../prompts/brainPrompt.ts';
import type {
  AllowedBrainModel,
  BrainModelResolution,
} from '../prompts/brainPrompt.ts';
import {
  BRAIN_REQUEST_BODY_LIMIT,
  generateBrainRequestId,
  validateBrainRequest,
} from '../validation/brainRequest.ts';
import {
  validateAndAssembleBrainResponse,
} from '../validation/brainResponse.ts';
import type {
  BrainApiErrorResponse,
  BrainErrorCode,
} from '../validation/brainResponse.ts';

export interface BrainInteractionParams {
  model: AllowedBrainModel;
  input: string;
  system_instruction: string;
  response_format: {
    type: 'text';
    mime_type: 'application/json';
    schema: typeof BRAIN_GEMINI_SCHEMA;
  };
  store: false;
}

export interface BrainInteractionOptions {
  timeout_ms: number;
  signal: AbortSignal;
}

export interface BrainInteractionResult {
  output_text?: string | undefined;
  outputs?: Array<{ type?: string; text?: string }>;
  steps?: Array<{
    type?: string;
    content?: Array<{ type?: string; text?: string }>;
  }>;
}

function extractInteractionOutputText(
  interaction: BrainInteractionResult | null | undefined
): string | undefined {
  if (typeof interaction?.output_text === 'string' && interaction.output_text.trim().length > 0) {
    return interaction.output_text;
  }
  if (Array.isArray(interaction?.outputs)) {
    for (let i = interaction.outputs.length - 1; i >= 0; i -= 1) {
      const part = interaction.outputs[i];
      if (part && part.type === 'text' && typeof part.text === 'string' && part.text.trim().length > 0) {
        return part.text;
      }
    }
  }
  if (Array.isArray(interaction?.steps)) {
    for (let i = interaction.steps.length - 1; i >= 0; i -= 1) {
      const step = interaction.steps[i];
      if (step && step.type === 'model_output' && Array.isArray(step.content)) {
        const text = step.content
          .filter((c) => c && c.type === 'text' && typeof c.text === 'string')
          .map((c) => c.text)
          .join('');
        if (text.trim().length > 0) {
          return text;
        }
      }
    }
  }
  return undefined;
}

export interface BrainGeminiClientLike {
  interactions: {
    create(
      params: BrainInteractionParams,
      options?: BrainInteractionOptions
    ): Promise<BrainInteractionResult>;
  };
}

export interface BrainRouteDependencies {
  isConfigured?: () => boolean;
  resolveModel?: () => BrainModelResolution;
  getClient?: () => BrainGeminiClientLike;
  timeoutMs?: number;
  rateLimitMax?: number;
  rateLimitWindowMs?: number;
  now?: () => number;
  logger?: (entry: {
    requestId: string;
    code: string;
    status?: number;
    reason?: string;
    rules?: string[];
  }) => void;
}

export const BRAIN_DEFAULT_TIMEOUT_MS = 35_000;
export const BRAIN_DEFAULT_RATE_LIMIT_MAX = 10;
export const BRAIN_DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_RATE_LIMIT_BUCKETS = 2_000;

function sendError(
  res: Response,
  status: number,
  code: BrainErrorCode,
  message: string,
  requestId: string,
  retryable: boolean,
  details?: Array<{ field: string; message: string }>
): void {
  const payload: BrainApiErrorResponse = {
    error: {
      code,
      message,
      requestId,
      retryable,
      ...(details && details.length > 0 ? { details } : {}),
    },
  };
  res.status(status).json(payload);
}

function isJsonContentType(contentTypeHeader: string | undefined): boolean {
  if (typeof contentTypeHeader !== 'string') {
    return false;
  }
  const mediaType = contentTypeHeader.split(';', 1)[0]?.trim().toLowerCase();
  return mediaType === 'application/json';
}

function extractClientIp(req: Request): string {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  return ip.trim().toLowerCase();
}

function extractHttpStatus(err: unknown): number | undefined {
  if (typeof err !== 'object' || err === null) {
    return undefined;
  }
  const record = err as Record<string, unknown>;
  if (typeof record.status === 'number') {
    return record.status;
  }
  if (typeof record.statusCode === 'number') {
    return record.statusCode;
  }
  if (typeof record.response === 'object' && record.response !== null) {
    const resp = record.response as Record<string, unknown>;
    if (typeof resp.status === 'number') {
      return resp.status;
    }
  }
  return undefined;
}

const TIMEOUT_ERROR_CODES: ReadonlySet<string> = new Set([
  'ETIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'ABORT_ERR',
]);

function isAbortOrTimeoutError(err: unknown): boolean {
  if (!(err instanceof Error)) {
    return false;
  }
  if (
    err.name === 'AbortError' ||
    err.name === 'TimeoutError' ||
    err.name === 'ContinuationInterruptedError'
  ) {
    return true;
  }
  const code = (err as { code?: unknown }).code;
  if (typeof code === 'string' && TIMEOUT_ERROR_CODES.has(code)) {
    return true;
  }
  return false;
}

const MAX_RETRY_AFTER_SECONDS = 3_600;

function readHeaderCaseInsensitive(headers: unknown, targetName: string): string | null {
  if (typeof headers !== 'object' || headers === null) {
    return null;
  }
  const loweredTarget = targetName.toLowerCase();
  const maybeHeaders = headers as { get?: (name: string) => string | null | undefined };
  if (typeof maybeHeaders.get === 'function') {
    const val = maybeHeaders.get(targetName);
    return typeof val === 'string' ? val : null;
  }
  for (const [key, value] of Object.entries(headers as Record<string, unknown>)) {
    if (key.toLowerCase() === loweredTarget) {
      if (typeof value === 'string') {
        return value;
      }
      if (Array.isArray(value) && typeof value[0] === 'string') {
        return value[0];
      }
    }
  }
  return null;
}

function extractRetryAfterSeconds(err: unknown, nowMs: () => number): number | null {
  if (typeof err !== 'object' || err === null) {
    return null;
  }
  const record = err as Record<string, unknown>;
  const responseRecord =
    typeof record.response === 'object' && record.response !== null
      ? (record.response as Record<string, unknown>)
      : null;

  const rawHeader =
    readHeaderCaseInsensitive(record.headers, 'retry-after') ??
    (responseRecord ? readHeaderCaseInsensitive(responseRecord.headers, 'retry-after') : null);

  if (!rawHeader) {
    return null;
  }

  const trimmed = rawHeader.trim();
  if (/^\d+$/.test(trimmed)) {
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed) && parsed >= 0) {
      return Math.min(MAX_RETRY_AFTER_SECONDS, Math.ceil(parsed));
    }
    return null;
  }

  const parsedDateMs = Date.parse(trimmed);
  if (Number.isFinite(parsedDateMs)) {
    const deltaSeconds = Math.ceil((parsedDateMs - nowMs()) / 1_000);
    if (deltaSeconds <= 0) {
      return 0;
    }
    return Math.min(MAX_RETRY_AFTER_SECONDS, deltaSeconds);
  }

  return null;
}

function defaultSafeLogger(entry: {
  requestId: string;
  code: string;
  status?: number;
  reason?: string;
  rules?: string[];
}): void {
  const parts = [`[hanozen-brain]`, `requestId=${entry.requestId}`, `code=${entry.code}`];
  if (entry.status !== undefined) {
    parts.push(`status=${entry.status}`);
  }
  if (entry.reason) {
    parts.push(`reason=${entry.reason}`);
  }
  if (entry.rules && entry.rules.length > 0) {
    parts.push(`rules=${entry.rules.slice(0, 8).join(',')}`);
  }
  console.warn(parts.join(' '));
}

function createRateLimiter(maxRequests: number, windowMs: number, now: () => number) {
  // In-memory, per-process rate limiter (not distributed across multiple server instances).
  const buckets = new Map<string, number[]>();

  function pruneOldEntries(currentTime: number): void {
    const cutoff = currentTime - windowMs;
    for (const [key, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        buckets.delete(key);
      } else {
        buckets.set(key, fresh);
      }
    }
  }

  function evictOldestIfFull(excludeKey: string): void {
    while (buckets.size >= MAX_RATE_LIMIT_BUCKETS) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined || oldestKey === excludeKey) {
        break;
      }
      buckets.delete(oldestKey);
    }
  }

  return function checkRateLimit(clientKey: string): { allowed: boolean; retryAfterSeconds: number } {
    const currentTime = now();
    const cutoff = currentTime - windowMs;

    if (buckets.size >= MAX_RATE_LIMIT_BUCKETS) {
      pruneOldEntries(currentTime);
    }

    const existing = buckets.get(clientKey) ?? [];
    const active = existing.filter((ts) => ts > cutoff);

    if (active.length >= maxRequests) {
      const oldestActive = active[0] ?? currentTime;
      const retryAfterMs = Math.max(1_000, oldestActive + windowMs - currentTime);
      // Refresh insertion order for active keys
      buckets.delete(clientKey);
      buckets.set(clientKey, active);
      return {
        allowed: false,
        retryAfterSeconds: Math.min(MAX_RETRY_AFTER_SECONDS, Math.ceil(retryAfterMs / 1_000)),
      };
    }

    if (!buckets.has(clientKey)) {
      evictOldestIfFull(clientKey);
    }
    active.push(currentTime);
    buckets.delete(clientKey);
    buckets.set(clientKey, active);
    return { allowed: true, retryAfterSeconds: 0 };
  };
}

/**
 * Creates the Express router for POST /api/ai/brain.
 * Dependency injection is supported for offline testing without live API calls.
 */
export function createBrainRouter(deps: BrainRouteDependencies = {}): Router {
  const router = Router();

  const checkConfigured = deps.isConfigured ?? isGeminiConfigured;
  const resolveModel = deps.resolveModel ?? (() => resolveBrainModel());
  const resolveClient = deps.getClient ?? (() => getGeminiClient() as unknown as BrainGeminiClientLike);
  const timeoutMs = deps.timeoutMs ?? BRAIN_DEFAULT_TIMEOUT_MS;
  const rateLimitMax = deps.rateLimitMax ?? BRAIN_DEFAULT_RATE_LIMIT_MAX;
  const rateLimitWindowMs = deps.rateLimitWindowMs ?? BRAIN_DEFAULT_RATE_LIMIT_WINDOW_MS;
  const now = deps.now ?? Date.now;
  const safeLog = deps.logger ?? defaultSafeLogger;

  const checkRateLimit = createRateLimiter(rateLimitMax, rateLimitWindowMs, now);

  // Set defensive headers on all responses from this route
  router.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  // 1. Require application/json before parsing
  router.post('/', (req: Request, res: Response, next: NextFunction) => {
    const requestId = generateBrainRequestId();
    res.locals.brainFallbackRequestId = requestId;

    const rate = checkRateLimit(extractClientIp(req));
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      safeLog({ requestId, code: 'RATE_LIMITED', status: 429 });
      sendError(
        res,
        429,
        'RATE_LIMITED',
        'Too many analysis requests. Please wait before trying again.',
        requestId,
        true
      );
      return;
    }

    if (!isJsonContentType(req.headers['content-type'])) {
      sendError(
        res,
        415,
        'UNSUPPORTED_MEDIA_TYPE',
        'Content-Type must be application/json.',
        requestId,
        false
      );
      return;
    }

    next();
  });

  // 2. Enforce strict 32 KB route-level JSON body limit
  router.post('/', express.json({ limit: BRAIN_REQUEST_BODY_LIMIT, strict: true }));

  // Handle body-parser errors strictly within this route
  router.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (!err) {
      next();
      return;
    }
    const requestId =
      typeof res.locals.brainFallbackRequestId === 'string'
        ? res.locals.brainFallbackRequestId
        : generateBrainRequestId();

    const record = err as Record<string, unknown>;
    if (record?.type === 'entity.too.large' || record?.status === 413) {
      safeLog({ requestId, code: 'PAYLOAD_TOO_LARGE', status: 413 });
      sendError(
        res,
        413,
        'PAYLOAD_TOO_LARGE',
        'Request body exceeds the 32 KB limit.',
        requestId,
        false
      );
      return;
    }

    if (err instanceof SyntaxError || record?.type === 'entity.parse.failed' || record?.status === 400) {
      safeLog({ requestId, code: 'INVALID_REQUEST', status: 400 });
      sendError(
        res,
        400,
        'INVALID_REQUEST',
        'Request body must be valid JSON.',
        requestId,
        false
      );
      return;
    }

    safeLog({ requestId, code: 'AI_SERVICE_ERROR', status: 500 });
    sendError(
      res,
      500,
      'AI_SERVICE_ERROR',
      'Unexpected server error while processing request.',
      requestId,
      false
    );
  });

  // 3. Main POST / handler
  router.post('/', async (req: Request, res: Response) => {
    const fallbackRequestId =
      typeof res.locals.brainFallbackRequestId === 'string'
        ? res.locals.brainFallbackRequestId
        : generateBrainRequestId();

    let requestId = fallbackRequestId;
    const abortController = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;
    let clientDisconnected = false;
    let responseFinished = false;

    const onResponseClose = () => {
      if (!responseFinished && !res.writableEnded) {
        clientDisconnected = true;
        abortController.abort();
      }
    };
    res.on('close', onResponseClose);

    try {
      if (clientDisconnected || res.destroyed || res.writableEnded || req.destroyed || req.aborted) {
        safeLog({ requestId, code: 'CLIENT_DISCONNECTED', status: 499, reason: 'CLIENT_ABORTED' });
        return;
      }

      const validation = validateBrainRequest(req.body);
      if (!validation.ok) {
        safeLog({ requestId: validation.requestId, code: 'INVALID_REQUEST', status: 400 });
        responseFinished = true;
        sendError(
          res,
          400,
          'INVALID_REQUEST',
          'Request validation failed.',
          validation.requestId,
          false,
          validation.issues
        );
        return;
      }

      requestId = validation.data.requestId;
      const { caseId, caseCode, problem } = validation.data;

      let configured = false;
      try {
        configured = checkConfigured();
      } catch {
        configured = false;
      }

      if (!configured) {
        safeLog({ requestId, code: 'GEMINI_NOT_CONFIGURED', status: 503, reason: 'MISSING_API_KEY' });
        responseFinished = true;
        sendError(
          res,
          503,
          'GEMINI_NOT_CONFIGURED',
          'AI analysis service is not configured on the server.',
          requestId,
          false
        );
        return;
      }

      const modelResolution = resolveModel();
      if (!modelResolution.ok) {
        safeLog({
          requestId,
          code: 'GEMINI_NOT_CONFIGURED',
          status: 503,
          reason: modelResolution.reason,
        });
        responseFinished = true;
        sendError(
          res,
          503,
          'GEMINI_NOT_CONFIGURED',
          'AI analysis service is not properly configured on the server.',
          requestId,
          false
        );
        return;
      }
      const selectedModel = modelResolution.model;

      const userPrompt = buildBrainUserPrompt(problem);

      // Guard against client disconnects that occurred during validation or configuration checks.
      if (clientDisconnected || res.destroyed || res.writableEnded || req.destroyed) {
        safeLog({ requestId, code: 'CLIENT_DISCONNECTED', status: 499, reason: 'CLIENT_ABORTED' });
        return;
      }

      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          timedOut = true;
          abortController.abort();
          const timeoutError = new Error('AI request timed out');
          timeoutError.name = 'TimeoutError';
          reject(timeoutError);
        }, timeoutMs);
      });

      const client = resolveClient();
      const interactionPromise = client.interactions.create(
        {
          model: selectedModel,
          input: userPrompt,
          system_instruction: BRAIN_SYSTEM_INSTRUCTION,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: BRAIN_GEMINI_SCHEMA,
          },
          store: false,
        },
        {
          timeout_ms: timeoutMs,
          signal: abortController.signal,
        }
      );

      // Prevent unhandled rejection if the upstream promise rejects after timeout or client disconnect.
      interactionPromise.catch(() => undefined);

      const interaction = await Promise.race([interactionPromise, timeoutPromise]);

      if (clientDisconnected || res.writableEnded || res.headersSent) {
        safeLog({ requestId, code: 'CLIENT_DISCONNECTED', status: 499, reason: 'CLIENT_ABORTED' });
        return;
      }

      const assembled = validateAndAssembleBrainResponse({
        rawOutputText: extractInteractionOutputText(interaction),
        requestId,
        caseId,
        caseCode,
        problem,
        model: selectedModel,
      });

      if (!assembled.ok) {
        safeLog({
          requestId,
          code: 'AI_INVALID_OUTPUT',
          status: 502,
          reason: 'VALIDATION_OR_GROUNDING_FAILED',
          rules: assembled.ruleCodes,
        });
        responseFinished = true;
        sendError(
          res,
          502,
          'AI_INVALID_OUTPUT',
          'AI response failed structured validation or grounding checks.',
          requestId,
          true
        );
        return;
      }

      responseFinished = true;
      res.status(200).json(assembled.data);
    } catch (err: unknown) {
      if (clientDisconnected || res.writableEnded || res.headersSent) {
        safeLog({ requestId, code: 'CLIENT_DISCONNECTED', status: 499, reason: 'CLIENT_ABORTED' });
        return;
      }

      if (err instanceof GeminiConfigError) {
        safeLog({ requestId, code: 'GEMINI_NOT_CONFIGURED', status: 503, reason: err.code });
        responseFinished = true;
        sendError(
          res,
          503,
          'GEMINI_NOT_CONFIGURED',
          'AI analysis service is not configured on the server.',
          requestId,
          false
        );
        return;
      }

      const upstreamStatus = extractHttpStatus(err);

      if (upstreamStatus === 429) {
        const retryAfterSeconds = extractRetryAfterSeconds(err, now);
        if (retryAfterSeconds !== null) {
          res.setHeader('Retry-After', String(retryAfterSeconds));
        }
        safeLog({
          requestId,
          code: 'AI_RATE_LIMITED',
          status: 429,
          reason: 'UPSTREAM_RATE_LIMIT',
        });
        responseFinished = true;
        sendError(
          res,
          429,
          'AI_RATE_LIMITED',
          'AI provider rate limit or quota reached. Please try again later.',
          requestId,
          true
        );
        return;
      }

      if (upstreamStatus === 404) {
        safeLog({
          requestId,
          code: 'AI_SERVICE_ERROR',
          status: 404,
          reason: 'MODEL_UNAVAILABLE',
        });
        responseFinished = true;
        sendError(
          res,
          503,
          'AI_SERVICE_ERROR',
          'AI analysis service model is unavailable with the current server configuration.',
          requestId,
          false
        );
        return;
      }

      if (upstreamStatus === 400 || upstreamStatus === 403) {
        safeLog({
          requestId,
          code: 'AI_SERVICE_ERROR',
          status: upstreamStatus,
          reason: 'AUTH_OR_CONFIG_ERROR',
        });
        responseFinished = true;
        sendError(
          res,
          503,
          'AI_SERVICE_ERROR',
          'AI analysis service could not authenticate or process this request with the current server configuration.',
          requestId,
          false
        );
        return;
      }

      if (upstreamStatus === undefined && (timedOut || isAbortOrTimeoutError(err) || abortController.signal.aborted)) {
        safeLog({ requestId, code: 'AI_TIMEOUT', status: 504, reason: 'UPSTREAM_TIMEOUT' });
        responseFinished = true;
        sendError(
          res,
          504,
          'AI_TIMEOUT',
          'AI analysis request timed out. Please try again later.',
          requestId,
          true
        );
        return;
      }

      if (upstreamStatus === 408 || upstreamStatus === 504) {
        safeLog({ requestId, code: 'AI_TIMEOUT', status: upstreamStatus, reason: 'UPSTREAM_TIMEOUT' });
        responseFinished = true;
        sendError(
          res,
          504,
          'AI_TIMEOUT',
          'AI analysis request timed out. Please try again later.',
          requestId,
          true
        );
        return;
      }

      safeLog({
        requestId,
        code: 'AI_SERVICE_ERROR',
        status: upstreamStatus ?? 502,
        reason: 'UPSTREAM_ERROR',
      });
      responseFinished = true;
      sendError(
        res,
        502,
        'AI_SERVICE_ERROR',
        'AI analysis service is temporarily unavailable.',
        requestId,
        true
      );
    } finally {
      responseFinished = true;
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      res.off('close', onResponseClose);
    }
  });

  // Explicitly reject non-POST methods on /api/ai/brain
  router.all('/', (_req: Request, res: Response) => {
    const requestId = generateBrainRequestId();
    res.setHeader('Allow', 'POST');
    sendError(
      res,
      405,
      'METHOD_NOT_ALLOWED',
      'Only POST is supported on this endpoint.',
      requestId,
      false
    );
  });

  return router;
}

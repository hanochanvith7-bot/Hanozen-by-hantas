import express, { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import {
  GeminiConfigError,
  getGeminiClient,
  isGeminiConfigured,
} from '../geminiClient.ts';
import { resolveBrainModel } from '../prompts/brainPrompt.ts';
import type { AllowedBrainModel, BrainModelResolution } from '../prompts/brainPrompt.ts';
import {
  EXECUTION_GEMINI_SCHEMA,
  EXECUTION_SYSTEM_INSTRUCTION,
  buildExecutionUserPrompt,
} from '../prompts/executionPrompt.ts';
import {
  EXECUTION_REQUEST_BODY_LIMIT,
  generateExecutionRequestId,
  validateExecutionRequest,
} from '../validation/executionRequest.ts';
import { validateAndAssembleExecutionResponse } from '../validation/executionResponse.ts';
import type { ExecutionApiErrorResponse } from '../validation/executionResponse.ts';
import type { BrainErrorCode } from '../validation/brainResponse.ts';

export interface ExecutionInteractionParams {
  model: AllowedBrainModel;
  input: string;
  system_instruction: string;
  response_format: {
    type: 'text';
    mime_type: 'application/json';
    schema: typeof EXECUTION_GEMINI_SCHEMA;
  };
  store: false;
}

export interface ExecutionGeminiClientLike {
  interactions: {
    create(
      params: ExecutionInteractionParams,
      options?: { timeout_ms: number; signal: AbortSignal }
    ): Promise<{
      output_text?: string | undefined;
      outputs?: Array<{ type?: string; text?: string }>;
      steps?: Array<{
        type?: string;
        content?: Array<{ type?: string; text?: string }>;
      }>;
    }>;
  };
}

function extractInteractionOutputText(
  interaction:
    | {
        output_text?: string | undefined;
        outputs?: Array<{ type?: string; text?: string }>;
        steps?: Array<{
          type?: string;
          content?: Array<{ type?: string; text?: string }>;
        }>;
      }
    | null
    | undefined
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
  return interaction?.output_text;
}

export interface ExecutionRouteDependencies {
  isConfigured?: () => boolean;
  resolveModel?: () => BrainModelResolution;
  getClient?: () => ExecutionGeminiClientLike;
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

export const EXECUTION_DEFAULT_TIMEOUT_MS = 35_000;
export const EXECUTION_DEFAULT_RATE_LIMIT_MAX = 10;
export const EXECUTION_DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_RATE_LIMIT_BUCKETS = 2_000;
const MAX_RETRY_AFTER_SECONDS = 3_600;

const TIMEOUT_ERROR_CODES: ReadonlySet<string> = new Set([
  'ETIMEDOUT',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'ABORT_ERR',
]);

function sendError(
  res: Response,
  status: number,
  code: BrainErrorCode,
  message: string,
  requestId: string,
  retryable: boolean,
  details?: Array<{ field: string; message: string }>
): void {
  const payload: ExecutionApiErrorResponse = {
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

function isJsonContentType(header: string | undefined): boolean {
  if (typeof header !== 'string') return false;
  return (header.split(';', 1)[0]?.trim().toLowerCase() ?? '') === 'application/json';
}

function extractClientIp(req: Request): string {
  return (req.ip || req.socket.remoteAddress || 'unknown').trim().toLowerCase();
}

function extractHttpStatus(err: unknown): number | undefined {
  if (typeof err !== 'object' || err === null) return undefined;
  const r = err as Record<string, unknown>;
  if (typeof r.status === 'number') return r.status;
  if (typeof r.statusCode === 'number') return r.statusCode;
  if (typeof r.response === 'object' && r.response !== null) {
    const resp = r.response as Record<string, unknown>;
    if (typeof resp.status === 'number') return resp.status;
  }
  return undefined;
}

function isAbortOrTimeoutError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (
    err.name === 'AbortError' ||
    err.name === 'TimeoutError' ||
    err.name === 'ContinuationInterruptedError'
  ) {
    return true;
  }
  const code = (err as { code?: unknown }).code;
  return typeof code === 'string' && TIMEOUT_ERROR_CODES.has(code);
}

function readHeaderCaseInsensitive(headers: unknown, name: string): string | null {
  if (typeof headers !== 'object' || headers === null) return null;
  const target = name.toLowerCase();
  const maybe = headers as { get?: (k: string) => string | null | undefined };
  if (typeof maybe.get === 'function') {
    const v = maybe.get(name);
    return typeof v === 'string' ? v : null;
  }
  for (const [k, v] of Object.entries(headers as Record<string, unknown>)) {
    if (k.toLowerCase() === target) {
      if (typeof v === 'string') return v;
      if (Array.isArray(v) && typeof v[0] === 'string') return v[0];
    }
  }
  return null;
}

function extractRetryAfterSeconds(err: unknown, nowMs: () => number): number | null {
  if (typeof err !== 'object' || err === null) return null;
  const r = err as Record<string, unknown>;
  const resp =
    typeof r.response === 'object' && r.response !== null
      ? (r.response as Record<string, unknown>)
      : null;
  const raw =
    readHeaderCaseInsensitive(r.headers, 'retry-after') ??
    (resp ? readHeaderCaseInsensitive(resp.headers, 'retry-after') : null);
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) {
    const secs = Number(trimmed);
    return Number.isFinite(secs) && secs >= 0
      ? Math.min(MAX_RETRY_AFTER_SECONDS, Math.ceil(secs))
      : null;
  }
  const parsedMs = Date.parse(trimmed);
  if (Number.isFinite(parsedMs)) {
    const delta = Math.ceil((parsedMs - nowMs()) / 1_000);
    return delta <= 0 ? 0 : Math.min(MAX_RETRY_AFTER_SECONDS, delta);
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
  const parts = [`[hanozen-execution]`, `requestId=${entry.requestId}`, `code=${entry.code}`];
  if (entry.status !== undefined) parts.push(`status=${entry.status}`);
  if (entry.reason) parts.push(`reason=${entry.reason}`);
  if (entry.rules && entry.rules.length > 0) parts.push(`rules=${entry.rules.slice(0, 8).join(',')}`);
  console.warn(parts.join(' '));
}

function createRateLimiter(maxRequests: number, windowMs: number, now: () => number) {
  const buckets = new Map<string, number[]>();

  function pruneOldEntries(currentTime: number): void {
    const cutoff = currentTime - windowMs;
    for (const [key, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) buckets.delete(key);
      else buckets.set(key, fresh);
    }
  }

  function evictOldestIfFull(excludeKey: string): void {
    while (buckets.size >= MAX_RATE_LIMIT_BUCKETS) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined || oldestKey === excludeKey) break;
      buckets.delete(oldestKey);
    }
  }

  return function checkRateLimit(clientKey: string): { allowed: boolean; retryAfterSeconds: number } {
    const currentTime = now();
    const cutoff = currentTime - windowMs;
    if (buckets.size >= MAX_RATE_LIMIT_BUCKETS) pruneOldEntries(currentTime);

    const active = (buckets.get(clientKey) ?? []).filter((ts) => ts > cutoff);
    if (active.length >= maxRequests) {
      const oldest = active[0] ?? currentTime;
      buckets.delete(clientKey);
      buckets.set(clientKey, active);
      return {
        allowed: false,
        retryAfterSeconds: Math.min(
          MAX_RETRY_AFTER_SECONDS,
          Math.max(1, Math.ceil(Math.max(1_000, oldest + windowMs - currentTime) / 1_000))
        ),
      };
    }
    if (!buckets.has(clientKey)) evictOldestIfFull(clientKey);
    active.push(currentTime);
    buckets.delete(clientKey);
    buckets.set(clientKey, active);
    return { allowed: true, retryAfterSeconds: 0 };
  };
}

/**
 * Creates the Express router for POST /api/ai/execution.
 * Mirrors Brain, Decision Intelligence, and Risk Radar architecture: server-side Gemini only,
 * bounded rate limit, strict allowlist validation, grounding checks, and sanitized logging.
 */
export function createExecutionRouter(deps: ExecutionRouteDependencies = {}): Router {
  const router = Router();
  const checkConfigured = deps.isConfigured ?? isGeminiConfigured;
  const resolveModel = deps.resolveModel ?? (() => resolveBrainModel());
  const resolveClient =
    deps.getClient ?? (() => getGeminiClient() as unknown as ExecutionGeminiClientLike);
  const timeoutMs =
    typeof deps.timeoutMs === 'number' && Number.isFinite(deps.timeoutMs) && deps.timeoutMs > 0
      ? deps.timeoutMs
      : EXECUTION_DEFAULT_TIMEOUT_MS;
  const rateLimitMax =
    typeof deps.rateLimitMax === 'number' && Number.isFinite(deps.rateLimitMax) && deps.rateLimitMax >= 1
      ? Math.floor(deps.rateLimitMax)
      : EXECUTION_DEFAULT_RATE_LIMIT_MAX;
  const rateLimitWindowMs =
    typeof deps.rateLimitWindowMs === 'number' && Number.isFinite(deps.rateLimitWindowMs) && deps.rateLimitWindowMs > 0
      ? deps.rateLimitWindowMs
      : EXECUTION_DEFAULT_RATE_LIMIT_WINDOW_MS;
  const now = deps.now ?? Date.now;
  const safeLog = deps.logger ?? defaultSafeLogger;

  const checkRateLimit = createRateLimiter(rateLimitMax, rateLimitWindowMs, now);

  router.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  router.post('/', (req: Request, res: Response, next: NextFunction) => {
    const requestId = generateExecutionRequestId();
    res.locals.executionFallbackRequestId = requestId;

    const rate = checkRateLimit(extractClientIp(req));
    if (!rate.allowed) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      safeLog({ requestId, code: 'RATE_LIMITED', status: 429 });
      sendError(
        res,
        429,
        'RATE_LIMITED',
        'Too many execution analysis requests. Please wait before trying again.',
        requestId,
        true
      );
      return;
    }

    if (!isJsonContentType(req.headers['content-type'])) {
      sendError(res, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json.', requestId, false);
      return;
    }

    next();
  });

  router.post('/', express.json({ limit: EXECUTION_REQUEST_BODY_LIMIT, strict: true }));

  router.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (!err) {
      next();
      return;
    }
    const requestId =
      typeof res.locals.executionFallbackRequestId === 'string'
        ? res.locals.executionFallbackRequestId
        : generateExecutionRequestId();
    const record = err as Record<string, unknown>;
    if (record?.type === 'entity.too.large' || record?.status === 413) {
      safeLog({ requestId, code: 'PAYLOAD_TOO_LARGE', status: 413 });
      sendError(res, 413, 'PAYLOAD_TOO_LARGE', 'Request body exceeds the 32 KB limit.', requestId, false);
      return;
    }
    if (record?.type === 'charset.unsupported' || record?.type === 'encoding.unsupported' || record?.status === 415) {
      safeLog({ requestId, code: 'UNSUPPORTED_MEDIA_TYPE', status: 415 });
      sendError(res, 415, 'UNSUPPORTED_MEDIA_TYPE', 'Request Content-Type or charset is not supported.', requestId, false);
      return;
    }
    if (err instanceof SyntaxError || record?.type === 'entity.parse.failed' || record?.status === 400) {
      safeLog({ requestId, code: 'INVALID_REQUEST', status: 400 });
      sendError(res, 400, 'INVALID_REQUEST', 'Request body must be valid JSON.', requestId, false);
      return;
    }
    safeLog({ requestId, code: 'AI_SERVICE_ERROR', status: 500 });
    sendError(res, 500, 'AI_SERVICE_ERROR', 'Unexpected server error while processing request.', requestId, false);
  });

  router.post('/', async (req: Request, res: Response) => {
    const fallbackRequestId =
      typeof res.locals.executionFallbackRequestId === 'string'
        ? res.locals.executionFallbackRequestId
        : generateExecutionRequestId();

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
      if (req.destroyed || req.aborted || res.destroyed || res.writableEnded) {
        safeLog({ requestId: fallbackRequestId, code: 'CLIENT_DISCONNECTED', status: 499, reason: 'CLIENT_ABORTED' });
        return;
      }

      const validation = validateExecutionRequest(req.body);
      if (!validation.ok) {
        safeLog({ requestId: validation.requestId, code: 'INVALID_REQUEST', status: 400 });
        responseFinished = true;
        sendError(res, 400, 'INVALID_REQUEST', 'Request validation failed.', validation.requestId, false, validation.issues);
        return;
      }

      requestId = validation.data.requestId;
      const { caseId, caseCode, problem, selectedOption, executionItems, existingRisks } = validation.data;

      let configured = false;
      try {
        configured = checkConfigured();
      } catch {
        configured = false;
      }
      if (!configured) {
        safeLog({ requestId, code: 'GEMINI_NOT_CONFIGURED', status: 503, reason: 'MISSING_API_KEY' });
        responseFinished = true;
        sendError(res, 503, 'GEMINI_NOT_CONFIGURED', 'AI execution analysis service is not configured on the server.', requestId, false);
        return;
      }

      const modelResolution = resolveModel();
      if (!modelResolution.ok) {
        safeLog({ requestId, code: 'GEMINI_NOT_CONFIGURED', status: 503, reason: modelResolution.reason });
        responseFinished = true;
        sendError(res, 503, 'GEMINI_NOT_CONFIGURED', 'AI execution analysis service is not properly configured on the server.', requestId, false);
        return;
      }
      const selectedModel = modelResolution.model;

      const userPrompt = buildExecutionUserPrompt({
        problem,
        selectedOption,
        executionItems,
        existingRisks,
      });

      if (clientDisconnected || res.destroyed || res.writableEnded || req.destroyed || req.aborted) {
        safeLog({ requestId, code: 'CLIENT_DISCONNECTED', status: 499, reason: 'CLIENT_ABORTED' });
        return;
      }

      const timeoutPromise = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          timedOut = true;
          abortController.abort();
          const err = new Error('AI request timed out');
          err.name = 'TimeoutError';
          reject(err);
        }, timeoutMs);
      });

      const client = resolveClient();
      if (clientDisconnected || res.destroyed || res.writableEnded || req.destroyed || req.aborted) {
        safeLog({ requestId, code: 'CLIENT_DISCONNECTED', status: 499, reason: 'CLIENT_ABORTED' });
        return;
      }

      const interactionPromise = client.interactions.create(
        {
          model: selectedModel,
          input: userPrompt,
          system_instruction: EXECUTION_SYSTEM_INSTRUCTION,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: EXECUTION_GEMINI_SCHEMA,
          },
          store: false,
        },
        {
          timeout_ms: timeoutMs,
          signal: abortController.signal,
        }
      );

      interactionPromise.catch(() => undefined);

      const interaction = await Promise.race([interactionPromise, timeoutPromise]);

      if (clientDisconnected || res.writableEnded || res.headersSent) {
        safeLog({ requestId, code: 'CLIENT_DISCONNECTED', status: 499, reason: 'CLIENT_ABORTED' });
        return;
      }

      const assembled = validateAndAssembleExecutionResponse({
        rawOutputText: extractInteractionOutputText(interaction),
        requestId,
        caseId,
        caseCode,
        problem,
        selectedOption,
        executionItems,
        existingRisks,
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
          'AI execution analysis failed structured validation or grounding checks.',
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
        sendError(res, 503, 'GEMINI_NOT_CONFIGURED', 'AI execution analysis service is not configured on the server.', requestId, false);
        return;
      }

      const upstreamStatus = extractHttpStatus(err);

      if (upstreamStatus === 429) {
        const retryAfterSeconds = extractRetryAfterSeconds(err, now);
        if (retryAfterSeconds !== null) {
          res.setHeader('Retry-After', String(retryAfterSeconds));
        }
        safeLog({ requestId, code: 'AI_RATE_LIMITED', status: 429, reason: 'UPSTREAM_RATE_LIMIT' });
        responseFinished = true;
        sendError(res, 429, 'AI_RATE_LIMITED', 'AI provider rate limit or quota reached. Please try again later.', requestId, true);
        return;
      }

      if (upstreamStatus === 404) {
        safeLog({ requestId, code: 'AI_SERVICE_ERROR', status: 404, reason: 'MODEL_UNAVAILABLE' });
        responseFinished = true;
        sendError(res, 503, 'AI_SERVICE_ERROR', 'AI execution analysis service model is unavailable with the current server configuration.', requestId, false);
        return;
      }

      if (upstreamStatus === 400 || upstreamStatus === 403) {
        safeLog({ requestId, code: 'AI_SERVICE_ERROR', status: upstreamStatus, reason: 'AUTH_OR_CONFIG_ERROR' });
        responseFinished = true;
        sendError(res, 503, 'AI_SERVICE_ERROR', 'AI execution analysis service could not authenticate or process this request with the current server configuration.', requestId, false);
        return;
      }

      if (
        (upstreamStatus === undefined && (timedOut || isAbortOrTimeoutError(err) || abortController.signal.aborted)) ||
        upstreamStatus === 408 ||
        upstreamStatus === 504
      ) {
        safeLog({ requestId, code: 'AI_TIMEOUT', status: upstreamStatus ?? 504, reason: 'UPSTREAM_TIMEOUT' });
        responseFinished = true;
        sendError(res, 504, 'AI_TIMEOUT', 'AI execution analysis request timed out. Please try again later.', requestId, true);
        return;
      }

      safeLog({ requestId, code: 'AI_SERVICE_ERROR', status: upstreamStatus ?? 502, reason: 'UPSTREAM_ERROR' });
      responseFinished = true;
      sendError(res, 502, 'AI_SERVICE_ERROR', 'AI execution analysis service is temporarily unavailable.', requestId, true);
    } finally {
      responseFinished = true;
      if (timer !== undefined) clearTimeout(timer);
      res.off('close', onResponseClose);
    }
  });

  router.all('/', (_req: Request, res: Response) => {
    const requestId = generateExecutionRequestId();
    res.setHeader('Allow', 'POST');
    sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Only POST is supported on this endpoint.', requestId, false);
  });

  return router;
}

import { randomBytes } from 'node:crypto';

export type BrainUrgencyLevel = 'Critical' | 'High' | 'Moderate';

export type BrainSourceField =
  | 'title'
  | 'businessUnit'
  | 'urgency'
  | 'targetHorizon'
  | 'estimatedImpactUsd'
  | 'summaryStatement'
  | 'backgroundContext'
  | 'desiredOutcome'
  | 'constraints'
  | 'stakeholders'
  | 'evidenceSources';

export interface BrainProblemInput {
  title: string;
  businessUnit: string;
  urgency: BrainUrgencyLevel;
  targetHorizon: string;
  estimatedImpactUsd: number | null;
  summaryStatement: string;
  backgroundContext: string;
  desiredOutcome: string;
  constraints: string[];
  stakeholders: string[];
  evidenceSources: string[];
}

export interface ValidatedBrainRequest {
  requestId: string;
  caseId: string;
  caseCode: string;
  problem: BrainProblemInput;
}

export interface BrainValidationIssue {
  field: string;
  message: string;
}

export type BrainRequestValidationResult =
  | { ok: true; data: ValidatedBrainRequest }
  | { ok: false; requestId: string; issues: BrainValidationIssue[] };

export const BRAIN_REQUEST_BODY_LIMIT = '32kb';
export const BRAIN_MAX_BODY_BYTES = 32 * 1024;

const ALLOWED_TOP_LEVEL_KEYS = new Set([
  'requestId',
  'caseId',
  'caseCode',
  'problem',
]);

const ALLOWED_PROBLEM_KEYS = new Set([
  'title',
  'businessUnit',
  'urgency',
  'targetHorizon',
  'estimatedImpactUsd',
  'summaryStatement',
  'backgroundContext',
  'desiredOutcome',
  'constraints',
  'stakeholders',
  'evidenceSources',
]);

const FORBIDDEN_PROTOTYPE_KEYS = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);

const ALLOWED_URGENCIES: ReadonlySet<string> = new Set<BrainUrgencyLevel>([
  'Critical',
  'High',
  'Moderate',
]);

const SAFE_ID_PATTERN = /^[A-Za-z0-9._:-]+$/;
const MAX_IMPACT_USD = 1_000_000_000_000;

export const BRAIN_REQUEST_LIMITS = {
  requestIdMin: 4,
  requestIdMax: 80,
  caseIdMin: 1,
  caseIdMax: 80,
  caseCodeMin: 1,
  caseCodeMax: 32,
  titleMax: 160,
  businessUnitMax: 120,
  targetHorizonMax: 80,
  summaryStatementMax: 2000,
  backgroundContextMax: 4000,
  desiredOutcomeMax: 1200,
  constraintsMaxItems: 20,
  constraintsItemMax: 300,
  stakeholdersMaxItems: 20,
  stakeholdersItemMax: 120,
  evidenceSourcesMaxItems: 20,
  evidenceSourcesItemMax: 200,
} as const;
const LIMITS = BRAIN_REQUEST_LIMITS;

export function generateBrainRequestId(): string {
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  const rand = randomBytes(4).toString('hex');
  return `req-${stamp}-${rand}`;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasControlChars(text: string): boolean {
  // Reject NUL and ASCII C0 control characters except tab, LF, CR
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if ((code >= 0 && code <= 8) || code === 11 || code === 12 || (code >= 14 && code <= 31) || code === 127) {
      return true;
    }
  }
  return false;
}

function sanitizeText(value: string): string {
  return value.replace(/\r\n/g, '\n').trim();
}

function checkUnknownKeys(
  obj: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  prefix: string,
  issues: BrainValidationIssue[]
): void {
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_PROTOTYPE_KEYS.has(key) || !allowed.has(key)) {
      const path = prefix ? `${prefix}.${key}` : key;
      issues.push({
        field: path,
        message: 'Field is not allowed.',
      });
    }
  }
}

function validateSafeId(
  raw: unknown,
  field: string,
  minLen: number,
  maxLen: number,
  issues: BrainValidationIssue[]
): string | null {
  if (typeof raw !== 'string') {
    issues.push({ field, message: 'Must be a string.' });
    return null;
  }
  if (hasControlChars(raw)) {
    issues.push({ field, message: 'Contains invalid control characters.' });
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length < minLen || trimmed.length > maxLen) {
    issues.push({
      field,
      message: `Must be between ${minLen} and ${maxLen} characters.`,
    });
    return null;
  }
  if (!SAFE_ID_PATTERN.test(trimmed)) {
    issues.push({
      field,
      message: 'May only contain letters, numbers, dots, underscores, colons, or hyphens.',
    });
    return null;
  }
  return trimmed;
}

function validateRequiredString(
  raw: unknown,
  field: string,
  maxLen: number,
  issues: BrainValidationIssue[]
): string {
  if (typeof raw !== 'string') {
    issues.push({ field, message: 'Must be a non-empty string.' });
    return '';
  }
  if (hasControlChars(raw)) {
    issues.push({ field, message: 'Contains invalid control characters.' });
    return '';
  }
  const trimmed = sanitizeText(raw);
  if (trimmed.length === 0) {
    issues.push({ field, message: 'Must not be blank.' });
    return '';
  }
  if (trimmed.length > maxLen) {
    issues.push({ field, message: `Must not exceed ${maxLen} characters.` });
    return '';
  }
  return trimmed;
}

function validateOptionalString(
  raw: unknown,
  field: string,
  maxLen: number,
  issues: BrainValidationIssue[]
): string {
  if (raw === undefined || raw === null) {
    return '';
  }
  if (typeof raw !== 'string') {
    issues.push({ field, message: 'Must be a string or null.' });
    return '';
  }
  if (hasControlChars(raw)) {
    issues.push({ field, message: 'Contains invalid control characters.' });
    return '';
  }
  const trimmed = sanitizeText(raw);
  if (trimmed.length > maxLen) {
    issues.push({ field, message: `Must not exceed ${maxLen} characters.` });
    return '';
  }
  return trimmed;
}

function validateStringArray(
  raw: unknown,
  field: string,
  maxItems: number,
  itemMaxLen: number,
  issues: BrainValidationIssue[]
): string[] {
  if (raw === undefined || raw === null) {
    return [];
  }
  if (!Array.isArray(raw)) {
    issues.push({ field, message: 'Must be an array of strings.' });
    return [];
  }
  // Bound raw array length to prevent flooding with blank lines while staying consistent with frontend filtering.
  if (raw.length > maxItems * 2) {
    issues.push({ field, message: `Must not contain more than ${maxItems} items.` });
    return [];
  }

  const out: string[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (typeof item !== 'string') {
      issues.push({ field: `${field}[${i}]`, message: 'Must be a string.' });
      continue;
    }
    if (hasControlChars(item)) {
      issues.push({ field: `${field}[${i}]`, message: 'Contains invalid control characters.' });
      continue;
    }
    const trimmed = sanitizeText(item);
    if (trimmed.length === 0) {
      // Drop blank/whitespace-only entries consistently with the frontend request builder.
      continue;
    }
    if (trimmed.length > itemMaxLen) {
      issues.push({
        field: `${field}[${i}]`,
        message: `Must not exceed ${itemMaxLen} characters.`,
      });
      continue;
    }
    const dedupeKey = trimmed.toLowerCase();
    if (!seen.has(dedupeKey)) {
      seen.add(dedupeKey);
      out.push(trimmed);
    }
  }

  if (out.length > maxItems) {
    issues.push({ field, message: `Must not contain more than ${maxItems} items.` });
    return [];
  }

  return out;
}

/**
 * Strictly validates an untrusted POST /api/ai/brain JSON payload.
 * Rejects unknown keys (including model, apiKey, system_instruction, owner),
 * enforces field caps, and preserves estimatedImpactUsd === 0 distinct from null.
 */
export function validateBrainRequest(body: unknown): BrainRequestValidationResult {
  const issues: BrainValidationIssue[] = [];
  const fallbackRequestId = generateBrainRequestId();

  if (!isPlainObject(body)) {
    return {
      ok: false,
      requestId: fallbackRequestId,
      issues: [{ field: 'body', message: 'Request body must be a JSON object.' }],
    };
  }

  checkUnknownKeys(body, ALLOWED_TOP_LEVEL_KEYS, '', issues);

  let requestId = fallbackRequestId;
  if (body.requestId !== undefined) {
    const validatedReqId = validateSafeId(
      body.requestId,
      'requestId',
      LIMITS.requestIdMin,
      LIMITS.requestIdMax,
      issues
    );
    if (validatedReqId) {
      requestId = validatedReqId;
    }
  }

  const caseId = validateSafeId(body.caseId, 'caseId', LIMITS.caseIdMin, LIMITS.caseIdMax, issues);
  const caseCode = validateSafeId(body.caseCode, 'caseCode', LIMITS.caseCodeMin, LIMITS.caseCodeMax, issues);

  if (!isPlainObject(body.problem)) {
    issues.push({ field: 'problem', message: 'Must be a JSON object.' });
    return { ok: false, requestId, issues };
  }

  const rawProblem = body.problem;
  checkUnknownKeys(rawProblem, ALLOWED_PROBLEM_KEYS, 'problem', issues);

  const title = validateRequiredString(rawProblem.title, 'problem.title', LIMITS.titleMax, issues);
  const businessUnit = validateRequiredString(
    rawProblem.businessUnit,
    'problem.businessUnit',
    LIMITS.businessUnitMax,
    issues
  );

  let urgency: BrainUrgencyLevel = 'Moderate';
  if (typeof rawProblem.urgency !== 'string' || !ALLOWED_URGENCIES.has(rawProblem.urgency)) {
    issues.push({
      field: 'problem.urgency',
      message: 'Must be one of: Critical, High, Moderate.',
    });
  } else {
    urgency = rawProblem.urgency as BrainUrgencyLevel;
  }

  const targetHorizon = validateRequiredString(
    rawProblem.targetHorizon,
    'problem.targetHorizon',
    LIMITS.targetHorizonMax,
    issues
  );

  // Strictly preserve 0 distinct from null; reject strings, booleans, negatives, NaN, Infinity
  let estimatedImpactUsd: number | null = null;
  if (rawProblem.estimatedImpactUsd === null || rawProblem.estimatedImpactUsd === undefined) {
    estimatedImpactUsd = null;
  } else if (
    typeof rawProblem.estimatedImpactUsd !== 'number' ||
    !Number.isFinite(rawProblem.estimatedImpactUsd) ||
    rawProblem.estimatedImpactUsd < 0 ||
    rawProblem.estimatedImpactUsd > MAX_IMPACT_USD
  ) {
    issues.push({
      field: 'problem.estimatedImpactUsd',
      message: 'Must be null or a finite non-negative number.',
    });
  } else {
    // Preserve explicit 0 as 0 (never coerce to null or -0)
    estimatedImpactUsd = rawProblem.estimatedImpactUsd === 0 ? 0 : rawProblem.estimatedImpactUsd;
  }

  const summaryStatement = validateRequiredString(
    rawProblem.summaryStatement,
    'problem.summaryStatement',
    LIMITS.summaryStatementMax,
    issues
  );
  const backgroundContext = validateOptionalString(
    rawProblem.backgroundContext,
    'problem.backgroundContext',
    LIMITS.backgroundContextMax,
    issues
  );
  const desiredOutcome = validateRequiredString(
    rawProblem.desiredOutcome,
    'problem.desiredOutcome',
    LIMITS.desiredOutcomeMax,
    issues
  );

  const constraints = validateStringArray(
    rawProblem.constraints,
    'problem.constraints',
    LIMITS.constraintsMaxItems,
    LIMITS.constraintsItemMax,
    issues
  );
  const stakeholders = validateStringArray(
    rawProblem.stakeholders,
    'problem.stakeholders',
    LIMITS.stakeholdersMaxItems,
    LIMITS.stakeholdersItemMax,
    issues
  );
  const evidenceSources = validateStringArray(
    rawProblem.evidenceSources,
    'problem.evidenceSources',
    LIMITS.evidenceSourcesMaxItems,
    LIMITS.evidenceSourcesItemMax,
    issues
  );

  if (issues.length > 0 || !caseId || !caseCode) {
    return { ok: false, requestId, issues };
  }

  const data: ValidatedBrainRequest = {
    requestId,
    caseId,
    caseCode,
    problem: {
      title,
      businessUnit,
      urgency,
      targetHorizon,
      estimatedImpactUsd,
      summaryStatement,
      backgroundContext,
      desiredOutcome,
      constraints,
      stakeholders,
      evidenceSources,
    },
  };

  if (Buffer.byteLength(JSON.stringify(data), 'utf8') > BRAIN_MAX_BODY_BYTES) {
    return {
      ok: false,
      requestId,
      issues: [{ field: 'body', message: 'Request body exceeds the 32 KB limit.' }],
    };
  }

  return { ok: true, data };
}

/**
 * Returns a clean, non-PII subset of the validated problem for Gemini input.
 * Excludes requestId, caseId, caseCode, and any employee owner names.
 */
export function sanitizeProblemForGemini(problem: BrainProblemInput): BrainProblemInput {
  return {
    title: problem.title,
    businessUnit: problem.businessUnit,
    urgency: problem.urgency,
    targetHorizon: problem.targetHorizon,
    estimatedImpactUsd: problem.estimatedImpactUsd === 0 ? 0 : problem.estimatedImpactUsd,
    summaryStatement: problem.summaryStatement,
    backgroundContext: problem.backgroundContext,
    desiredOutcome: problem.desiredOutcome,
    constraints: [...problem.constraints],
    stakeholders: [...problem.stakeholders],
    evidenceSources: [...problem.evidenceSources],
  };
}

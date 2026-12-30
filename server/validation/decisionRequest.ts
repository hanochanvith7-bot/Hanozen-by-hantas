import {
  BRAIN_MAX_BODY_BYTES,
  BRAIN_REQUEST_BODY_LIMIT,
  BRAIN_REQUEST_LIMITS,
  generateBrainRequestId,
} from './brainRequest.ts';
import type {
  BrainProblemInput,
  BrainUrgencyLevel,
  BrainValidationIssue,
} from './brainRequest.ts';

export type DecisionLevel = 'Low' | 'Moderate' | 'High';

export interface DecisionOptionInput {
  id: string;
  label: string;
  summary: string;
  estimatedCostUsd: number;
  projectedValueUsd: number;
  timeToValueWeeks: number;
  riskExposure: DecisionLevel;
  resourceDemand: DecisionLevel;
  strategicFit: number;
  keyAssumptions: string[];
  tradeOffs: string[];
  firstActions: string[];
}

export interface ValidatedDecisionRequest {
  requestId: string;
  caseId: string;
  caseCode: string;
  problem: BrainProblemInput;
  options: DecisionOptionInput[];
}

export type DecisionRequestValidationResult =
  | { ok: true; data: ValidatedDecisionRequest }
  | { ok: false; requestId: string; issues: BrainValidationIssue[] };

export const DECISION_REQUEST_BODY_LIMIT = BRAIN_REQUEST_BODY_LIMIT;
export const DECISION_MAX_BODY_BYTES = BRAIN_MAX_BODY_BYTES;
export { generateBrainRequestId as generateDecisionRequestId };

const ALLOWED_TOP_LEVEL_KEYS = new Set([
  'requestId',
  'caseId',
  'caseCode',
  'problem',
  'options',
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

const ALLOWED_OPTION_KEYS = new Set([
  'id',
  'label',
  'summary',
  'estimatedCostUsd',
  'projectedValueUsd',
  'timeToValueWeeks',
  'riskExposure',
  'resourceDemand',
  'strategicFit',
  'keyAssumptions',
  'tradeOffs',
  'firstActions',
]);

const FORBIDDEN_PROTOTYPE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ALLOWED_URGENCIES: ReadonlySet<string> = new Set<BrainUrgencyLevel>([
  'Critical',
  'High',
  'Moderate',
]);
const ALLOWED_LEVELS: ReadonlySet<string> = new Set<DecisionLevel>([
  'Low',
  'Moderate',
  'High',
]);

const SAFE_ID_PATTERN = /^[A-Za-z0-9._:-]+$/;
const MAX_IMPACT_USD = 1_000_000_000_000;
const MAX_WEEKS = 520;

export const DECISION_REQUEST_LIMITS = {
  ...BRAIN_REQUEST_LIMITS,
  optionsMin: 1,
  optionsMax: 6,
  optionIdMax: 80,
  optionLabelMax: 180,
  optionSummaryMax: 800,
  optionListMaxItems: 12,
  optionListItemMax: 300,
} as const;

const LIMITS = DECISION_REQUEST_LIMITS;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasControlChars(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0 && code <= 8) ||
      code === 11 ||
      code === 12 ||
      (code >= 14 && code <= 31) ||
      code === 127
    ) {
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
      issues.push({ field: path, message: 'Field is not allowed.' });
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
    issues.push({ field, message: `Must be between ${minLen} and ${maxLen} characters.` });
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

function validateNonNegativeNumber(
  raw: unknown,
  field: string,
  max: number,
  issues: BrainValidationIssue[]
): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0 || raw > max) {
    issues.push({ field, message: `Must be a finite number between 0 and ${max}.` });
    return 0;
  }
  return raw === 0 ? 0 : raw;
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
      continue;
    }
    if (trimmed.length > itemMaxLen) {
      issues.push({ field: `${field}[${i}]`, message: `Must not exceed ${itemMaxLen} characters.` });
      continue;
    }
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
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
 * Strictly validates an untrusted POST /api/ai/decisions payload.
 * Rejects unknown/prototype keys (including model, apiKey, owner, selectedOptionId),
 * enforces size and array bounds, and preserves estimatedImpactUsd === 0 distinct from null.
 */
export function validateDecisionRequest(body: unknown): DecisionRequestValidationResult {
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
    issues.push({ field: 'problem.urgency', message: 'Must be one of: Critical, High, Moderate.' });
  } else {
    urgency = rawProblem.urgency as BrainUrgencyLevel;
  }

  const targetHorizon = validateRequiredString(
    rawProblem.targetHorizon,
    'problem.targetHorizon',
    LIMITS.targetHorizonMax,
    issues
  );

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

  // options (1..6 unique decision options)
  const options: DecisionOptionInput[] = [];
  if (!Array.isArray(body.options)) {
    issues.push({ field: 'options', message: 'Must be an array of decision options.' });
  } else if (body.options.length < LIMITS.optionsMin || body.options.length > LIMITS.optionsMax) {
    issues.push({
      field: 'options',
      message: `Must contain between ${LIMITS.optionsMin} and ${LIMITS.optionsMax} options.`,
    });
  } else {
    const seenOptionIds = new Set<string>();
    for (let i = 0; i < body.options.length; i += 1) {
      const rawOpt = body.options[i];
      const prefix = `options[${i}]`;
      if (!isPlainObject(rawOpt)) {
        issues.push({ field: prefix, message: 'Must be a JSON object.' });
        continue;
      }
      checkUnknownKeys(rawOpt, ALLOWED_OPTION_KEYS, prefix, issues);

      const id = validateSafeId(rawOpt.id, `${prefix}.id`, 1, LIMITS.optionIdMax, issues);
      if (id) {
        if (seenOptionIds.has(id)) {
          issues.push({ field: `${prefix}.id`, message: 'Duplicate option id.' });
        }
        seenOptionIds.add(id);
      }

      const label = validateRequiredString(rawOpt.label, `${prefix}.label`, LIMITS.optionLabelMax, issues);
      const summary = validateRequiredString(rawOpt.summary, `${prefix}.summary`, LIMITS.optionSummaryMax, issues);
      const estimatedCostUsd = validateNonNegativeNumber(
        rawOpt.estimatedCostUsd,
        `${prefix}.estimatedCostUsd`,
        MAX_IMPACT_USD,
        issues
      );
      const projectedValueUsd = validateNonNegativeNumber(
        rawOpt.projectedValueUsd,
        `${prefix}.projectedValueUsd`,
        MAX_IMPACT_USD,
        issues
      );
      const timeToValueWeeks = validateNonNegativeNumber(
        rawOpt.timeToValueWeeks,
        `${prefix}.timeToValueWeeks`,
        MAX_WEEKS,
        issues
      );

      let riskExposure: DecisionLevel = 'Moderate';
      if (typeof rawOpt.riskExposure !== 'string' || !ALLOWED_LEVELS.has(rawOpt.riskExposure)) {
        issues.push({ field: `${prefix}.riskExposure`, message: 'Must be one of: Low, Moderate, High.' });
      } else {
        riskExposure = rawOpt.riskExposure as DecisionLevel;
      }

      let resourceDemand: DecisionLevel = 'Moderate';
      if (typeof rawOpt.resourceDemand !== 'string' || !ALLOWED_LEVELS.has(rawOpt.resourceDemand)) {
        issues.push({ field: `${prefix}.resourceDemand`, message: 'Must be one of: Low, Moderate, High.' });
      } else {
        resourceDemand = rawOpt.resourceDemand as DecisionLevel;
      }

      const strategicFit = validateNonNegativeNumber(
        rawOpt.strategicFit,
        `${prefix}.strategicFit`,
        100,
        issues
      );

      const keyAssumptions = validateStringArray(
        rawOpt.keyAssumptions,
        `${prefix}.keyAssumptions`,
        LIMITS.optionListMaxItems,
        LIMITS.optionListItemMax,
        issues
      );
      const tradeOffs = validateStringArray(
        rawOpt.tradeOffs,
        `${prefix}.tradeOffs`,
        LIMITS.optionListMaxItems,
        LIMITS.optionListItemMax,
        issues
      );
      const firstActions = validateStringArray(
        rawOpt.firstActions,
        `${prefix}.firstActions`,
        LIMITS.optionListMaxItems,
        LIMITS.optionListItemMax,
        issues
      );

      if (id) {
        options.push({
          id,
          label,
          summary,
          estimatedCostUsd,
          projectedValueUsd,
          timeToValueWeeks,
          riskExposure,
          resourceDemand,
          strategicFit,
          keyAssumptions,
          tradeOffs,
          firstActions,
        });
      }
    }
  }

  if (issues.length > 0 || !caseId || !caseCode || options.length === 0) {
    return { ok: false, requestId, issues };
  }

  const data: ValidatedDecisionRequest = {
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
    options,
  };

  if (Buffer.byteLength(JSON.stringify(data), 'utf8') > DECISION_MAX_BODY_BYTES) {
    return {
      ok: false,
      requestId,
      issues: [{ field: 'body', message: 'Request body exceeds the 32 KB limit.' }],
    };
  }

  return { ok: true, data };
}

/**
 * Returns a clean, non-PII subset of problem and options for Gemini input.
 * Excludes requestId, caseId, caseCode, and any employee owner fields.
 */
export function sanitizeDecisionInputForGemini(
  problem: BrainProblemInput,
  options: DecisionOptionInput[]
): { problem: BrainProblemInput; options: DecisionOptionInput[] } {
  return {
    problem: {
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
    },
    options: options.map((o) => ({
      id: o.id,
      label: o.label,
      summary: o.summary,
      estimatedCostUsd: o.estimatedCostUsd === 0 ? 0 : o.estimatedCostUsd,
      projectedValueUsd: o.projectedValueUsd === 0 ? 0 : o.projectedValueUsd,
      timeToValueWeeks: o.timeToValueWeeks === 0 ? 0 : o.timeToValueWeeks,
      riskExposure: o.riskExposure,
      resourceDemand: o.resourceDemand,
      strategicFit: o.strategicFit === 0 ? 0 : o.strategicFit,
      keyAssumptions: [...o.keyAssumptions],
      tradeOffs: [...o.tradeOffs],
      firstActions: [...o.firstActions],
    })),
  };
}

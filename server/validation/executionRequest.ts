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
import type { DecisionLevel, DecisionOptionInput } from './decisionRequest.ts';
import { computeServerSeverity } from './riskRequest.ts';
import type {
  ExecutionStatusInput,
  RiskCategory,
  RiskScore,
  RiskStatus,
} from './riskRequest.ts';

export interface ExecutionContextItemInput {
  id: string;
  code: string;
  workstream: string;
  title: string;
  status: ExecutionStatusInput;
  progress: number;
  dependency: string;
  dueDate: string;
  expectedOutcome: string;
}

export interface ExecutionRiskContextInput {
  id: string;
  code: string;
  title: string;
  category: RiskCategory;
  likelihood: RiskScore;
  impact: RiskScore;
  status: RiskStatus;
  exposureEstimateUsd: number | null;
}

export interface ValidatedExecutionRequest {
  requestId: string;
  caseId: string;
  caseCode: string;
  problem: BrainProblemInput;
  selectedOption: DecisionOptionInput | null;
  executionItems: ExecutionContextItemInput[];
  existingRisks: ExecutionRiskContextInput[];
}

export type ExecutionRequestValidationResult =
  | { ok: true; data: ValidatedExecutionRequest }
  | { ok: false; requestId: string; issues: BrainValidationIssue[] };

export const EXECUTION_REQUEST_BODY_LIMIT = BRAIN_REQUEST_BODY_LIMIT;
export const EXECUTION_MAX_BODY_BYTES = BRAIN_MAX_BODY_BYTES;
export { generateBrainRequestId as generateExecutionRequestId };

const ALLOWED_TOP_LEVEL_KEYS = new Set([
  'requestId',
  'caseId',
  'caseCode',
  'problem',
  'selectedOption',
  'executionItems',
  'existingRisks',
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

const ALLOWED_EXECUTION_KEYS = new Set([
  'id',
  'code',
  'workstream',
  'title',
  'status',
  'progress',
  'dependency',
  'dueDate',
  'expectedOutcome',
]);

const ALLOWED_RISK_CONTEXT_KEYS = new Set([
  'id',
  'code',
  'title',
  'category',
  'likelihood',
  'impact',
  'status',
  'exposureEstimateUsd',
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
const ALLOWED_EXECUTION_STATUSES: ReadonlySet<string> = new Set<ExecutionStatusInput>([
  'On Track',
  'At Risk',
  'Blocked',
  'Completed',
]);
const ALLOWED_RISK_CATEGORIES: ReadonlySet<string> = new Set<RiskCategory>([
  'Financial',
  'Operational',
  'Market',
  'Supply Chain',
  'Regulatory',
]);
const ALLOWED_RISK_STATUSES: ReadonlySet<string> = new Set<RiskStatus>([
  'Open',
  'Mitigating',
  'Accepted',
  'Resolved',
]);

const SAFE_ID_PATTERN = /^[A-Za-z0-9._:-]+$/;
const MAX_IMPACT_USD = 1_000_000_000_000;
const MAX_WEEKS = 520;

export const EXECUTION_REQUEST_LIMITS = {
  ...BRAIN_REQUEST_LIMITS,
  optionIdMax: 80,
  optionLabelMax: 180,
  optionSummaryMax: 800,
  optionListMaxItems: 12,
  optionListItemMax: 300,
  executionItemsMax: 20,
  execIdMax: 80,
  execCodeMax: 32,
  execWorkstreamMax: 120,
  execTitleMax: 240,
  execDependencyMax: 300,
  execDueDateMax: 60,
  execExpectedOutcomeMax: 500,
  existingRisksMax: 20,
  riskIdMax: 80,
  riskCodeMax: 32,
  riskTitleMax: 200,
} as const;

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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function normalizeString(value: string): string {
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
        message: 'Field is not allowed in this request.',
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
): string {
  if (typeof raw !== 'string') {
    issues.push({ field, message: 'Must be a string.' });
    return '';
  }
  if (hasControlChars(raw)) {
    issues.push({ field, message: 'Contains invalid control characters.' });
    return '';
  }
  const trimmed = raw.trim();
  if (trimmed.length < minLen || trimmed.length > maxLen) {
    issues.push({ field, message: `Must be between ${minLen} and ${maxLen} characters.` });
    return '';
  }
  if (!SAFE_ID_PATTERN.test(trimmed)) {
    issues.push({ field, message: 'Contains unsupported characters.' });
    return '';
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
  const norm = normalizeString(raw);
  if (norm.length === 0) {
    issues.push({ field, message: 'Must not be blank.' });
    return '';
  }
  if (norm.length > maxLen) {
    issues.push({ field, message: `Must not exceed ${maxLen} characters.` });
    return '';
  }
  return norm;
}

function validateOptionalString(
  raw: unknown,
  field: string,
  maxLen: number,
  issues: BrainValidationIssue[]
): string {
  if (raw === undefined || raw === null) return '';
  if (typeof raw !== 'string') {
    issues.push({ field, message: 'Must be a string.' });
    return '';
  }
  if (hasControlChars(raw)) {
    issues.push({ field, message: 'Contains invalid control characters.' });
    return '';
  }
  const norm = normalizeString(raw);
  if (norm.length > maxLen) {
    issues.push({ field, message: `Must not exceed ${maxLen} characters.` });
    return '';
  }
  return norm;
}

function validateStringArray(
  raw: unknown,
  field: string,
  maxItems: number,
  itemMaxLen: number,
  issues: BrainValidationIssue[]
): string[] {
  if (raw === undefined || raw === null) return [];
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
    const norm = normalizeString(item);
    if (norm.length === 0) continue;
    if (norm.length > itemMaxLen) {
      issues.push({ field: `${field}[${i}]`, message: `Must not exceed ${itemMaxLen} characters.` });
      continue;
    }
    const key = norm.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(norm);
    }
  }
  if (out.length > maxItems) {
    issues.push({ field, message: `Must not contain more than ${maxItems} items.` });
    return [];
  }
  return out;
}

function validateNullableNonNegUsd(
  raw: unknown,
  field: string,
  issues: BrainValidationIssue[]
): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0 || raw > MAX_IMPACT_USD) {
    issues.push({ field, message: 'Must be null or a finite non-negative number.' });
    return null;
  }
  return raw === 0 ? 0 : raw;
}

function validateRequiredNonNegNumber(
  raw: unknown,
  field: string,
  maxVal: number,
  issues: BrainValidationIssue[]
): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0 || raw > maxVal) {
    issues.push({ field, message: `Must be a finite number between 0 and ${maxVal}.` });
    return 0;
  }
  return raw === 0 ? 0 : raw;
}

function isRiskScoreInt(value: unknown): value is RiskScore {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5;
}

function validateProblem(raw: unknown, issues: BrainValidationIssue[]): BrainProblemInput {
  if (!isPlainObject(raw)) {
    issues.push({ field: 'problem', message: 'Must be a JSON object.' });
    return {
      title: '',
      businessUnit: '',
      urgency: 'Moderate',
      targetHorizon: '',
      estimatedImpactUsd: null,
      summaryStatement: '',
      backgroundContext: '',
      desiredOutcome: '',
      constraints: [],
      stakeholders: [],
      evidenceSources: [],
    };
  }
  checkUnknownKeys(raw, ALLOWED_PROBLEM_KEYS, 'problem', issues);

  const title = validateRequiredString(raw.title, 'problem.title', EXECUTION_REQUEST_LIMITS.titleMax, issues);
  const businessUnit = validateRequiredString(
    raw.businessUnit,
    'problem.businessUnit',
    EXECUTION_REQUEST_LIMITS.businessUnitMax,
    issues
  );
  let urgency: BrainUrgencyLevel = 'Moderate';
  if (typeof raw.urgency !== 'string' || !ALLOWED_URGENCIES.has(raw.urgency)) {
    issues.push({ field: 'problem.urgency', message: 'Must be Critical, High, or Moderate.' });
  } else {
    urgency = raw.urgency as BrainUrgencyLevel;
  }
  const targetHorizon = validateRequiredString(
    raw.targetHorizon,
    'problem.targetHorizon',
    EXECUTION_REQUEST_LIMITS.targetHorizonMax,
    issues
  );
  const estimatedImpactUsd = validateNullableNonNegUsd(
    raw.estimatedImpactUsd,
    'problem.estimatedImpactUsd',
    issues
  );
  const summaryStatement = validateRequiredString(
    raw.summaryStatement,
    'problem.summaryStatement',
    EXECUTION_REQUEST_LIMITS.summaryStatementMax,
    issues
  );
  const backgroundContext = validateOptionalString(
    raw.backgroundContext,
    'problem.backgroundContext',
    EXECUTION_REQUEST_LIMITS.backgroundContextMax,
    issues
  );
  const desiredOutcome = validateRequiredString(
    raw.desiredOutcome,
    'problem.desiredOutcome',
    EXECUTION_REQUEST_LIMITS.desiredOutcomeMax,
    issues
  );
  const constraints = validateStringArray(
    raw.constraints,
    'problem.constraints',
    EXECUTION_REQUEST_LIMITS.constraintsMaxItems,
    EXECUTION_REQUEST_LIMITS.constraintsItemMax,
    issues
  );
  const stakeholders = validateStringArray(
    raw.stakeholders,
    'problem.stakeholders',
    EXECUTION_REQUEST_LIMITS.stakeholdersMaxItems,
    EXECUTION_REQUEST_LIMITS.stakeholdersItemMax,
    issues
  );
  const evidenceSources = validateStringArray(
    raw.evidenceSources,
    'problem.evidenceSources',
    EXECUTION_REQUEST_LIMITS.evidenceSourcesMaxItems,
    EXECUTION_REQUEST_LIMITS.evidenceSourcesItemMax,
    issues
  );

  return {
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
  };
}

function validateSelectedOption(
  raw: unknown,
  issues: BrainValidationIssue[]
): DecisionOptionInput | null {
  if (raw === null || raw === undefined) return null;
  if (!isPlainObject(raw)) {
    issues.push({ field: 'selectedOption', message: 'Must be null or a JSON object.' });
    return null;
  }
  checkUnknownKeys(raw, ALLOWED_OPTION_KEYS, 'selectedOption', issues);

  const id = validateSafeId(raw.id, 'selectedOption.id', 1, EXECUTION_REQUEST_LIMITS.optionIdMax, issues);
  const label = validateRequiredString(
    raw.label,
    'selectedOption.label',
    EXECUTION_REQUEST_LIMITS.optionLabelMax,
    issues
  );
  const summary = validateRequiredString(
    raw.summary,
    'selectedOption.summary',
    EXECUTION_REQUEST_LIMITS.optionSummaryMax,
    issues
  );
  const estimatedCostUsd = validateRequiredNonNegNumber(
    raw.estimatedCostUsd,
    'selectedOption.estimatedCostUsd',
    MAX_IMPACT_USD,
    issues
  );
  const projectedValueUsd = validateRequiredNonNegNumber(
    raw.projectedValueUsd,
    'selectedOption.projectedValueUsd',
    MAX_IMPACT_USD,
    issues
  );
  const timeToValueWeeks = validateRequiredNonNegNumber(
    raw.timeToValueWeeks,
    'selectedOption.timeToValueWeeks',
    MAX_WEEKS,
    issues
  );
  let riskExposure: DecisionLevel = 'Moderate';
  if (typeof raw.riskExposure !== 'string' || !ALLOWED_LEVELS.has(raw.riskExposure)) {
    issues.push({ field: 'selectedOption.riskExposure', message: 'Must be Low, Moderate, or High.' });
  } else {
    riskExposure = raw.riskExposure as DecisionLevel;
  }
  let resourceDemand: DecisionLevel = 'Moderate';
  if (typeof raw.resourceDemand !== 'string' || !ALLOWED_LEVELS.has(raw.resourceDemand)) {
    issues.push({ field: 'selectedOption.resourceDemand', message: 'Must be Low, Moderate, or High.' });
  } else {
    resourceDemand = raw.resourceDemand as DecisionLevel;
  }
  const strategicFit = validateRequiredNonNegNumber(
    raw.strategicFit,
    'selectedOption.strategicFit',
    100,
    issues
  );
  const keyAssumptions = validateStringArray(
    raw.keyAssumptions,
    'selectedOption.keyAssumptions',
    EXECUTION_REQUEST_LIMITS.optionListMaxItems,
    EXECUTION_REQUEST_LIMITS.optionListItemMax,
    issues
  );
  const tradeOffs = validateStringArray(
    raw.tradeOffs,
    'selectedOption.tradeOffs',
    EXECUTION_REQUEST_LIMITS.optionListMaxItems,
    EXECUTION_REQUEST_LIMITS.optionListItemMax,
    issues
  );
  const firstActions = validateStringArray(
    raw.firstActions,
    'selectedOption.firstActions',
    EXECUTION_REQUEST_LIMITS.optionListMaxItems,
    EXECUTION_REQUEST_LIMITS.optionListItemMax,
    issues
  );

  return {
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
  };
}

/**
 * Strictly validates an untrusted POST /api/ai/execution payload.
 * Rejects unknown/prototype keys (including model, apiKey, owner, severity overrides),
 * enforces unique IDs and case-insensitive unique codes, 32 KB UTF-8 limit,
 * and preserves null vs explicit zero values for impact, exposure, and progress.
 */
export function validateExecutionRequest(body: unknown): ExecutionRequestValidationResult {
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
    const validatedReqId = validateSafeId(body.requestId, 'requestId', 1, 80, issues);
    if (validatedReqId) requestId = validatedReqId;
  }

  const caseId = validateSafeId(
    body.caseId,
    'caseId',
    EXECUTION_REQUEST_LIMITS.caseIdMin,
    EXECUTION_REQUEST_LIMITS.caseIdMax,
    issues
  );
  const caseCode = validateSafeId(
    body.caseCode,
    'caseCode',
    EXECUTION_REQUEST_LIMITS.caseCodeMin,
    EXECUTION_REQUEST_LIMITS.caseCodeMax,
    issues
  );

  const problem = validateProblem(body.problem, issues);
  const selectedOption = validateSelectedOption(body.selectedOption, issues);

  const executionItems: ExecutionContextItemInput[] = [];
  if (!Array.isArray(body.executionItems)) {
    issues.push({ field: 'executionItems', message: 'Must be an array.' });
  } else if (body.executionItems.length > EXECUTION_REQUEST_LIMITS.executionItemsMax) {
    issues.push({
      field: 'executionItems',
      message: `At most ${EXECUTION_REQUEST_LIMITS.executionItemsMax} execution items can be analyzed at once.`,
    });
  } else {
    const seenIds = new Set<string>();
    const seenCodes = new Set<string>();
    for (let i = 0; i < body.executionItems.length; i += 1) {
      const raw = body.executionItems[i];
      const prefix = `executionItems[${i}]`;
      if (!isPlainObject(raw)) {
        issues.push({ field: prefix, message: 'Must be a JSON object.' });
        continue;
      }
      checkUnknownKeys(raw, ALLOWED_EXECUTION_KEYS, prefix, issues);

      const id = validateSafeId(raw.id, `${prefix}.id`, 1, EXECUTION_REQUEST_LIMITS.execIdMax, issues);
      if (id) {
        if (seenIds.has(id)) issues.push({ field: `${prefix}.id`, message: 'Duplicate execution item id.' });
        seenIds.add(id);
      }
      const code = validateSafeId(raw.code, `${prefix}.code`, 1, EXECUTION_REQUEST_LIMITS.execCodeMax, issues);
      if (code) {
        const key = code.toLowerCase();
        if (seenCodes.has(key)) issues.push({ field: `${prefix}.code`, message: 'Duplicate execution item code.' });
        seenCodes.add(key);
      }
      const workstream = validateRequiredString(
        raw.workstream,
        `${prefix}.workstream`,
        EXECUTION_REQUEST_LIMITS.execWorkstreamMax,
        issues
      );
      const title = validateRequiredString(
        raw.title,
        `${prefix}.title`,
        EXECUTION_REQUEST_LIMITS.execTitleMax,
        issues
      );
      let status: ExecutionStatusInput = 'On Track';
      if (typeof raw.status !== 'string' || !ALLOWED_EXECUTION_STATUSES.has(raw.status)) {
        issues.push({ field: `${prefix}.status`, message: 'Invalid execution status.' });
      } else {
        status = raw.status as ExecutionStatusInput;
      }
      const progress = validateRequiredNonNegNumber(raw.progress, `${prefix}.progress`, 100, issues);
      const dependency = validateOptionalString(
        raw.dependency,
        `${prefix}.dependency`,
        EXECUTION_REQUEST_LIMITS.execDependencyMax,
        issues
      );
      const dueDate = validateOptionalString(
        raw.dueDate,
        `${prefix}.dueDate`,
        EXECUTION_REQUEST_LIMITS.execDueDateMax,
        issues
      );
      const expectedOutcome = validateOptionalString(
        raw.expectedOutcome,
        `${prefix}.expectedOutcome`,
        EXECUTION_REQUEST_LIMITS.execExpectedOutcomeMax,
        issues
      );

      executionItems.push({
        id,
        code,
        workstream,
        title,
        status,
        progress,
        dependency,
        dueDate,
        expectedOutcome,
      });
    }
  }

  const existingRisks: ExecutionRiskContextInput[] = [];
  if (body.existingRisks !== undefined && body.existingRisks !== null) {
    if (!Array.isArray(body.existingRisks)) {
      issues.push({ field: 'existingRisks', message: 'Must be an array.' });
    } else if (body.existingRisks.length > EXECUTION_REQUEST_LIMITS.existingRisksMax) {
      issues.push({
        field: 'existingRisks',
        message: `At most ${EXECUTION_REQUEST_LIMITS.existingRisksMax} risk items can be included.`,
      });
    } else {
      const seenRiskIds = new Set<string>();
      const seenRiskCodes = new Set<string>();
      for (let i = 0; i < body.existingRisks.length; i += 1) {
        const raw = body.existingRisks[i];
        const prefix = `existingRisks[${i}]`;
        if (!isPlainObject(raw)) {
          issues.push({ field: prefix, message: 'Must be a JSON object.' });
          continue;
        }
        checkUnknownKeys(raw, ALLOWED_RISK_CONTEXT_KEYS, prefix, issues);

        const id = validateSafeId(raw.id, `${prefix}.id`, 1, EXECUTION_REQUEST_LIMITS.riskIdMax, issues);
        if (id) {
          if (seenRiskIds.has(id)) issues.push({ field: `${prefix}.id`, message: 'Duplicate risk id.' });
          seenRiskIds.add(id);
        }
        const code = validateSafeId(raw.code, `${prefix}.code`, 1, EXECUTION_REQUEST_LIMITS.riskCodeMax, issues);
        if (code) {
          const key = code.toLowerCase();
          if (seenRiskCodes.has(key)) issues.push({ field: `${prefix}.code`, message: 'Duplicate risk code.' });
          seenRiskCodes.add(key);
        }
        const title = validateRequiredString(
          raw.title,
          `${prefix}.title`,
          EXECUTION_REQUEST_LIMITS.riskTitleMax,
          issues
        );
        let category: RiskCategory = 'Operational';
        if (typeof raw.category !== 'string' || !ALLOWED_RISK_CATEGORIES.has(raw.category)) {
          issues.push({ field: `${prefix}.category`, message: 'Invalid risk category.' });
        } else {
          category = raw.category as RiskCategory;
        }
        let likelihood: RiskScore = 1;
        if (!isRiskScoreInt(raw.likelihood)) {
          issues.push({ field: `${prefix}.likelihood`, message: 'Must be an integer between 1 and 5.' });
        } else {
          likelihood = raw.likelihood;
        }
        let impact: RiskScore = 1;
        if (!isRiskScoreInt(raw.impact)) {
          issues.push({ field: `${prefix}.impact`, message: 'Must be an integer between 1 and 5.' });
        } else {
          impact = raw.impact;
        }
        let status: RiskStatus = 'Open';
        if (typeof raw.status !== 'string' || !ALLOWED_RISK_STATUSES.has(raw.status)) {
          issues.push({ field: `${prefix}.status`, message: 'Invalid risk status.' });
        } else {
          status = raw.status as RiskStatus;
        }
        const exposureEstimateUsd = validateNullableNonNegUsd(
          raw.exposureEstimateUsd,
          `${prefix}.exposureEstimateUsd`,
          issues
        );

        existingRisks.push({
          id,
          code,
          title,
          category,
          likelihood,
          impact,
          status,
          exposureEstimateUsd,
        });
      }
    }
  }

  if (issues.length > 0) {
    return { ok: false, requestId, issues };
  }

  const normalized: ValidatedExecutionRequest = {
    requestId,
    caseId,
    caseCode,
    problem,
    selectedOption,
    executionItems,
    existingRisks,
  };

  if (Buffer.byteLength(JSON.stringify(normalized), 'utf8') > EXECUTION_MAX_BODY_BYTES) {
    return {
      ok: false,
      requestId,
      issues: [{ field: 'body', message: 'Request payload exceeds the 32 KB limit.' }],
    };
  }

  return { ok: true, data: normalized };
}

/**
 * Strips all owner/internal metadata via explicit allowlist before sending context to Gemini.
 * Preserves null (unknown) distinct from explicit 0 for financial impact, risk exposure, and progress.
 */
export function sanitizeExecutionInputForGemini(params: {
  problem: BrainProblemInput;
  selectedOption: DecisionOptionInput | null;
  executionItems: ExecutionContextItemInput[];
  existingRisks: ExecutionRiskContextInput[];
}) {
  const { problem, selectedOption, executionItems, existingRisks } = params;
  return {
    problem: {
      title: problem.title,
      businessUnit: problem.businessUnit,
      urgency: problem.urgency,
      targetHorizon: problem.targetHorizon,
      estimatedImpactUsd:
        problem.estimatedImpactUsd === null
          ? null
          : problem.estimatedImpactUsd === 0
            ? 0
            : problem.estimatedImpactUsd,
      summaryStatement: problem.summaryStatement,
      backgroundContext: problem.backgroundContext,
      desiredOutcome: problem.desiredOutcome,
      constraints: [...problem.constraints],
      stakeholders: [...problem.stakeholders],
      evidenceSources: [...problem.evidenceSources],
    },
    selectedOption: selectedOption
      ? {
          label: selectedOption.label,
          summary: selectedOption.summary,
          estimatedCostUsd: selectedOption.estimatedCostUsd === 0 ? 0 : selectedOption.estimatedCostUsd,
          projectedValueUsd: selectedOption.projectedValueUsd === 0 ? 0 : selectedOption.projectedValueUsd,
          timeToValueWeeks: selectedOption.timeToValueWeeks === 0 ? 0 : selectedOption.timeToValueWeeks,
          riskExposure: selectedOption.riskExposure,
          resourceDemand: selectedOption.resourceDemand,
          strategicFit: selectedOption.strategicFit === 0 ? 0 : selectedOption.strategicFit,
          keyAssumptions: [...selectedOption.keyAssumptions],
          tradeOffs: [...selectedOption.tradeOffs],
          firstActions: [...selectedOption.firstActions],
        }
      : null,
    executionItems: executionItems.map((ex) => ({
      id: ex.id,
      code: ex.code,
      workstream: ex.workstream,
      title: ex.title,
      status: ex.status,
      progress: ex.progress === 0 ? 0 : ex.progress,
      dependency: ex.dependency,
      dueDate: ex.dueDate,
      expectedOutcome: ex.expectedOutcome,
    })),
    existingRisks: existingRisks.map((r) => ({
      code: r.code,
      title: r.title,
      category: r.category,
      severity: computeServerSeverity(r.likelihood, r.impact),
      status: r.status,
      exposureEstimateUsd:
        r.exposureEstimateUsd === null
          ? null
          : r.exposureEstimateUsd === 0
            ? 0
            : r.exposureEstimateUsd,
    })),
  };
}

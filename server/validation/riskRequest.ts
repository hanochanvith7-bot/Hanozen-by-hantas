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

export type RiskScore = 1 | 2 | 3 | 4 | 5;
export type RiskSeverity = 'Critical' | 'High' | 'Moderate' | 'Low';
export type RiskStatus = 'Open' | 'Mitigating' | 'Accepted' | 'Resolved';
export type RiskCategory =
  | 'Financial'
  | 'Operational'
  | 'Market'
  | 'Supply Chain'
  | 'Regulatory';
export type ExecutionStatusInput = 'On Track' | 'At Risk' | 'Blocked' | 'Completed';

export interface ExistingRiskInput {
  id: string;
  code: string;
  title: string;
  category: RiskCategory;
  likelihood: RiskScore;
  impact: RiskScore;
  status: RiskStatus;
  exposureEstimateUsd: number | null;
  description: string;
  mitigationPlan: string;
}

export interface ExecutionItemInput {
  id: string;
  code: string;
  workstream: string;
  title: string;
  status: ExecutionStatusInput;
  progress: number;
  dependency: string;
  dueDate: string;
}

export interface ValidatedRiskRequest {
  requestId: string;
  caseId: string;
  caseCode: string;
  problem: BrainProblemInput;
  selectedOption: DecisionOptionInput | null;
  existingRisks: ExistingRiskInput[];
  executionItems: ExecutionItemInput[];
}

export type RiskRequestValidationResult =
  | { ok: true; data: ValidatedRiskRequest }
  | { ok: false; requestId: string; issues: BrainValidationIssue[] };

export const RISK_REQUEST_BODY_LIMIT = BRAIN_REQUEST_BODY_LIMIT;
export const RISK_MAX_BODY_BYTES = BRAIN_MAX_BODY_BYTES;
export { generateBrainRequestId as generateRiskRequestId };

const ALLOWED_TOP_LEVEL_KEYS = new Set([
  'requestId',
  'caseId',
  'caseCode',
  'problem',
  'selectedOption',
  'existingRisks',
  'executionItems',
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

const ALLOWED_RISK_KEYS = new Set([
  'id',
  'code',
  'title',
  'category',
  'likelihood',
  'impact',
  'status',
  'exposureEstimateUsd',
  'description',
  'mitigationPlan',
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
const ALLOWED_EXECUTION_STATUSES: ReadonlySet<string> = new Set<ExecutionStatusInput>([
  'On Track',
  'At Risk',
  'Blocked',
  'Completed',
]);

const SAFE_ID_PATTERN = /^[A-Za-z0-9._:-]+$/;
const MAX_IMPACT_USD = 1_000_000_000_000;
const MAX_WEEKS = 520;

export const RISK_REQUEST_LIMITS = {
  ...BRAIN_REQUEST_LIMITS,
  optionIdMax: 80,
  optionLabelMax: 180,
  optionSummaryMax: 800,
  optionListMaxItems: 12,
  optionListItemMax: 300,
  existingRisksMax: 20,
  riskIdMax: 80,
  riskCodeMax: 32,
  riskTitleMax: 200,
  riskDescriptionMax: 1000,
  riskMitigationMax: 1000,
  executionItemsMax: 20,
  execIdMax: 80,
  execCodeMax: 32,
  execWorkstreamMax: 120,
  execTitleMax: 240,
  execDependencyMax: 300,
  execDueDateMax: 60,
} as const;

const LIMITS = RISK_REQUEST_LIMITS;

export function computeServerSeverity(likelihood: RiskScore, impact: RiskScore): RiskSeverity {
  const score = likelihood * impact;
  if (score >= 16) return 'Critical';
  if (score >= 10) return 'High';
  if (score >= 6) return 'Moderate';
  return 'Low';
}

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

function validateRiskScore(
  raw: unknown,
  field: string,
  issues: BrainValidationIssue[]
): RiskScore {
  if (
    typeof raw !== 'number' ||
    !Number.isInteger(raw) ||
    raw < 1 ||
    raw > 5
  ) {
    issues.push({ field, message: 'Must be an integer between 1 and 5.' });
    return 1;
  }
  return raw as RiskScore;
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
 * Strictly validates an untrusted POST /api/ai/risks payload.
 * Rejects unknown/prototype keys (including model, apiKey, owner, severity overrides),
 * enforces unique risk & execution IDs, integer 1..5 risk scores, 32 KB UTF-8 limit,
 * and preserves estimatedImpactUsd === 0 distinct from null.
 */
export function validateRiskRequest(body: unknown): RiskRequestValidationResult {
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

  // Optional confirmed selectedOption
  let selectedOption: DecisionOptionInput | null = null;
  if (body.selectedOption !== undefined && body.selectedOption !== null) {
    if (!isPlainObject(body.selectedOption)) {
      issues.push({ field: 'selectedOption', message: 'Must be a JSON object or null.' });
    } else {
      const rawOpt = body.selectedOption;
      checkUnknownKeys(rawOpt, ALLOWED_OPTION_KEYS, 'selectedOption', issues);
      const id = validateSafeId(rawOpt.id, 'selectedOption.id', 1, LIMITS.optionIdMax, issues);
      const label = validateRequiredString(rawOpt.label, 'selectedOption.label', LIMITS.optionLabelMax, issues);
      const summary = validateRequiredString(rawOpt.summary, 'selectedOption.summary', LIMITS.optionSummaryMax, issues);
      const estimatedCostUsd = validateNonNegativeNumber(
        rawOpt.estimatedCostUsd,
        'selectedOption.estimatedCostUsd',
        MAX_IMPACT_USD,
        issues
      );
      const projectedValueUsd = validateNonNegativeNumber(
        rawOpt.projectedValueUsd,
        'selectedOption.projectedValueUsd',
        MAX_IMPACT_USD,
        issues
      );
      const timeToValueWeeks = validateNonNegativeNumber(
        rawOpt.timeToValueWeeks,
        'selectedOption.timeToValueWeeks',
        MAX_WEEKS,
        issues
      );

      let riskExposure: DecisionLevel = 'Moderate';
      if (typeof rawOpt.riskExposure !== 'string' || !ALLOWED_LEVELS.has(rawOpt.riskExposure)) {
        issues.push({ field: 'selectedOption.riskExposure', message: 'Must be one of: Low, Moderate, High.' });
      } else {
        riskExposure = rawOpt.riskExposure as DecisionLevel;
      }

      let resourceDemand: DecisionLevel = 'Moderate';
      if (typeof rawOpt.resourceDemand !== 'string' || !ALLOWED_LEVELS.has(rawOpt.resourceDemand)) {
        issues.push({ field: 'selectedOption.resourceDemand', message: 'Must be one of: Low, Moderate, High.' });
      } else {
        resourceDemand = rawOpt.resourceDemand as DecisionLevel;
      }

      const strategicFit = validateNonNegativeNumber(
        rawOpt.strategicFit,
        'selectedOption.strategicFit',
        100,
        issues
      );
      const keyAssumptions = validateStringArray(
        rawOpt.keyAssumptions,
        'selectedOption.keyAssumptions',
        LIMITS.optionListMaxItems,
        LIMITS.optionListItemMax,
        issues
      );
      const tradeOffs = validateStringArray(
        rawOpt.tradeOffs,
        'selectedOption.tradeOffs',
        LIMITS.optionListMaxItems,
        LIMITS.optionListItemMax,
        issues
      );
      const firstActions = validateStringArray(
        rawOpt.firstActions,
        'selectedOption.firstActions',
        LIMITS.optionListMaxItems,
        LIMITS.optionListItemMax,
        issues
      );

      if (id) {
        selectedOption = {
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
    }
  }

  // existingRisks (0..20, unique IDs and codes, integer 1..5 scores, null vs 0 exposure, no owner, no AI severity override)
  const existingRisks: ExistingRiskInput[] = [];
  if (!Array.isArray(body.existingRisks)) {
    issues.push({ field: 'existingRisks', message: 'Must be an array of risk items.' });
  } else if (body.existingRisks.length > LIMITS.existingRisksMax) {
    issues.push({
      field: 'existingRisks',
      message: `Must not contain more than ${LIMITS.existingRisksMax} risks.`,
    });
  } else {
    const seenRiskIds = new Set<string>();
    const seenRiskCodes = new Set<string>();
    for (let i = 0; i < body.existingRisks.length; i += 1) {
      const rawRisk = body.existingRisks[i];
      const prefix = `existingRisks[${i}]`;
      if (!isPlainObject(rawRisk)) {
        issues.push({ field: prefix, message: 'Must be a JSON object.' });
        continue;
      }
      checkUnknownKeys(rawRisk, ALLOWED_RISK_KEYS, prefix, issues);

      const id = validateSafeId(rawRisk.id, `${prefix}.id`, 1, LIMITS.riskIdMax, issues);
      if (id) {
        if (seenRiskIds.has(id)) {
          issues.push({ field: `${prefix}.id`, message: 'Duplicate risk id.' });
        }
        seenRiskIds.add(id);
      }

      const code = validateSafeId(rawRisk.code, `${prefix}.code`, 1, LIMITS.riskCodeMax, issues);
      if (code) {
        const codeKey = code.toLowerCase();
        if (seenRiskCodes.has(codeKey)) {
          issues.push({ field: `${prefix}.code`, message: 'Duplicate risk code.' });
        }
        seenRiskCodes.add(codeKey);
      }
      const rTitle = validateRequiredString(rawRisk.title, `${prefix}.title`, LIMITS.riskTitleMax, issues);

      let category: RiskCategory = 'Operational';
      if (typeof rawRisk.category !== 'string' || !ALLOWED_RISK_CATEGORIES.has(rawRisk.category)) {
        issues.push({
          field: `${prefix}.category`,
          message: 'Must be one of: Financial, Operational, Market, Supply Chain, Regulatory.',
        });
      } else {
        category = rawRisk.category as RiskCategory;
      }

      const likelihood = validateRiskScore(rawRisk.likelihood, `${prefix}.likelihood`, issues);
      const impact = validateRiskScore(rawRisk.impact, `${prefix}.impact`, issues);

      let status: RiskStatus = 'Open';
      if (typeof rawRisk.status !== 'string' || !ALLOWED_RISK_STATUSES.has(rawRisk.status)) {
        issues.push({
          field: `${prefix}.status`,
          message: 'Must be one of: Open, Mitigating, Accepted, Resolved.',
        });
      } else {
        status = rawRisk.status as RiskStatus;
      }

      let exposureEstimateUsd: number | null = null;
      if (rawRisk.exposureEstimateUsd === null || rawRisk.exposureEstimateUsd === undefined) {
        exposureEstimateUsd = null;
      } else if (
        typeof rawRisk.exposureEstimateUsd !== 'number' ||
        !Number.isFinite(rawRisk.exposureEstimateUsd) ||
        rawRisk.exposureEstimateUsd < 0 ||
        rawRisk.exposureEstimateUsd > MAX_IMPACT_USD
      ) {
        issues.push({
          field: `${prefix}.exposureEstimateUsd`,
          message: `Must be null or a finite number between 0 and ${MAX_IMPACT_USD}.`,
        });
      } else {
        exposureEstimateUsd = rawRisk.exposureEstimateUsd === 0 ? 0 : rawRisk.exposureEstimateUsd;
      }
      const description = validateOptionalString(
        rawRisk.description,
        `${prefix}.description`,
        LIMITS.riskDescriptionMax,
        issues
      );
      const mitigationPlan = validateOptionalString(
        rawRisk.mitigationPlan,
        `${prefix}.mitigationPlan`,
        LIMITS.riskMitigationMax,
        issues
      );

      if (id && code) {
        existingRisks.push({
          id,
          code,
          title: rTitle,
          category,
          likelihood,
          impact,
          status,
          exposureEstimateUsd,
          description,
          mitigationPlan,
        });
      }
    }
  }

  // executionItems (0..20 optional read-only execution task summaries, unique IDs and codes, no owner)
  const executionItems: ExecutionItemInput[] = [];
  if (body.executionItems !== undefined && body.executionItems !== null) {
    if (!Array.isArray(body.executionItems)) {
      issues.push({ field: 'executionItems', message: 'Must be an array of execution items.' });
    } else if (body.executionItems.length > LIMITS.executionItemsMax) {
      issues.push({
        field: 'executionItems',
        message: `Must not contain more than ${LIMITS.executionItemsMax} execution items.`,
      });
    } else {
      const seenExecIds = new Set<string>();
      const seenExecCodes = new Set<string>();
      for (let i = 0; i < body.executionItems.length; i += 1) {
        const rawExec = body.executionItems[i];
        const prefix = `executionItems[${i}]`;
        if (!isPlainObject(rawExec)) {
          issues.push({ field: prefix, message: 'Must be a JSON object.' });
          continue;
        }
        checkUnknownKeys(rawExec, ALLOWED_EXECUTION_KEYS, prefix, issues);

        const id = validateSafeId(rawExec.id, `${prefix}.id`, 1, LIMITS.execIdMax, issues);
        if (id) {
          if (seenExecIds.has(id)) {
            issues.push({ field: `${prefix}.id`, message: 'Duplicate execution item id.' });
          }
          seenExecIds.add(id);
        }

        const code = validateSafeId(rawExec.code, `${prefix}.code`, 1, LIMITS.execCodeMax, issues);
        if (code) {
          const codeKey = code.toLowerCase();
          if (seenExecCodes.has(codeKey)) {
            issues.push({ field: `${prefix}.code`, message: 'Duplicate execution item code.' });
          }
          seenExecCodes.add(codeKey);
        }
        const workstream = validateRequiredString(
          rawExec.workstream,
          `${prefix}.workstream`,
          LIMITS.execWorkstreamMax,
          issues
        );
        const eTitle = validateRequiredString(rawExec.title, `${prefix}.title`, LIMITS.execTitleMax, issues);

        let status: ExecutionStatusInput = 'On Track';
        if (typeof rawExec.status !== 'string' || !ALLOWED_EXECUTION_STATUSES.has(rawExec.status)) {
          issues.push({
            field: `${prefix}.status`,
            message: 'Must be one of: On Track, At Risk, Blocked, Completed.',
          });
        } else {
          status = rawExec.status as ExecutionStatusInput;
        }

        const progress = validateNonNegativeNumber(rawExec.progress, `${prefix}.progress`, 100, issues);
        const dependency = validateOptionalString(
          rawExec.dependency,
          `${prefix}.dependency`,
          LIMITS.execDependencyMax,
          issues
        );
        const dueDate = validateOptionalString(
          rawExec.dueDate,
          `${prefix}.dueDate`,
          LIMITS.execDueDateMax,
          issues
        );

        if (id && code) {
          executionItems.push({
            id,
            code,
            workstream,
            title: eTitle,
            status,
            progress,
            dependency,
            dueDate,
          });
        }
      }
    }
  }

  if (issues.length > 0 || !caseId || !caseCode) {
    return { ok: false, requestId, issues };
  }

  const data: ValidatedRiskRequest = {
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
    selectedOption,
    existingRisks,
    executionItems,
  };

  if (Buffer.byteLength(JSON.stringify(data), 'utf8') > RISK_MAX_BODY_BYTES) {
    return {
      ok: false,
      requestId,
      issues: [{ field: 'body', message: 'Request body exceeds the 32 KB limit.' }],
    };
  }

  return { ok: true, data };
}

/**
 * Returns a clean, non-PII subset of risk context for Gemini input.
 * Excludes requestId, caseId, caseCode, and all employee owner fields.
 */
export function sanitizeRiskInputForGemini(params: {
  problem: BrainProblemInput;
  selectedOption: DecisionOptionInput | null;
  existingRisks: ExistingRiskInput[];
  executionItems: ExecutionItemInput[];
}) {
  const { problem, selectedOption, existingRisks, executionItems } = params;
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
    selectedOption: selectedOption
      ? {
          id: selectedOption.id,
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
    existingRisks: existingRisks.map((r) => ({
      id: r.id,
      code: r.code,
      title: r.title,
      category: r.category,
      likelihood: r.likelihood,
      impact: r.impact,
      deterministicSeverity: computeServerSeverity(r.likelihood, r.impact),
      status: r.status,
      exposureEstimateUsd:
        r.exposureEstimateUsd === null ? null : r.exposureEstimateUsd === 0 ? 0 : r.exposureEstimateUsd,
      description: r.description,
      mitigationPlan: r.mitigationPlan,
    })),
    executionItems: executionItems.map((ex) => ({
      code: ex.code,
      workstream: ex.workstream,
      title: ex.title,
      status: ex.status,
      progress: ex.progress === 0 ? 0 : ex.progress,
      dependency: ex.dependency,
      dueDate: ex.dueDate,
    })),
  };
}

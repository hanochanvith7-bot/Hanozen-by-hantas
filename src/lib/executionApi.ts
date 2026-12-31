import type {
  BusinessCase,
  DecisionOption,
  ExecutionItem,
  ExecutionStatus,
  RiskItem,
  RiskStatus,
  UrgencyLevel,
} from '../types/hanozen';
import type { BrainErrorCode, BrainValidationIssue } from '../types/brain';
import type {
  ExecutionAnalysisRequest,
  ExecutionAnalysisResponse,
  ExecutionApiResult,
  ExecutionBuildResult,
  ExecutionContextItemPayload,
  ExecutionRiskContextPayload,
} from '../types/execution';

const EXECUTION_ENDPOINT = '/api/ai/execution';
const EXECUTION_CLIENT_TIMEOUT_MS = 40_000;
const EXECUTION_MAX_BODY_BYTES = 32 * 1024;
const EXECUTION_MAX_RESPONSE_BYTES = 256 * 1024;
const MAX_RETRY_AFTER_SECONDS = 3600;
const MAX_IMPACT_USD = 1_000_000_000_000;
const MAX_WEEKS = 520;
const SAFE_ID_PATTERN = /^[A-Za-z0-9._:-]+$/;

const ALLOWED_URGENCIES: ReadonlySet<string> = new Set<UrgencyLevel>([
  'Critical',
  'High',
  'Moderate',
]);
const ALLOWED_LEVELS: ReadonlySet<string> = new Set(['Low', 'Moderate', 'High']);
const ALLOWED_COMPLETENESS: ReadonlySet<string> = new Set(['low', 'moderate', 'high']);
const ALLOWED_ALIGNMENT: ReadonlySet<string> = new Set(['aligned', 'partial', 'at_risk', 'unclear']);
const ALLOWED_BLOCKER_AREAS: ReadonlySet<string> = new Set([
  'Blocker',
  'Schedule Risk',
  'Operational Risk',
  'Information Gap',
  'Outcome Gap',
]);
const ALLOWED_PRIORITIES: ReadonlySet<string> = new Set(['High', 'Moderate', 'Low']);
const ALLOWED_EXECUTION_STATUSES: ReadonlySet<string> = new Set<ExecutionStatus>([
  'On Track',
  'At Risk',
  'Blocked',
  'Completed',
]);
const ALLOWED_RISK_CATEGORIES: ReadonlySet<string> = new Set<RiskItem['category']>([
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
const KNOWN_ERROR_CODES: ReadonlySet<string> = new Set<BrainErrorCode>([
  'INVALID_REQUEST',
  'METHOD_NOT_ALLOWED',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'GEMINI_NOT_CONFIGURED',
  'RATE_LIMITED',
  'AI_TIMEOUT',
  'AI_RATE_LIMITED',
  'AI_INVALID_OUTPUT',
  'AI_SERVICE_ERROR',
]);

const GENERIC_ROLE_WORDS: ReadonlySet<string> = new Set([
  'vp', 'svp', 'evp', 'ceo', 'cfo', 'coo', 'cto', 'cio', 'ciso', 'cmo', 'chro',
  'head', 'lead', 'director', 'manager', 'officer', 'sponsor', 'owner', 'admin',
  'analyst', 'partner', 'executive', 'regional', 'global', 'senior', 'deputy',
  'acting', 'team', 'group', 'unit', 'dept', 'department', 'division', 'office',
  'ops', 'operations', 'support', 'service', 'services', 'finance', 'financial',
  'sales', 'legal', 'risk', 'security', 'compliance', 'governance', 'product',
  'engineering', 'marketing', 'hr', 'it', 'qa', 'supply', 'chain', 'customer',
  'commercial', 'strategy', 'business', 'data', 'analytics', 'desk', 'center',
]);

const LIMITS = {
  caseIdMax: 80,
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

function normalizeText(v: string): string {
  return v.replace(/\r\n/g, '\n').trim();
}

function getUtf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function hasExactKeys(obj: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Object.keys(obj);
  if (keys.length !== expected.length) return false;
  return expected.every((k) => Object.prototype.hasOwnProperty.call(obj, k));
}

function extractSeparatorBaseName(normalizedLower: string): string | null {
  const match = normalizedLower.match(/^([^(\-–—,\/]+?)\s*[(\-–—,\/]/);
  if (!match) return null;
  const base = match[1].replace(/\s+/g, ' ').trim();
  return base.length >= 3 ? base : null;
}

function isDistinctPersonalBaseName(candidate: string): boolean {
  const words = candidate.split(/\s+/).filter(Boolean);
  if (words.length === 0 || words.every((w) => GENERIC_ROLE_WORDS.has(w))) return false;
  return words.length >= 2 || candidate.length >= 5;
}

function buildOwnerMatchTokens(owners: unknown[]): Set<string> {
  const tokens = new Set<string>();
  for (const owner of owners) {
    if (typeof owner !== 'string') continue;
    const full = normalizeText(owner).toLowerCase().replace(/\s+/g, ' ');
    if (full.length > 0) {
      tokens.add(full);
      const baseName = extractSeparatorBaseName(full);
      if (baseName && isDistinctPersonalBaseName(baseName)) tokens.add(baseName);
    }
  }
  return tokens;
}

function matchesOwnerToken(normalizedLower: string, excludeTokens: ReadonlySet<string>): boolean {
  const collapsed = normalizedLower.replace(/\s+/g, ' ');
  if (excludeTokens.has(collapsed)) return true;
  const baseName = extractSeparatorBaseName(collapsed);
  return Boolean(baseName && isDistinctPersonalBaseName(baseName) && excludeTokens.has(baseName));
}

function validateSafeId(
  raw: unknown,
  field: string,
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
  if (trimmed.length < 1 || trimmed.length > maxLen) {
    issues.push({ field, message: `Must be between 1 and ${maxLen} characters.` });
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
  const norm = normalizeText(raw);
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
  const norm = normalizeText(raw);
  if (norm.length > maxLen) {
    issues.push({ field, message: `Must not exceed ${maxLen} characters.` });
    return '';
  }
  return norm;
}

function sanitizeStringArray(
  raw: unknown,
  field: string,
  maxItems: number,
  itemMaxLen: number,
  issues: BrainValidationIssue[],
  excludeTokens?: ReadonlySet<string>
): { values: string[]; excludedCount: number } {
  if (raw === undefined || raw === null) return { values: [], excludedCount: 0 };
  if (!Array.isArray(raw)) {
    issues.push({ field, message: 'Must be an array of strings.' });
    return { values: [], excludedCount: 0 };
  }
  if (raw.length > maxItems * 2) {
    issues.push({ field, message: `Must not contain more than ${maxItems} items.` });
    return { values: [], excludedCount: 0 };
  }

  const values: string[] = [];
  const seen = new Set<string>();
  let excludedCount = 0;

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
    const norm = normalizeText(item);
    if (norm.length === 0) continue;
    const key = norm.toLowerCase();
    if (excludeTokens && matchesOwnerToken(key, excludeTokens)) {
      excludedCount += 1;
      continue;
    }
    if (norm.length > itemMaxLen) {
      issues.push({ field: `${field}[${i}]`, message: `Must not exceed ${itemMaxLen} characters.` });
      continue;
    }
    if (!seen.has(key)) {
      seen.add(key);
      values.push(norm);
    }
  }

  if (values.length > maxItems) {
    issues.push({ field, message: `Must not contain more than ${maxItems} items.` });
    return { values: [], excludedCount };
  }
  return { values, excludedCount };
}

function isRiskScoreInt(value: unknown): value is 1 | 2 | 3 | 4 | 5 {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5;
}

/**
 * Deterministic in-memory signature across every case, decision option, execution item,
 * and linked risk affecting Execution AI evaluation (distinguishing null vs explicit 0).
 */
export function buildExecutionContextSignature(
  activeCase: BusinessCase,
  executionItems: ExecutionItem[],
  options: DecisionOption[],
  risks: RiskItem[]
): string {
  const caseExec = executionItems.filter((ex) => ex.caseId === activeCase.id);
  const caseRisks = risks.filter((r) => r.caseId === activeCase.id);
  const selectedOption = activeCase.selectedOptionId
    ? options.find((o) => o.id === activeCase.selectedOptionId) ?? null
    : null;
  const impactToken =
    activeCase.estimatedImpactUsd === null || activeCase.estimatedImpactUsd === undefined
      ? 'null'
      : activeCase.estimatedImpactUsd === 0
        ? 'zero'
        : String(activeCase.estimatedImpactUsd);

  return JSON.stringify({
    caseId: activeCase.id,
    caseCode: activeCase.code,
    title: activeCase.title,
    businessUnit: activeCase.businessUnit,
    urgency: activeCase.urgency,
    targetHorizon: activeCase.targetHorizon,
    estimatedImpactUsd: impactToken,
    owner: activeCase.owner,
    summaryStatement: activeCase.summaryStatement,
    backgroundContext: activeCase.backgroundContext,
    desiredOutcome: activeCase.desiredOutcome,
    constraints: activeCase.constraints,
    evidenceSources: activeCase.evidenceSources,
    stakeholders: activeCase.stakeholders,
    selectedOptionId: activeCase.selectedOptionId,
    decisionConfirmedAt: activeCase.decisionConfirmedAt,
    decisionRationale: activeCase.decisionRationale,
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
          keyAssumptions: selectedOption.keyAssumptions,
          tradeOffs: selectedOption.tradeOffs,
          firstActions: selectedOption.firstActions,
        }
      : null,
    executionItems: caseExec.map((ex) => ({
      id: ex.id,
      code: ex.code,
      workstream: ex.workstream,
      title: ex.title,
      owner: ex.owner,
      status: ex.status,
      progress: ex.progress === 0 ? 0 : ex.progress,
      dependency: ex.dependency,
      dueDate: ex.dueDate,
      expectedOutcome: ex.expectedOutcome,
    })),
    existingRisks: caseRisks.map((r) => ({
      id: r.id,
      code: r.code,
      title: r.title,
      category: r.category,
      owner: r.owner,
      likelihood: r.likelihood,
      impact: r.impact,
      status: r.status,
      lastReviewed: r.lastReviewed,
      exposureEstimateStatus: r.exposureEstimateStatus ?? 'provided',
      exposureEstimateUsd:
        r.exposureEstimateStatus === 'unestimated'
          ? 'null'
          : r.exposureEstimateUsd === 0
            ? 'zero'
            : String(r.exposureEstimateUsd),
    })),
  });
}

/**
 * Builds a strict allowlist payload for POST /api/ai/execution scoped strictly to activeCase.
 * Strips all owner fields and excludes stakeholders matching owner names.
 */
export function buildExecutionRequestFromCase(
  activeCase: BusinessCase,
  executionItems: ExecutionItem[],
  options: DecisionOption[],
  risks: RiskItem[]
): ExecutionBuildResult {
  const issues: BrainValidationIssue[] = [];

  const caseId = validateSafeId(activeCase.id, 'caseId', LIMITS.caseIdMax, issues);
  const caseCode = validateSafeId(activeCase.code, 'caseCode', LIMITS.caseCodeMax, issues);
  const title = validateRequiredString(activeCase.title, 'problem.title', LIMITS.titleMax, issues);
  const businessUnit = validateRequiredString(
    activeCase.businessUnit,
    'problem.businessUnit',
    LIMITS.businessUnitMax,
    issues
  );
  let urgency: UrgencyLevel = 'Moderate';
  if (typeof activeCase.urgency !== 'string' || !ALLOWED_URGENCIES.has(activeCase.urgency)) {
    issues.push({ field: 'problem.urgency', message: 'Must be one of: Critical, High, Moderate.' });
  } else {
    urgency = activeCase.urgency;
  }
  const targetHorizon = validateRequiredString(
    activeCase.targetHorizon,
    'problem.targetHorizon',
    LIMITS.targetHorizonMax,
    issues
  );

  let estimatedImpactUsd: number | null = null;
  const rawImpact: unknown = activeCase.estimatedImpactUsd;
  if (rawImpact === null || rawImpact === undefined) {
    estimatedImpactUsd = null;
  } else if (
    typeof rawImpact !== 'number' ||
    !Number.isFinite(rawImpact) ||
    rawImpact < 0 ||
    rawImpact > MAX_IMPACT_USD
  ) {
    issues.push({ field: 'problem.estimatedImpactUsd', message: 'Must be null or a finite non-negative number.' });
  } else {
    estimatedImpactUsd = rawImpact === 0 ? 0 : rawImpact;
  }

  const summaryStatement = validateRequiredString(
    activeCase.summaryStatement,
    'problem.summaryStatement',
    LIMITS.summaryStatementMax,
    issues
  );
  const backgroundContext = validateOptionalString(
    activeCase.backgroundContext,
    'problem.backgroundContext',
    LIMITS.backgroundContextMax,
    issues
  );
  const desiredOutcome = validateRequiredString(
    activeCase.desiredOutcome,
    'problem.desiredOutcome',
    LIMITS.desiredOutcomeMax,
    issues
  );
  const constraints = sanitizeStringArray(
    activeCase.constraints,
    'problem.constraints',
    LIMITS.constraintsMaxItems,
    LIMITS.constraintsItemMax,
    issues
  );

  const caseExec = executionItems.filter((ex) => ex.caseId === activeCase.id);
  const caseRisks = risks.filter((r) => r.caseId === activeCase.id);

  const ownerTokens = buildOwnerMatchTokens([
    activeCase.owner,
    ...caseExec.map((ex) => ex.owner),
    ...caseRisks.map((r) => r.owner),
  ]);
  const stakeholders = sanitizeStringArray(
    activeCase.stakeholders,
    'problem.stakeholders',
    LIMITS.stakeholdersMaxItems,
    LIMITS.stakeholdersItemMax,
    issues,
    ownerTokens
  );
  const evidenceSources = sanitizeStringArray(
    activeCase.evidenceSources,
    'problem.evidenceSources',
    LIMITS.evidenceSourcesMaxItems,
    LIMITS.evidenceSourcesItemMax,
    issues
  );

  let selectedOption: DecisionOption | null = null;
  const rawSelected = activeCase.selectedOptionId
    ? options.find((o) => o.id === activeCase.selectedOptionId) ?? null
    : null;
  if (rawSelected) {
    const id = validateSafeId(rawSelected.id, 'selectedOption.id', LIMITS.optionIdMax, issues);
    const label = validateRequiredString(rawSelected.label, 'selectedOption.label', LIMITS.optionLabelMax, issues);
    const summary = validateRequiredString(rawSelected.summary, 'selectedOption.summary', LIMITS.optionSummaryMax, issues);
    const estimatedCostUsd =
      typeof rawSelected.estimatedCostUsd === 'number' && Number.isFinite(rawSelected.estimatedCostUsd) && rawSelected.estimatedCostUsd >= 0 && rawSelected.estimatedCostUsd <= MAX_IMPACT_USD
        ? (rawSelected.estimatedCostUsd === 0 ? 0 : rawSelected.estimatedCostUsd)
        : (issues.push({ field: 'selectedOption.estimatedCostUsd', message: 'Must be a finite non-negative number.' }), 0);
    const projectedValueUsd =
      typeof rawSelected.projectedValueUsd === 'number' && Number.isFinite(rawSelected.projectedValueUsd) && rawSelected.projectedValueUsd >= 0 && rawSelected.projectedValueUsd <= MAX_IMPACT_USD
        ? (rawSelected.projectedValueUsd === 0 ? 0 : rawSelected.projectedValueUsd)
        : (issues.push({ field: 'selectedOption.projectedValueUsd', message: 'Must be a finite non-negative number.' }), 0);
    const timeToValueWeeks =
      typeof rawSelected.timeToValueWeeks === 'number' && Number.isFinite(rawSelected.timeToValueWeeks) && rawSelected.timeToValueWeeks >= 0 && rawSelected.timeToValueWeeks <= MAX_WEEKS
        ? (rawSelected.timeToValueWeeks === 0 ? 0 : rawSelected.timeToValueWeeks)
        : (issues.push({ field: 'selectedOption.timeToValueWeeks', message: 'Must be a finite non-negative number.' }), 0);
    const riskExposure = ALLOWED_LEVELS.has(rawSelected.riskExposure)
      ? rawSelected.riskExposure
      : (issues.push({ field: 'selectedOption.riskExposure', message: 'Must be Low, Moderate, or High.' }), 'Moderate');
    const resourceDemand = ALLOWED_LEVELS.has(rawSelected.resourceDemand)
      ? rawSelected.resourceDemand
      : (issues.push({ field: 'selectedOption.resourceDemand', message: 'Must be Low, Moderate, or High.' }), 'Moderate');
    const strategicFit =
      typeof rawSelected.strategicFit === 'number' && Number.isFinite(rawSelected.strategicFit) && rawSelected.strategicFit >= 0 && rawSelected.strategicFit <= 100
        ? (rawSelected.strategicFit === 0 ? 0 : rawSelected.strategicFit)
        : (issues.push({ field: 'selectedOption.strategicFit', message: 'Must be between 0 and 100.' }), 0);
    const keyAssumptions = sanitizeStringArray(rawSelected.keyAssumptions, 'selectedOption.keyAssumptions', LIMITS.optionListMaxItems, LIMITS.optionListItemMax, issues);
    const tradeOffs = sanitizeStringArray(rawSelected.tradeOffs, 'selectedOption.tradeOffs', LIMITS.optionListMaxItems, LIMITS.optionListItemMax, issues);
    const firstActions = sanitizeStringArray(rawSelected.firstActions, 'selectedOption.firstActions', LIMITS.optionListMaxItems, LIMITS.optionListItemMax, issues);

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
      keyAssumptions: keyAssumptions.values,
      tradeOffs: tradeOffs.values,
      firstActions: firstActions.values,
    };
  }

  const sanitizedExecution: ExecutionContextItemPayload[] = [];
  if (caseExec.length > LIMITS.executionItemsMax) {
    issues.push({
      field: 'executionItems',
      message: `At most ${LIMITS.executionItemsMax} execution items per case can be analyzed at once.`,
    });
  } else {
    const seenExecIds = new Set<string>();
    const seenExecCodes = new Set<string>();
    for (let i = 0; i < caseExec.length; i += 1) {
      const ex = caseExec[i];
      const prefix = `executionItems[${i}]`;
      const id = validateSafeId(ex.id, `${prefix}.id`, LIMITS.execIdMax, issues);
      if (id) {
        if (seenExecIds.has(id)) issues.push({ field: `${prefix}.id`, message: 'Duplicate execution item id.' });
        seenExecIds.add(id);
      }
      const code = validateSafeId(ex.code, `${prefix}.code`, LIMITS.execCodeMax, issues);
      if (code) {
        const key = code.toLowerCase();
        if (seenExecCodes.has(key)) issues.push({ field: `${prefix}.code`, message: 'Duplicate execution item code.' });
        seenExecCodes.add(key);
      }
      const workstream = validateRequiredString(ex.workstream, `${prefix}.workstream`, LIMITS.execWorkstreamMax, issues);
      const eTitle = validateRequiredString(ex.title, `${prefix}.title`, LIMITS.execTitleMax, issues);
      const status = ALLOWED_EXECUTION_STATUSES.has(ex.status)
        ? ex.status
        : (issues.push({ field: `${prefix}.status`, message: 'Invalid execution status.' }), 'On Track');
      const progress =
        typeof ex.progress === 'number' && Number.isFinite(ex.progress) && ex.progress >= 0 && ex.progress <= 100
          ? (ex.progress === 0 ? 0 : ex.progress)
          : (issues.push({ field: `${prefix}.progress`, message: 'Must be between 0 and 100.' }), 0);
      const dependency = validateOptionalString(ex.dependency, `${prefix}.dependency`, LIMITS.execDependencyMax, issues);
      const dueDate = validateOptionalString(ex.dueDate, `${prefix}.dueDate`, LIMITS.execDueDateMax, issues);
      const expectedOutcome = validateOptionalString(
        ex.expectedOutcome,
        `${prefix}.expectedOutcome`,
        LIMITS.execExpectedOutcomeMax,
        issues
      );

      sanitizedExecution.push({
        id,
        code,
        workstream,
        title: eTitle,
        status,
        progress,
        dependency,
        dueDate,
        expectedOutcome,
      });
    }
  }

  const sanitizedRisks: ExecutionRiskContextPayload[] = [];
  if (caseRisks.length > LIMITS.existingRisksMax) {
    issues.push({
      field: 'existingRisks',
      message: `At most ${LIMITS.existingRisksMax} risk items per case can be included.`,
    });
  } else {
    const seenRiskIds = new Set<string>();
    const seenRiskCodes = new Set<string>();
    for (let i = 0; i < caseRisks.length; i += 1) {
      const r = caseRisks[i];
      const prefix = `existingRisks[${i}]`;
      const id = validateSafeId(r.id, `${prefix}.id`, LIMITS.riskIdMax, issues);
      if (id) {
        if (seenRiskIds.has(id)) issues.push({ field: `${prefix}.id`, message: 'Duplicate risk id.' });
        seenRiskIds.add(id);
      }
      const code = validateSafeId(r.code, `${prefix}.code`, LIMITS.riskCodeMax, issues);
      if (code) {
        const key = code.toLowerCase();
        if (seenRiskCodes.has(key)) issues.push({ field: `${prefix}.code`, message: 'Duplicate risk code.' });
        seenRiskCodes.add(key);
      }
      const rTitle = validateRequiredString(r.title, `${prefix}.title`, LIMITS.riskTitleMax, issues);
      const category = ALLOWED_RISK_CATEGORIES.has(r.category)
        ? r.category
        : (issues.push({ field: `${prefix}.category`, message: 'Invalid risk category.' }), 'Operational');
      const likelihood = isRiskScoreInt(r.likelihood)
        ? r.likelihood
        : (issues.push({ field: `${prefix}.likelihood`, message: 'Must be an integer between 1 and 5.' }), 1);
      const impact = isRiskScoreInt(r.impact)
        ? r.impact
        : (issues.push({ field: `${prefix}.impact`, message: 'Must be an integer between 1 and 5.' }), 1);
      const status = ALLOWED_RISK_STATUSES.has(r.status)
        ? r.status
        : (issues.push({ field: `${prefix}.status`, message: 'Invalid risk status.' }), 'Open');
      let exposureEstimateUsd: number | null = null;
      if (r.exposureEstimateStatus === 'unestimated') {
        exposureEstimateUsd = null;
      } else if (r.exposureEstimateStatus !== undefined && r.exposureEstimateStatus !== 'provided') {
        issues.push({ field: `${prefix}.exposureEstimateStatus`, message: 'Invalid exposure estimate status.' });
      } else if (
        typeof r.exposureEstimateUsd === 'number' &&
        Number.isFinite(r.exposureEstimateUsd) &&
        r.exposureEstimateUsd >= 0 &&
        r.exposureEstimateUsd <= MAX_IMPACT_USD
      ) {
        exposureEstimateUsd = r.exposureEstimateUsd === 0 ? 0 : r.exposureEstimateUsd;
      } else {
        issues.push({ field: `${prefix}.exposureEstimateUsd`, message: 'Must be a finite non-negative number.' });
      }

      sanitizedRisks.push({
        id,
        code,
        title: rTitle,
        category,
        likelihood,
        impact,
        status,
        exposureEstimateUsd,
      });
    }
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }

  const payload: ExecutionAnalysisRequest = {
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
      constraints: constraints.values,
      stakeholders: stakeholders.values,
      evidenceSources: evidenceSources.values,
    },
    selectedOption,
    executionItems: sanitizedExecution,
    existingRisks: sanitizedRisks,
  };

  if (getUtf8ByteLength(JSON.stringify(payload)) > EXECUTION_MAX_BODY_BYTES) {
    return {
      ok: false,
      issues: [{ field: 'body', message: 'Execution analysis payload exceeds the 32 KB limit.' }],
    };
  }

  return {
    ok: true,
    payload,
    omittedStakeholdersCount: stakeholders.excludedCount,
  };
}

function isJsonContentType(headerValue: string | null): boolean {
  if (!headerValue) return false;
  return (headerValue.split(';')[0]?.trim().toLowerCase() ?? '') === 'application/json';
}

function parseRetryAfterHeader(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (/^\d+$/.test(trimmed)) {
    const secs = Number(trimmed);
    return Number.isFinite(secs) && secs >= 0 ? Math.min(secs, MAX_RETRY_AFTER_SECONDS) : null;
  }
  const parsedMs = Date.parse(trimmed);
  if (Number.isFinite(parsedMs)) {
    const diffSecs = Math.ceil((parsedMs - Date.now()) / 1000);
    return diffSecs <= 0 ? 0 : Math.min(diffSecs, MAX_RETRY_AFTER_SECONDS);
  }
  return null;
}

async function readBoundedResponseText(
  response: Response,
  maxBytes: number
): Promise<{ ok: true; text: string } | { ok: false; reason: 'TOO_LARGE' | 'READ_ERROR' }> {
  const lenHeader = response.headers.get('Content-Length');
  if (lenHeader && /^\d+$/.test(lenHeader.trim())) {
    const declared = Number(lenHeader.trim());
    if (Number.isFinite(declared) && declared > maxBytes) {
      try { await response.body?.cancel(); } catch { /* ignore */ }
      return { ok: false, reason: 'TOO_LARGE' };
    }
  }
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > maxBytes) {
            try { await reader.cancel(); } catch { /* ignore */ }
            return { ok: false, reason: 'TOO_LARGE' };
          }
          chunks.push(value);
        }
      }
    } catch {
      return { ok: false, reason: 'READ_ERROR' };
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { ok: true, text: new TextDecoder('utf-8').decode(merged) };
  }
  try {
    const text = await response.text();
    if (getUtf8ByteLength(text) > maxBytes) return { ok: false, reason: 'TOO_LARGE' };
    return { ok: true, text };
  } catch {
    return { ok: false, reason: 'READ_ERROR' };
  }
}

function isValidStringArray(arr: unknown): boolean {
  return Array.isArray(arr) && arr.every(isNonEmptyString);
}

export function isValidExecutionSuccessPayload(
  body: unknown,
  expectedRequest: ExecutionAnalysisRequest
): body is ExecutionAnalysisResponse {
  const expectedExecById = new Map(expectedRequest.executionItems.map((e) => [e.id, e]));
  const allowedCodes = new Set([
    ...expectedRequest.executionItems.map((e) => e.code.toUpperCase()),
    ...expectedRequest.existingRisks.map((r) => r.code.toUpperCase()),
  ]);

  if (
    !isPlainRecord(body) ||
    !hasExactKeys(body, [
      'analysisMeta',
      'verifiedInputs',
      'executionSummary',
      'taskAssessments',
      'dependencyObservations',
      'blockersAndGaps',
      'suggestedNextActions',
      'missingEvidence',
      'clarifyingQuestions',
      'limitations',
    ])
  ) {
    return false;
  }

  const meta = body.analysisMeta;
  if (
    !isPlainRecord(meta) ||
    !hasExactKeys(meta, [
      'status',
      'requestId',
      'caseId',
      'caseCode',
      'timestamp',
      'model',
      'modelAvailabilityStatus',
      'inputCompleteness',
      'evidenceAccessNote',
      'autoSaved',
      'autoModifiedTasks',
    ]) ||
    meta.status !== 'draft_advisory' ||
    meta.autoSaved !== false ||
    meta.autoModifiedTasks !== false ||
    meta.caseId !== expectedRequest.caseId ||
    meta.caseCode !== expectedRequest.caseCode ||
    !isNonEmptyString(meta.requestId) ||
    !isNonEmptyString(meta.timestamp) ||
    !Number.isFinite(Date.parse(meta.timestamp)) ||
    !isNonEmptyString(meta.model) ||
    (meta.modelAvailabilityStatus !== 'provisional' && meta.modelAvailabilityStatus !== 'verified') ||
    typeof meta.evidenceAccessNote !== 'string'
  ) {
    return false;
  }

  const comp = meta.inputCompleteness;
  if (
    !isPlainRecord(comp) ||
    !hasExactKeys(comp, ['level', 'basis', 'meaningNote']) ||
    typeof comp.level !== 'string' ||
    !ALLOWED_COMPLETENESS.has(comp.level) ||
    !isNonEmptyString(comp.basis) ||
    typeof comp.meaningNote !== 'string'
  ) {
    return false;
  }

  const expectedTotal = expectedRequest.executionItems.length;
  const expectedCompleted = expectedRequest.executionItems.filter((e) => e.status === 'Completed').length;
  const expectedOnTrack = expectedRequest.executionItems.filter((e) => e.status === 'On Track').length;
  const expectedAtRisk = expectedRequest.executionItems.filter((e) => e.status === 'At Risk').length;
  const expectedBlocked = expectedRequest.executionItems.filter((e) => e.status === 'Blocked').length;
  const expectedAvg =
    expectedTotal === 0
      ? null
      : Math.round(
          expectedRequest.executionItems.reduce((sum, e) => sum + e.progress, 0) / expectedTotal
        );

  const vi = body.verifiedInputs;
  if (
    !isPlainRecord(vi) ||
    !hasExactKeys(vi, [
      'classification',
      'problemTitle',
      'desiredOutcome',
      'impactValueStatus',
      'suppliedImpactUsd',
      'selectedOptionLabel',
      'totalTasksCount',
      'completedCount',
      'onTrackCount',
      'atRiskCount',
      'blockedCount',
      'averageProgressPercent',
      'existingRisksCount',
      'constraintsCount',
      'evidenceLabelsCount',
    ]) ||
    vi.classification !== 'verified_input' ||
    vi.problemTitle !== expectedRequest.problem.title ||
    vi.desiredOutcome !== expectedRequest.problem.desiredOutcome ||
    vi.selectedOptionLabel !== (expectedRequest.selectedOption?.label ?? null) ||
    vi.totalTasksCount !== expectedTotal ||
    vi.completedCount !== expectedCompleted ||
    vi.onTrackCount !== expectedOnTrack ||
    vi.atRiskCount !== expectedAtRisk ||
    vi.blockedCount !== expectedBlocked ||
    (expectedAvg === null
      ? vi.averageProgressPercent !== null
      : expectedAvg === 0
        ? !Object.is(vi.averageProgressPercent, 0)
        : vi.averageProgressPercent !== expectedAvg) ||
    vi.existingRisksCount !== expectedRequest.existingRisks.length ||
    vi.constraintsCount !== expectedRequest.problem.constraints.length ||
    vi.evidenceLabelsCount !== expectedRequest.problem.evidenceSources.length
  ) {
    return false;
  }

  const expectedImpact = expectedRequest.problem.estimatedImpactUsd;
  if (expectedImpact === null) {
    if (vi.impactValueStatus !== 'not_provided' || vi.suppliedImpactUsd !== null) return false;
  } else if (expectedImpact === 0) {
    if (vi.impactValueStatus !== 'provided_zero' || !Object.is(vi.suppliedImpactUsd, 0)) return false;
  } else if (
    vi.impactValueStatus !== 'provided_positive' ||
    typeof vi.suppliedImpactUsd !== 'number' ||
    vi.suppliedImpactUsd !== expectedImpact
  ) {
    return false;
  }

  const summary = body.executionSummary;
  if (
    !isPlainRecord(summary) ||
    !hasExactKeys(summary, ['classification', 'note']) ||
    summary.classification !== 'ai_hypothesis' ||
    !isNonEmptyString(summary.note)
  ) {
    return false;
  }

  if (
    !Array.isArray(body.taskAssessments) ||
    body.taskAssessments.length !== expectedExecById.size
  ) {
    return false;
  }
  const seenExecIds = new Set<string>();
  for (const t of body.taskAssessments) {
    if (
      !isPlainRecord(t) ||
      !hasExactKeys(t, [
        'executionItemId',
        'code',
        'workstream',
        'title',
        'currentStatus',
        'currentProgress',
        'dueDate',
        'dependency',
        'expectedOutcome',
        'classification',
        'outcomeAlignmentAssessment',
        'progressVsOutcomeNote',
        'clarityGaps',
        'blockerOrRiskNote',
        'suggestedAdjustment',
      ]) ||
      t.classification !== 'ai_hypothesis' ||
      typeof t.executionItemId !== 'string' ||
      !expectedExecById.has(t.executionItemId) ||
      seenExecIds.has(t.executionItemId) ||
      typeof t.outcomeAlignmentAssessment !== 'string' ||
      !ALLOWED_ALIGNMENT.has(t.outcomeAlignmentAssessment) ||
      !isNonEmptyString(t.progressVsOutcomeNote) ||
      !isValidStringArray(t.clarityGaps) ||
      !isNonEmptyString(t.blockerOrRiskNote) ||
      !isNonEmptyString(t.suggestedAdjustment)
    ) {
      return false;
    }
    const exp = expectedExecById.get(t.executionItemId)!;
    if (
      t.code !== exp.code ||
      t.workstream !== exp.workstream ||
      t.title !== exp.title ||
      t.currentStatus !== exp.status ||
      t.currentProgress !== exp.progress ||
      t.dueDate !== exp.dueDate ||
      t.dependency !== exp.dependency ||
      t.expectedOutcome !== exp.expectedOutcome
    ) {
      return false;
    }
    seenExecIds.add(t.executionItemId);
  }

  if (
    !Array.isArray(body.dependencyObservations) ||
    !body.dependencyObservations.every(
      (d) =>
        isPlainRecord(d) &&
        hasExactKeys(d, ['classification', 'observation', 'affectedCodes', 'sequencingNote']) &&
        d.classification === 'ai_hypothesis' &&
        isNonEmptyString(d.observation) &&
        isNonEmptyString(d.sequencingNote) &&
        Array.isArray(d.affectedCodes) &&
        (expectedRequest.executionItems.length === 0 || d.affectedCodes.length >= 1) &&
        d.affectedCodes.every((c) => typeof c === 'string' && allowedCodes.has(c.toUpperCase()))
    )
  ) {
    return false;
  }

  if (
    !Array.isArray(body.blockersAndGaps) ||
    !body.blockersAndGaps.every(
      (b) =>
        isPlainRecord(b) &&
        hasExactKeys(b, ['classification', 'area', 'severity', 'description', 'relatedCodes']) &&
        b.classification === 'ai_hypothesis' &&
        typeof b.area === 'string' &&
        ALLOWED_BLOCKER_AREAS.has(b.area) &&
        typeof b.severity === 'string' &&
        ALLOWED_PRIORITIES.has(b.severity) &&
        isNonEmptyString(b.description) &&
        Array.isArray(b.relatedCodes) &&
        (expectedRequest.executionItems.length === 0 || b.relatedCodes.length >= 1) &&
        b.relatedCodes.every((c) => typeof c === 'string' && allowedCodes.has(c.toUpperCase()))
    )
  ) {
    return false;
  }

  if (!Array.isArray(body.suggestedNextActions) || body.suggestedNextActions.length > 6) {
    return false;
  }
  const seenSuggestionIds = new Set<string>();
  for (const s of body.suggestedNextActions) {
    if (
      !isPlainRecord(s) ||
      !hasExactKeys(s, [
        'suggestionId',
        'classification',
        'priority',
        'workstream',
        'title',
        'dependency',
        'expectedOutcome',
        'rationale',
        'groundingNote',
      ]) ||
      s.classification !== 'suggested_addition' ||
      !isNonEmptyString(s.suggestionId) ||
      seenSuggestionIds.has(s.suggestionId) ||
      typeof s.priority !== 'string' ||
      !ALLOWED_PRIORITIES.has(s.priority) ||
      !isNonEmptyString(s.workstream) ||
      !isNonEmptyString(s.title) ||
      !isNonEmptyString(s.dependency) ||
      !isNonEmptyString(s.expectedOutcome) ||
      !isNonEmptyString(s.rationale) ||
      !isNonEmptyString(s.groundingNote)
    ) {
      return false;
    }
    seenSuggestionIds.add(s.suggestionId);
  }

  if (
    !Array.isArray(body.missingEvidence) ||
    !body.missingEvidence.every(
      (item) =>
        isPlainRecord(item) &&
        hasExactKeys(item, ['classification', 'gap', 'whyItMatters']) &&
        item.classification === 'suggested_addition' &&
        isNonEmptyString(item.gap) &&
        isNonEmptyString(item.whyItMatters)
    )
  ) {
    return false;
  }

  if (
    !Array.isArray(body.clarifyingQuestions) ||
    !body.clarifyingQuestions.every(
      (item) =>
        isPlainRecord(item) &&
        hasExactKeys(item, ['classification', 'question', 'purpose']) &&
        item.classification === 'suggested_addition' &&
        isNonEmptyString(item.question) &&
        isNonEmptyString(item.purpose)
    )
  ) {
    return false;
  }

  if (!Array.isArray(body.limitations) || body.limitations.length === 0 || !body.limitations.every(isNonEmptyString)) {
    return false;
  }

  return true;
}

function parseDetails(raw: unknown): BrainValidationIssue[] {
  if (!Array.isArray(raw)) return [];
  const out: BrainValidationIssue[] = [];
  for (const entry of raw) {
    if (out.length >= 25) break;
    if (isPlainRecord(entry) && typeof entry.field === 'string' && typeof entry.message === 'string') {
      out.push({
        field: entry.field.slice(0, 120),
        message: entry.message.slice(0, 300),
      });
    }
  }
  return out;
}

export interface AnalyseExecutionOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  prepared?: ExecutionBuildResult;
}

/**
 * Calls same-origin POST /api/ai/execution for the active business case context.
 * Returns structured advisory results only — never mocks fallback AI output,
 * and never auto-creates, edits, deletes, or completes execution items.
 */
export async function analyseExecutionWithAI(
  activeCase: BusinessCase,
  executionItems: ExecutionItem[],
  options: DecisionOption[],
  risks: RiskItem[],
  config: AnalyseExecutionOptions = {}
): Promise<ExecutionApiResult> {
  const built =
    config.prepared ?? buildExecutionRequestFromCase(activeCase, executionItems, options, risks);
  if (!built.ok) {
    return {
      ok: false,
      status: null,
      code: 'CLIENT_VALIDATION_FAILED',
      message: 'This execution context could not be sent for analysis. Please review the highlighted fields.',
      requestId: null,
      retryable: false,
      retryAfterSeconds: null,
      details: built.issues,
    };
  }

  const fetchFn = config.fetchImpl ?? globalThis.fetch;
  const timeoutMs = config.timeoutMs ?? EXECUTION_CLIENT_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (config.signal) {
    if (config.signal.aborted) {
      return {
        ok: false,
        status: null,
        code: 'REQUEST_CANCELLED',
        message: 'Execution analysis request was cancelled.',
        requestId: null,
        retryable: false,
        retryAfterSeconds: null,
        details: [],
      };
    }
    config.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetchFn(EXECUTION_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(built.payload),
      signal: controller.signal,
    });

    const retryAfterSeconds = parseRetryAfterHeader(response.headers.get('Retry-After'));

    let parsedBody: unknown = null;
    if (isJsonContentType(response.headers.get('Content-Type'))) {
      const readRes = await readBoundedResponseText(response, EXECUTION_MAX_RESPONSE_BYTES);
      if (!readRes.ok) {
        if (controller.signal.aborted) throw new Error('Aborted');
        return {
          ok: false,
          status: response.status,
          code: 'INVALID_SERVER_RESPONSE',
          message:
            readRes.reason === 'TOO_LARGE'
              ? 'The server returned an oversized execution analysis response.'
              : 'The server response could not be read.',
          requestId: null,
          retryable: readRes.reason !== 'TOO_LARGE',
          retryAfterSeconds: readRes.reason === 'TOO_LARGE' ? null : retryAfterSeconds,
          details: [],
        };
      }
      try {
        parsedBody = JSON.parse(readRes.text);
      } catch {
        parsedBody = null;
      }
    }

    if (response.ok) {
      if (!isValidExecutionSuccessPayload(parsedBody, built.payload)) {
        const maybeRequestId =
          isPlainRecord(parsedBody) &&
          isPlainRecord(parsedBody.analysisMeta) &&
          isNonEmptyString(parsedBody.analysisMeta.requestId)
            ? parsedBody.analysisMeta.requestId.trim()
            : null;
        return {
          ok: false,
          status: response.status,
          code: 'INVALID_SERVER_RESPONSE',
          message:
            parsedBody === null
              ? 'The server returned a non-JSON response. Please confirm the HANOZEN backend is running and try again.'
              : 'The server returned an unexpected execution analysis format that did not match the active workspace context.',
          requestId: maybeRequestId,
          retryable: true,
          retryAfterSeconds: null,
          details: [],
        };
      }
      return {
        ok: true,
        data: parsedBody,
        omittedStakeholdersCount: built.omittedStakeholdersCount,
      };
    }

    if (isPlainRecord(parsedBody) && isPlainRecord(parsedBody.error)) {
      const errObj = parsedBody.error;
      const code =
        typeof errObj.code === 'string' && KNOWN_ERROR_CODES.has(errObj.code)
          ? (errObj.code as BrainErrorCode)
          : 'AI_SERVICE_ERROR';
      const message = isNonEmptyString(errObj.message)
        ? errObj.message.trim()
        : 'The execution analysis request could not be completed.';
      const requestId = isNonEmptyString(errObj.requestId) ? errObj.requestId.trim() : null;
      const retryable = typeof errObj.retryable === 'boolean' ? errObj.retryable : response.status >= 500;
      return {
        ok: false,
        status: response.status,
        code,
        message,
        requestId,
        retryable,
        retryAfterSeconds,
        details: parseDetails(errObj.details),
      };
    }

    return {
      ok: false,
      status: response.status,
      code: 'INVALID_SERVER_RESPONSE',
      message: `Unexpected server response (HTTP ${response.status}). Confirm the Express backend is running and try again.`,
      requestId: null,
      retryable: response.status >= 500 || response.status === 429,
      retryAfterSeconds,
      details: [],
    };
  } catch {
    if (timedOut) {
      return {
        ok: false,
        status: null,
        code: 'CLIENT_TIMEOUT',
        message: 'Execution analysis timed out before the server responded. Please try again later.',
        requestId: null,
        retryable: true,
        retryAfterSeconds: null,
        details: [],
      };
    }
    if (controller.signal.aborted) {
      return {
        ok: false,
        status: null,
        code: 'REQUEST_CANCELLED',
        message: 'Execution analysis request was cancelled.',
        requestId: null,
        retryable: false,
        retryAfterSeconds: null,
        details: [],
      };
    }
    return {
      ok: false,
      status: null,
      code: 'NETWORK_ERROR',
      message: 'Unable to reach the execution analysis service. Check your connection and confirm the backend is running.',
      requestId: null,
      retryable: true,
      retryAfterSeconds: null,
      details: [],
    };
  } finally {
    clearTimeout(timer);
    if (config.signal) {
      config.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

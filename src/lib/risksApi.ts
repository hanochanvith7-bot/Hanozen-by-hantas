import { computeSeverity } from '../data/sampleData';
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
  RiskAnalysisRequest,
  RiskAnalysisResponse,
  RiskApiResult,
  RiskBuildResult,
  RiskCategory,
  RiskContextItemPayload,
  RiskExecutionContextPayload,
  RiskScore,
} from '../types/risks';

const RISKS_ENDPOINT = '/api/ai/risks';
const RISKS_CLIENT_TIMEOUT_MS = 40_000;
const RISKS_MAX_BODY_BYTES = 32 * 1024;
const RISKS_MAX_RESPONSE_BYTES = 256 * 1024;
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
const ALLOWED_EXECUTION_STATUSES: ReadonlySet<string> = new Set<ExecutionStatus>([
  'On Track',
  'At Risk',
  'Blocked',
  'Completed',
]);
const ALLOWED_SEVERITIES: ReadonlySet<string> = new Set([
  'Critical',
  'High',
  'Moderate',
  'Low',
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

function isRiskScoreInt(value: unknown): value is RiskScore {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5;
}

/**
 * Builds a deterministic signature over every case, confirmed option, existing risk,
 * and execution item affecting Risk AI evaluation (distinguishing null from 0 impact).
 * Used strictly in-memory for stale-draft invalidation (never logged).
 */
export function buildRiskContextSignature(
  activeCase: BusinessCase,
  risks: RiskItem[],
  options: DecisionOption[],
  executionItems: ExecutionItem[]
): string {
  const caseRisks = risks.filter((r) => r.caseId === activeCase.id);
  const caseExec = executionItems.filter((ex) => ex.caseId === activeCase.id);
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
      description: r.description,
      mitigationPlan: r.mitigationPlan,
    })),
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
  });
}

/**
 * Builds a strict allowlist request for POST /api/ai/risks scoped strictly to activeCase.
 * Excludes all owner fields and strips owner names matching stakeholders.
 * Preserves estimatedImpactUsd === 0 distinct from null.
 */
export function buildRiskRequestFromCase(
  activeCase: BusinessCase,
  risks: RiskItem[],
  options: DecisionOption[],
  executionItems: ExecutionItem[]
): RiskBuildResult {
  const issues: BrainValidationIssue[] = [];

  const caseId = validateSafeId(activeCase.id, 'caseId', LIMITS.caseIdMin, LIMITS.caseIdMax, issues);
  const caseCode = validateSafeId(activeCase.code, 'caseCode', LIMITS.caseCodeMin, LIMITS.caseCodeMax, issues);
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

  const caseRisks = risks.filter((r) => r.caseId === activeCase.id);
  const caseExec = executionItems.filter((ex) => ex.caseId === activeCase.id);

  const ownerTokens = buildOwnerMatchTokens([
    activeCase.owner,
    ...caseRisks.map((r) => r.owner),
    ...caseExec.map((ex) => ex.owner),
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

  // Optional confirmed decision option
  let selectedOption: DecisionOption | null = null;
  const rawSelected = activeCase.selectedOptionId
    ? options.find((o) => o.id === activeCase.selectedOptionId) ?? null
    : null;
  if (rawSelected) {
    const id = validateSafeId(rawSelected.id, 'selectedOption.id', 1, LIMITS.optionIdMax, issues);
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

  // Existing risks scoped strictly to activeCase (capped at 20)
  const sanitizedRisks: RiskContextItemPayload[] = [];
  if (caseRisks.length > LIMITS.existingRisksMax) {
    issues.push({
      field: 'existingRisks',
      message: `At most ${LIMITS.existingRisksMax} risks per case can be analyzed at once.`,
    });
  } else {
    const seenRiskIds = new Set<string>();
    const seenRiskCodes = new Set<string>();
    for (let i = 0; i < caseRisks.length; i += 1) {
      const r = caseRisks[i];
      const prefix = `existingRisks[${i}]`;
      const id = validateSafeId(r.id, `${prefix}.id`, 1, LIMITS.riskIdMax, issues);
      if (id) {
        if (seenRiskIds.has(id)) issues.push({ field: `${prefix}.id`, message: 'Duplicate risk id.' });
        seenRiskIds.add(id);
      }
      const code = validateSafeId(r.code, `${prefix}.code`, 1, LIMITS.riskCodeMax, issues);
      if (code) {
        const codeKey = code.toLowerCase();
        if (seenRiskCodes.has(codeKey)) issues.push({ field: `${prefix}.code`, message: 'Duplicate risk code.' });
        seenRiskCodes.add(codeKey);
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
      } else if (
        r.exposureEstimateStatus !== undefined &&
        r.exposureEstimateStatus !== 'provided'
      ) {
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
      const description = validateOptionalString(r.description, `${prefix}.description`, LIMITS.riskDescriptionMax, issues);
      const mitigationPlan = validateOptionalString(r.mitigationPlan, `${prefix}.mitigationPlan`, LIMITS.riskMitigationMax, issues);

      sanitizedRisks.push({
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

  // Execution items scoped strictly to activeCase (capped at 20, owner omitted)
  const sanitizedExecution: RiskExecutionContextPayload[] = [];
  if (caseExec.length > LIMITS.executionItemsMax) {
    issues.push({
      field: 'executionItems',
      message: `At most ${LIMITS.executionItemsMax} execution items per case can be included.`,
    });
  } else {
    const seenExecIds = new Set<string>();
    const seenExecCodes = new Set<string>();
    for (let i = 0; i < caseExec.length; i += 1) {
      const ex = caseExec[i];
      const prefix = `executionItems[${i}]`;
      const id = validateSafeId(ex.id, `${prefix}.id`, 1, LIMITS.execIdMax, issues);
      if (id) {
        if (seenExecIds.has(id)) issues.push({ field: `${prefix}.id`, message: 'Duplicate execution item id.' });
        seenExecIds.add(id);
      }
      const code = validateSafeId(ex.code, `${prefix}.code`, 1, LIMITS.execCodeMax, issues);
      if (code) {
        const codeKey = code.toLowerCase();
        if (seenExecCodes.has(codeKey)) issues.push({ field: `${prefix}.code`, message: 'Duplicate execution item code.' });
        seenExecCodes.add(codeKey);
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

      sanitizedExecution.push({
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

  if (issues.length > 0) {
    return { ok: false, issues };
  }

  const payload: RiskAnalysisRequest = {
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
    existingRisks: sanitizedRisks,
    executionItems: sanitizedExecution,
  };

  if (getUtf8ByteLength(JSON.stringify(payload)) > RISKS_MAX_BODY_BYTES) {
    return {
      ok: false,
      issues: [{ field: 'body', message: 'Risk analysis payload exceeds the 32 KB limit.' }],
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

function isValidNonEmptyStringArray(arr: unknown): boolean {
  return Array.isArray(arr) && arr.every(isNonEmptyString);
}

function isValidRiskSuccessPayload(
  body: unknown,
  expectedRequest: RiskAnalysisRequest
): body is RiskAnalysisResponse {
  const expectedRisksById = new Map(expectedRequest.existingRisks.map((r) => [r.id, r]));

  if (
    !isPlainRecord(body) ||
    !hasExactKeys(body, [
      'analysisMeta',
      'verifiedInputs',
      'overallRiskPosture',
      'existingRiskAssessments',
      'suggestedNewRisks',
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
      'autoAddedToRegister',
    ]) ||
    meta.status !== 'draft_advisory' ||
    meta.autoSaved !== false ||
    meta.autoAddedToRegister !== false ||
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
      'existingRisksCount',
      'executionItemsCount',
      'constraintsCount',
      'evidenceLabelsCount',
    ]) ||
    vi.classification !== 'verified_input' ||
    vi.problemTitle !== expectedRequest.problem.title ||
    vi.desiredOutcome !== expectedRequest.problem.desiredOutcome ||
    vi.selectedOptionLabel !== (expectedRequest.selectedOption?.label ?? null) ||
    vi.existingRisksCount !== expectedRequest.existingRisks.length ||
    vi.executionItemsCount !== expectedRequest.executionItems.length ||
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
  } else {
    if (
      vi.impactValueStatus !== 'provided_positive' ||
      typeof vi.suppliedImpactUsd !== 'number' ||
      !Number.isFinite(vi.suppliedImpactUsd) ||
      vi.suppliedImpactUsd !== expectedImpact
    ) {
      return false;
    }
  }

  const posture = body.overallRiskPosture;
  if (
    !isPlainRecord(posture) ||
    !hasExactKeys(posture, ['classification', 'note']) ||
    posture.classification !== 'ai_hypothesis' ||
    !isNonEmptyString(posture.note)
  ) {
    return false;
  }

  if (
    !Array.isArray(body.existingRiskAssessments) ||
    body.existingRiskAssessments.length !== expectedRisksById.size
  ) {
    return false;
  }
  const seenRiskIds = new Set<string>();
  for (const a of body.existingRiskAssessments) {
    if (
      !isPlainRecord(a) ||
      !hasExactKeys(a, [
        'riskId',
        'riskCode',
        'riskTitle',
        'category',
        'classification',
        'currentLikelihood',
        'currentImpact',
        'currentSeverity',
        'currentExposureEstimateUsd',
        'currentExposureStatus',
        'recommendedLikelihood',
        'recommendedImpact',
        'recommendedSeverity',
        'likelihoodRationale',
        'impactRationale',
        'riskAnalysis',
        'mitigationSuggestions',
        'earlyWarningIndicators',
      ]) ||
      a.classification !== 'ai_hypothesis' ||
      typeof a.riskId !== 'string' ||
      !expectedRisksById.has(a.riskId) ||
      seenRiskIds.has(a.riskId) ||
      typeof a.category !== 'string' ||
      !ALLOWED_RISK_CATEGORIES.has(a.category) ||
      !isRiskScoreInt(a.currentLikelihood) ||
      !isRiskScoreInt(a.currentImpact) ||
      typeof a.currentSeverity !== 'string' ||
      !ALLOWED_SEVERITIES.has(a.currentSeverity) ||
      (a.currentExposureEstimateUsd !== null &&
        (typeof a.currentExposureEstimateUsd !== 'number' || !Number.isFinite(a.currentExposureEstimateUsd))) ||
      (a.currentExposureStatus !== 'not_provided' &&
        a.currentExposureStatus !== 'provided_zero' &&
        a.currentExposureStatus !== 'provided_positive') ||
      !isRiskScoreInt(a.recommendedLikelihood) ||
      !isRiskScoreInt(a.recommendedImpact) ||
      typeof a.recommendedSeverity !== 'string' ||
      !ALLOWED_SEVERITIES.has(a.recommendedSeverity) ||
      !isNonEmptyString(a.likelihoodRationale) ||
      !isNonEmptyString(a.impactRationale) ||
      !isNonEmptyString(a.riskAnalysis) ||
      !isValidNonEmptyStringArray(a.mitigationSuggestions) ||
      !isValidNonEmptyStringArray(a.earlyWarningIndicators)
    ) {
      return false;
    }

    const expectedRisk = expectedRisksById.get(a.riskId)!;
    const expectedCurrentSev = computeSeverity(expectedRisk.likelihood, expectedRisk.impact);
    const expectedRecommendedSev = computeSeverity(a.recommendedLikelihood, a.recommendedImpact);
    const exposureMatches =
      expectedRisk.exposureEstimateUsd === null
        ? a.currentExposureStatus === 'not_provided' && a.currentExposureEstimateUsd === null
        : expectedRisk.exposureEstimateUsd === 0
          ? a.currentExposureStatus === 'provided_zero' && Object.is(a.currentExposureEstimateUsd, 0)
          : a.currentExposureStatus === 'provided_positive' &&
            typeof a.currentExposureEstimateUsd === 'number' &&
            a.currentExposureEstimateUsd === expectedRisk.exposureEstimateUsd;
    if (
      a.riskCode !== expectedRisk.code ||
      a.riskTitle !== expectedRisk.title ||
      a.category !== expectedRisk.category ||
      a.currentLikelihood !== expectedRisk.likelihood ||
      a.currentImpact !== expectedRisk.impact ||
      a.currentSeverity !== expectedCurrentSev ||
      !exposureMatches ||
      a.recommendedSeverity !== expectedRecommendedSev
    ) {
      return false;
    }
    seenRiskIds.add(a.riskId);
  }

  if (!Array.isArray(body.suggestedNewRisks) || body.suggestedNewRisks.length > 6) {
    return false;
  }
  const seenSuggestionIds = new Set<string>();
  for (const s of body.suggestedNewRisks) {
    if (
      !isPlainRecord(s) ||
      !hasExactKeys(s, [
        'suggestionId',
        'classification',
        'title',
        'category',
        'likelihood',
        'impact',
        'severity',
        'exposureEstimateUsd',
        'likelihoodRationale',
        'impactRationale',
        'description',
        'mitigationSuggestions',
        'earlyWarningIndicators',
        'groundingNote',
      ]) ||
      s.classification !== 'suggested_addition' ||
      !isNonEmptyString(s.suggestionId) ||
      seenSuggestionIds.has(s.suggestionId) ||
      !isNonEmptyString(s.title) ||
      typeof s.category !== 'string' ||
      !ALLOWED_RISK_CATEGORIES.has(s.category) ||
      !isRiskScoreInt(s.likelihood) ||
      !isRiskScoreInt(s.impact) ||
      typeof s.severity !== 'string' ||
      s.severity !== computeSeverity(s.likelihood, s.impact) ||
      s.exposureEstimateUsd !== null ||
      !isNonEmptyString(s.likelihoodRationale) ||
      !isNonEmptyString(s.impactRationale) ||
      !isNonEmptyString(s.description) ||
      !isValidNonEmptyStringArray(s.mitigationSuggestions) ||
      !isValidNonEmptyStringArray(s.earlyWarningIndicators) ||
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

export interface EvaluateRisksOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  prepared?: RiskBuildResult;
}

/**
 * Calls same-origin POST /api/ai/risks for the active business case context.
 * Returns structured results only — never fabricates or mocks fallback AI output,
 * and never auto-saves or auto-adds risks.
 */
export async function evaluateRisksWithAI(
  activeCase: BusinessCase,
  risks: RiskItem[],
  options: DecisionOption[],
  executionItems: ExecutionItem[],
  config: EvaluateRisksOptions = {}
): Promise<RiskApiResult> {
  const built =
    config.prepared ?? buildRiskRequestFromCase(activeCase, risks, options, executionItems);
  if (!built.ok) {
    return {
      ok: false,
      status: null,
      code: 'CLIENT_VALIDATION_FAILED',
      message: 'This risk context could not be sent for evaluation. Please review the highlighted fields.',
      requestId: null,
      retryable: false,
      retryAfterSeconds: null,
      details: built.issues,
    };
  }

  const fetchFn = config.fetchImpl ?? globalThis.fetch;
  const timeoutMs = config.timeoutMs ?? RISKS_CLIENT_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (config.signal) {
    if (config.signal.aborted) {
      return {
        ok: false,
        status: null,
        code: 'REQUEST_CANCELLED',
        message: 'Risk analysis request was cancelled.',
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
    const response = await fetchFn(RISKS_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(built.payload),
      signal: controller.signal,
    });

    const retryAfterSeconds = parseRetryAfterHeader(response.headers.get('Retry-After'));

    let parsedBody: unknown = null;
    if (isJsonContentType(response.headers.get('Content-Type'))) {
      const readRes = await readBoundedResponseText(response, RISKS_MAX_RESPONSE_BYTES);
      if (!readRes.ok) {
        if (controller.signal.aborted) throw new Error('Aborted');
        return {
          ok: false,
          status: response.status,
          code: 'INVALID_SERVER_RESPONSE',
          message:
            readRes.reason === 'TOO_LARGE'
              ? 'The server returned an oversized risk analysis response.'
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
      if (!isValidRiskSuccessPayload(parsedBody, built.payload)) {
        const extractedRequestId =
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
              ? 'The server returned a non-JSON response for risk analysis.'
              : 'The server returned an unexpected risk analysis format.',
          requestId: extractedRequestId,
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
        : 'The risk analysis request could not be completed.';
      const requestId = isNonEmptyString(errObj.requestId) ? errObj.requestId.trim() : null;
      const retryable = typeof errObj.retryable === 'boolean' ? errObj.retryable : response.status >= 500 || response.status === 429;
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
      message: `Unexpected server response (HTTP ${response.status}). Confirm the Express backend is running.`,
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
        message: 'Risk analysis timed out before the server responded. Please try again later.',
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
        message: 'Risk analysis request was cancelled.',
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
      message: 'Unable to reach the risk analysis service. Check your connection and confirm the backend is running.',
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

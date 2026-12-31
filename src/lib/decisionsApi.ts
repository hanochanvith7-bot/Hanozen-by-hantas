import type { BusinessCase, DecisionOption, UrgencyLevel } from '../types/hanozen';
import type { BrainErrorCode, BrainValidationIssue } from '../types/brain';
import type {
  DecisionAnalysisRequest,
  DecisionAnalysisResponse,
  DecisionApiResult,
  DecisionBuildResult,
} from '../types/decisions';

const DECISIONS_ENDPOINT = '/api/ai/decisions';
const DECISIONS_CLIENT_TIMEOUT_MS = 40_000;
const DECISIONS_MAX_BODY_BYTES = 32 * 1024;
const DECISIONS_MAX_RESPONSE_BYTES = 256 * 1024;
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
const ALLOWED_COMPLEXITY: ReadonlySet<string> = new Set(['low', 'moderate', 'high']);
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
  optionsMin: 1,
  optionsMax: 6,
  optionIdMax: 80,
  optionLabelMax: 180,
  optionSummaryMax: 800,
  optionListMaxItems: 12,
  optionListItemMax: 300,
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

function buildOwnerMatchTokens(owner: unknown): Set<string> {
  const tokens = new Set<string>();
  if (typeof owner !== 'string') return tokens;
  const full = normalizeText(owner).toLowerCase().replace(/\s+/g, ' ');
  if (full.length > 0) {
    tokens.add(full);
    const baseName = extractSeparatorBaseName(full);
    if (baseName && isDistinctPersonalBaseName(baseName)) tokens.add(baseName);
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

/**
 * Builds a deterministic signature over every business-case and decision-option input
 * that affects AI evaluation, explicitly distinguishing null from 0 impact.
 * Intended strictly for in-memory stale-draft invalidation (never logged).
 */
export function buildDecisionContextSignature(
  activeCase: BusinessCase,
  options: DecisionOption[]
): string {
  const impactToken =
    activeCase.estimatedImpactUsd === null || activeCase.estimatedImpactUsd === undefined
      ? 'null'
      : Object.is(activeCase.estimatedImpactUsd, 0) || activeCase.estimatedImpactUsd === 0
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
      keyAssumptions: o.keyAssumptions,
      tradeOffs: o.tradeOffs,
      firstActions: o.firstActions,
    })),
  });
}

/**
 * Builds a strict allowlist request for POST /api/ai/decisions.
 * Excludes owner, decision confirmation metadata, and any client override fields.
 * Preserves estimatedImpactUsd === 0 distinct from null.
 */
export function buildDecisionRequestFromCase(
  activeCase: BusinessCase,
  options: DecisionOption[]
): DecisionBuildResult {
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
  const ownerTokens = buildOwnerMatchTokens(activeCase.owner);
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

  const sanitizedOptions: DecisionOption[] = [];
  if (!Array.isArray(options) || options.length < LIMITS.optionsMin || options.length > LIMITS.optionsMax) {
    issues.push({
      field: 'options',
      message: `Between ${LIMITS.optionsMin} and ${LIMITS.optionsMax} decision options are required.`,
    });
  } else {
    const seenIds = new Set<string>();
    for (let i = 0; i < options.length; i += 1) {
      const opt = options[i];
      const prefix = `options[${i}]`;
      const id = validateSafeId(opt.id, `${prefix}.id`, 1, LIMITS.optionIdMax, issues);
      if (id) {
        if (seenIds.has(id)) issues.push({ field: `${prefix}.id`, message: 'Duplicate option id.' });
        seenIds.add(id);
      }
      const label = validateRequiredString(opt.label, `${prefix}.label`, LIMITS.optionLabelMax, issues);
      const summary = validateRequiredString(opt.summary, `${prefix}.summary`, LIMITS.optionSummaryMax, issues);

      const estimatedCostUsd =
        typeof opt.estimatedCostUsd === 'number' && Number.isFinite(opt.estimatedCostUsd) && opt.estimatedCostUsd >= 0 && opt.estimatedCostUsd <= MAX_IMPACT_USD
          ? (opt.estimatedCostUsd === 0 ? 0 : opt.estimatedCostUsd)
          : (issues.push({ field: `${prefix}.estimatedCostUsd`, message: 'Must be a finite non-negative number.' }), 0);
      const projectedValueUsd =
        typeof opt.projectedValueUsd === 'number' && Number.isFinite(opt.projectedValueUsd) && opt.projectedValueUsd >= 0 && opt.projectedValueUsd <= MAX_IMPACT_USD
          ? (opt.projectedValueUsd === 0 ? 0 : opt.projectedValueUsd)
          : (issues.push({ field: `${prefix}.projectedValueUsd`, message: 'Must be a finite non-negative number.' }), 0);
      const timeToValueWeeks =
        typeof opt.timeToValueWeeks === 'number' && Number.isFinite(opt.timeToValueWeeks) && opt.timeToValueWeeks >= 0 && opt.timeToValueWeeks <= MAX_WEEKS
          ? (opt.timeToValueWeeks === 0 ? 0 : opt.timeToValueWeeks)
          : (issues.push({ field: `${prefix}.timeToValueWeeks`, message: 'Must be a finite non-negative number.' }), 0);
      const riskExposure = ALLOWED_LEVELS.has(opt.riskExposure)
        ? opt.riskExposure
        : (issues.push({ field: `${prefix}.riskExposure`, message: 'Must be Low, Moderate, or High.' }), 'Moderate');
      const resourceDemand = ALLOWED_LEVELS.has(opt.resourceDemand)
        ? opt.resourceDemand
        : (issues.push({ field: `${prefix}.resourceDemand`, message: 'Must be Low, Moderate, or High.' }), 'Moderate');
      const strategicFit =
        typeof opt.strategicFit === 'number' && Number.isFinite(opt.strategicFit) && opt.strategicFit >= 0 && opt.strategicFit <= 100
          ? (opt.strategicFit === 0 ? 0 : opt.strategicFit)
          : (issues.push({ field: `${prefix}.strategicFit`, message: 'Must be between 0 and 100.' }), 0);

      const keyAssumptions = sanitizeStringArray(opt.keyAssumptions, `${prefix}.keyAssumptions`, LIMITS.optionListMaxItems, LIMITS.optionListItemMax, issues);
      const tradeOffs = sanitizeStringArray(opt.tradeOffs, `${prefix}.tradeOffs`, LIMITS.optionListMaxItems, LIMITS.optionListItemMax, issues);
      const firstActions = sanitizeStringArray(opt.firstActions, `${prefix}.firstActions`, LIMITS.optionListMaxItems, LIMITS.optionListItemMax, issues);

      sanitizedOptions.push({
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
      });
    }
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }

  const payload: DecisionAnalysisRequest = {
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
    options: sanitizedOptions,
  };

  if (getUtf8ByteLength(JSON.stringify(payload)) > DECISIONS_MAX_BODY_BYTES) {
    return {
      ok: false,
      issues: [{ field: 'body', message: 'Decision evaluation payload exceeds the 32 KB limit.' }],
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

function isValidDecisionSuccessPayload(
  body: unknown,
  expectedRequest: DecisionAnalysisRequest
): body is DecisionAnalysisResponse {
  const expectedCaseId = expectedRequest.caseId;
  const expectedOptionsById = new Map(expectedRequest.options.map((o) => [o.id, o]));
  const expectedOptionIds = new Set(expectedOptionsById.keys());
  if (
    !isPlainRecord(body) ||
    !hasExactKeys(body, [
      'analysisMeta',
      'verifiedInputs',
      'problemAlignment',
      'optionEvaluations',
      'crossOptionTradeOffs',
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
      'autoConfirmed',
    ]) ||
    meta.status !== 'draft_advisory' ||
    meta.autoSaved !== false ||
    meta.autoConfirmed !== false ||
    meta.caseId !== expectedCaseId ||
    !isNonEmptyString(meta.caseCode) ||
    !isNonEmptyString(meta.requestId) ||
    !isNonEmptyString(meta.timestamp) ||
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
      'constraintsCount',
      'evidenceLabelsCount',
      'options',
    ]) ||
    vi.classification !== 'verified_input' ||
    !isNonEmptyString(vi.problemTitle) ||
    !isNonEmptyString(vi.desiredOutcome) ||
    typeof vi.constraintsCount !== 'number' ||
    !Number.isInteger(vi.constraintsCount) ||
    vi.constraintsCount !== expectedRequest.problem.constraints.length ||
    typeof vi.evidenceLabelsCount !== 'number' ||
    !Number.isInteger(vi.evidenceLabelsCount) ||
    vi.evidenceLabelsCount !== expectedRequest.problem.evidenceSources.length ||
    !Array.isArray(vi.options) ||
    vi.options.length !== expectedOptionIds.size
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

  const seenVerifiedIds = new Set<string>();
  for (const opt of vi.options) {
    if (
      !isPlainRecord(opt) ||
      !hasExactKeys(opt, [
        'classification',
        'optionId',
        'label',
        'estimatedCostUsd',
        'projectedValueUsd',
        'netValueUsd',
        'financialEstimateStatus',
        'timeToValueWeeks',
        'riskExposure',
        'resourceDemand',
        'strategicFit',
      ]) ||
      opt.classification !== 'verified_input' ||
      typeof opt.optionId !== 'string' ||
      !expectedOptionIds.has(opt.optionId) ||
      seenVerifiedIds.has(opt.optionId) ||
      !isNonEmptyString(opt.label) ||
      typeof opt.estimatedCostUsd !== 'number' ||
      !Number.isFinite(opt.estimatedCostUsd) ||
      typeof opt.projectedValueUsd !== 'number' ||
      !Number.isFinite(opt.projectedValueUsd) ||
      typeof opt.netValueUsd !== 'number' ||
      !Number.isFinite(opt.netValueUsd) ||
      (opt.financialEstimateStatus !== 'provided' && opt.financialEstimateStatus !== 'unestimated_or_zero') ||
      typeof opt.timeToValueWeeks !== 'number' ||
      !Number.isFinite(opt.timeToValueWeeks) ||
      typeof opt.riskExposure !== 'string' ||
      !ALLOWED_LEVELS.has(opt.riskExposure) ||
      typeof opt.resourceDemand !== 'string' ||
      !ALLOWED_LEVELS.has(opt.resourceDemand) ||
      typeof opt.strategicFit !== 'number' ||
      !Number.isFinite(opt.strategicFit)
    ) {
      return false;
    }
    const expectedOpt = expectedOptionsById.get(opt.optionId);
    if (!expectedOpt) return false;
    const expectedNet = expectedOpt.projectedValueUsd - expectedOpt.estimatedCostUsd;
    const expectedFinStatus =
      expectedOpt.estimatedCostUsd === 0 && expectedOpt.projectedValueUsd === 0
        ? 'unestimated_or_zero'
        : 'provided';
    if (
      opt.label !== expectedOpt.label ||
      opt.estimatedCostUsd !== expectedOpt.estimatedCostUsd ||
      opt.projectedValueUsd !== expectedOpt.projectedValueUsd ||
      opt.netValueUsd !== (expectedNet === 0 ? 0 : expectedNet) ||
      opt.financialEstimateStatus !== expectedFinStatus ||
      opt.timeToValueWeeks !== expectedOpt.timeToValueWeeks ||
      opt.riskExposure !== expectedOpt.riskExposure ||
      opt.resourceDemand !== expectedOpt.resourceDemand ||
      opt.strategicFit !== expectedOpt.strategicFit
    ) {
      return false;
    }
    seenVerifiedIds.add(opt.optionId);
  }

  const align = body.problemAlignment;
  if (
    !isPlainRecord(align) ||
    !hasExactKeys(align, ['classification', 'note']) ||
    align.classification !== 'ai_hypothesis' ||
    !isNonEmptyString(align.note)
  ) {
    return false;
  }

  if (!Array.isArray(body.optionEvaluations) || body.optionEvaluations.length !== expectedOptionIds.size) {
    return false;
  }
  const seenIds = new Set<string>();
  for (const ev of body.optionEvaluations) {
    if (
      !isPlainRecord(ev) ||
      !hasExactKeys(ev, [
        'optionId',
        'optionLabel',
        'classification',
        'advantages',
        'disadvantages',
        'financialConsiderations',
        'operationalConsiderations',
        'strategicAlignment',
        'implementationComplexity',
        'complexityRationale',
        'risks',
        'dependencies',
        'assumptionsToVerify',
      ]) ||
      ev.classification !== 'ai_hypothesis' ||
      typeof ev.optionId !== 'string' ||
      !expectedOptionIds.has(ev.optionId) ||
      seenIds.has(ev.optionId) ||
      ev.optionLabel !== expectedOptionsById.get(ev.optionId)?.label ||
      !isValidNonEmptyStringArray(ev.advantages) ||
      !isValidNonEmptyStringArray(ev.disadvantages) ||
      !isNonEmptyString(ev.financialConsiderations) ||
      !isNonEmptyString(ev.operationalConsiderations) ||
      !isNonEmptyString(ev.strategicAlignment) ||
      typeof ev.implementationComplexity !== 'string' ||
      !ALLOWED_COMPLEXITY.has(ev.implementationComplexity) ||
      !isNonEmptyString(ev.complexityRationale) ||
      !isValidNonEmptyStringArray(ev.risks) ||
      !isValidNonEmptyStringArray(ev.dependencies) ||
      !isValidNonEmptyStringArray(ev.assumptionsToVerify)
    ) {
      return false;
    }
    seenIds.add(ev.optionId);
  }

  if (
    !Array.isArray(body.crossOptionTradeOffs) ||
    !body.crossOptionTradeOffs.every(
      (item) =>
        isPlainRecord(item) &&
        hasExactKeys(item, ['classification', 'description']) &&
        item.classification === 'ai_hypothesis' &&
        isNonEmptyString(item.description)
    )
  ) {
    return false;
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

export interface EvaluateDecisionsOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  prepared?: DecisionBuildResult;
}

/**
 * Calls same-origin POST /api/ai/decisions for the active case and options.
 * Returns structured results only — never fabricates or mocks fallback AI output.
 */
export async function evaluateDecisionsWithAI(
  activeCase: BusinessCase,
  options: DecisionOption[],
  config: EvaluateDecisionsOptions = {}
): Promise<DecisionApiResult> {
  const built = config.prepared ?? buildDecisionRequestFromCase(activeCase, options);
  if (!built.ok) {
    return {
      ok: false,
      status: null,
      code: 'CLIENT_VALIDATION_FAILED',
      message: 'This decision context could not be sent for evaluation. Please review the highlighted fields.',
      requestId: null,
      retryable: false,
      retryAfterSeconds: null,
      details: built.issues,
    };
  }

  const fetchFn = config.fetchImpl ?? globalThis.fetch;
  const timeoutMs = config.timeoutMs ?? DECISIONS_CLIENT_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (config.signal) {
    if (config.signal.aborted) {
      return {
        ok: false,
        status: null,
        code: 'REQUEST_CANCELLED',
        message: 'Decision evaluation request was cancelled.',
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
    const response = await fetchFn(DECISIONS_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(built.payload),
      signal: controller.signal,
    });

    const retryAfterSeconds = parseRetryAfterHeader(response.headers.get('Retry-After'));

    let parsedBody: unknown = null;
    if (isJsonContentType(response.headers.get('Content-Type'))) {
      const readRes = await readBoundedResponseText(response, DECISIONS_MAX_RESPONSE_BYTES);
      if (!readRes.ok) {
        if (controller.signal.aborted) throw new Error('Aborted');
        return {
          ok: false,
          status: response.status,
          code: 'INVALID_SERVER_RESPONSE',
          message:
            readRes.reason === 'TOO_LARGE'
              ? 'The server returned an oversized decision evaluation response.'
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
      if (!isValidDecisionSuccessPayload(parsedBody, built.payload)) {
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
              : 'The server returned an unexpected decision evaluation format that did not match the active workspace context.',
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
        : 'The decision evaluation request could not be completed.';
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
        message: 'Decision evaluation timed out before the server responded. Please try again later.',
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
        message: 'Decision evaluation request was cancelled.',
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
      message: 'Unable to reach the decision evaluation service. Check your connection and confirm the backend is running.',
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

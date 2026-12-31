import type { BusinessCase, UrgencyLevel } from '../types/hanozen';
import type {
  BrainAnalysisRequest,
  BrainAnalysisResponse,
  BrainApiResult,
  BrainBuildResult,
  BrainErrorCode,
  BrainValidationIssue,
} from '../types/brain';

const BRAIN_ENDPOINT = '/api/ai/brain';
const BRAIN_CLIENT_TIMEOUT_MS = 40_000;
const BRAIN_MAX_BODY_BYTES = 32 * 1024;
const BRAIN_MAX_RESPONSE_BYTES = 256 * 1024;
const MAX_RETRY_AFTER_SECONDS = 3600;
const MAX_IMPACT_USD = 1_000_000_000_000;
const SAFE_ID_PATTERN = /^[A-Za-z0-9._:-]+$/;

const ALLOWED_URGENCIES: ReadonlySet<string> = new Set<UrgencyLevel>([
  'Critical',
  'High',
  'Moderate',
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

const REQUIRED_RESPONSE_KEYS = [
  'analysisMeta',
  'verifiedInputs',
  'problemFraming',
  'rootCauseAnalysis',
  'businessImpactReview',
  'constraintReview',
  'stakeholderReview',
  'desiredOutcomeReview',
  'evidenceGaps',
  'clarifyingQuestions',
  'limitations',
] as const;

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

function normalizeText(value: string): string {
  return value.replace(/\r\n/g, '\n').trim();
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
    issues.push({
      field,
      message: 'May only contain letters, numbers, dots, underscores, colons, or hyphens.',
    });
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
  const normalized = normalizeText(raw);
  if (normalized.length === 0) {
    issues.push({ field, message: 'Must not be blank.' });
    return '';
  }
  if (normalized.length > maxLen) {
    issues.push({ field, message: `Must not exceed ${maxLen} characters.` });
    return '';
  }
  return normalized;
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
    issues.push({ field, message: 'Must be a string.' });
    return '';
  }
  if (hasControlChars(raw)) {
    issues.push({ field, message: 'Contains invalid control characters.' });
    return '';
  }
  const normalized = normalizeText(raw);
  if (normalized.length > maxLen) {
    issues.push({ field, message: `Must not exceed ${maxLen} characters.` });
    return '';
  }
  return normalized;
}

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

function extractSeparatorBaseName(normalizedLower: string): string | null {
  const match = normalizedLower.match(/^([^(\-–—,\/]+?)\s*[(\-–—,\/]/);
  if (!match) {
    return null;
  }
  const base = match[1].replace(/\s+/g, ' ').trim();
  return base.length >= 3 ? base : null;
}

function isDistinctPersonalBaseName(candidate: string): boolean {
  const words = candidate.split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return false;
  }
  // Never filter generic business role labels such as "Support Lead" or "Finance Director"
  if (words.every((w) => GENERIC_ROLE_WORDS.has(w))) {
    return false;
  }
  return words.length >= 2 || candidate.length >= 5;
}

function buildOwnerMatchTokens(owner: unknown): Set<string> {
  const tokens = new Set<string>();
  if (typeof owner !== 'string') {
    return tokens;
  }
  const full = normalizeText(owner).toLowerCase().replace(/\s+/g, ' ');
  if (full.length > 0) {
    tokens.add(full);
    const baseName = extractSeparatorBaseName(full);
    if (baseName && isDistinctPersonalBaseName(baseName)) {
      tokens.add(baseName);
    }
  }
  return tokens;
}

function matchesOwnerToken(normalizedLower: string, excludeTokens: ReadonlySet<string>): boolean {
  const collapsed = normalizedLower.replace(/\s+/g, ' ');
  if (excludeTokens.has(collapsed)) {
    return true;
  }
  const baseName = extractSeparatorBaseName(collapsed);
  if (baseName && isDistinctPersonalBaseName(baseName) && excludeTokens.has(baseName)) {
    return true;
  }
  return false;
}

function sanitizeStringArray(
  raw: unknown,
  field: string,
  maxItems: number,
  itemMaxLen: number,
  issues: BrainValidationIssue[],
  excludeTokens?: ReadonlySet<string>
): { values: string[]; excludedCount: number } {
  if (raw === undefined || raw === null) {
    return { values: [], excludedCount: 0 };
  }
  if (!Array.isArray(raw)) {
    issues.push({ field, message: 'Must be an array of strings.' });
    return { values: [], excludedCount: 0 };
  }
  // Match backend raw array safety bound before stripping blank entries.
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
    const normalized = normalizeText(item);
    if (normalized.length === 0) {
      // Drop blank entries so backend validateStringArray never rejects empty lines.
      continue;
    }
    const dedupeKey = normalized.toLowerCase();
    if (excludeTokens && matchesOwnerToken(dedupeKey, excludeTokens)) {
      // Omit owner-name entries without inventing replacement roles.
      excludedCount += 1;
      continue;
    }
    if (normalized.length > itemMaxLen) {
      issues.push({
        field: `${field}[${i}]`,
        message: `Must not exceed ${itemMaxLen} characters.`,
      });
      continue;
    }
    if (!seen.has(dedupeKey)) {
      seen.add(dedupeKey);
      values.push(normalized);
    }
  }

  if (values.length > maxItems) {
    issues.push({ field, message: `Must not contain more than ${maxItems} items.` });
    return { values: [], excludedCount };
  }

  return { values, excludedCount };
}

function getUtf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

/**
 * Builds a strict allowlist BrainAnalysisRequest from a BusinessCase.
 * - Excludes owner, decision metadata, and any client override fields.
 * - Strips exact/base-name matches of owner from stakeholders without inventing roles.
 * - Strictly preserves estimatedImpactUsd === 0 distinct from null.
 * - Validates every backend limit and the 32 KB UTF-8 body cap before sending.
 */
export function buildBrainRequestFromCase(activeCase: BusinessCase): BrainBuildResult {
  const issues: BrainValidationIssue[] = [];

  const caseId = validateSafeId(activeCase.id, 'caseId', LIMITS.caseIdMin, LIMITS.caseIdMax, issues);
  const caseCode = validateSafeId(
    activeCase.code,
    'caseCode',
    LIMITS.caseCodeMin,
    LIMITS.caseCodeMax,
    issues
  );
  const title = validateRequiredString(activeCase.title, 'problem.title', LIMITS.titleMax, issues);
  const businessUnit = validateRequiredString(
    activeCase.businessUnit,
    'problem.businessUnit',
    LIMITS.businessUnitMax,
    issues
  );

  let urgency: UrgencyLevel = 'Moderate';
  if (typeof activeCase.urgency !== 'string' || !ALLOWED_URGENCIES.has(activeCase.urgency)) {
    issues.push({
      field: 'problem.urgency',
      message: 'Must be one of: Critical, High, Moderate.',
    });
  } else {
    urgency = activeCase.urgency;
  }

  const targetHorizon = validateRequiredString(
    activeCase.targetHorizon,
    'problem.targetHorizon',
    LIMITS.targetHorizonMax,
    issues
  );

  // Strictly preserve 0 distinct from null.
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
    issues.push({
      field: 'problem.estimatedImpactUsd',
      message: 'Must be null or a finite non-negative number up to 1,000,000,000,000.',
    });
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

  const constraintsResult = sanitizeStringArray(
    activeCase.constraints,
    'problem.constraints',
    LIMITS.constraintsMaxItems,
    LIMITS.constraintsItemMax,
    issues
  );

  const ownerMatchTokens = buildOwnerMatchTokens(activeCase.owner);
  const stakeholdersResult = sanitizeStringArray(
    activeCase.stakeholders,
    'problem.stakeholders',
    LIMITS.stakeholdersMaxItems,
    LIMITS.stakeholdersItemMax,
    issues,
    ownerMatchTokens
  );

  const evidenceResult = sanitizeStringArray(
    activeCase.evidenceSources,
    'problem.evidenceSources',
    LIMITS.evidenceSourcesMaxItems,
    LIMITS.evidenceSourcesItemMax,
    issues
  );

  if (issues.length > 0) {
    return { ok: false, issues };
  }

  const payload: BrainAnalysisRequest = {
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
      constraints: constraintsResult.values,
      stakeholders: stakeholdersResult.values,
      evidenceSources: evidenceResult.values,
    },
  };

  if (getUtf8ByteLength(JSON.stringify(payload)) > BRAIN_MAX_BODY_BYTES) {
    return {
      ok: false,
      issues: [
        {
          field: 'body',
          message: 'Brief exceeds the 32 KB request limit. Please shorten the text before analyzing.',
        },
      ],
    };
  }

  return {
    ok: true,
    payload,
    omittedStakeholdersCount: stakeholdersResult.excludedCount,
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const ALLOWED_SOURCE_FIELDS: ReadonlySet<string> = new Set([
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

const ALLOWED_COMPLETENESS_LEVELS: ReadonlySet<string> = new Set(['low', 'moderate', 'high']);
const ALLOWED_CLARITY_LEVELS: ReadonlySet<string> = new Set(['clear', 'partially_clear', 'unclear']);

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isValidSuggestedNote(value: unknown): boolean {
  return (
    isPlainRecord(value) &&
    hasExactKeys(value, ['classification', 'text']) &&
    value.classification === 'suggested_addition' &&
    isNonEmptyString(value.text)
  );
}

function isValidOptionalSuggestedNote(value: unknown): boolean {
  return value === null || isValidSuggestedNote(value);
}

const ALLOWED_META_KEYS = [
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
] as const;

const ALLOWED_COMPLETENESS_KEYS = ['level', 'basis', 'meaningNote'] as const;

function hasExactKeys(obj: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Object.keys(obj);
  if (keys.length !== expected.length) {
    return false;
  }
  return expected.every((k) => Object.prototype.hasOwnProperty.call(obj, k));
}

function isJsonContentType(headerValue: string | null): boolean {
  if (!headerValue) {
    return false;
  }
  const mediaType = headerValue.split(';')[0]?.trim().toLowerCase() ?? '';
  return mediaType === 'application/json';
}

function isValidSuccessPayload(
  body: unknown,
  expectedCaseId: string
): body is BrainAnalysisResponse {
  if (!isPlainRecord(body) || !hasExactKeys(body, REQUIRED_RESPONSE_KEYS)) {
    return false;
  }

  // analysisMeta (reject unexpected metadata keys such as approved: true)
  const meta = body.analysisMeta;
  if (!isPlainRecord(meta) || !hasExactKeys(meta, ALLOWED_META_KEYS)) {
    return false;
  }
  if (
    meta.status !== 'draft_advisory' ||
    meta.autoSaved !== false ||
    meta.caseId !== expectedCaseId ||
    !isNonEmptyString(meta.caseCode) ||
    !isNonEmptyString(meta.requestId) ||
    !isNonEmptyString(meta.timestamp) ||
    !isNonEmptyString(meta.model) ||
    (meta.modelAvailabilityStatus !== 'provisional' &&
      meta.modelAvailabilityStatus !== 'verified') ||
    typeof meta.evidenceAccessNote !== 'string'
  ) {
    return false;
  }
  const completeness = meta.inputCompleteness;
  if (
    !isPlainRecord(completeness) ||
    !hasExactKeys(completeness, ALLOWED_COMPLETENESS_KEYS) ||
    typeof completeness.level !== 'string' ||
    !ALLOWED_COMPLETENESS_LEVELS.has(completeness.level) ||
    !isNonEmptyString(completeness.basis) ||
    typeof completeness.meaningNote !== 'string'
  ) {
    return false;
  }

  // verifiedInputs (exact keys + non-empty value)
  if (
    !Array.isArray(body.verifiedInputs) ||
    !body.verifiedInputs.every(
      (item) =>
        isPlainRecord(item) &&
        hasExactKeys(item, ['classification', 'sourceField', 'value']) &&
        item.classification === 'verified_input' &&
        typeof item.sourceField === 'string' &&
        ALLOWED_SOURCE_FIELDS.has(item.sourceField) &&
        isNonEmptyString(item.value)
    )
  ) {
    return false;
  }

  // problemFraming (exact keys on container and sub-objects)
  const framing = body.problemFraming;
  if (
    !isPlainRecord(framing) ||
    !hasExactKeys(framing, ['problemStatement', 'affectedBusinessArea', 'desiredOutcome', 'framingNote'])
  ) {
    return false;
  }
  if (
    !isPlainRecord(framing.problemStatement) ||
    !hasExactKeys(framing.problemStatement, ['classification', 'sourceField', 'text']) ||
    framing.problemStatement.classification !== 'verified_input' ||
    framing.problemStatement.sourceField !== 'summaryStatement' ||
    !isNonEmptyString(framing.problemStatement.text) ||
    !isPlainRecord(framing.affectedBusinessArea) ||
    !hasExactKeys(framing.affectedBusinessArea, ['classification', 'sourceField', 'text']) ||
    framing.affectedBusinessArea.classification !== 'verified_input' ||
    framing.affectedBusinessArea.sourceField !== 'businessUnit' ||
    !isNonEmptyString(framing.affectedBusinessArea.text) ||
    !isPlainRecord(framing.desiredOutcome) ||
    !hasExactKeys(framing.desiredOutcome, ['classification', 'sourceField', 'text']) ||
    framing.desiredOutcome.classification !== 'verified_input' ||
    framing.desiredOutcome.sourceField !== 'desiredOutcome' ||
    !isNonEmptyString(framing.desiredOutcome.text) ||
    !isValidOptionalSuggestedNote(framing.framingNote)
  ) {
    return false;
  }

  // rootCauseAnalysis (exact keys on container and items)
  const rootCause = body.rootCauseAnalysis;
  if (!isPlainRecord(rootCause) || !hasExactKeys(rootCause, ['statedCauses', 'aiHypotheses'])) {
    return false;
  }
  if (
    !Array.isArray(rootCause.statedCauses) ||
    !rootCause.statedCauses.every(
      (item) =>
        isPlainRecord(item) &&
        hasExactKeys(item, ['classification', 'sourceField', 'statement']) &&
        item.classification === 'verified_input' &&
        (item.sourceField === 'summaryStatement' || item.sourceField === 'backgroundContext') &&
        isNonEmptyString(item.statement)
    )
  ) {
    return false;
  }
  if (
    !Array.isArray(rootCause.aiHypotheses) ||
    !rootCause.aiHypotheses.every(
      (item) =>
        isPlainRecord(item) &&
        hasExactKeys(item, ['classification', 'hypothesis', 'evidenceNeeded']) &&
        item.classification === 'ai_hypothesis' &&
        isNonEmptyString(item.hypothesis) &&
        isNonEmptyString(item.evidenceNeeded)
    )
  ) {
    return false;
  }

  // businessImpactReview (exact keys + reject -0 for provided_zero)
  const impact = body.businessImpactReview;
  if (
    !isPlainRecord(impact) ||
    !hasExactKeys(impact, [
      'suppliedImpactUsd',
      'impactValueStatus',
      'classification',
      'sourceField',
      'explanation',
      'missingImpactInformation',
    ])
  ) {
    return false;
  }
  const impactUsd = impact.suppliedImpactUsd;
  const status = impact.impactValueStatus;
  if (
    status !== 'provided_positive' &&
    status !== 'provided_zero' &&
    status !== 'not_provided'
  ) {
    return false;
  }
  if (status === 'not_provided' && (impactUsd !== null || impact.classification !== 'suggested_addition')) {
    return false;
  }
  if (
    status === 'provided_zero' &&
    (!Object.is(impactUsd, 0) || impact.classification !== 'verified_input')
  ) {
    return false;
  }
  if (
    status === 'provided_positive' &&
    (typeof impactUsd !== 'number' ||
      !Number.isFinite(impactUsd) ||
      impactUsd <= 0 ||
      impact.classification !== 'verified_input')
  ) {
    return false;
  }
  if (
    impact.sourceField !== 'estimatedImpactUsd' ||
    !isNonEmptyString(impact.explanation) ||
    !Array.isArray(impact.missingImpactInformation) ||
    !impact.missingImpactInformation.every(isValidSuggestedNote)
  ) {
    return false;
  }

  // constraintReview (exact keys on container and items)
  const constraints = body.constraintReview;
  if (
    !isPlainRecord(constraints) ||
    !hasExactKeys(constraints, ['suppliedConstraints', 'possibleConflicts', 'informationGaps']) ||
    !Array.isArray(constraints.suppliedConstraints) ||
    !constraints.suppliedConstraints.every(
      (item) =>
        isPlainRecord(item) &&
        hasExactKeys(item, ['classification', 'sourceField', 'text']) &&
        item.classification === 'verified_input' &&
        item.sourceField === 'constraints' &&
        isNonEmptyString(item.text)
    ) ||
    !Array.isArray(constraints.possibleConflicts) ||
    !constraints.possibleConflicts.every(
      (item) =>
        isPlainRecord(item) &&
        hasExactKeys(item, ['classification', 'description']) &&
        item.classification === 'ai_hypothesis' &&
        isNonEmptyString(item.description)
    ) ||
    !Array.isArray(constraints.informationGaps) ||
    !constraints.informationGaps.every(isValidSuggestedNote)
  ) {
    return false;
  }

  // stakeholderReview (exact keys on container and items)
  const stakeholders = body.stakeholderReview;
  if (
    !isPlainRecord(stakeholders) ||
    !hasExactKeys(stakeholders, ['suppliedFunctionalRoles', 'missingStakeholderInformation']) ||
    !Array.isArray(stakeholders.suppliedFunctionalRoles) ||
    !stakeholders.suppliedFunctionalRoles.every(
      (item) =>
        isPlainRecord(item) &&
        hasExactKeys(item, ['classification', 'sourceField', 'role']) &&
        item.classification === 'verified_input' &&
        item.sourceField === 'stakeholders' &&
        isNonEmptyString(item.role)
    ) ||
    !Array.isArray(stakeholders.missingStakeholderInformation) ||
    !stakeholders.missingStakeholderInformation.every(isValidSuggestedNote)
  ) {
    return false;
  }

  // desiredOutcomeReview (exact keys on container and suppliedOutcome)
  const outcomeReview = body.desiredOutcomeReview;
  if (
    !isPlainRecord(outcomeReview) ||
    !hasExactKeys(outcomeReview, [
      'suppliedOutcome',
      'clarityAssessment',
      'clarityExplanation',
      'suggestedClarification',
    ]) ||
    !isPlainRecord(outcomeReview.suppliedOutcome) ||
    !hasExactKeys(outcomeReview.suppliedOutcome, ['classification', 'sourceField', 'text']) ||
    outcomeReview.suppliedOutcome.classification !== 'verified_input' ||
    outcomeReview.suppliedOutcome.sourceField !== 'desiredOutcome' ||
    !isNonEmptyString(outcomeReview.suppliedOutcome.text) ||
    typeof outcomeReview.clarityAssessment !== 'string' ||
    !ALLOWED_CLARITY_LEVELS.has(outcomeReview.clarityAssessment) ||
    !isNonEmptyString(outcomeReview.clarityExplanation) ||
    !isValidOptionalSuggestedNote(outcomeReview.suggestedClarification)
  ) {
    return false;
  }

  // evidenceGaps (exact keys)
  if (
    !Array.isArray(body.evidenceGaps) ||
    !body.evidenceGaps.every(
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

  // clarifyingQuestions (exact keys)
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

  // limitations
  if (
    !Array.isArray(body.limitations) ||
    body.limitations.length === 0 ||
    !body.limitations.every(isNonEmptyString)
  ) {
    return false;
  }

  return true;
}

function parseRetryAfterHeader(headerValue: string | null): number | null {
  if (!headerValue) {
    return null;
  }
  const trimmed = headerValue.trim();
  if (/^\d+$/.test(trimmed)) {
    const secs = Number(trimmed);
    if (!Number.isFinite(secs) || secs < 0) {
      return null;
    }
    return Math.min(secs, MAX_RETRY_AFTER_SECONDS);
  }
  const parsedDateMs = Date.parse(trimmed);
  if (Number.isFinite(parsedDateMs)) {
    const diffSecs = Math.ceil((parsedDateMs - Date.now()) / 1000);
    if (diffSecs <= 0) {
      return 0;
    }
    return Math.min(diffSecs, MAX_RETRY_AFTER_SECONDS);
  }
  return null;
}

async function readBoundedResponseText(
  response: Response,
  maxBytes: number
): Promise<{ ok: true; text: string } | { ok: false; reason: 'TOO_LARGE' | 'READ_ERROR' }> {
  const contentLengthHeader = response.headers.get('Content-Length');
  if (contentLengthHeader) {
    const trimmedLen = contentLengthHeader.trim();
    if (/^\d+$/.test(trimmedLen)) {
      const declaredBytes = Number(trimmedLen);
      if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
        try {
          await response.body?.cancel();
        } catch {
          // Ignore stream cancel errors
        }
        return { ok: false, reason: 'TOO_LARGE' };
      }
    }
  }

  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            try {
              await reader.cancel();
            } catch {
              // Ignore stream cancel errors
            }
            return { ok: false, reason: 'TOO_LARGE' };
          }
          chunks.push(value);
        }
      }
    } catch {
      return { ok: false, reason: 'READ_ERROR' };
    }

    const combined = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      combined.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { ok: true, text: new TextDecoder('utf-8').decode(combined) };
  }

  try {
    const text = await response.text();
    if (getUtf8ByteLength(text) > maxBytes) {
      return { ok: false, reason: 'TOO_LARGE' };
    }
    return { ok: true, text };
  } catch {
    return { ok: false, reason: 'READ_ERROR' };
  }
}

const MAX_ERROR_DETAILS_ITEMS = 25;
const MAX_ERROR_DETAIL_FIELD_CHARS = 120;
const MAX_ERROR_DETAIL_MESSAGE_CHARS = 300;

function parseDetails(raw: unknown): BrainValidationIssue[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: BrainValidationIssue[] = [];
  for (const entry of raw) {
    if (out.length >= MAX_ERROR_DETAILS_ITEMS) {
      break;
    }
    if (
      isPlainRecord(entry) &&
      typeof entry.field === 'string' &&
      typeof entry.message === 'string'
    ) {
      out.push({
        field: entry.field.slice(0, MAX_ERROR_DETAIL_FIELD_CHARS),
        message: entry.message.slice(0, MAX_ERROR_DETAIL_MESSAGE_CHARS),
      });
    }
  }
  return out;
}

export interface AnalyzeBrainOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  /** Optional pre-built validated result to avoid redundant request construction. */
  prepared?: BrainBuildResult;
}

/**
 * Sends a same-origin POST /api/ai/brain request for the given BusinessCase.
 * Returns structured results only — never fabricates or mocks fallback AI output.
 */
export async function analyzeBusinessCaseWithBrain(
  activeCase: BusinessCase,
  options: AnalyzeBrainOptions = {}
): Promise<BrainApiResult> {
  const built = options.prepared ?? buildBrainRequestFromCase(activeCase);
  if (!built.ok) {
    return {
      ok: false,
      status: null,
      code: 'CLIENT_VALIDATION_FAILED',
      message: 'This brief could not be sent for analysis. Please review the highlighted fields.',
      requestId: null,
      retryable: false,
      retryAfterSeconds: null,
      details: built.issues,
    };
  }

  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? BRAIN_CLIENT_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort();
  };

  if (options.signal) {
    if (options.signal.aborted) {
      return {
        ok: false,
        status: null,
        code: 'REQUEST_CANCELLED',
        message: 'Analysis request was cancelled.',
        requestId: null,
        retryable: false,
        retryAfterSeconds: null,
        details: [],
      };
    }
    options.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetchFn(BRAIN_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(built.payload),
      signal: controller.signal,
    });

    const retryAfterSeconds = parseRetryAfterHeader(response.headers.get('Retry-After'));

    let parsedBody: unknown = null;
    if (isJsonContentType(response.headers.get('Content-Type'))) {
      const readResult = await readBoundedResponseText(response, BRAIN_MAX_RESPONSE_BYTES);
      if (!readResult.ok) {
        if (controller.signal.aborted) {
          throw new Error('Aborted');
        }
        return {
          ok: false,
          status: response.status,
          code: 'INVALID_SERVER_RESPONSE',
          message:
            readResult.reason === 'TOO_LARGE'
              ? 'The server returned an oversized analysis response.'
              : 'The server response could not be read.',
          requestId: null,
          retryable: readResult.reason !== 'TOO_LARGE',
          retryAfterSeconds: readResult.reason === 'TOO_LARGE' ? null : retryAfterSeconds,
          details: [],
        };
      }
      try {
        parsedBody = JSON.parse(readResult.text);
      } catch {
        parsedBody = null;
      }
    }

    if (response.ok) {
      if (!isValidSuccessPayload(parsedBody, built.payload.caseId)) {
        const extractedRequestId =
          isPlainRecord(parsedBody) &&
          isPlainRecord(parsedBody.analysisMeta) &&
          typeof parsedBody.analysisMeta.requestId === 'string' &&
          parsedBody.analysisMeta.requestId.trim().length > 0
            ? parsedBody.analysisMeta.requestId.trim()
            : null;
        return {
          ok: false,
          status: response.status,
          code: 'INVALID_SERVER_RESPONSE',
          message:
            parsedBody === null
              ? 'The server returned a non-JSON response for analysis.'
              : 'The server returned an unexpected analysis format.',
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
      const message =
        typeof errObj.message === 'string' && errObj.message.trim().length > 0
          ? errObj.message.trim()
          : 'The analysis request could not be completed.';
      const requestId =
        typeof errObj.requestId === 'string' && errObj.requestId.trim().length > 0
          ? errObj.requestId.trim()
          : null;
      const retryable = typeof errObj.retryable === 'boolean' ? errObj.retryable : response.status >= 500 || response.status === 429;
      const details = parseDetails(errObj.details);

      return {
        ok: false,
        status: response.status,
        code,
        message,
        requestId,
        retryable,
        retryAfterSeconds,
        details,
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
        message: 'Analysis request timed out before the server responded. Please try again later.',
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
        message: 'Analysis request was cancelled.',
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
      message: 'Unable to reach the analysis service. Check your connection and confirm the backend is running.',
      requestId: null,
      retryable: true,
      retryAfterSeconds: null,
      details: [],
    };
  } finally {
    clearTimeout(timer);
    if (options.signal) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

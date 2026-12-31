import type { BrainProblemInput, BrainSourceField } from './brainRequest.ts';

export type BrainClaimClassification =
  | 'verified_input'
  | 'ai_hypothesis'
  | 'suggested_addition';

export type InputCompletenessLevel = 'low' | 'moderate' | 'high';
export type OutcomeClarityLevel = 'clear' | 'partially_clear' | 'unclear';
export type ImpactValueStatus =
  | 'provided_positive'
  | 'provided_zero'
  | 'not_provided';

export interface BrainAnalysisMeta {
  status: 'draft_advisory';
  requestId: string;
  caseId: string;
  caseCode: string;
  timestamp: string;
  model: string;
  modelAvailabilityStatus: 'provisional' | 'verified';
  inputCompleteness: {
    level: InputCompletenessLevel;
    basis: string;
    meaningNote: string;
  };
  evidenceAccessNote: string;
  autoSaved: false;
}

export interface BrainVerifiedInput {
  classification: 'verified_input';
  sourceField: BrainSourceField;
  value: string;
}

export interface BrainSuggestedNote {
  classification: 'suggested_addition';
  text: string;
}

export interface BrainProblemFraming {
  problemStatement: {
    classification: 'verified_input';
    sourceField: 'summaryStatement';
    text: string;
  };
  affectedBusinessArea: {
    classification: 'verified_input';
    sourceField: 'businessUnit';
    text: string;
  };
  desiredOutcome: {
    classification: 'verified_input';
    sourceField: 'desiredOutcome';
    text: string;
  };
  framingNote: BrainSuggestedNote | null;
}

export interface BrainStatedCause {
  classification: 'verified_input';
  sourceField: 'summaryStatement' | 'backgroundContext';
  statement: string;
}

export interface BrainRootCauseHypothesis {
  classification: 'ai_hypothesis';
  hypothesis: string;
  evidenceNeeded: string;
}

export interface BrainRootCauseAnalysis {
  statedCauses: BrainStatedCause[];
  aiHypotheses: BrainRootCauseHypothesis[];
}

export interface BrainBusinessImpactReview {
  suppliedImpactUsd: number | null;
  impactValueStatus: ImpactValueStatus;
  classification: 'verified_input' | 'suggested_addition';
  sourceField: 'estimatedImpactUsd';
  explanation: string;
  missingImpactInformation: BrainSuggestedNote[];
}

export interface BrainConstraintReview {
  suppliedConstraints: Array<{
    classification: 'verified_input';
    sourceField: 'constraints';
    text: string;
  }>;
  possibleConflicts: Array<{
    classification: 'ai_hypothesis';
    description: string;
  }>;
  informationGaps: BrainSuggestedNote[];
}

export interface BrainStakeholderReview {
  suppliedFunctionalRoles: Array<{
    classification: 'verified_input';
    sourceField: 'stakeholders';
    role: string;
  }>;
  missingStakeholderInformation: BrainSuggestedNote[];
}

export interface BrainDesiredOutcomeReview {
  suppliedOutcome: {
    classification: 'verified_input';
    sourceField: 'desiredOutcome';
    text: string;
  };
  clarityAssessment: OutcomeClarityLevel;
  clarityExplanation: string;
  suggestedClarification: BrainSuggestedNote | null;
}

export interface BrainEvidenceGap {
  classification: 'suggested_addition';
  gap: string;
  whyItMatters: string;
}

export interface BrainClarifyingQuestion {
  classification: 'suggested_addition';
  question: string;
  purpose: string;
}

export interface BrainAnalysisResponse {
  analysisMeta: BrainAnalysisMeta;
  verifiedInputs: BrainVerifiedInput[];
  problemFraming: BrainProblemFraming;
  rootCauseAnalysis: BrainRootCauseAnalysis;
  businessImpactReview: BrainBusinessImpactReview;
  constraintReview: BrainConstraintReview;
  stakeholderReview: BrainStakeholderReview;
  desiredOutcomeReview: BrainDesiredOutcomeReview;
  evidenceGaps: BrainEvidenceGap[];
  clarifyingQuestions: BrainClarifyingQuestion[];
  limitations: string[];
}

export type BrainErrorCode =
  | 'INVALID_REQUEST'
  | 'METHOD_NOT_ALLOWED'
  | 'PAYLOAD_TOO_LARGE'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'GEMINI_NOT_CONFIGURED'
  | 'RATE_LIMITED'
  | 'AI_TIMEOUT'
  | 'AI_RATE_LIMITED'
  | 'AI_INVALID_OUTPUT'
  | 'AI_SERVICE_ERROR';

export interface BrainApiErrorResponse {
  error: {
    code: BrainErrorCode;
    message: string;
    requestId: string;
    retryable: boolean;
    details?: Array<{ field: string; message: string }>;
  };
}

export interface BrainResponseValidationSuccess {
  ok: true;
  data: BrainAnalysisResponse;
}

export interface BrainResponseValidationFailure {
  ok: false;
  ruleCodes: string[];
}

export type BrainResponseValidationResult =
  | BrainResponseValidationSuccess
  | BrainResponseValidationFailure;

export const MAX_RAW_AI_OUTPUT_BYTES = 64 * 1024;

const REQUIRED_MODEL_KEYS = [
  'inputCompletenessLevel',
  'inputCompletenessBasis',
  'framingNote',
  'statedCauses',
  'aiHypotheses',
  'impactExplanation',
  'missingImpactInformation',
  'constraintConflicts',
  'constraintInformationGaps',
  'missingStakeholderInformation',
  'outcomeClarity',
  'outcomeClarityExplanation',
  'outcomeSuggestedClarification',
  'evidenceGaps',
  'clarifyingQuestions',
  'limitations',
] as const;

const ALLOWED_MODEL_KEY_SET: ReadonlySet<string> = new Set(REQUIRED_MODEL_KEYS);
const COMPLETENESS_LEVELS: ReadonlySet<string> = new Set<InputCompletenessLevel>([
  'low',
  'moderate',
  'high',
]);
const CLARITY_LEVELS: ReadonlySet<string> = new Set<OutcomeClarityLevel>([
  'clear',
  'partially_clear',
  'unclear',
]);
const STATED_CAUSE_SOURCES: ReadonlySet<string> = new Set([
  'summaryStatement',
  'backgroundContext',
]);

const ARRAY_LIMITS = {
  statedCauses: 8,
  aiHypotheses: 6,
  missingImpactInformation: 6,
  constraintConflicts: 5,
  constraintInformationGaps: 6,
  missingStakeholderInformation: 6,
  evidenceGaps: 6,
  clarifyingQuestions: 6,
  limitations: 8,
} as const;

const STRING_LIMITS = {
  explanation: 1000,
  item: 600,
} as const;

const EVIDENCE_ACCESS_NOTE =
  'Evidence source names were provided as text labels only. Underlying documents were not read or verified.';

const COMPLETENESS_MEANING_NOTE =
  'Reflects input completeness only, not statistical certainty or prediction confidence.';

const MANDATORY_LIMITATIONS = [
  'Analysis is based solely on structured text supplied in the request; no external systems or records were accessed.',
  'Evidence source entries are unverified text labels only; their underlying documents were not read.',
  'AI hypotheses are non-verified diagnostic possibilities and must be validated before executive action.',
  'This output is advisory only and does not automatically modify any business case or localStorage state.',
] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function cleanText(raw: string): string {
  // Remove control characters except tab, LF, CR, collapse excessive whitespace
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if ((code >= 0 && code <= 8) || code === 11 || code === 12 || (code >= 14 && code <= 31) || code === 127) {
      continue;
    }
    out += raw[i];
  }
  return out.replace(/\s+/g, ' ').trim();
}

function validateRequiredText(
  value: unknown,
  maxLen: number,
  ruleCode: string,
  rules: string[]
): string {
  if (typeof value !== 'string') {
    rules.push(ruleCode);
    return '';
  }
  const cleaned = cleanText(value);
  if (cleaned.length === 0 || cleaned.length > maxLen) {
    rules.push(ruleCode);
    return '';
  }
  return cleaned;
}

function validateOptionalText(
  value: unknown,
  maxLen: number,
  ruleCode: string,
  rules: string[]
): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== 'string') {
    rules.push(ruleCode);
    return null;
  }
  const cleaned = cleanText(value);
  if (cleaned.length === 0) {
    return null;
  }
  if (cleaned.length > maxLen) {
    rules.push(ruleCode);
    return null;
  }
  return cleaned;
}

function validateStringList(
  value: unknown,
  maxItems: number,
  maxLen: number,
  ruleCode: string,
  rules: string[]
): string[] {
  if (!Array.isArray(value) || value.length > maxItems) {
    rules.push(ruleCode);
    return [];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') {
      rules.push(ruleCode);
      return [];
    }
    const cleaned = cleanText(item);
    if (cleaned.length === 0 || cleaned.length > maxLen) {
      rules.push(ruleCode);
      return [];
    }
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(cleaned);
    }
  }
  return out;
}

function hasExactKeys(obj: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Object.keys(obj);
  if (keys.length !== expected.length) {
    return false;
  }
  return expected.every((k) => Object.prototype.hasOwnProperty.call(obj, k));
}

function buildSourceCorpus(problem: BrainProblemInput): string {
  const parts = [
    problem.title,
    problem.businessUnit,
    problem.urgency,
    problem.targetHorizon,
    problem.estimatedImpactUsd === null ? '' : String(problem.estimatedImpactUsd),
    problem.summaryStatement,
    problem.backgroundContext,
    problem.desiredOutcome,
    ...problem.constraints,
    ...problem.stakeholders,
    ...problem.evidenceSources,
  ];
  return parts.join(' ').toLowerCase();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeForGroundingMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    // Keep letters, digits, currency symbols, %, intra-word apostrophes/hyphens, and numeric decimals
    .replace(/[^\p{L}\p{N}\s$€£¥%.'-]/gu, ' ')
    .replace(/(?<!\d)\.|\.(?!\d)/g, ' ')
    .replace(/(?<!\p{L})'|'(?!\p{L})/gu, ' ')
    .replace(/(?<!\p{L})-(?!\p{L})/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const GROUNDING_STOPWORDS: ReadonlySet<string> = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'being', 'but', 'by',
  'did', 'do', 'does', 'for', 'from', 'had', 'has', 'have', 'here', 'in',
  'into', 'is', 'it', 'its', 'no', 'nor', 'not', 'of', 'on', 'or', 'that',
  'the', 'there', 'these', 'this', 'those', 'to', 'was', 'were', 'while',
  'who', 'which', 'with', 'after', 'before', 'when', 'where',
]);

const NEGATION_QUALIFIER_WORDS: ReadonlySet<string> = new Set([
  'not', 'never', 'no', 'none', 'neither', 'nor', 'without', 'cannot',
  "can't", "won't", "don't", "doesn't", "didn't", "isn't", "aren't",
  "wasn't", "weren't", 'unlikely', 'unconfirmed', 'allegedly', 'unless',
]);

function splitIntoSentences(text: string): string[] {
  return text
    .split(/(?<!\d)\.|\.(?!\d)|[?!;\r\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function normalizeWithSentenceBoundaries(text: string): string {
  return splitIntoSentences(text)
    .map((s) => normalizeForGroundingMatch(s))
    .filter((s) => s.length > 0)
    .join(' | ');
}

function isGroundedInSourceField(statement: string, sourceText: string): boolean {
  const normSource = normalizeForGroundingMatch(sourceText);
  const normStatement = normalizeForGroundingMatch(statement);
  if (!normSource || !normStatement) {
    return false;
  }

  // Handle multi-sentence statements with explicit sentence-boundary preservation
  const stmtSentences = splitIntoSentences(statement)
    .map((s) => normalizeForGroundingMatch(s))
    .filter((s) => s.length > 0);
  if (stmtSentences.length > 1) {
    const boundedSource = ` | ${normalizeWithSentenceBoundaries(sourceText)} | `;
    const boundedStatement = ` | ${stmtSentences.join(' | ')} | `;
    return boundedSource.includes(boundedStatement);
  }

  const sourceSentences = splitIntoSentences(sourceText)
    .map((s) => normalizeForGroundingMatch(s))
    .filter((s) => s.length > 0);
  if (sourceSentences.length === 0) {
    return false;
  }

  const statementWords = normStatement.split(' ').filter(Boolean);
  const contentWords = statementWords.filter((w) => !GROUNDING_STOPWORDS.has(w));
  if (contentWords.length === 0) {
    return false;
  }

  for (const srcSentence of sourceSentences) {
    // Full-sentence match (allows legitimate 1-word source sentences like "Delays")
    if (normStatement === srcSentence) {
      return true;
    }

    const paddedSource = ` ${srcSentence} `;
    const paddedStatement = ` ${normStatement} `;
    const matchIdx = paddedSource.indexOf(paddedStatement);
    if (matchIdx === -1) {
      continue;
    }

    // For sub-sentence fragments, require >= 3 words and >= 2 content words
    if (statementWords.length < 3 || contentWords.length < 2) {
      continue;
    }

    // Reject fragments that drop an earlier negation/qualifier in the same sentence
    const prefix = paddedSource.slice(0, matchIdx).trim();
    if (prefix.length > 0) {
      const prefixWords = prefix.split(' ').filter(Boolean);
      const stmtHasNegation = statementWords.some((w) => NEGATION_QUALIFIER_WORDS.has(w));
      const droppedNegation = prefixWords.some((w) => NEGATION_QUALIFIER_WORDS.has(w));
      if (droppedNegation && !stmtHasNegation) {
        continue;
      }
    }

    return true;
  }

  return false;
}

const MULTIPLIER_ZEROS: Readonly<Record<string, number>> = {
  k: 3,
  thousand: 3,
  m: 6,
  mm: 6,
  mn: 6,
  million: 6,
  b: 9,
  bn: 9,
  billion: 9,
};

function scaleDecimalString(numStr: string, multiplierZeros: number): string | null {
  const cleaned = numStr.replace(/[,_\s]/g, '');
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) {
    return null;
  }
  const [intPartRaw, fracPartRaw = ''] = cleaned.split('.');
  let intPart = intPartRaw.replace(/^0+/, '') || '0';
  let fracPart = fracPartRaw;

  if (multiplierZeros > 0) {
    if (fracPart.length <= multiplierZeros) {
      intPart =
        (intPart === '0' ? '' : intPart) +
        fracPart +
        '0'.repeat(multiplierZeros - fracPart.length);
      fracPart = '';
    } else {
      intPart = (intPart === '0' ? '' : intPart) + fracPart.slice(0, multiplierZeros);
      fracPart = fracPart.slice(multiplierZeros);
    }
    intPart = intPart.replace(/^0+/, '') || '0';
  }

  fracPart = fracPart.replace(/0+$/, '');
  return fracPart.length > 0 ? `${intPart}.${fracPart}` : intPart;
}

const CURRENCY_UNIT_MAP: Readonly<Record<string, string>> = {
  $: 'USD',
  usd: 'USD',
  dollar: 'USD',
  dollars: 'USD',
  buck: 'USD',
  bucks: 'USD',
  '€': 'EUR',
  eur: 'EUR',
  euro: 'EUR',
  euros: 'EUR',
  '£': 'GBP',
  gbp: 'GBP',
  pound: 'GBP',
  pounds: 'GBP',
  '¥': 'JPY',
  jpy: 'JPY',
  yen: 'JPY',
  chf: 'CHF',
  franc: 'CHF',
  francs: 'CHF',
  cad: 'CAD',
  aud: 'AUD',
  sgd: 'SGD',
  nzd: 'NZD',
  hkd: 'HKD',
  cny: 'CNY',
  krw: 'KRW',
  inr: 'INR',
};

const ISO_CURRENCY_ALT = 'usd|eur|gbp|jpy|chf|cad|aud|sgd|nzd|hkd|cny|krw|inr';
const CURRENCY_WORD_ALT = 'dollars?|euros?|pounds?|yen|francs?|bucks?';
const CURRENCY_SYMBOL_ALT = '[$€£¥]';
const NUMBER_SUFFIX_ALT = 'thousand|million|billion|bn|mm|mn|mil|k|m|b';

interface ParsedMonetaryClaim {
  unit: string | null; // canonical ISO code, or null for bare context-inferred amounts
  canonicalValue: string; // signed canonical decimal string, e.g. "1500000" or "-1500000"
}

function normalizeCurrencyUnit(rawUnit: string | undefined): string | null {
  if (!rawUnit) {
    return null;
  }
  return CURRENCY_UNIT_MAP[rawUnit.trim().toLowerCase()] ?? null;
}

function applySign(canonical: string, signChar: string | undefined): string {
  if (!signChar || canonical === '0') {
    return canonical;
  }
  if (signChar === '-' || signChar === '\u2212') {
    return `-${canonical}`;
  }
  return canonical;
}

const NUMBER_WORD_VALUES: Readonly<Record<string, number>> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const NUMBER_SCALE_VALUES: Readonly<Record<string, number>> = {
  hundred: 100,
  thousand: 1_000,
  million: 1_000_000,
  billion: 1_000_000_000,
};

function parseSpelledNumberPhrase(phrase: string): string | null {
  const cleaned = phrase
    .toLowerCase()
    .replace(/\u2212/g, '-')
    .trim();
  const isNegative = /^(?:negative|minus)\s+/.test(cleaned);
  const body = cleaned
    .replace(/^(?:negative|minus|positive|plus)\s+/, '')
    .replace(/-/g, ' ')
    .replace(/\band\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!body) {
    return null;
  }
  if (body === 'half a million' || body === 'half million') {
    return applySign('500000', isNegative ? '-' : undefined);
  }
  if (body === 'half a billion' || body === 'half billion') {
    return applySign('500000000', isNegative ? '-' : undefined);
  }
  if (body === 'a million') {
    return applySign('1000000', isNegative ? '-' : undefined);
  }
  if (body === 'a billion') {
    return applySign('1000000000', isNegative ? '-' : undefined);
  }
  if (body === 'a thousand') {
    return applySign('1000', isNegative ? '-' : undefined);
  }
  const tokens = body.split(' ');
  let total = 0;
  let current = 0;
  let matchedAny = false;

  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i];
    if (t === 'point' && i + 1 < tokens.length) {
      const next = NUMBER_WORD_VALUES[tokens[i + 1]];
      if (next !== undefined && next >= 0 && next <= 9) {
        current += next / 10;
        matchedAny = true;
        i += 1;
        continue;
      }
      return null;
    }
    if (t in NUMBER_WORD_VALUES) {
      current += NUMBER_WORD_VALUES[t];
      matchedAny = true;
    } else if (t === 'hundred') {
      current = (current === 0 ? 1 : current) * 100;
      matchedAny = true;
    } else if (t === 'thousand' || t === 'million' || t === 'billion') {
      const scale = NUMBER_SCALE_VALUES[t];
      total += (current === 0 ? 1 : current) * scale;
      current = 0;
      matchedAny = true;
    } else if (t === 'a' || t === 'an') {
      continue;
    } else {
      return null;
    }
  }

  if (!matchedAny) {
    return null;
  }
  const value = total + current;
  if (!Number.isFinite(value)) {
    return null;
  }
  const canonical = scaleDecimalString(String(value), 0);
  return canonical === null ? null : applySign(canonical, isNegative ? '-' : undefined);
}

const SPELLED_NUMBER_WORD =
  '(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|couple|several|few|half|quarter|dozen|millions|billions|thousands)';

const SPELLED_SCALE_WORD = '(?:hundred|thousand|million|billion|millions|billions|thousands)';

const PREFIX_CURRENCY_REGEX = new RegExp(
  `(?<![A-Za-z0-9_])([+\\-\u2212])?\\s*(${CURRENCY_SYMBOL_ALT}|(?:${ISO_CURRENCY_ALT})\\b)\\s*(?:([+\\-\u2212])\\s*)?(\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.(\\d+))?(?:\\s*(${NUMBER_SUFFIX_ALT})\\b)?`,
  'gi'
);

const SUFFIX_CURRENCY_REGEX = new RegExp(
  `(?<![A-Za-z0-9_.-])([+\\-\u2212])?(\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.(\\d+))?(?:\\s*(${NUMBER_SUFFIX_ALT})\\b)?\\s*(${ISO_CURRENCY_ALT}|${CURRENCY_WORD_ALT})\\b`,
  'gi'
);

const BARE_FIN_ABBREV_REGEX = new RegExp(
  `\\b(?:cost|costs|loss|losses|exposure|impact|budget|spend|spending|savings?|revenue|profit|penalty|penalties|fine|fines|value|worth|fee|fees|exceed|exceeds|exceeded|hit|hits|reach|reaches|reached|estimate|estimated)\\s+(?:of|is|are|was|were|at|by|over|under|near|around|about|up\\s+to|could\\s+(?:reach|exceed|hit))?\\s*([+\\-\u2212])?(\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.(\\d+))?\\s*(thousand|million|billion|bn|mm|mn|mil|k|m|b)\\b`,
  'gi'
);

const SPELLED_SUFFIX_CURRENCY_REGEX = new RegExp(
  `\\b((?:(?:negative|minus|positive|plus)\\s+)?(?:(?:a|an|half\\s+a|half|a\\s+few|a\\s+couple(?:\\s+of)?|several)\\s+)?${SPELLED_NUMBER_WORD}(?:[\\s-]+(?:and|point|${SPELLED_NUMBER_WORD}))*)\\s+(?:in\\s+)?(${ISO_CURRENCY_ALT}|${CURRENCY_WORD_ALT}|grand)\\b`,
  'gi'
);

const SPELLED_PREFIX_CURRENCY_REGEX = new RegExp(
  `\\b(${ISO_CURRENCY_ALT})\\s+((?:(?:negative|minus|positive|plus)\\s+)?(?:(?:a|an|half\\s+a|half|a\\s+few|a\\s+couple(?:\\s+of)?|several)\\s+)?${SPELLED_NUMBER_WORD}(?:[\\s-]+(?:and|point|${SPELLED_NUMBER_WORD}))*)\\b`,
  'gi'
);

const SPELLED_FIN_CONTEXT_NO_UNIT_REGEX = new RegExp(
  `\\b(?:cost|costs|loss|losses|exposure|impact|budget|spend|spending|savings?|revenue|profit|penalty|penalties|fine|fines|value|worth|exceed|exceeds|exceeded|hit|reach|reaches|reached)\\s+(?:of|is|are|was|were|at|by|over|up\\s+to|could\\s+(?:reach|exceed|hit))?\\s*((?:(?:negative|minus)\\s+)?(?:(?:a|an|half\\s+a|half|a\\s+few|a\\s+couple(?:\\s+of)?|several)\\s+)?(?:${SPELLED_NUMBER_WORD}[\\s-]+)*${SPELLED_SCALE_WORD})(?!\\s+of\\s+(?:users?|customers?|tickets?|items?|records?|people|requests?|orders?|employees?|hours?|minutes?|seconds?|days?))\\b`,
  'gi'
);

function extractMonetaryClaims(text: string): ParsedMonetaryClaim[] {
  const claims: ParsedMonetaryClaim[] = [];

  for (const match of text.matchAll(PREFIX_CURRENCY_REGEX)) {
    const sign = match[1] ?? match[3];
    const unit = normalizeCurrencyUnit(match[2]);
    const rawNum = match[5] ? `${match[4]}.${match[5]}` : match[4];
    const suffix = match[6]?.toLowerCase() ?? '';
    const zeros = suffix ? (MULTIPLIER_ZEROS[suffix] ?? 0) : 0;
    const baseCanonical = scaleDecimalString(rawNum, zeros);
    if (baseCanonical !== null && unit !== null) {
      claims.push({ unit, canonicalValue: applySign(baseCanonical, sign) });
    }
  }

  for (const match of text.matchAll(SUFFIX_CURRENCY_REGEX)) {
    const sign = match[1];
    const rawNum = match[3] ? `${match[2]}.${match[3]}` : match[2];
    const suffix = match[4]?.toLowerCase() ?? '';
    const zeros = suffix ? (MULTIPLIER_ZEROS[suffix] ?? 0) : 0;
    const unit = normalizeCurrencyUnit(match[5]);
    const baseCanonical = scaleDecimalString(rawNum, zeros);
    if (baseCanonical !== null && unit !== null) {
      claims.push({ unit, canonicalValue: applySign(baseCanonical, sign) });
    }
  }

  for (const match of text.matchAll(BARE_FIN_ABBREV_REGEX)) {
    const sign = match[1];
    const rawNum = match[3] ? `${match[2]}.${match[3]}` : match[2];
    const suffix = match[4]?.toLowerCase() ?? '';
    const zeros = suffix ? (MULTIPLIER_ZEROS[suffix] ?? 0) : 0;
    const baseCanonical = scaleDecimalString(rawNum, zeros);
    if (baseCanonical !== null) {
      claims.push({ unit: null, canonicalValue: applySign(baseCanonical, sign) });
    }
  }

  for (const match of text.matchAll(SPELLED_SUFFIX_CURRENCY_REGEX)) {
    const numPhrase = match[1] ?? '';
    const unitRaw = (match[2] ?? '').toLowerCase();
    if (unitRaw === 'grand') {
      const val = parseSpelledNumberPhrase(`${numPhrase} thousand`);
      if (val !== null) {
        claims.push({ unit: null, canonicalValue: val });
      }
      continue;
    }
    const unit = normalizeCurrencyUnit(unitRaw);
    const val = parseSpelledNumberPhrase(numPhrase);
    if (val !== null && unit !== null) {
      claims.push({ unit, canonicalValue: val });
    } else if (unit !== null) {
      // Unparseable vague spelled-out phrase (e.g., "several million dollars") -> force ground-phrase check
      claims.push({ unit, canonicalValue: `__RAW__:${normalizeForGroundingMatch(match[0])}` });
    }
  }

  for (const match of text.matchAll(SPELLED_PREFIX_CURRENCY_REGEX)) {
    const unit = normalizeCurrencyUnit(match[1]);
    const numPhrase = match[2] ?? '';
    const val = parseSpelledNumberPhrase(numPhrase);
    if (val !== null && unit !== null) {
      claims.push({ unit, canonicalValue: val });
    } else if (unit !== null) {
      claims.push({ unit, canonicalValue: `__RAW__:${normalizeForGroundingMatch(match[0])}` });
    }
  }

  for (const match of text.matchAll(SPELLED_FIN_CONTEXT_NO_UNIT_REGEX)) {
    const numPhrase = match[1] ?? '';
    const val = parseSpelledNumberPhrase(numPhrase);
    if (val !== null) {
      claims.push({ unit: null, canonicalValue: val });
    } else {
      claims.push({ unit: null, canonicalValue: `__RAW__:${normalizeForGroundingMatch(match[0])}` });
    }
  }

  return claims;
}

const NUMERIC_PERCENT_REGEX =
  /(?<![A-Za-z0-9_.])([+\-\u2212])?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*(?:%|percent\b|percentage\s+points?\b|pct\.?(?![A-Za-z]))/gi;

const SPELLED_PERCENT_REGEX = new RegExp(
  `\\b((?:(?:negative|minus|positive|plus)\\s+)?${SPELLED_NUMBER_WORD}(?:[\\s-]+(?:and|point|${SPELLED_NUMBER_WORD}))*)\\s+(?:percent|pct\\.?|percentage\\s+points?)\\b`,
  'gi'
);

function extractCanonicalPercents(text: string): string[] {
  const out: string[] = [];
  for (const match of text.matchAll(NUMERIC_PERCENT_REGEX)) {
    const sign = match[1];
    const rawNum = match[3] ? `${match[2]}.${match[3]}` : match[2];
    const baseCanonical = scaleDecimalString(rawNum, 0);
    if (baseCanonical !== null) {
      out.push(applySign(baseCanonical, sign));
    }
  }
  for (const match of text.matchAll(SPELLED_PERCENT_REGEX)) {
    const val = parseSpelledNumberPhrase(match[1] ?? '');
    if (val !== null) {
      out.push(val);
    } else {
      out.push(`__RAW__:${normalizeForGroundingMatch(match[0])}`);
    }
  }
  return out;
}

function buildGroundedNumericSets(
  corpus: string,
  estimatedImpactUsd: number | null
): {
  currencyByUnit: Set<string>;
  currencyValuesAnyUnit: Set<string>;
  percentValues: Set<string>;
} {
  const currencyByUnit = new Set<string>();
  const currencyValuesAnyUnit = new Set<string>();
  const percentValues = new Set<string>();

  if (typeof estimatedImpactUsd === 'number' && Number.isFinite(estimatedImpactUsd)) {
    const canonical = scaleDecimalString(String(Math.abs(estimatedImpactUsd)), 0);
    if (canonical !== null) {
      const signed = applySign(canonical, estimatedImpactUsd < 0 ? '-' : undefined);
      currencyByUnit.add(`USD:${signed}`);
      currencyValuesAnyUnit.add(signed);
    }
  }

  for (const claim of extractMonetaryClaims(corpus)) {
    if (claim.canonicalValue.startsWith('__RAW__:')) {
      continue;
    }
    currencyValuesAnyUnit.add(claim.canonicalValue);
    if (claim.unit !== null) {
      currencyByUnit.add(`${claim.unit}:${claim.canonicalValue}`);
    }
  }

  for (const pct of extractCanonicalPercents(corpus)) {
    if (!pct.startsWith('__RAW__:')) {
      percentValues.add(pct);
    }
  }

  return { currencyByUnit, currencyValuesAnyUnit, percentValues };
}

function extractDateTokens(text: string): string[] {
  const isoOrSlash = /\b(?:19|20)\d{2}[-/](?:0?[1-9]|1[0-2])[-/](?:0?[1-9]|[12]\d|3[01])\b/g;
  const monthDayYear =
    /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+\d{1,2}(?:,?\s+(?:19|20)\d{2})?\b/gi;
  const monthYear =
    /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(?:19|20)\d{2}\b/gi;
  const quarter = /\bQ[1-4](?:\s*(?:FY)?\s*(?:'?\d{2}|(?:19|20)\d{2}))?\b/gi;
  const fiscalYear = /\bFY\s*(?:'?\d{2}|(?:19|20)\d{2})\b/gi;
  const fiscalYearSpelled = /\bfiscal\s+year\s+(?:'?\d{2}|(?:19|20)\d{2})\b/gi;
  const halfYear = /\bH[12]\s*(?:FY\s*)?(?:'?\d{2}|(?:19|20)\d{2})\b/gi;
  const halfYearSpelled =
    /\b(?:first|second|1st|2nd)\s+half(?:\s+(?:of\s+)?(?:(?:FY\s*)?(?:'?\d{2}|(?:19|20)\d{2})))?\b/gi;
  const ordinalQuarter =
    /\b(?:first|second|third|fourth|1st|2nd|3rd|4th)\s+quarter(?:\s+(?:of\s+)?(?:19|20)\d{2})?\b/gi;
  const bareYear =
    /(?<![A-Za-z0-9_.\-$€£¥])(?:19|20)\d{2}(?!\s*(?:usd|eur|gbp|jpy|chf|cad|aud|sgd|dollars?|euros?|pounds?|yen|ms|s|kb|mb|gb|tb|px|%|percent|pct|tickets?|users?|orders?|items?|requests?|hours?|minutes?)\b)(?![A-Za-z0-9_])(?!\.\d)/gi;
  const relativePeriod =
    /\b(?:next|last|this)\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|week|month|quarter|year)\b/gi;
  const relativeDeadline =
    /\b(?:by|before|until|at)\s+(?:the\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|end\s+of\s+(?:the\s+)?(?:day|week|month|quarter|year)|month[- ]end|quarter[- ]end|year[- ]end|mid[- ]year|eod|eow|eom|eoq|eoy)\b/gi;
  const bareWeekday =
    /\b(?:on|until|before|after|since|every)\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi;
  const relativeDay = /\b(?:tomorrow|yesterday|tonight)\b/gi;
  const relativeDuration =
    /\b(?:within|in)\s+(?:the\s+next\s+)?(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve|thirty|sixty|ninety)\s+(?:business\s+)?(?:days?|weeks?|months?|quarters?|years?)\b/gi;
  const rollingWindow =
    /\b(?:over|for|during|across)\s+the\s+(?:next|past|last|coming)\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve|thirty|sixty|ninety)\s+(?:business\s+)?(?:days?|weeks?|months?|quarters?|years?)\b/gi;
  const relativeOffset =
    /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve|thirty|sixty|ninety)\s+(?:business\s+)?(?:days?|weeks?|months?|quarters?|years?)\s+(?:from\s+(?:now|today)|ago|later|earlier)\b/gi;

  return [
    ...(text.match(isoOrSlash) ?? []),
    ...(text.match(monthDayYear) ?? []),
    ...(text.match(monthYear) ?? []),
    ...(text.match(quarter) ?? []),
    ...(text.match(fiscalYear) ?? []),
    ...(text.match(fiscalYearSpelled) ?? []),
    ...(text.match(halfYear) ?? []),
    ...(text.match(halfYearSpelled) ?? []),
    ...(text.match(ordinalQuarter) ?? []),
    ...(text.match(bareYear) ?? []),
    ...(text.match(relativePeriod) ?? []),
    ...(text.match(relativeDeadline) ?? []),
    ...(text.match(bareWeekday) ?? []),
    ...(text.match(relativeDay) ?? []),
    ...(text.match(relativeDuration) ?? []),
    ...(text.match(rollingWindow) ?? []),
    ...(text.match(relativeOffset) ?? []),
  ];
}

function extractActiveClausePrefix(text: string, matchIndex: number): string {
  const rawPrefix = text.slice(Math.max(0, matchIndex - 160), matchIndex).toLowerCase();
  const hardBoundary = Math.max(
    rawPrefix.lastIndexOf('.'),
    rawPrefix.lastIndexOf('!'),
    rawPrefix.lastIndexOf('?'),
    rawPrefix.lastIndexOf(';'),
    rawPrefix.lastIndexOf(':')
  );
  let prefix = hardBoundary >= 0 ? rawPrefix.slice(hardBoundary + 1) : rawPrefix;

  const trimmedStart = prefix.trimStart();
  if (/^(?:although|though|while|whereas|even\s+though|despite|in\s+spite\s+of|without)\b/.test(trimmedStart)) {
    const commaIdx = trimmedStart.indexOf(',');
    if (commaIdx >= 0) {
      prefix = trimmedStart.slice(commaIdx + 1);
    }
  }

  const clauseSplitPattern =
    /(?:,\s*(?:and|but|yet|however|while|whereas|although|though|nevertheless|nonetheless|instead|because|since|so|therefore|thus|only|except|still|already)\b|\b(?:but|however|whereas|although|though)\b)/gi;
  let lastSplitEnd = -1;
  let lastSplitWord = '';
  for (const m of prefix.matchAll(clauseSplitPattern)) {
    if (m.index !== undefined) {
      lastSplitEnd = m.index + m[0].length;
      lastSplitWord = m[0].replace(/^,\s*/, '').toLowerCase();
    }
  }
  if (lastSplitEnd >= 0) {
    let afterSplit = prefix.slice(lastSplitEnd);
    if (/^(?:although|though|while|whereas)$/.test(lastSplitWord)) {
      const subCommaIdx = afterSplit.indexOf(',');
      if (subCommaIdx >= 0) {
        afterSplit = afterSplit.slice(subCommaIdx + 1);
      }
    }
    prefix = afterSplit;
  }

  return prefix;
}

function isNegatedOrModalBefore(text: string, matchIndex: number): boolean {
  const prefix = extractActiveClausePrefix(text, matchIndex);
  const directNegation =
    /\b(?:not|never|no|without|neither|nor|cannot|can't|won't|would|could|should|might|may|will|can|must|to|whether|if|unless|be|being|been\s+not|not\s+been|never\s+been|not\s+yet\s+been|unable\s+to\s+be|need(?:s|ed)?\s+to|required\s+to|help|review)\s+(?:the\s+)?$/.test(
      prefix
    ) ||
    /\b(?:has|have|had|was|were|is|are|remain|remains|remained)\s+(?:not|never)(?:\s+yet)?(?:\s+been)?\s+(?:(?:independently|externally|formally|separately)(?:\s+or\s+(?:independently|externally|formally|separately))?\s+)?$/.test(
      prefix
    ) ||
    /\b(?:not|never|neither)(?:\s+been)?\s+(?:(?:read|opened|reviewed|checked|inspected|audited|verified|validated|confirmed|accessed|provided|available|supplied|externally|independently)\s+)+(?:or|nor)\s+(?:been\s+)?$/.test(
      prefix
    );
  if (directNegation) {
    return true;
  }

  const trimmed = prefix.trimStart();
  const passiveNegatedSubject =
    /^(?:(?:and|or|also|furthermore|additionally|importantly|note(?:\s+that)?)\s+)?(?:no(?!\s+(?:wonder|doubt|matter)\b)|none(?:\s+of(?:\s+the)?)?|neither(?:\s+of(?:\s+the)?)?)\b([a-z0-9,'"()\-/\s&]{1,120}?)\b(?:was|were|is|are|has\s+been|have\s+been|had\s+been|been|being)\s+(?:(?:independently|externally|formally|separately)(?:\s+or\s+(?:independently|externally|formally|separately))?\s+)?$/.exec(
      trimmed
    );
  if (!passiveNegatedSubject) {
    return false;
  }
  const subjectSpan = passiveNegatedSubject[1] ?? '';
  if (
    /\b(?:that|which|who|where|when|but|however|yet|except|although|though|while|whereas|since|because|only|still|already|was|were|is|are|has|have|had|did|does|do|confirmed|verified|audited|validated|showed|indicated|proved|found)\b/.test(
      subjectSpan
    )
  ) {
    return false;
  }
  return true;
}

function hasAnyUngroundedEvidenceMatch(text: string, patterns: RegExp[], checkNegation = false): boolean {
  for (const basePattern of patterns) {
    const flags = basePattern.flags.includes('g') ? basePattern.flags : `${basePattern.flags}g`;
    const regex = new RegExp(basePattern.source, flags);
    for (const match of text.matchAll(regex)) {
      if (checkNegation && typeof match.index === 'number' && isNegatedOrModalBefore(text, match.index)) {
        continue;
      }
      return true;
    }
  }
  return false;
}

const CLAIMED_DOCUMENT_READ_PATTERNS = [
  /\b(?:i|we)\s+(?:have\s+)?(?:read|reviewed|opened|verified|inspected|audited|analyzed|checked|pulled|examined|consulted)\s+(?:the\s+)?(?:attached|uploaded|underlying|actual|source)\b/i,
  /\baccording\s+to\s+the\s+(?:attached|uploaded|underlying)\s+(?:sheet|document|pdf|log|file|report|export|spreadsheet|deck|records?)\b/i,
  /\b(?:our|my)\s+(?:review|analysis|audit|inspection|examination)\s+of\s+(?:the\s+)?(?:attached|uploaded|underlying|actual)\b/i,
  /\b(?:we|i)\s+(?:have\s+)?(?:conducted|completed|performed|ran|checked|verified|validated)\s+(?:an?\s+)?(?:external|independent|market|industry|online|web|benchmark|third[- ]party)?\s*(?:research|verification|benchmarking|fact[- ]check|lookup|search|audit|investigation)\b/i,
];

const CLAIMED_ASSERTIVE_ARTIFACT_OR_RESEARCH_PATTERNS = [
  /\b(?:the\s+)?(?:attached|uploaded|underlying)\s+(?:sheet|document|pdf|log|file|report|export|spreadsheet|deck)\s+(?:confirms?|confirmed|shows?|showed|proves?|proved|reveals?|revealed|indicates?|indicated|demonstrates?|demonstrated)\b/i,
  /\b(?:the\s+)?(?:report|document|sheet|spreadsheet|export|pdf|logs?|records?|file|deck|dashboard|ticket\s+logs?|dataset)\s+(?:confirms?|confirmed|proves?|proved|shows?|showed|reveals?|revealed|demonstrates?|demonstrated|establishes?|established|validates?|validated)\b/i,
  /\b(?:industry|market|external|third[- ]party|independent|peer|sector|published|academic)\s+(?:benchmarks?|studies|study|research|data|reports?|surveys?|analyses|analysis|findings?|standards?|evidence)\s+(?:confirms?|confirmed|proves?|proved|shows?|showed|reveals?|revealed|indicates?|indicated|demonstrates?|demonstrated|suggests?|suggested|establishes?|established|finds?|found)\b/i,
  /\b(?:externally|independently)\s+(?:verified|validated|confirmed|researched|audited|checked)\b/i,
];

function buildEvidenceSourceReadPatterns(evidenceSources: string[]): RegExp[] {
  const patterns: RegExp[] = [];
  for (const rawSource of evidenceSources) {
    const source = rawSource.trim();
    if (source.length < 4) {
      continue;
    }
    const escaped = escapeRegExp(source);
    // Catch nominalized review claims: "our review of <source>", "analysis of <source>"
    patterns.push(
      new RegExp(
        `(?<!\\bno\\s)(?<!\\bwithout\\s)\\b(?:our|my|the)\\s+(?:review|analysis|audit|inspection|examination)\\s+of\\s+(?:the\\s+)?${escaped}\\b`,
        'i'
      )
    );
    // Catch explicit check/review actions referencing the source directly
    patterns.push(
      new RegExp(
        `(?<!\\bnot\\s)(?<!\\bnever\\s)\\b(?:i|we)\\s+(?:have\\s+)?(?:read|reviewed|checked|opened|verified|inspected|audited|analyzed|examined|pulled)\\s+(?:the\\s+)?${escaped}\\b`,
        'i'
      )
    );
    // Catch "according to <source>", "per <source>", "as shown in <source>", "after reviewing <source>"
    patterns.push(
      new RegExp(
        `\\b(?:according\\s+to|per|as\\s+(?:shown|documented|confirmed|reported|noted|stated)\\s+in|after\\s+(?:reviewing|analyzing|auditing|reading|inspecting|checking)|upon\\s+(?:reviewing|analyzing|inspecting))\\s+(?:the\\s+)?${escaped}\\b`,
        'i'
      )
    );
    // Catch "based on <source>", exempting advisory statements saying it is unavailable / not provided / not reviewed
    patterns.push(
      new RegExp(
        `\\bbased\\s+on\\s+(?:the\\s+)?${escaped}\\b(?!\\s+(?:being\\s+)?(?:unavailable|not\\s+(?:being\\s+)?(?:available|provided|reviewed|read|verified|accessible)|missing|label|labels|text\\s+label|only))`,
        'i'
      )
    );
    // Catch assertive finding verbs referencing the source directly, skipping negated/modal phrasing
    patterns.push(
      new RegExp(
        `(?<!\\bto\\s)(?<!\\bwhether\\s)(?<!\\bwould\\s)(?<!\\bcould\\s)(?<!\\bshould\\s)(?<!\\bmight\\s)(?<!\\bmay\\s)(?<!\\bwill\\s)(?<!\\bcan\\s)(?<!\\bcannot\\s)(?<!\\bnot\\s)(?<!\\bhelp\\s)(?<!\\bconfirm\\s)\\b${escaped}\\b\\s+(?:confirms?|confirmed|proves?|proved|shows?|showed|reveals?|revealed|demonstrates?|demonstrated|indicates?|indicated|establishes?|established|validates?|validated)\\b`,
        'i'
      )
    );
    // Catch passive claim "<source> was reviewed/read/analyzed" when not negated
    patterns.push(
      new RegExp(
        `\\b${escaped}\\b\\s+(?:was|were|has\\s+been|have\\s+been)\\s+(?!not\\b|never\\b)(?:reviewed|read|analyzed|audited|verified|inspected|checked)\\b`,
        'i'
      )
    );
  }
  return patterns;
}

// Run evidence checks using explicit claims + negation-aware generic artifact/research checks
function hasUngroundedEvidenceClaim(text: string, evidenceSourcePatterns: RegExp[]): boolean {
  if (hasAnyUngroundedEvidenceMatch(text, CLAIMED_DOCUMENT_READ_PATTERNS, false)) {
    return true;
  }
  if (hasAnyUngroundedEvidenceMatch(text, CLAIMED_ASSERTIVE_ARTIFACT_OR_RESEARCH_PATTERNS, true)) {
    return true;
  }
  if (hasAnyUngroundedEvidenceMatch(text, evidenceSourcePatterns, false)) {
    return true;
  }
  return false;
}

// Case-sensitive on name tokens while matching Title Case, lowercase, or uppercase honorifics
const HONORIFIC_PERSON_NAME_REGEX =
  /(?:^|[^\p{L}])(?:[Mm][Rr][Ss]?|[Mm][Ss]|[Mm][Xx]|[Dd][Rr]|[Pp][Rr][Oo][Ff])\.?\s+((?:[A-Z]\.\s+)?[A-Z][a-z]{1,}(?:[-'][A-Z]?[a-z]+)?(?:\s+[A-Z]\.?)?(?:\s+[A-Z][a-z]{1,}(?:[-'][A-Z]?[a-z]+)?)?)/gu;

const ATTRIBUTION_PERSON_NAME_REGEX =
  /\b(?:contact|escalate(?:d)?\s+to|led\s+by|managed\s+by|owned\s+by|reported\s+by|according\s+to|approved\s+by|assigned\s+to|prepared\s+by|authored\s+by|chaired\s+by|signed\s+(?:off\s+)?by|reviewed\s+by|confirmed\s+by|flagged\s+by|submitted\s+by|briefed\s+by|delegated\s+to|routed\s+to|loop\s+in|consult|coordinate\s+with|verify\s+with|ask|notify)\s+(?:the\s+)?((?:[A-Z]\.\s+)?[A-Z][a-z]{1,}(?:[-'][A-Z]?[a-z]+)?(?:\s+[A-Z]\.?)?\s+[A-Z][a-z]{1,}(?:[-'][A-Z]?[a-z]+)?)/g;

const ROLE_TITLE_PERSON_NAME_REGEX =
  /\b(?:VP|SVP|EVP|CEO|CFO|COO|CTO|CIO|CISO|CMO|CHRO|Director|Manager|Head|Lead|President|Chair|Founder|Partner|Supervisor|Officer)\s+([A-Z][a-z]{2,}(?:[-'][A-Z]?[a-z]+)?\s+[A-Z][a-z]{2,}(?:[-'][A-Z]?[a-z]+)?)\b/g;

// Focused list of unambiguous common given names (avoids ordinary English words like Mark/May/Will/Grant/Hope/Bill).
const COMMON_GIVEN_NAMES: ReadonlySet<string> = new Set([
  'sarah', 'michael', 'david', 'jennifer', 'jessica', 'daniel', 'matthew', 'andrew',
  'james', 'robert', 'william', 'richard', 'thomas', 'christopher', 'joseph', 'anthony',
  'steven', 'paul', 'kevin', 'brian', 'george', 'edward', 'ronald', 'timothy', 'jason',
  'jeffrey', 'ryan', 'jacob', 'gary', 'nicholas', 'eric', 'jonathan', 'stephen', 'larry',
  'justin', 'scott', 'brandon', 'benjamin', 'samuel', 'gregory', 'alexander', 'patrick',
  'raymond', 'dennis', 'jerry', 'tyler', 'aaron', 'jose', 'adam', 'nathan', 'henry',
  'douglas', 'zachary', 'peter', 'kyle', 'walter', 'ethan', 'jeremy', 'harold', 'keith',
  'christian', 'roger', 'noah', 'gerald', 'carl', 'terry', 'sean', 'austin', 'arthur',
  'lawrence', 'jesse', 'dylan', 'bryan', 'jordan', 'albert', 'bruce', 'gabriel', 'logan',
  'alan', 'juan', 'wayne', 'ralph', 'randy', 'eugene', 'vincent', 'russell', 'elijah',
  'louis', 'philip', 'johnny', 'john', 'mary', 'patricia', 'linda', 'barbara', 'elizabeth',
  'susan', 'karen', 'lisa', 'nancy', 'betty', 'margaret', 'sandra', 'ashley', 'kimberly',
  'emily', 'donna', 'michelle', 'dorothy', 'carol', 'amanda', 'melissa', 'deborah',
  'stephanie', 'rebecca', 'sharon', 'laura', 'cynthia', 'kathleen', 'amy', 'angela',
  'shirley', 'anna', 'brenda', 'pamela', 'emma', 'nicole', 'helen', 'samantha', 'katherine',
  'christine', 'debra', 'rachel', 'carolyn', 'janet', 'catherine', 'maria', 'heather',
  'diane', 'ruth', 'julie', 'olivia', 'virginia', 'kelly', 'lauren', 'christina', 'joan',
  'evelyn', 'judith', 'megan', 'andrea', 'cheryl', 'hannah', 'jacqueline', 'martha',
  'gloria', 'teresa', 'sara', 'madison', 'frances', 'kathryn', 'janice', 'abigail',
  'alice', 'julia', 'judy', 'sophia', 'denise', 'beverly', 'charlotte', 'marie', 'diana',
  'brittany', 'natalie', 'isabella', 'theresa', 'kayla', 'alexis', 'lori', 'elena',
  'priya', 'ananya', 'wei', 'ming', 'kenji', 'hiroshi', 'yuki', 'sakura', 'ravi', 'arjun',
  'vikram', 'amit', 'deepak', 'suresh', 'carlos', 'diego', 'sofia', 'mateo', 'alejandro',
  'luis', 'miguel', 'fernando', 'ricardo', 'lucas', 'marcus', 'liam', 'maya', 'chloe',
  'omar', 'fatima', 'ahmed', 'hassan', 'yusuf', 'amina', 'layla', 'tariq', 'kiran',
  'nadia', 'rohan', 'sneha', 'meera', 'sanjay', 'rajesh', 'nikhil', 'aisha', 'sora',
  'taro', 'linh', 'minh', 'huy', 'trang', 'tuan', 'sophie', 'claire', 'martin', 'derek',
  'trevor', 'simon', 'colin', 'graham', 'owen', 'ian', 'neil', 'ross', 'craig', 'stuart',
]);

const NON_PERSON_BUSINESS_WORDS: ReadonlySet<string> = new Set([
  'team', 'group', 'unit', 'center', 'centre', 'operations', 'operation', 'support',
  'service', 'services', 'system', 'systems', 'platform', 'plan', 'report', 'reports',
  'review', 'export', 'office', 'department', 'division', 'region', 'regional',
  'district', 'city', 'street', 'avenue', 'road', 'park', 'bridge', 'lake', 'hill',
  'plaza', 'tower', 'point', 'view', 'bay', 'line', 'gate', 'mode', 'index', 'score',
  'metric', 'metrics', 'log', 'logs', 'sheet', 'deck', 'board', 'council', 'committee',
  'lead', 'manager', 'director', 'analyst', 'officer', 'sponsor', 'head', 'desk',
  'portal', 'cloud', 'data', 'solutions', 'global', 'north', 'south', 'east', 'west',
  'central', 'enterprise', 'digital', 'finance', 'sales', 'legal', 'security', 'risk',
  'supply', 'chain', 'order', 'ticket', 'queue', 'branch', 'clinic', 'plant', 'store',
  'studio', 'labs', 'lab', 'works', 'corp', 'inc', 'ltd', 'llc', 'company', 'business',
  'governance', 'compliance', 'policy', 'budget', 'roadmap', 'backlog', 'pipeline',
  'summary', 'brief', 'statement', 'context', 'outcome', 'constraint', 'constraints',
  'stakeholder', 'stakeholders', 'evidence', 'source', 'sources', 'management', 'executive',
  'america', 'europe', 'asia', 'pacific', 'africa', 'kingdom', 'states', 'university',
  'hospital', 'bank', 'holdings', 'international', 'technologies', 'technology',
  'customer', 'quality', 'assurance', 'product', 'engineering', 'infrastructure', 'marketing',
  'criterion', 'series', 'ethics', 'numbers', 'number', 'method', 'model', 'theorem',
  'law', 'principle', 'effect', 'curve', 'ratio', 'factor', 'matrix', 'analysis',
  'framework', 'standard', 'standards', 'protocol', 'guidance', 'program', 'initiative',
  'project', 'calendar', 'history', 'studies', 'study', 'channel', 'tier', 'level',
  'phase', 'stage', 'cycle', 'rate', 'margin', 'cost', 'revenue', 'strategy', 'audit',
  'time', 'times', 'vulnerability', 'vulnerabilities', 'headcount', 'staffing', 'hiring',
  'capacity', 'dependency', 'dependencies', 'bottleneck', 'disruption', 'shortage',
  'failure', 'delay', 'delays', 'escalation', 'drift', 'leakage', 'overrun', 'slippage',
  'issue', 'issues', 'impact', 'exposure', 'horizon', 'limit', 'limits', 'threshold',
  'thresholds', 'target', 'targets', 'gap', 'gaps', 'execution', 'transition',
]);

function hasUnsupportedPersonName(text: string, normCorpus: string): boolean {
  const paddedCorpus = ` ${normCorpus} `;

  for (const match of text.matchAll(HONORIFIC_PERSON_NAME_REGEX)) {
    const candidate = match[1];
    const normCand = normalizeForGroundingMatch(candidate);
    if (normCand && !paddedCorpus.includes(` ${normCand} `)) {
      return true;
    }
  }

  for (const match of text.matchAll(ATTRIBUTION_PERSON_NAME_REGEX)) {
    const candidate = match[1];
    const parts = candidate.toLowerCase().replace(/\./g, '').split(/\s+/);
    if (parts.some((p) => NON_PERSON_BUSINESS_WORDS.has(p))) {
      continue;
    }
    const normCand = normalizeForGroundingMatch(candidate);
    if (normCand && !paddedCorpus.includes(` ${normCand} `)) {
      return true;
    }
  }

  for (const match of text.matchAll(ROLE_TITLE_PERSON_NAME_REGEX)) {
    const candidate = match[1];
    const parts = candidate.toLowerCase().split(/\s+/);
    if (parts.some((p) => NON_PERSON_BUSINESS_WORDS.has(p))) {
      continue;
    }
    const normCand = normalizeForGroundingMatch(candidate);
    if (normCand && !paddedCorpus.includes(` ${normCand} `)) {
      return true;
    }
  }

  const pairRegex = /\b([A-Z][a-z]{2,})\s+([A-Z][a-z]{2,})\b/g;
  for (const match of text.matchAll(pairRegex)) {
    const first = match[1].toLowerCase();
    const second = match[2].toLowerCase();
    if (!COMMON_GIVEN_NAMES.has(first)) {
      continue;
    }
    if (NON_PERSON_BUSINESS_WORDS.has(second) || NON_PERSON_BUSINESS_WORDS.has(first)) {
      continue;
    }
    const normCand = normalizeForGroundingMatch(`${match[1]} ${match[2]}`);
    if (normCand && !paddedCorpus.includes(` ${normCand} `)) {
      return true;
    }
  }

  return false;
}

function checkGroundingOnTexts(
  texts: string[],
  problem: BrainProblemInput,
  rules: string[]
): void {
  const corpus = buildSourceCorpus(problem);
  const normCorpus = normalizeForGroundingMatch(corpus);
  const paddedNormCorpus = ` ${normCorpus} `;
  const groundedNumbers = buildGroundedNumericSets(corpus, problem.estimatedImpactUsd);
  const evidenceSourcePatterns = buildEvidenceSourceReadPatterns(problem.evidenceSources);

  for (const text of texts) {
    // Reject fabricated claims of having read evidence documents or completed external research
    if (hasUngroundedEvidenceClaim(text, evidenceSourcePatterns)) {
      rules.push('UNGROUNDED_EVIDENCE_READ_CLAIM');
    }

    // Check monetary claims (signed, unit-bound, prefix/suffix, abbreviations, spelled-out)
    for (const claim of extractMonetaryClaims(text)) {
      if (claim.canonicalValue.startsWith('__RAW__:')) {
        const phrase = claim.canonicalValue.slice('__RAW__:'.length);
        if (!phrase || !paddedNormCorpus.includes(` ${phrase} `)) {
          rules.push('UNGROUNDED_CURRENCY_CLAIM');
          break;
        }
        continue;
      }
      const grounded =
        claim.unit !== null
          ? groundedNumbers.currencyByUnit.has(`${claim.unit}:${claim.canonicalValue}`)
          : groundedNumbers.currencyValuesAnyUnit.has(claim.canonicalValue);
      if (!grounded) {
        rules.push('UNGROUNDED_CURRENCY_CLAIM');
        break;
      }
    }

    // Check percentages (signed, numeric, spelled-out, pct)
    for (const pct of extractCanonicalPercents(text)) {
      if (pct.startsWith('__RAW__:')) {
        const phrase = pct.slice('__RAW__:'.length);
        if (!phrase || !paddedNormCorpus.includes(` ${phrase} `)) {
          rules.push('UNGROUNDED_PERCENT_CLAIM');
          break;
        }
        continue;
      }
      if (!groundedNumbers.percentValues.has(pct)) {
        rules.push('UNGROUNDED_PERCENT_CLAIM');
        break;
      }
    }

    // Check specific calendar, quarter, fiscal-year, and relative dates
    for (const dateToken of extractDateTokens(text)) {
      const normDate = normalizeForGroundingMatch(dateToken);
      const compactDate = dateToken.toLowerCase().replace(/[\s']/g, '');
      const compactCorpus = corpus.replace(/[\s']/g, '');
      const grounded =
        corpus.includes(dateToken.toLowerCase()) ||
        (normDate.length > 0 && paddedNormCorpus.includes(` ${normDate} `)) ||
        (compactDate.length >= 4 &&
          /^(?:q[1-4]|fy)/.test(compactDate) &&
          compactCorpus.includes(compactDate));
      if (!grounded) {
        rules.push('UNGROUNDED_DATE_CLAIM');
        break;
      }
    }

    // Check unsupported person names
    if (hasUnsupportedPersonName(text, normCorpus)) {
      rules.push('UNGROUNDED_PERSON_NAME');
    }
  }
}

function buildVerifiedInputs(problem: BrainProblemInput): BrainVerifiedInput[] {
  const entries: BrainVerifiedInput[] = [
    { classification: 'verified_input', sourceField: 'title', value: problem.title },
    { classification: 'verified_input', sourceField: 'businessUnit', value: problem.businessUnit },
    { classification: 'verified_input', sourceField: 'urgency', value: problem.urgency },
    { classification: 'verified_input', sourceField: 'targetHorizon', value: problem.targetHorizon },
  ];

  // Strictly preserve 0 vs null
  if (problem.estimatedImpactUsd !== null) {
    entries.push({
      classification: 'verified_input',
      sourceField: 'estimatedImpactUsd',
      value: String(problem.estimatedImpactUsd === 0 ? 0 : problem.estimatedImpactUsd),
    });
  }

  entries.push({
    classification: 'verified_input',
    sourceField: 'summaryStatement',
    value: problem.summaryStatement,
  });

  if (problem.backgroundContext.length > 0) {
    entries.push({
      classification: 'verified_input',
      sourceField: 'backgroundContext',
      value: problem.backgroundContext,
    });
  }

  entries.push({
    classification: 'verified_input',
    sourceField: 'desiredOutcome',
    value: problem.desiredOutcome,
  });

  for (const constraint of problem.constraints) {
    entries.push({
      classification: 'verified_input',
      sourceField: 'constraints',
      value: constraint,
    });
  }

  for (const role of problem.stakeholders) {
    entries.push({
      classification: 'verified_input',
      sourceField: 'stakeholders',
      value: role,
    });
  }

  for (const sourceLabel of problem.evidenceSources) {
    entries.push({
      classification: 'verified_input',
      sourceField: 'evidenceSources',
      value: sourceLabel,
    });
  }

  return entries;
}

function resolveImpactStatus(impactUsd: number | null): ImpactValueStatus {
  if (impactUsd === null) {
    return 'not_provided';
  }
  return impactUsd === 0 ? 'provided_zero' : 'provided_positive';
}

/**
 * Safely parses, validates, checks grounding, and assembles the full
 * Day 14 Task 3 BrainAnalysisResponse. Echoed fields and classifications
 * are constructed exclusively by the server from validated request data.
 */
export function validateAndAssembleBrainResponse(params: {
  rawOutputText: string | undefined;
  requestId: string;
  caseId: string;
  caseCode: string;
  problem: BrainProblemInput;
  model: string;
  timestamp?: string;
}): BrainResponseValidationResult {
  const { rawOutputText, requestId, caseId, caseCode, problem, model } = params;
  const timestamp = params.timestamp ?? new Date().toISOString();

  if (typeof rawOutputText !== 'string') {
    return { ok: false, ruleCodes: ['EMPTY_OUTPUT'] };
  }
  const trimmedRaw = rawOutputText.trim();
  if (trimmedRaw.length === 0) {
    return { ok: false, ruleCodes: ['EMPTY_OUTPUT'] };
  }
  if (Buffer.byteLength(trimmedRaw, 'utf8') > MAX_RAW_AI_OUTPUT_BYTES) {
    return { ok: false, ruleCodes: ['OUTPUT_TOO_LARGE'] };
  }

  const unfencedRaw = trimmedRaw
    .replace(/^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```$/i, '$1')
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(unfencedRaw);
  } catch {
    return { ok: false, ruleCodes: ['INVALID_JSON'] };
  }

  if (!isPlainObject(parsed)) {
    return { ok: false, ruleCodes: ['ROOT_NOT_OBJECT'] };
  }

  const rules: string[] = [];

  for (const key of REQUIRED_MODEL_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(parsed, key)) {
      rules.push(`MISSING_KEY:${key}`);
    }
  }
  for (const key of Object.keys(parsed)) {
    if (!ALLOWED_MODEL_KEY_SET.has(key)) {
      rules.push(`UNKNOWN_KEY:${key}`);
    }
  }
  if (rules.length > 0) {
    return { ok: false, ruleCodes: rules };
  }

  // Enums & scalar fields
  const rawCompleteness = parsed.inputCompletenessLevel;
  if (typeof rawCompleteness !== 'string' || !COMPLETENESS_LEVELS.has(rawCompleteness)) {
    rules.push('INVALID_COMPLETENESS_LEVEL');
  }
  const inputCompletenessBasis = validateRequiredText(
    parsed.inputCompletenessBasis,
    STRING_LIMITS.explanation,
    'INVALID_COMPLETENESS_BASIS',
    rules
  );
  const framingNoteText = validateOptionalText(
    parsed.framingNote,
    STRING_LIMITS.item,
    'INVALID_FRAMING_NOTE',
    rules
  );
  const impactExplanation = validateRequiredText(
    parsed.impactExplanation,
    STRING_LIMITS.explanation,
    'INVALID_IMPACT_EXPLANATION',
    rules
  );

  const rawClarity = parsed.outcomeClarity;
  if (typeof rawClarity !== 'string' || !CLARITY_LEVELS.has(rawClarity)) {
    rules.push('INVALID_OUTCOME_CLARITY');
  }
  const outcomeClarityExplanation = validateRequiredText(
    parsed.outcomeClarityExplanation,
    STRING_LIMITS.explanation,
    'INVALID_OUTCOME_CLARITY_EXPLANATION',
    rules
  );
  const outcomeSuggestedClarificationText = validateOptionalText(
    parsed.outcomeSuggestedClarification,
    STRING_LIMITS.item,
    'INVALID_OUTCOME_CLARIFICATION',
    rules
  );

  // statedCauses
  const statedCauses: BrainStatedCause[] = [];
  if (!Array.isArray(parsed.statedCauses) || parsed.statedCauses.length > ARRAY_LIMITS.statedCauses) {
    rules.push('INVALID_STATED_CAUSES');
  } else {
    const seen = new Set<string>();
    for (const entry of parsed.statedCauses) {
      if (!isPlainObject(entry) || !hasExactKeys(entry, ['sourceField', 'statement'])) {
        rules.push('INVALID_STATED_CAUSE_ITEM');
        break;
      }
      if (typeof entry.sourceField !== 'string' || !STATED_CAUSE_SOURCES.has(entry.sourceField)) {
        rules.push('INVALID_STATED_CAUSE_SOURCE');
        break;
      }
      if (entry.sourceField === 'backgroundContext' && problem.backgroundContext.length === 0) {
        rules.push('STATED_CAUSE_CITES_EMPTY_BACKGROUND');
        break;
      }
      const sourceField = entry.sourceField as 'summaryStatement' | 'backgroundContext';
      const statement = validateRequiredText(
        entry.statement,
        STRING_LIMITS.item,
        'INVALID_STATED_CAUSE_STATEMENT',
        rules
      );
      if (statement) {
        const citedSourceText = problem[sourceField];
        if (!isGroundedInSourceField(statement, citedSourceText)) {
          rules.push('UNGROUNDED_STATED_CAUSE');
          break;
        }
      }
      const dedupeKey = `${sourceField}:${statement.toLowerCase()}`;
      if (statement && !seen.has(dedupeKey)) {
        seen.add(dedupeKey);
        statedCauses.push({
          classification: 'verified_input',
          sourceField,
          statement,
        });
      }
    }
  }

  // aiHypotheses
  const aiHypotheses: BrainRootCauseHypothesis[] = [];
  if (!Array.isArray(parsed.aiHypotheses) || parsed.aiHypotheses.length > ARRAY_LIMITS.aiHypotheses) {
    rules.push('INVALID_AI_HYPOTHESES');
  } else {
    const seen = new Set<string>();
    for (const entry of parsed.aiHypotheses) {
      if (!isPlainObject(entry) || !hasExactKeys(entry, ['hypothesis', 'evidenceNeeded'])) {
        rules.push('INVALID_AI_HYPOTHESIS_ITEM');
        break;
      }
      const hypothesis = validateRequiredText(
        entry.hypothesis,
        STRING_LIMITS.item,
        'INVALID_AI_HYPOTHESIS_TEXT',
        rules
      );
      const evidenceNeeded = validateRequiredText(
        entry.evidenceNeeded,
        STRING_LIMITS.item,
        'INVALID_AI_HYPOTHESIS_EVIDENCE',
        rules
      );
      const key = hypothesis.toLowerCase();
      if (hypothesis && evidenceNeeded && !seen.has(key)) {
        seen.add(key);
        aiHypotheses.push({
          classification: 'ai_hypothesis',
          hypothesis,
          evidenceNeeded,
        });
      }
    }
  }

  // String lists
  const missingImpactInformation = validateStringList(
    parsed.missingImpactInformation,
    ARRAY_LIMITS.missingImpactInformation,
    STRING_LIMITS.item,
    'INVALID_MISSING_IMPACT_INFO',
    rules
  );
  const constraintConflicts = validateStringList(
    parsed.constraintConflicts,
    ARRAY_LIMITS.constraintConflicts,
    STRING_LIMITS.item,
    'INVALID_CONSTRAINT_CONFLICTS',
    rules
  );
  const constraintInformationGaps = validateStringList(
    parsed.constraintInformationGaps,
    ARRAY_LIMITS.constraintInformationGaps,
    STRING_LIMITS.item,
    'INVALID_CONSTRAINT_GAPS',
    rules
  );
  const missingStakeholderInformation = validateStringList(
    parsed.missingStakeholderInformation,
    ARRAY_LIMITS.missingStakeholderInformation,
    STRING_LIMITS.item,
    'INVALID_MISSING_STAKEHOLDER_INFO',
    rules
  );

  // evidenceGaps
  const evidenceGaps: BrainEvidenceGap[] = [];
  if (!Array.isArray(parsed.evidenceGaps) || parsed.evidenceGaps.length > ARRAY_LIMITS.evidenceGaps) {
    rules.push('INVALID_EVIDENCE_GAPS');
  } else {
    const seen = new Set<string>();
    for (const entry of parsed.evidenceGaps) {
      if (!isPlainObject(entry) || !hasExactKeys(entry, ['gap', 'whyItMatters'])) {
        rules.push('INVALID_EVIDENCE_GAP_ITEM');
        break;
      }
      const gap = validateRequiredText(entry.gap, STRING_LIMITS.item, 'INVALID_EVIDENCE_GAP_TEXT', rules);
      const whyItMatters = validateRequiredText(
        entry.whyItMatters,
        STRING_LIMITS.item,
        'INVALID_EVIDENCE_GAP_REASON',
        rules
      );
      const key = gap.toLowerCase();
      if (gap && whyItMatters && !seen.has(key)) {
        seen.add(key);
        evidenceGaps.push({
          classification: 'suggested_addition',
          gap,
          whyItMatters,
        });
      }
    }
  }

  // clarifyingQuestions
  const clarifyingQuestions: BrainClarifyingQuestion[] = [];
  if (
    !Array.isArray(parsed.clarifyingQuestions) ||
    parsed.clarifyingQuestions.length > ARRAY_LIMITS.clarifyingQuestions
  ) {
    rules.push('INVALID_CLARIFYING_QUESTIONS');
  } else {
    const seen = new Set<string>();
    for (const entry of parsed.clarifyingQuestions) {
      if (!isPlainObject(entry) || !hasExactKeys(entry, ['question', 'purpose'])) {
        rules.push('INVALID_CLARIFYING_QUESTION_ITEM');
        break;
      }
      const question = validateRequiredText(
        entry.question,
        STRING_LIMITS.item,
        'INVALID_CLARIFYING_QUESTION_TEXT',
        rules
      );
      const purpose = validateRequiredText(
        entry.purpose,
        STRING_LIMITS.item,
        'INVALID_CLARIFYING_QUESTION_PURPOSE',
        rules
      );
      const key = question.toLowerCase();
      if (question && purpose && !seen.has(key)) {
        seen.add(key);
        clarifyingQuestions.push({
          classification: 'suggested_addition',
          question,
          purpose,
        });
      }
    }
  }

  // limitations (must be non-empty array from model; baseline server disclaimers also ensured)
  const modelLimitations = validateStringList(
    parsed.limitations,
    ARRAY_LIMITS.limitations,
    STRING_LIMITS.item,
    'INVALID_LIMITATIONS',
    rules
  );
  if (modelLimitations.length === 0) {
    rules.push('EMPTY_LIMITATIONS');
  }

  if (rules.length > 0) {
    return { ok: false, ruleCodes: Array.from(new Set(rules)) };
  }

  // Anti-hallucination / grounding check across all model-generated prose
  const textsToCheck: string[] = [
    inputCompletenessBasis,
    impactExplanation,
    outcomeClarityExplanation,
    ...statedCauses.map((c) => c.statement),
    ...aiHypotheses.flatMap((h) => [h.hypothesis, h.evidenceNeeded]),
    ...missingImpactInformation,
    ...constraintConflicts,
    ...constraintInformationGaps,
    ...missingStakeholderInformation,
    ...evidenceGaps.flatMap((g) => [g.gap, g.whyItMatters]),
    ...clarifyingQuestions.flatMap((q) => [q.question, q.purpose]),
    ...modelLimitations,
  ];
  if (framingNoteText) {
    textsToCheck.push(framingNoteText);
  }
  if (outcomeSuggestedClarificationText) {
    textsToCheck.push(outcomeSuggestedClarificationText);
  }

  checkGroundingOnTexts(textsToCheck, problem, rules);

  if (rules.length > 0) {
    return { ok: false, ruleCodes: Array.from(new Set(rules)) };
  }

  // Merge mandatory disclaimers with model limitations (deduplicated)
  const finalLimitations: string[] = [];
  const seenLim = new Set<string>();
  for (const item of [...modelLimitations, ...MANDATORY_LIMITATIONS]) {
    const key = item.toLowerCase();
    if (!seenLim.has(key)) {
      seenLim.add(key);
      finalLimitations.push(item);
    }
  }

  const impactValueStatus = resolveImpactStatus(problem.estimatedImpactUsd);
  const suppliedImpactUsd =
    problem.estimatedImpactUsd === null
      ? null
      : problem.estimatedImpactUsd === 0
        ? 0
        : problem.estimatedImpactUsd;

  return {
    ok: true,
    data: {
      analysisMeta: {
        status: 'draft_advisory',
        requestId,
        caseId,
        caseCode,
        timestamp,
        model,
        modelAvailabilityStatus: 'provisional',
        inputCompleteness: {
          level: rawCompleteness as InputCompletenessLevel,
          basis: inputCompletenessBasis,
          meaningNote: COMPLETENESS_MEANING_NOTE,
        },
        evidenceAccessNote: EVIDENCE_ACCESS_NOTE,
        autoSaved: false,
      },
      verifiedInputs: buildVerifiedInputs(problem),
      problemFraming: {
        problemStatement: {
          classification: 'verified_input',
          sourceField: 'summaryStatement',
          text: problem.summaryStatement,
        },
        affectedBusinessArea: {
          classification: 'verified_input',
          sourceField: 'businessUnit',
          text: problem.businessUnit,
        },
        desiredOutcome: {
          classification: 'verified_input',
          sourceField: 'desiredOutcome',
          text: problem.desiredOutcome,
        },
        framingNote: framingNoteText
          ? { classification: 'suggested_addition', text: framingNoteText }
          : null,
      },
      rootCauseAnalysis: {
        statedCauses,
        aiHypotheses,
      },
      businessImpactReview: {
        suppliedImpactUsd,
        impactValueStatus,
        classification: suppliedImpactUsd === null ? 'suggested_addition' : 'verified_input',
        sourceField: 'estimatedImpactUsd',
        explanation: impactExplanation,
        missingImpactInformation: missingImpactInformation.map((text) => ({
          classification: 'suggested_addition',
          text,
        })),
      },
      constraintReview: {
        suppliedConstraints: problem.constraints.map((text) => ({
          classification: 'verified_input',
          sourceField: 'constraints',
          text,
        })),
        possibleConflicts: constraintConflicts.map((description) => ({
          classification: 'ai_hypothesis',
          description,
        })),
        informationGaps: constraintInformationGaps.map((text) => ({
          classification: 'suggested_addition',
          text,
        })),
      },
      stakeholderReview: {
        suppliedFunctionalRoles: problem.stakeholders.map((role) => ({
          classification: 'verified_input',
          sourceField: 'stakeholders',
          role,
        })),
        missingStakeholderInformation: missingStakeholderInformation.map((text) => ({
          classification: 'suggested_addition',
          text,
        })),
      },
      desiredOutcomeReview: {
        suppliedOutcome: {
          classification: 'verified_input',
          sourceField: 'desiredOutcome',
          text: problem.desiredOutcome,
        },
        clarityAssessment: rawClarity as OutcomeClarityLevel,
        clarityExplanation: outcomeClarityExplanation,
        suggestedClarification: outcomeSuggestedClarificationText
          ? { classification: 'suggested_addition', text: outcomeSuggestedClarificationText }
          : null,
      },
      evidenceGaps,
      clarifyingQuestions,
      limitations: finalLimitations,
    },
  };
}

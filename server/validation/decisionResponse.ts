import type { BrainProblemInput } from './brainRequest.ts';
import type { BrainErrorCode, ImpactValueStatus, InputCompletenessLevel } from './brainResponse.ts';
import type { DecisionOptionInput } from './decisionRequest.ts';

export type ImplementationComplexityLevel = 'low' | 'moderate' | 'high';

export interface DecisionVerifiedOption {
  classification: 'verified_input';
  optionId: string;
  label: string;
  estimatedCostUsd: number;
  projectedValueUsd: number;
  netValueUsd: number;
  financialEstimateStatus: 'provided' | 'unestimated_or_zero';
  timeToValueWeeks: number;
  riskExposure: DecisionOptionInput['riskExposure'];
  resourceDemand: DecisionOptionInput['resourceDemand'];
  strategicFit: number;
}

export interface DecisionOptionEvaluation {
  optionId: string;
  optionLabel: string;
  classification: 'ai_hypothesis';
  advantages: string[];
  disadvantages: string[];
  financialConsiderations: string;
  operationalConsiderations: string;
  strategicAlignment: string;
  implementationComplexity: ImplementationComplexityLevel;
  complexityRationale: string;
  risks: string[];
  dependencies: string[];
  assumptionsToVerify: string[];
}

export interface DecisionAnalysisMeta {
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
  autoConfirmed: false;
}

export interface DecisionAnalysisResponse {
  analysisMeta: DecisionAnalysisMeta;
  verifiedInputs: {
    classification: 'verified_input';
    problemTitle: string;
    desiredOutcome: string;
    impactValueStatus: ImpactValueStatus;
    suppliedImpactUsd: number | null;
    constraintsCount: number;
    evidenceLabelsCount: number;
    options: DecisionVerifiedOption[];
  };
  problemAlignment: {
    classification: 'ai_hypothesis';
    note: string;
  };
  optionEvaluations: DecisionOptionEvaluation[];
  crossOptionTradeOffs: Array<{
    classification: 'ai_hypothesis';
    description: string;
  }>;
  missingEvidence: Array<{
    classification: 'suggested_addition';
    gap: string;
    whyItMatters: string;
  }>;
  clarifyingQuestions: Array<{
    classification: 'suggested_addition';
    question: string;
    purpose: string;
  }>;
  limitations: string[];
}

export interface DecisionApiErrorResponse {
  error: {
    code: BrainErrorCode;
    message: string;
    requestId: string;
    retryable: boolean;
    details?: Array<{ field: string; message: string }>;
  };
}

export type DecisionResponseValidationResult =
  | { ok: true; data: DecisionAnalysisResponse }
  | { ok: false; ruleCodes: string[] };

export const MAX_RAW_DECISION_AI_OUTPUT_BYTES = 64 * 1024;

const REQUIRED_MODEL_KEYS = [
  'inputCompletenessLevel',
  'inputCompletenessBasis',
  'problemAlignmentNote',
  'optionEvaluations',
  'crossOptionTradeOffs',
  'missingEvidence',
  'clarifyingQuestions',
  'limitations',
] as const;

const REQUIRED_EVAL_KEYS = [
  'optionId',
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
] as const;

const ALLOWED_MODEL_KEY_SET: ReadonlySet<string> = new Set(REQUIRED_MODEL_KEYS);
const COMPLETENESS_LEVELS: ReadonlySet<string> = new Set(['low', 'moderate', 'high']);
const COMPLEXITY_LEVELS: ReadonlySet<string> = new Set(['low', 'moderate', 'high']);

const STRING_LIMITS = {
  explanation: 1000,
  item: 500,
} as const;

const ARRAY_LIMITS = {
  optionList: 5,
  crossOptionTradeOffs: 6,
  missingEvidence: 6,
  clarifyingQuestions: 6,
  limitations: 8,
} as const;

const EVIDENCE_ACCESS_NOTE =
  'Evidence source names were provided as text labels only. Underlying documents were not read or verified.';
const COMPLETENESS_MEANING_NOTE =
  'Reflects input completeness only, not statistical certainty or prediction confidence.';
const MANDATORY_LIMITATIONS = [
  'Evaluation is based solely on structured problem and option text supplied in the request; no external systems or records were accessed.',
  'Deterministic cost, projected value, and net-gain calculations remain separate from AI qualitative commentary.',
  'Evidence source entries are unverified text labels only; their underlying documents were not read.',
  'This output is an unapproved draft advisory and never automatically confirms, saves, or executes any decision.',
] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasExactKeys(obj: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(obj);
  if (actual.length !== keys.length) return false;
  return keys.every((k) => Object.prototype.hasOwnProperty.call(obj, k));
}

function cleanText(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (code === 9 || code === 10 || code === 13 || (code >= 32 && code !== 127)) {
      out += raw[i];
    }
  }
  return out.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').trim();
}

function validateRequiredText(
  raw: unknown,
  maxLen: number,
  code: string,
  rules: string[]
): string {
  if (typeof raw !== 'string') {
    rules.push(code);
    return '';
  }
  const cleaned = cleanText(raw);
  if (cleaned.length === 0 || cleaned.length > maxLen) {
    rules.push(code);
    return '';
  }
  return cleaned;
}

function validateStringList(
  raw: unknown,
  maxItems: number,
  itemMaxLen: number,
  code: string,
  rules: string[]
): string[] {
  if (!Array.isArray(raw) || raw.length > maxItems) {
    rules.push(code);
    return [];
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') {
      rules.push(code);
      break;
    }
    const cleaned = cleanText(item);
    if (cleaned.length === 0 || cleaned.length > itemMaxLen) {
      rules.push(code);
      break;
    }
    const key = cleaned.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(cleaned);
    }
  }
  return out;
}

// ============================================================
// Grounding helpers (mirroring Day 18/19 Brain strictness)
// ============================================================
const UNIT_MULTIPLIER: Record<string, number> = {
  k: 1_000,
  thousand: 1_000,
  m: 1_000_000,
  mm: 1_000_000,
  mn: 1_000_000,
  million: 1_000_000,
  b: 1_000_000_000,
  bn: 1_000_000_000,
  billion: 1_000_000_000,
};

const SPELLED_NUMBER_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40,
  fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
};

function normalizeForGrounding(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u2212\u2013\u2014]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function canonicalizeCurrency(symbolOrCode: string): string {
  const s = symbolOrCode.toLowerCase().trim();
  if (s === '$' || s === 'usd' || s.startsWith('dollar')) return 'USD';
  if (s === '€' || s === 'eur' || s.startsWith('euro')) return 'EUR';
  if (s === '£' || s === 'gbp' || s.startsWith('pound')) return 'GBP';
  if (s === '¥' || s === 'jpy' || s.startsWith('yen')) return 'JPY';
  if (s === '₹' || s === 'inr' || s.startsWith('rupee')) return 'INR';
  if (s === 'aud' || s === 'a$') return 'AUD';
  if (s === 'cad' || s === 'ca$') return 'CAD';
  if (s === 'chf') return 'CHF';
  if (s === 'cny') return 'CNY';
  return s.toUpperCase();
}

function formatCanonicalNumber(n: number): string {
  if (!Number.isFinite(n)) return 'NaN';
  if (Math.abs(n - Math.round(n)) < 1e-6) return String(Math.round(n));
  return Number(n.toFixed(4)).toString();
}

interface CurrencyMention {
  currency: string;
  valueKey: string;
  isNegative: boolean;
}

function extractCurrencyMentions(rawText: string): CurrencyMention[] {
  const text = normalizeForGrounding(rawText);
  const mentions: CurrencyMention[] = [];

  const symbolPattern =
    /(?<![A-Za-z0-9_])([−-]?\s?)([$€£¥₹]|CA\$|A\$|USD|EUR|GBP|JPY|INR|AUD|CAD|CHF|CNY)\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*(k|mm|mn|m|bn|b|thousand|million|billion)?(?![A-Za-z0-9_])/gi;
  for (const m of text.matchAll(symbolPattern)) {
    const isNegative = (m[1] ?? '').trim().length > 0;
    const currency = canonicalizeCurrency(m[2]);
    const intPart = m[3].replace(/,/g, '');
    const fracPart = m[4] ? `.${m[4]}` : '';
    const mult = m[5] ? (UNIT_MULTIPLIER[m[5].toLowerCase()] ?? 1) : 1;
    const num = Number(`${intPart}${fracPart}`) * mult;
    if (Number.isFinite(num)) {
      mentions.push({ currency, valueKey: formatCanonicalNumber(num), isNegative });
    }
  }

  const trailingUnitPattern =
    /(?<![A-Za-z0-9_])([−-]?\s?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*(k|mm|mn|m|bn|b|thousand|million|billion)?\s*(dollars?|euros?|pounds?|yen|rupees?|USD|EUR|GBP|JPY|INR|AUD|CAD|CHF|CNY)(?![A-Za-z0-9_])/gi;
  for (const m of text.matchAll(trailingUnitPattern)) {
    const isNegative = (m[1] ?? '').trim().length > 0;
    const currency = canonicalizeCurrency(m[5]);
    const intPart = m[2].replace(/,/g, '');
    const fracPart = m[3] ? `.${m[3]}` : '';
    const mult = m[4] ? (UNIT_MULTIPLIER[m[4].toLowerCase()] ?? 1) : 1;
    const num = Number(`${intPart}${fracPart}`) * mult;
    if (Number.isFinite(num)) {
      mentions.push({ currency, valueKey: formatCanonicalNumber(num), isNegative });
    }
  }

  const spelledWords =
    '(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)';
  const spelledPattern = new RegExp(
    `\\b${spelledWords}(?:[\\s-]+(one|two|three|four|five|six|seven|eight|nine))?\\s+(thousand|million|billion)\\s+(dollars?|euros?|pounds?|rupees?|USD|EUR|GBP|INR|AUD|CAD|CHF|CNY)\\b`,
    'gi'
  );
  for (const m of text.matchAll(spelledPattern)) {
    const base = SPELLED_NUMBER_WORDS[m[1].toLowerCase()];
    const ones = m[2] ? (SPELLED_NUMBER_WORDS[m[2].toLowerCase()] ?? 0) : 0;
    const mult = UNIT_MULTIPLIER[m[3].toLowerCase()];
    if (base !== undefined && mult !== undefined) {
      const total = (base >= 20 && ones > 0 ? base + ones : base) * mult;
      mentions.push({
        currency: canonicalizeCurrency(m[4]),
        valueKey: formatCanonicalNumber(total),
        isNegative: false,
      });
    }
  }

  return mentions;
}

function extractPercents(rawText: string): string[] {
  const text = normalizeForGrounding(rawText);
  const out: string[] = [];
  const pctPattern =
    /(?<![A-Za-z0-9_.])([−-]?\s?)(\d+(?:\.\d+)?)\s*(%|percent\b|pct\b|percentage\s+points?\b|pct\s+pts?\b|bps\b|basis\s+points?\b)/gi;
  for (const m of text.matchAll(pctPattern)) {
    const neg = (m[1] ?? '').trim().length > 0 ? '-' : '';
    const num = Number(m[2]);
    const unit = m[3].toLowerCase().replace(/\s+/g, ' ');
    const kind = unit.startsWith('bp') || unit.startsWith('basis')
      ? 'bps'
      : unit.startsWith('percentage point') || unit.startsWith('pct pt')
        ? 'pp'
        : '%';
    if (Number.isFinite(num)) {
      out.push(`${neg}${formatCanonicalNumber(num)}${kind}`);
    }
  }
  return out;
}

function extractTimelineDurations(rawText: string): string[] {
  const text = normalizeForGrounding(rawText);
  const out: string[] = [];
  const pattern =
    /\b(\d+(?:\.\d+)?)\s*(?:-\s*)?(day|days|week|weeks|wk|wks|month|months|mo|mos|quarter|quarters|year|years|yr|yrs)\b/gi;
  for (const m of text.matchAll(pattern)) {
    const num = Number(m[1]);
    if (!Number.isFinite(num)) continue;
    const rawUnit = m[2].toLowerCase();
    const unit = rawUnit.startsWith('d')
      ? 'day'
      : rawUnit.startsWith('w')
        ? 'week'
        : rawUnit.startsWith('mo')
          ? 'month'
          : rawUnit.startsWith('q')
            ? 'quarter'
            : 'year';
    out.push(`${formatCanonicalNumber(num)}_${unit}`);
  }
  return out;
}

function extractMultipliers(rawText: string): string[] {
  const text = normalizeForGrounding(rawText);
  const out: string[] = [];
  const pattern = /(?<![A-Za-z0-9_])(\d+(?:\.\d+)?)\s*x\b/gi;
  for (const m of text.matchAll(pattern)) {
    const num = Number(m[1]);
    if (Number.isFinite(num) && num > 0) {
      out.push(`${formatCanonicalNumber(num)}x`);
    }
  }
  return out;
}

function extractDateTokens(rawText: string): string[] {
  const text = normalizeForGrounding(rawText);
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
    /(?<![A-Za-z0-9_.,\-$€£¥₹])(?:19|20)\d{2}(?!\s*(?:usd|eur|gbp|jpy|inr|aud|cad|chf|cny|dollars?|euros?|pounds?|yen|rupees?|ms|s|kb|mb|gb|tb|px|%|percent|pct|bps|tickets?|users?|orders?|items?|requests?|hours?|minutes?|employees?|staff)\b)(?![A-Za-z0-9_])(?!\.\d)/gi;
  const relativePeriod =
    /\b(?:next|last|this)\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|week|month|quarter|year)\b/gi;
  const relativeDeadline =
    /\b(?:by|before|until|at)\s+(?:the\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|end\s+of\s+(?:the\s+)?(?:day|week|month|quarter|year)|month[- ]end|quarter[- ]end|year[- ]end|mid[- ]year|eod|eow|eom|eoq|eoy)\b/gi;
  const bareWeekday =
    /\b(?:on|until|before|after|since|every)\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi;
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
    ...(text.match(rollingWindow) ?? []),
    ...(text.match(relativeOffset) ?? []),
  ];
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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

  // Strip a leading concessive or prepositional phrase before a comma
  // (e.g., "Although no data was available, the report was independently audited"
  // or "Without delay, I have verified the attached report").
  const trimmedStart = prefix.trimStart();
  if (/^(?:although|though|while|whereas|even\s+though|despite|in\s+spite\s+of|without)\b/.test(trimmedStart)) {
    const commaIdx = trimmedStart.indexOf(',');
    if (commaIdx >= 0) {
      prefix = trimmedStart.slice(commaIdx + 1);
    }
  }

  // Reset after coordinating/contrast clause boundaries so a negation in a prior
  // clause (e.g., "No risk was found, and figures were independently audited")
  // cannot mask an affirmative claim in the following clause.
  // Require a comma before "yet" so "have not yet been" is never split.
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
    // If the split introduced a mid-sentence concessive clause followed by a comma,
    // discard that entire subordinate clause as well.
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

  // Handle genuine passive negative-subject disclaimers such as:
  // "No external financial benchmarks or market indices were independently audited."
  // "None of the underlying evidence sources have been externally validated."
  const trimmed = prefix.trimStart();
  const passiveNegatedSubject =
    /^(?:(?:and|or|also|furthermore|additionally|importantly|note(?:\s+that)?)\s+)?(?:no(?!\s+(?:wonder|doubt|matter)\b)|none(?:\s+of(?:\s+the)?)?|neither(?:\s+of(?:\s+the)?)?)\b([a-z0-9,'"()\-/\s&]{1,120}?)\b(?:was|were|is|are|has\s+been|have\s+been|had\s+been|been|being)\s+(?:(?:independently|externally|formally|separately)(?:\s+or\s+(?:independently|externally|formally|separately))?\s+)?$/.exec(
      trimmed
    );
  if (!passiveNegatedSubject) {
    return false;
  }
  const subjectSpan = passiveNegatedSubject[1] ?? '';
  // Reject intervening nested-clause markers, polarity flips, or finite/affirmative verbs.
  if (
    /\b(?:that|which|who|where|when|but|however|yet|except|although|though|while|whereas|since|because|only|still|already|was|were|is|are|has|have|had|did|does|do|confirmed|verified|audited|validated|showed|indicated|proved|found)\b/.test(
      subjectSpan
    )
  ) {
    return false;
  }
  return true;
}

const CLAIMED_DOC_READ_PATTERNS: RegExp[] = [
  /\b(?:i|we)\s+(?:have\s+)?(?:read|opened|reviewed|checked|inspected|audited|verified|analyzed)\s+(?:(?:the|your|attached|uploaded)\s+)*(?:document|file|sheet|spreadsheet|report|log|ledger|dataset|record|source|evidence|export|pdf|csv)\b/gi,
  /\b(?:industry\s+benchmarks?|market\s+research|external\s+research|external\s+studies|analyst\s+reports?|internal\s+records?|published\s+studies|peer\s+studies|surveys?)\s+(?:show|shows|confirm|confirms|indicate|indicates|demonstrate|demonstrates|found|report|reports|prove|proves)\b/gi,
  /\b(?:records|logs|the\s+report|the\s+sheet|the\s+ledger|the\s+audit|the\s+document)\s+(?:show|shows|confirm|confirms|prove|proves|verify|verifies)\b/gi,
  /\b(?:according\s+to|as\s+shown\s+in|per)\s+(?:the\s+)?(?:attached|uploaded|underlying|external|industry|market)\s+(?:document|report|sheet|log|ledger|benchmark|study|research|records?|data)\b/gi,
  /\b(?:independently|externally)\s+(?:verified|confirmed|audited|validated)\b/gi,
  /\b(?:verified|confirmed|audited)\s+by\s+(?:finance|legal|compliance|audit|management|leadership|external\s+auditors?)\b/gi,
];

const REGULATION_OR_STANDARD_PATTERN =
  /\b(?:GDPR|CCPA|HIPAA|SOX|Sarbanes-Oxley|PCI[- ]DSS|SOC\s*2|ISO\s*27001|SEC\s+filings?|FDA\s+approval|FINRA|BASEL\s+III)\b/gi;

const HONORIFIC_NAME_PATTERN =
  /\b(?:Dr|Mr|Mrs|Ms|Prof)\.\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\b/g;

const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PHONE_PATTERN = /(?<![A-Za-z0-9])(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?![A-Za-z0-9])/g;

function buildDecisionGroundingCorpus(problem: BrainProblemInput, options: DecisionOptionInput[]) {
  const parts: string[] = [
    problem.title,
    problem.businessUnit,
    problem.urgency,
    problem.targetHorizon,
    problem.summaryStatement,
    problem.backgroundContext,
    problem.desiredOutcome,
    ...problem.constraints,
    ...problem.stakeholders,
    ...problem.evidenceSources,
  ];
  if (problem.estimatedImpactUsd !== null) {
    parts.push(`$${problem.estimatedImpactUsd}`);
  }
  for (const opt of options) {
    const netUsd = opt.projectedValueUsd - opt.estimatedCostUsd;
    parts.push(
      opt.label,
      opt.summary,
      `$${opt.estimatedCostUsd}`,
      `$${opt.projectedValueUsd}`,
      netUsd < 0 ? `-$${Math.abs(netUsd)}` : `$${netUsd}`,
      `${opt.timeToValueWeeks} weeks`,
      opt.riskExposure,
      opt.resourceDemand,
      `${opt.strategicFit}`,
      ...opt.keyAssumptions,
      ...opt.tradeOffs,
      ...opt.firstActions
    );
  }
  const corpus = normalizeForGrounding(parts.join('\n'));
  const corpusLower = corpus.toLowerCase();

  const currencyByUnit = new Map<string, Set<string>>();
  for (const m of extractCurrencyMentions(corpus)) {
    const key = m.isNegative ? `-${m.valueKey}` : m.valueKey;
    const set = currencyByUnit.get(m.currency) ?? new Set<string>();
    set.add(key);
    currencyByUnit.set(m.currency, set);
  }

  const percents = new Set<string>(extractPercents(corpus));
  const durations = new Set<string>(extractTimelineDurations(corpus));
  const multipliers = new Set<string>(extractMultipliers(corpus));
  const dateTokens = extractDateTokens(corpus).map((d) =>
    d.toLowerCase().replace(/\s+/g, ' ').trim().replace(/^fy\s+(?=['']?\d)/, 'fy')
  );
  const dates = new Set<string>(dateTokens);

  // Expand supplied quarter ranges (e.g. "Q1-Q2 2027") into individual grounded quarters ("q1 2027", "q2 2027").
  for (const qRange of corpus.matchAll(/\bQ([1-4])\s*-\s*Q([1-4])\s*((?:['’]?\d{2,4}|FY\s*\d{2,4}))\b/gi)) {
    const startQ = Number(qRange[1]);
    const endQ = Number(qRange[2]);
    const yearSuffix = qRange[3].toLowerCase().replace(/\s+/g, ' ').trim();
    if (startQ <= endQ) {
      for (let q = startQ; q <= endQ; q += 1) {
        dates.add(`q${q} ${yearSuffix}`);
      }
    }
  }

  // Expand supplied ISO YYYY-MM-DD dates into matching calendar month/day representations.
  const MONTH_NAMES: Array<[string, string[]]> = [
    ['january', ['jan']],
    ['february', ['feb']],
    ['march', ['mar']],
    ['april', ['apr']],
    ['may', []],
    ['june', ['jun']],
    ['july', ['jul']],
    ['august', ['aug']],
    ['september', ['sep', 'sept']],
    ['october', ['oct']],
    ['november', ['nov']],
    ['december', ['dec']],
  ];
  for (const isoMatch of corpus.matchAll(/\b((?:19|20)\d{2})-(\d{2})-(\d{2})\b/g)) {
    const year = isoMatch[1];
    const monthNum = Number(isoMatch[2]);
    const dayNum = Number(isoMatch[3]);
    if (monthNum >= 1 && monthNum <= 12 && dayNum >= 1 && dayNum <= 31) {
      const [fullMonth, abbrevs] = MONTH_NAMES[monthNum - 1];
      for (const mName of [fullMonth, ...abbrevs]) {
        dates.add(`${mName} ${year}`);
        dates.add(`${mName}. ${year}`);
        dates.add(`${mName} ${dayNum}, ${year}`);
        dates.add(`${mName}. ${dayNum}, ${year}`);
        dates.add(`${mName} ${dayNum} ${year}`);
        dates.add(`${mName}. ${dayNum} ${year}`);
      }
    }
  }

  // Extract bare years strictly from clean date tokens (never from "$2,027" or ticket counts)
  const bareYears = new Set<string>();
  for (const tok of dateTokens) {
    const matches = tok.match(/\b(?:19|20)\d{2}\b/g);
    if (matches) {
      for (const y of matches) bareYears.add(y);
    }
  }
  // Also allow explicit mid-YYYY / early-YYYY / late-YYYY / YYYY-MM-DD in corpus
  for (const m of corpus.matchAll(/\b(?:mid|early|late)[-\s]+((?:19|20)\d{2})\b/gi)) {
    bareYears.add(m[1]);
  }

  const evidenceSourcePatterns = problem.evidenceSources
    .map((s) => normalizeForGrounding(s))
    .filter((s) => s.length >= 4)
    .map(
      (s) =>
        new RegExp(
          `\\b(?:according\\s+to|as\\s+shown\\s+in|per|based\\s+on|confirmed\\s+by|verified\\s+(?:in|by)|shown\\s+by|we\\s+(?:checked|reviewed|read|opened))\\s+(?:the\\s+)?${escapeRegex(s)}`,
          'gi'
        )
    );

  const regulations = new Set<string>(
    (corpus.match(REGULATION_OR_STANDARD_PATTERN) ?? []).map((r) => r.toLowerCase().replace(/\s+/g, ' '))
  );
  const honorificNames = new Set<string>(
    (corpus.match(HONORIFIC_NAME_PATTERN) ?? []).map((n) => n.toLowerCase())
  );
  const emails = new Set<string>((corpus.match(EMAIL_PATTERN) ?? []).map((e) => e.toLowerCase()));
  const phones = new Set<string>((corpus.match(PHONE_PATTERN) ?? []).map((p) => p.replace(/\D/g, '')));

  return {
    corpusLower,
    currencyByUnit,
    percents,
    durations,
    multipliers,
    dates,
    bareYears,
    evidenceSourcePatterns,
    regulations,
    honorificNames,
    emails,
    phones,
  };
}

function checkDecisionGrounding(
  texts: string[],
  problem: BrainProblemInput,
  options: DecisionOptionInput[],
  rules: string[]
): void {
  const g = buildDecisionGroundingCorpus(problem, options);

  for (const rawText of texts) {
    const text = normalizeForGrounding(rawText);

    // 1. Currency claims
    for (const m of extractCurrencyMentions(text)) {
      const key = m.isNegative ? `-${m.valueKey}` : m.valueKey;
      const allowed = g.currencyByUnit.get(m.currency);
      if (!allowed || !allowed.has(key)) {
        rules.push('UNGROUNDED_CURRENCY');
        break;
      }
    }

    // 2. Percentages, percentage points & basis points
    for (const p of extractPercents(text)) {
      if (!g.percents.has(p)) {
        rules.push('UNGROUNDED_PERCENTAGE');
        break;
      }
    }

    // 3. Timeline durations (weeks/months/days/quarters/years)
    for (const dur of extractTimelineDurations(text)) {
      if (!g.durations.has(dur)) {
        rules.push('UNGROUNDED_TIMELINE_DURATION');
        break;
      }
    }

    // 4. Multipliers (e.g., 3x, 2.5x)
    for (const mult of extractMultipliers(text)) {
      if (!g.multipliers.has(mult)) {
        rules.push('UNGROUNDED_MULTIPLIER');
        break;
      }
    }

    // 5. Dates & periods (strict token match — no loose substring bleed)
    for (const d of extractDateTokens(text)) {
      const norm = d.toLowerCase().replace(/\s+/g, ' ').trim().replace(/^fy\s+(?=['']?\d)/, 'fy');
      const isBareYear = /^(?:19|20)\d{2}$/.test(norm);
      if (isBareYear) {
        if (!g.bareYears.has(norm)) {
          rules.push('UNGROUNDED_DATE');
          break;
        }
      } else if (!g.dates.has(norm)) {
        rules.push('UNGROUNDED_DATE');
        break;
      }
    }

    // 6. Evidence / document-read / external research claims
    for (const basePattern of [...CLAIMED_DOC_READ_PATTERNS, ...g.evidenceSourcePatterns]) {
      const regex = new RegExp(basePattern.source, basePattern.flags.includes('g') ? basePattern.flags : `${basePattern.flags}g`);
      for (const match of text.matchAll(regex)) {
        if (match.index !== undefined && isNegatedOrModalBefore(text, match.index)) {
          continue;
        }
        rules.push('UNGROUNDED_EVIDENCE_CLAIM');
        break;
      }
    }

    // 7. Unsupported regulations / compliance standards
    for (const reg of text.match(REGULATION_OR_STANDARD_PATTERN) ?? []) {
      const norm = reg.toLowerCase().replace(/\s+/g, ' ');
      if (!g.regulations.has(norm)) {
        rules.push('UNGROUNDED_REGULATION');
        break;
      }
    }

    // 8. Honorific person names
    for (const name of text.match(HONORIFIC_NAME_PATTERN) ?? []) {
      if (!g.honorificNames.has(name.toLowerCase())) {
        rules.push('UNGROUNDED_PERSON_NAME');
        break;
      }
    }

    // 9. Unsupported email addresses / phone numbers (privacy protection)
    for (const email of text.match(EMAIL_PATTERN) ?? []) {
      if (!g.emails.has(email.toLowerCase())) {
        rules.push('UNGROUNDED_CONTACT_INFO');
        break;
      }
    }
    for (const phone of text.match(PHONE_PATTERN) ?? []) {
      const digits = phone.replace(/\D/g, '');
      if (digits.length >= 10 && !g.phones.has(digits)) {
        rules.push('UNGROUNDED_CONTACT_INFO');
        break;
      }
    }
  }
}

function resolveImpactStatus(impactUsd: number | null): ImpactValueStatus {
  if (impactUsd === null) return 'not_provided';
  return impactUsd === 0 ? 'provided_zero' : 'provided_positive';
}

export function validateAndAssembleDecisionResponse(params: {
  rawOutputText: string | undefined;
  requestId: string;
  caseId: string;
  caseCode: string;
  problem: BrainProblemInput;
  options: DecisionOptionInput[];
  model: string;
  timestamp?: string;
}): DecisionResponseValidationResult {
  const { rawOutputText, requestId, caseId, caseCode, problem, options, model } = params;
  const timestamp = params.timestamp ?? new Date().toISOString();

  if (typeof rawOutputText !== 'string' || rawOutputText.trim().length === 0) {
    return { ok: false, ruleCodes: ['EMPTY_OUTPUT'] };
  }
  const trimmed = rawOutputText.trim();
  if (Buffer.byteLength(trimmed, 'utf8') > MAX_RAW_DECISION_AI_OUTPUT_BYTES) {
    return { ok: false, ruleCodes: ['OUTPUT_TOO_LARGE'] };
  }

  let jsonText = trimmed;
  if (jsonText.startsWith('```')) {
    const fenced = jsonText.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
    if (fenced) {
      jsonText = fenced[1].trim();
    }
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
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
  const problemAlignmentNote = validateRequiredText(
    parsed.problemAlignmentNote,
    STRING_LIMITS.explanation,
    'INVALID_PROBLEM_ALIGNMENT',
    rules
  );

  // optionEvaluations: must evaluate EVERY supplied option exactly once
  const optionMap = new Map(options.map((o) => [o.id, o]));
  const optionByLowerId = new Map(options.map((o) => [o.id.trim().toLowerCase(), o]));
  const optionByLabel = new Map<string, DecisionOptionInput | null>();
  for (const opt of options) {
    const labelKey = opt.label.trim().toLowerCase();
    optionByLabel.set(labelKey, optionByLabel.has(labelKey) ? null : opt);
  }
  const optionEvaluations: DecisionOptionEvaluation[] = [];
  const seenOptionIds = new Set<string>();

  if (!Array.isArray(parsed.optionEvaluations) || parsed.optionEvaluations.length !== options.length) {
    rules.push('INVALID_OPTION_EVALUATIONS_COUNT');
  } else {
    for (const entry of parsed.optionEvaluations) {
      if (!isPlainObject(entry) || !hasExactKeys(entry, REQUIRED_EVAL_KEYS)) {
        rules.push('INVALID_OPTION_EVALUATION_ITEM');
        break;
      }
      const rawOptionRef = typeof entry.optionId === 'string' ? entry.optionId.trim() : '';
      const supplied =
        optionMap.get(rawOptionRef) ??
        optionByLowerId.get(rawOptionRef.toLowerCase()) ??
        optionByLabel.get(rawOptionRef.toLowerCase()) ??
        null;
      if (!supplied) {
        rules.push('UNKNOWN_OPTION_ID');
        break;
      }
      if (seenOptionIds.has(supplied.id)) {
        rules.push('DUPLICATE_OPTION_EVALUATION');
        break;
      }
      seenOptionIds.add(supplied.id);
      const advantages = validateStringList(entry.advantages, ARRAY_LIMITS.optionList, STRING_LIMITS.item, 'INVALID_ADVANTAGES', rules);
      const disadvantages = validateStringList(entry.disadvantages, ARRAY_LIMITS.optionList, STRING_LIMITS.item, 'INVALID_DISADVANTAGES', rules);
      const financialConsiderations = validateRequiredText(entry.financialConsiderations, STRING_LIMITS.explanation, 'INVALID_FINANCIAL_CONSIDERATIONS', rules);
      const operationalConsiderations = validateRequiredText(entry.operationalConsiderations, STRING_LIMITS.explanation, 'INVALID_OPERATIONAL_CONSIDERATIONS', rules);
      const strategicAlignment = validateRequiredText(entry.strategicAlignment, STRING_LIMITS.explanation, 'INVALID_STRATEGIC_ALIGNMENT', rules);
      const rawComplexity = entry.implementationComplexity;
      if (typeof rawComplexity !== 'string' || !COMPLEXITY_LEVELS.has(rawComplexity)) {
        rules.push('INVALID_IMPLEMENTATION_COMPLEXITY');
      }
      const complexityRationale = validateRequiredText(entry.complexityRationale, STRING_LIMITS.explanation, 'INVALID_COMPLEXITY_RATIONALE', rules);
      const risks = validateStringList(entry.risks, ARRAY_LIMITS.optionList, STRING_LIMITS.item, 'INVALID_RISKS', rules);
      const dependencies = validateStringList(entry.dependencies, ARRAY_LIMITS.optionList, STRING_LIMITS.item, 'INVALID_DEPENDENCIES', rules);
      const assumptionsToVerify = validateStringList(entry.assumptionsToVerify, ARRAY_LIMITS.optionList, STRING_LIMITS.item, 'INVALID_ASSUMPTIONS', rules);

      optionEvaluations.push({
        optionId: supplied.id,
        optionLabel: supplied.label,
        classification: 'ai_hypothesis',
        advantages,
        disadvantages,
        financialConsiderations,
        operationalConsiderations,
        strategicAlignment,
        implementationComplexity: (rawComplexity as ImplementationComplexityLevel) ?? 'moderate',
        complexityRationale,
        risks,
        dependencies,
        assumptionsToVerify,
      });
    }
  }

  const crossOptionTradeOffs = validateStringList(
    parsed.crossOptionTradeOffs,
    ARRAY_LIMITS.crossOptionTradeOffs,
    STRING_LIMITS.item,
    'INVALID_CROSS_OPTION_TRADEOFFS',
    rules
  );

  const missingEvidence: Array<{ classification: 'suggested_addition'; gap: string; whyItMatters: string }> = [];
  if (!Array.isArray(parsed.missingEvidence) || parsed.missingEvidence.length > ARRAY_LIMITS.missingEvidence) {
    rules.push('INVALID_MISSING_EVIDENCE');
  } else {
    for (const entry of parsed.missingEvidence) {
      if (!isPlainObject(entry) || !hasExactKeys(entry, ['gap', 'whyItMatters'])) {
        rules.push('INVALID_MISSING_EVIDENCE_ITEM');
        break;
      }
      const gap = validateRequiredText(entry.gap, STRING_LIMITS.item, 'INVALID_MISSING_EVIDENCE_GAP', rules);
      const whyItMatters = validateRequiredText(entry.whyItMatters, STRING_LIMITS.item, 'INVALID_MISSING_EVIDENCE_REASON', rules);
      if (gap && whyItMatters) {
        missingEvidence.push({ classification: 'suggested_addition', gap, whyItMatters });
      }
    }
  }

  const clarifyingQuestions: Array<{ classification: 'suggested_addition'; question: string; purpose: string }> = [];
  if (!Array.isArray(parsed.clarifyingQuestions) || parsed.clarifyingQuestions.length > ARRAY_LIMITS.clarifyingQuestions) {
    rules.push('INVALID_CLARIFYING_QUESTIONS');
  } else {
    for (const entry of parsed.clarifyingQuestions) {
      if (!isPlainObject(entry) || !hasExactKeys(entry, ['question', 'purpose'])) {
        rules.push('INVALID_CLARIFYING_QUESTION_ITEM');
        break;
      }
      const question = validateRequiredText(entry.question, STRING_LIMITS.item, 'INVALID_CLARIFYING_QUESTION_TEXT', rules);
      const purpose = validateRequiredText(entry.purpose, STRING_LIMITS.item, 'INVALID_CLARIFYING_QUESTION_PURPOSE', rules);
      if (question && purpose) {
        clarifyingQuestions.push({ classification: 'suggested_addition', question, purpose });
      }
    }
  }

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

  const textsToCheck: string[] = [
    inputCompletenessBasis,
    problemAlignmentNote,
    ...optionEvaluations.flatMap((ev) => [
      ...ev.advantages,
      ...ev.disadvantages,
      ev.financialConsiderations,
      ev.operationalConsiderations,
      ev.strategicAlignment,
      ev.complexityRationale,
      ...ev.risks,
      ...ev.dependencies,
      ...ev.assumptionsToVerify,
    ]),
    ...crossOptionTradeOffs,
    ...missingEvidence.flatMap((m) => [m.gap, m.whyItMatters]),
    ...clarifyingQuestions.flatMap((q) => [q.question, q.purpose]),
    ...modelLimitations,
  ];

  checkDecisionGrounding(textsToCheck, problem, options, rules);

  if (rules.length > 0) {
    return { ok: false, ruleCodes: Array.from(new Set(rules)) };
  }

  const finalLimitations: string[] = [];
  const seenLim = new Set<string>();
  for (const item of [...modelLimitations, ...MANDATORY_LIMITATIONS]) {
    const key = item.toLowerCase();
    if (!seenLim.has(key)) {
      seenLim.add(key);
      finalLimitations.push(item);
    }
  }

  const suppliedImpactUsd =
    problem.estimatedImpactUsd === null
      ? null
      : problem.estimatedImpactUsd === 0
        ? 0
        : problem.estimatedImpactUsd;

  // Deterministic server-calculated echoes — never sourced from Gemini output.
  const verifiedOptions: DecisionVerifiedOption[] = options.map((opt) => {
    const cost = opt.estimatedCostUsd === 0 ? 0 : opt.estimatedCostUsd;
    const value = opt.projectedValueUsd === 0 ? 0 : opt.projectedValueUsd;
    const rawNet = value - cost;
    const netValueUsd = Number.isFinite(rawNet) ? (rawNet === 0 ? 0 : rawNet) : 0;
    return {
      classification: 'verified_input',
      optionId: opt.id,
      label: opt.label,
      estimatedCostUsd: cost,
      projectedValueUsd: value,
      netValueUsd,
      financialEstimateStatus: cost === 0 && value === 0 ? 'unestimated_or_zero' : 'provided',
      timeToValueWeeks: opt.timeToValueWeeks === 0 ? 0 : opt.timeToValueWeeks,
      riskExposure: opt.riskExposure,
      resourceDemand: opt.resourceDemand,
      strategicFit: opt.strategicFit === 0 ? 0 : opt.strategicFit,
    };
  });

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
        autoConfirmed: false,
      },
      verifiedInputs: {
        classification: 'verified_input',
        problemTitle: problem.title,
        desiredOutcome: problem.desiredOutcome,
        impactValueStatus: resolveImpactStatus(suppliedImpactUsd),
        suppliedImpactUsd,
        constraintsCount: problem.constraints.length,
        evidenceLabelsCount: problem.evidenceSources.length,
        options: verifiedOptions,
      },
      problemAlignment: {
        classification: 'ai_hypothesis',
        note: problemAlignmentNote,
      },
      optionEvaluations,
      crossOptionTradeOffs: crossOptionTradeOffs.map((description) => ({
        classification: 'ai_hypothesis',
        description,
      })),
      missingEvidence,
      clarifyingQuestions,
      limitations: finalLimitations,
    },
  };
}

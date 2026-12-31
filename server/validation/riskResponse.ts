import type { BrainProblemInput } from './brainRequest.ts';
import type { BrainErrorCode, ImpactValueStatus, InputCompletenessLevel } from './brainResponse.ts';
import type { DecisionOptionInput } from './decisionRequest.ts';
import { computeServerSeverity } from './riskRequest.ts';
import type {
  ExecutionItemInput,
  ExistingRiskInput,
  RiskCategory,
  RiskScore,
  RiskSeverity,
} from './riskRequest.ts';

export interface RiskExistingAssessment {
  riskId: string;
  riskCode: string;
  riskTitle: string;
  category: RiskCategory;
  classification: 'ai_hypothesis';
  currentLikelihood: RiskScore;
  currentImpact: RiskScore;
  currentSeverity: RiskSeverity;
  currentExposureEstimateUsd: number | null;
  currentExposureStatus: ImpactValueStatus;
  recommendedLikelihood: RiskScore;
  recommendedImpact: RiskScore;
  recommendedSeverity: RiskSeverity;
  likelihoodRationale: string;
  impactRationale: string;
  riskAnalysis: string;
  mitigationSuggestions: string[];
  earlyWarningIndicators: string[];
}

export interface SuggestedNewRisk {
  suggestionId: string;
  classification: 'suggested_addition';
  title: string;
  category: RiskCategory;
  likelihood: RiskScore;
  impact: RiskScore;
  severity: RiskSeverity;
  exposureEstimateUsd: null;
  likelihoodRationale: string;
  impactRationale: string;
  description: string;
  mitigationSuggestions: string[];
  earlyWarningIndicators: string[];
  groundingNote: string;
}

export interface RiskAnalysisMeta {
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
  autoAddedToRegister: false;
}

export interface RiskAnalysisResponse {
  analysisMeta: RiskAnalysisMeta;
  verifiedInputs: {
    classification: 'verified_input';
    problemTitle: string;
    desiredOutcome: string;
    impactValueStatus: ImpactValueStatus;
    suppliedImpactUsd: number | null;
    selectedOptionLabel: string | null;
    existingRisksCount: number;
    executionItemsCount: number;
    constraintsCount: number;
    evidenceLabelsCount: number;
  };
  overallRiskPosture: {
    classification: 'ai_hypothesis';
    note: string;
  };
  existingRiskAssessments: RiskExistingAssessment[];
  suggestedNewRisks: SuggestedNewRisk[];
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

export interface RiskApiErrorResponse {
  error: {
    code: BrainErrorCode;
    message: string;
    requestId: string;
    retryable: boolean;
    details?: Array<{ field: string; message: string }>;
  };
}

export type RiskResponseValidationResult =
  | { ok: true; data: RiskAnalysisResponse }
  | { ok: false; ruleCodes: string[] };

export const MAX_RAW_RISK_AI_OUTPUT_BYTES = 64 * 1024;

const REQUIRED_MODEL_KEYS = [
  'inputCompletenessLevel',
  'inputCompletenessBasis',
  'overallRiskPostureNote',
  'existingRiskAssessments',
  'suggestedNewRisks',
  'missingEvidence',
  'clarifyingQuestions',
  'limitations',
] as const;

const REQUIRED_EXISTING_ASSESSMENT_KEYS = [
  'riskId',
  'recommendedLikelihood',
  'recommendedImpact',
  'likelihoodRationale',
  'impactRationale',
  'riskAnalysis',
  'mitigationSuggestions',
  'earlyWarningIndicators',
] as const;

const REQUIRED_SUGGESTED_RISK_KEYS = [
  'title',
  'category',
  'likelihood',
  'impact',
  'likelihoodRationale',
  'impactRationale',
  'description',
  'mitigationSuggestions',
  'earlyWarningIndicators',
  'groundingNote',
] as const;

const ALLOWED_MODEL_KEY_SET: ReadonlySet<string> = new Set(REQUIRED_MODEL_KEYS);
const COMPLETENESS_LEVELS: ReadonlySet<string> = new Set(['low', 'moderate', 'high']);
const ALLOWED_RISK_CATEGORIES: ReadonlySet<string> = new Set<RiskCategory>([
  'Financial',
  'Operational',
  'Market',
  'Supply Chain',
  'Regulatory',
]);

const STRING_LIMITS = {
  title: 200,
  explanation: 1000,
  item: 500,
} as const;

const ARRAY_LIMITS = {
  suggestionsPerRisk: 5,
  suggestedNewRisks: 6,
  missingEvidence: 6,
  clarifyingQuestions: 6,
  limitations: 8,
} as const;

const EVIDENCE_ACCESS_NOTE =
  'Evidence source names were provided as text labels only. Underlying documents were not read or verified.';
const COMPLETENESS_MEANING_NOTE =
  'Reflects input completeness only, not statistical certainty or prediction confidence.';
const MANDATORY_LIMITATIONS = [
  'Analysis is based solely on structured problem, optional confirmed decision, risk register, and execution context supplied in the request; no external systems or records were accessed.',
  'Risk severity ratings are always computed deterministically from likelihood × impact on the server and cannot be overridden by AI text.',
  'Evidence source entries are unverified text labels only; their underlying documents were not read.',
  'This output is an unapproved draft advisory and never automatically creates, modifies, or saves any risk item.',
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

function validateRiskScoreInt(raw: unknown, code: string, rules: string[]): RiskScore | null {
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < 1 || raw > 5) {
    rules.push(code);
    return null;
  }
  return raw as RiskScore;
}

// ============================================================
// Grounding helpers (mirroring Day 21 Decision AI strictness)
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

  const spelledWordAlt =
    '(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion)';
  const parseCompoundSpelled = (raw: string): number | null => {
    const cleaned = raw.toLowerCase().replace(/-/g, ' ').replace(/\band\b/g, ' ').replace(/\s+/g, ' ').trim();
    if (!cleaned) return null;
    if (cleaned === 'half a million' || cleaned === 'half million') return 500_000;
    if (cleaned === 'half a billion' || cleaned === 'half billion') return 500_000_000;
    if (cleaned === 'a million') return 1_000_000;
    if (cleaned === 'a billion') return 1_000_000_000;
    if (cleaned === 'a thousand') return 1_000;
    if (cleaned === 'half a' || cleaned === 'half') return 0.5;
    const tokens = cleaned.split(' ');
    let total = 0;
    let current = 0;
    let matched = false;
    for (let i = 0; i < tokens.length; i += 1) {
      const t = tokens[i];
      if (t === 'point' && i + 1 < tokens.length) {
        const d = SPELLED_NUMBER_WORDS[tokens[i + 1]];
        if (d !== undefined && d >= 0 && d <= 9) {
          current += d / 10;
          matched = true;
          i += 1;
          continue;
        }
        return null;
      }
      if (t in SPELLED_NUMBER_WORDS && t !== 'hundred') {
        current += SPELLED_NUMBER_WORDS[t];
        matched = true;
      } else if (t === 'hundred') {
        current = (current === 0 ? 1 : current) * 100;
        matched = true;
      } else if (t === 'thousand' || t === 'million' || t === 'billion') {
        total += (current === 0 ? 1 : current) * (UNIT_MULTIPLIER[t] ?? 1);
        current = 0;
        matched = true;
      } else if (t === 'a' || t === 'an') {
        continue;
      } else {
        return null;
      }
    }
    if (!matched) return null;
    const val = total + current;
    return Number.isFinite(val) ? val : null;
  };

  const spelledSuffixCurrencyPattern = new RegExp(
    `\\b((?:(?:a|an|half\\s+a|half)\\s+)?${spelledWordAlt}(?:[\\s-]+(?:and|point|${spelledWordAlt}))*)\\s+(dollars?|euros?|pounds?|yen|rupees?|USD|EUR|GBP|JPY|INR|AUD|CAD|CHF|CNY)\\b`,
    'gi'
  );
  for (const m of text.matchAll(spelledSuffixCurrencyPattern)) {
    const val = parseCompoundSpelled(m[1]);
    if (val !== null) {
      mentions.push({ currency: canonicalizeCurrency(m[2]), valueKey: formatCanonicalNumber(val), isNegative: false });
    }
  }

  const spelledPrefixCurrencyPattern = new RegExp(
    `\\b(USD|EUR|GBP|JPY|INR|AUD|CAD|CHF|CNY)\\s+((?:(?:a|an|half\\s+a|half)\\s+)?${spelledWordAlt}(?:[\\s-]+(?:and|point|${spelledWordAlt}))*)\\b`,
    'gi'
  );
  for (const m of text.matchAll(spelledPrefixCurrencyPattern)) {
    const val = parseCompoundSpelled(m[2]);
    if (val !== null) {
      mentions.push({ currency: canonicalizeCurrency(m[1]), valueKey: formatCanonicalNumber(val), isNegative: false });
    }
  }

  const bareFinAbbrevPattern =
    /\b(?:cost|costs|loss|losses|exposure|impact|budget|spend|spending|savings?|revenue|profit|penalty|penalties|fine|fines|value|worth|exceed|exceeds|exceeded|hit|reach|reaches|reached)\s+(?:of|is|are|was|were|at|by|over|under|near|around|about|up\s+to|could\s+(?:reach|exceed|hit))?\s*([−-]?\s?)(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*(k|mm|mn|m|bn|b|thousand|million|billion)\b/gi;
  for (const m of text.matchAll(bareFinAbbrevPattern)) {
    const isNegative = (m[1] ?? '').trim().length > 0;
    const intPart = m[2].replace(/,/g, '');
    const fracPart = m[3] ? `.${m[3]}` : '';
    const mult = UNIT_MULTIPLIER[m[4].toLowerCase()] ?? 1;
    const num = Number(`${intPart}${fracPart}`) * mult;
    if (Number.isFinite(num)) {
      mentions.push({ currency: 'ANY', valueKey: formatCanonicalNumber(num), isNegative });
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
  const spelledPctWords =
    '(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred)';
  const spelledPctPattern = new RegExp(
    `\\b((?:half\\s+a\\s+)?${spelledPctWords}(?:[\\s-]+(?:and|point|${spelledPctWords}))*)\\s*(percent|pct\\b|percentage\\s+points?\\b|bps\\b|basis\\s+points?\\b)`,
    'gi'
  );
  for (const m of text.matchAll(spelledPctPattern)) {
    const rawPhrase = m[1].toLowerCase().replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
    const unit = m[2].toLowerCase();
    const kind = unit.startsWith('bp') || unit.startsWith('basis')
      ? 'bps'
      : unit.startsWith('percentage point')
        ? 'pp'
        : '%';
    let val: number | null = null;
    if (rawPhrase === 'half a') {
      val = 0.5;
    } else {
      const toks = rawPhrase.split(' ');
      let cur = 0;
      let ok = false;
      for (let i = 0; i < toks.length; i += 1) {
        const t = toks[i];
        if (t === 'point' && i + 1 < toks.length) {
          const d = SPELLED_NUMBER_WORDS[toks[i + 1]];
          if (d !== undefined && d >= 0 && d <= 9) {
            cur += d / 10;
            ok = true;
            i += 1;
            continue;
          }
          ok = false;
          break;
        }
        if (t in SPELLED_NUMBER_WORDS && t !== 'hundred') {
          cur += SPELLED_NUMBER_WORDS[t];
          ok = true;
        } else if (t === 'hundred') {
          cur = (cur === 0 ? 1 : cur) * 100;
          ok = true;
        } else if (t === 'and') {
          continue;
        } else {
          ok = false;
          break;
        }
      }
      if (ok) val = cur;
    }
    if (val !== null && Number.isFinite(val)) {
      out.push(`${formatCanonicalNumber(val)}${kind}`);
    }
  }
  return out;
}

function extractQuantities(rawText: string): string[] {
  const text = normalizeForGrounding(rawText);
  const out: string[] = [];
  const pattern =
    /\b(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(engineers?|employees?|staff|headcount|fte|ftes|customers?|clients?|accounts?|users?|vendors?|suppliers?|partners?|skus?|units?|orders?|tickets?|requests?|facilities|facility|warehouses?|factories|factory|plants?|stores?|branches|regions?|countries|markets?|incidents?|breaches|outages?|contracts?|deals?|shipments?|routes?)\b/gi;
  for (const m of text.matchAll(pattern)) {
    const num = Number(m[1].replace(/,/g, ''));
    if (!Number.isFinite(num)) continue;
    const rawUnit = m[2].toLowerCase();
    const canonUnit =
      rawUnit.startsWith('engineer') ? 'engineer'
      : rawUnit.startsWith('employee') || rawUnit === 'staff' || rawUnit === 'headcount' || rawUnit.startsWith('fte') ? 'headcount'
      : rawUnit.startsWith('customer') || rawUnit.startsWith('client') ? 'customer'
      : rawUnit.startsWith('account') ? 'account'
      : rawUnit.startsWith('user') ? 'user'
      : rawUnit.startsWith('vendor') || rawUnit.startsWith('supplier') ? 'supplier'
      : rawUnit.startsWith('partner') ? 'partner'
      : rawUnit.startsWith('sku') ? 'sku'
      : rawUnit.startsWith('unit') ? 'unit'
      : rawUnit.startsWith('order') ? 'order'
      : rawUnit.startsWith('ticket') ? 'ticket'
      : rawUnit.startsWith('request') ? 'request'
      : rawUnit.startsWith('facilit') ? 'facility'
      : rawUnit.startsWith('warehouse') ? 'warehouse'
      : rawUnit.startsWith('factor') || rawUnit.startsWith('plant') ? 'plant'
      : rawUnit.startsWith('store') || rawUnit.startsWith('branch') ? 'store'
      : rawUnit.startsWith('region') ? 'region'
      : rawUnit.startsWith('countr') || rawUnit.startsWith('market') ? 'market'
      : rawUnit.startsWith('incident') || rawUnit.startsWith('breach') || rawUnit.startsWith('outage') ? 'incident'
      : rawUnit.startsWith('contract') || rawUnit.startsWith('deal') ? 'contract'
      : rawUnit.startsWith('shipment') ? 'shipment'
      : rawUnit.startsWith('route') ? 'route'
      : rawUnit;
    out.push(`${formatCanonicalNumber(num)}_${canonUnit}`);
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

const UNVERIFIED_MITIGATION_CLAIM_PATTERNS: RegExp[] = [
  /\b(?:guaranteed|proven|certain)\s+to\s+(?:eliminate|prevent|resolve|mitigate|stop|remove|reduce)\b/gi,
  /\b(?:will|would)\s+(?:completely|fully|entirely|definitely|permanently)\s+(?:eliminate|prevent|resolve|remove)\b/gi,
  /\b(?:has|have)\s+(?:already\s+)?(?:resolved|eliminated|neutralized|closed|completed)\s+(?:the\s+|this\s+)?(?:risk|mitigation|issue)\b/gi,
  /\b(?:risk|exposure)\s+(?:is|has\s+been)\s+(?:fully|completely|permanently)\s+(?:mitigated|eliminated|resolved|neutralized)\b/gi,
];

function isNegatedMitigationBefore(text: string, matchIndex: number): boolean {
  if (isNegatedOrModalBefore(text, matchIndex)) return true;
  const rawPrefix = text.slice(Math.max(0, matchIndex - 64), matchIndex).toLowerCase();
  const clauseStart = Math.max(
    rawPrefix.lastIndexOf('.'),
    rawPrefix.lastIndexOf('!'),
    rawPrefix.lastIndexOf('?'),
    rawPrefix.lastIndexOf(';'),
    rawPrefix.lastIndexOf(','),
    rawPrefix.lastIndexOf(':')
  );
  const prefix = clauseStart >= 0 ? rawPrefix.slice(clauseStart + 1) : rawPrefix;
  return /\b(?:no|none|neither|nothing|never|not|cannot|can't)\b(?:\s+\w+){0,5}\s+(?:is|are|was|were|be|been|can|could|should|will|would)\s+(?:also\s+|necessarily\s+|ever\s+)?$/.test(
    prefix
  );
}

const EXECUTION_CODE_REF_PATTERN = /\bEX-\d+\b/gi;
const RISK_CODE_REF_PATTERN = /\bRK-\d+\b/gi;

const ATTRIBUTION_NAME_PATTERN =
  /\b(?:contact|escalate(?:d)?\s+to|led\s+by|managed\s+by|owned\s+by|reported\s+by|according\s+to|approved\s+by|assigned\s+to|prepared\s+by|confirmed\s+by|reviewed\s+by|flagged\s+by|briefed\s+by)\s+(?:the\s+)?([A-Z][a-z]{2,}\s+[A-Z][a-z]{2,})\b/g;
const ROLE_TITLE_NAME_PATTERN =
  /\b(?:VP|SVP|EVP|CEO|CFO|COO|CTO|CIO|CISO|CMO|CHRO|Director|Manager|Head|Lead|President|Chair|Founder|Partner|Supervisor|Officer)\s+([A-Z][a-z]{2,}\s+[A-Z][a-z]{2,})\b/g;
const NON_PERSON_WORDS: ReadonlySet<string> = new Set([
  'team', 'group', 'unit', 'center', 'centre', 'operations', 'operation', 'support',
  'service', 'services', 'system', 'systems', 'plan', 'report', 'review', 'office',
  'department', 'division', 'region', 'regional', 'board', 'council', 'committee',
  'finance', 'sales', 'legal', 'security', 'risk', 'supply', 'chain', 'management',
  'executive', 'compliance', 'governance', 'quality', 'product', 'engineering',
  'marketing', 'procurement', 'customer', 'business', 'strategy', 'audit', 'lead',
  'time', 'times', 'vulnerability', 'vulnerabilities', 'constraint', 'constraints',
  'delay', 'delays', 'escalation', 'headcount', 'staffing', 'hiring', 'capacity',
  'dependency', 'dependencies', 'bottleneck', 'disruption', 'shortage', 'failure',
  'gap', 'gaps', 'drift', 'leakage', 'overrun', 'slippage', 'issue', 'issues',
  'impact', 'exposure', 'horizon', 'limit', 'limits', 'threshold', 'thresholds',
  'target', 'targets', 'budget', 'cost', 'costs', 'margin', 'metric', 'metrics',
  'model', 'process', 'policy', 'roadmap', 'pipeline', 'schedule', 'timeline',
  'vendor', 'vendors', 'contract', 'contracts', 'partner', 'partners', 'channel',
  'channels', 'market', 'demand', 'volume', 'delivery', 'data', 'platform', 'rate',
  'rates', 'execution', 'transition', 'migration', 'integration', 'onboarding',
]);

function buildRiskGroundingCorpus(params: {
  problem: BrainProblemInput;
  selectedOption: DecisionOptionInput | null;
  existingRisks: ExistingRiskInput[];
  executionItems: ExecutionItemInput[];
}) {
  const { problem, selectedOption, existingRisks, executionItems } = params;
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
  if (selectedOption) {
    const netUsd = selectedOption.projectedValueUsd - selectedOption.estimatedCostUsd;
    const formattedNet = netUsd < 0 ? `-$${Math.abs(netUsd)}` : `$${netUsd}`;
    parts.push(
      selectedOption.label,
      selectedOption.summary,
      `$${selectedOption.estimatedCostUsd}`,
      `$${selectedOption.projectedValueUsd}`,
      formattedNet,
      `${selectedOption.timeToValueWeeks} weeks`,
      selectedOption.riskExposure,
      selectedOption.resourceDemand,
      `${selectedOption.strategicFit}`,
      ...selectedOption.keyAssumptions,
      ...selectedOption.tradeOffs,
      ...selectedOption.firstActions
    );
  }
  for (const r of existingRisks) {
    parts.push(
      r.code,
      r.title,
      r.category,
      r.status,
      computeServerSeverity(r.likelihood, r.impact),
      ...(r.exposureEstimateUsd !== null ? [`$${r.exposureEstimateUsd}`] : []),
      r.description,
      r.mitigationPlan
    );
  }
  for (const ex of executionItems) {
    parts.push(
      ex.code,
      ex.workstream,
      ex.title,
      ex.status,
      `${ex.progress}%`,
      ex.dependency,
      ex.dueDate
    );
  }

  const corpus = normalizeForGrounding(parts.join('\n'));
  const corpusLower = corpus.toLowerCase();

  const currencyByUnit = new Map<string, Set<string>>();
  const currencyAnyUnit = new Set<string>();
  for (const m of extractCurrencyMentions(corpus)) {
    const key = m.isNegative ? `-${m.valueKey}` : m.valueKey;
    currencyAnyUnit.add(key);
    if (m.currency !== 'ANY') {
      const set = currencyByUnit.get(m.currency) ?? new Set<string>();
      set.add(key);
      currencyByUnit.set(m.currency, set);
    }
  }

  const percents = new Set<string>(extractPercents(corpus));
  const durations = new Set<string>(extractTimelineDurations(corpus));
  const multipliers = new Set<string>(extractMultipliers(corpus));
  const quantities = new Set<string>(extractQuantities(corpus));
  const dateTokens = extractDateTokens(corpus).map((d) =>
    d.toLowerCase().replace(/\s+/g, ' ').trim().replace(/^fy\s+(?=['']?\d)/, 'fy')
  );
  const dates = new Set<string>(dateTokens);

  // Expand supplied quarter ranges like "Q1-Q2 2027" into individual quarter tokens.
  for (const rangeMatch of corpus.matchAll(/\bQ([1-4])\s*[-\u2013\u2014]\s*Q([1-4])\s+((?:19|20)\d{2})\b/gi)) {
    const startQ = Number(rangeMatch[1]);
    const endQ = Number(rangeMatch[2]);
    const yearSuffix = rangeMatch[3];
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

  const bareYears = new Set<string>();
  for (const tok of dateTokens) {
    const matches = tok.match(/\b(?:19|20)\d{2}\b/g);
    if (matches) {
      for (const y of matches) bareYears.add(y);
    }
  }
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
  const execCodes = new Set<string>(executionItems.map((ex) => ex.code.toUpperCase()));
  const riskCodes = new Set<string>(
    existingRisks.flatMap((r) => [r.code.toUpperCase(), r.id.toUpperCase()])
  );

  return {
    corpusLower,
    currencyByUnit,
    currencyAnyUnit,
    percents,
    durations,
    multipliers,
    quantities,
    dates,
    bareYears,
    evidenceSourcePatterns,
    regulations,
    honorificNames,
    emails,
    phones,
    execCodes,
    riskCodes,
  };
}

function checkRiskGrounding(
  texts: string[],
  params: {
    problem: BrainProblemInput;
    selectedOption: DecisionOptionInput | null;
    existingRisks: ExistingRiskInput[];
    executionItems: ExecutionItemInput[];
  },
  rules: string[]
): void {
  const g = buildRiskGroundingCorpus(params);

  for (const rawText of texts) {
    const text = normalizeForGrounding(rawText);

    for (const m of extractCurrencyMentions(text)) {
      const key = m.isNegative ? `-${m.valueKey}` : m.valueKey;
      const grounded =
        m.currency === 'ANY'
          ? g.currencyAnyUnit.has(key)
          : Boolean(g.currencyByUnit.get(m.currency)?.has(key));
      if (!grounded) {
        rules.push('UNGROUNDED_CURRENCY');
        break;
      }
    }

    for (const p of extractPercents(text)) {
      if (!g.percents.has(p)) {
        rules.push('UNGROUNDED_PERCENTAGE');
        break;
      }
    }

    for (const dur of extractTimelineDurations(text)) {
      if (!g.durations.has(dur)) {
        rules.push('UNGROUNDED_TIMELINE_DURATION');
        break;
      }
    }

    for (const mult of extractMultipliers(text)) {
      if (!g.multipliers.has(mult)) {
        rules.push('UNGROUNDED_MULTIPLIER');
        break;
      }
    }

    for (const q of extractQuantities(text)) {
      if (!g.quantities.has(q)) {
        rules.push('UNGROUNDED_QUANTITY');
        break;
      }
    }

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

    for (const code of text.match(EXECUTION_CODE_REF_PATTERN) ?? []) {
      if (!g.execCodes.has(code.toUpperCase())) {
        rules.push('UNGROUNDED_EXECUTION_REF');
        break;
      }
    }

    for (const code of text.match(RISK_CODE_REF_PATTERN) ?? []) {
      if (!g.riskCodes.has(code.toUpperCase())) {
        rules.push('UNGROUNDED_RISK_REF');
        break;
      }
    }

    for (const basePattern of UNVERIFIED_MITIGATION_CLAIM_PATTERNS) {
      const regex = new RegExp(basePattern.source, 'gi');
      for (const match of text.matchAll(regex)) {
        if (match.index !== undefined && isNegatedMitigationBefore(text, match.index)) {
          continue;
        }
        rules.push('UNGROUNDED_MITIGATION_CLAIM');
        break;
      }
    }

    for (const basePattern of [...CLAIMED_DOC_READ_PATTERNS, ...g.evidenceSourcePatterns]) {
      const regex = new RegExp(
        basePattern.source,
        basePattern.flags.includes('g') ? basePattern.flags : `${basePattern.flags}g`
      );
      for (const match of text.matchAll(regex)) {
        if (match.index !== undefined && isNegatedOrModalBefore(text, match.index)) {
          continue;
        }
        rules.push('UNGROUNDED_EVIDENCE_CLAIM');
        break;
      }
    }

    for (const reg of text.match(REGULATION_OR_STANDARD_PATTERN) ?? []) {
      const norm = reg.toLowerCase().replace(/\s+/g, ' ');
      if (!g.regulations.has(norm)) {
        rules.push('UNGROUNDED_REGULATION');
        break;
      }
    }

    for (const name of text.match(HONORIFIC_NAME_PATTERN) ?? []) {
      if (!g.honorificNames.has(name.toLowerCase())) {
        rules.push('UNGROUNDED_PERSON_NAME');
        break;
      }
    }

    for (const pat of [ATTRIBUTION_NAME_PATTERN, ROLE_TITLE_NAME_PATTERN]) {
      const regex = new RegExp(pat.source, 'g');
      for (const match of text.matchAll(regex)) {
        const cand = match[1];
        const parts = cand.toLowerCase().split(/\s+/);
        if (parts.some((p) => NON_PERSON_WORDS.has(p))) continue;
        if (!g.corpusLower.includes(cand.toLowerCase())) {
          rules.push('UNGROUNDED_PERSON_NAME');
          break;
        }
      }
    }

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

export function validateAndAssembleRiskResponse(params: {
  rawOutputText: string | undefined;
  requestId: string;
  caseId: string;
  caseCode: string;
  problem: BrainProblemInput;
  selectedOption: DecisionOptionInput | null;
  existingRisks: ExistingRiskInput[];
  executionItems: ExecutionItemInput[];
  model: string;
  timestamp?: string;
}): RiskResponseValidationResult {
  const {
    rawOutputText,
    requestId,
    caseId,
    caseCode,
    problem,
    selectedOption,
    existingRisks,
    executionItems,
    model,
  } = params;
  const timestamp = params.timestamp ?? new Date().toISOString();

  if (typeof rawOutputText !== 'string' || rawOutputText.trim().length === 0) {
    return { ok: false, ruleCodes: ['EMPTY_OUTPUT'] };
  }
  const trimmed = rawOutputText.trim();
  if (Buffer.byteLength(trimmed, 'utf8') > MAX_RAW_RISK_AI_OUTPUT_BYTES) {
    return { ok: false, ruleCodes: ['OUTPUT_TOO_LARGE'] };
  }

  const unfenced = trimmed
    .replace(/^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```$/i, '$1')
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(unfenced);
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
  const overallRiskPostureNote = validateRequiredText(
    parsed.overallRiskPostureNote,
    STRING_LIMITS.explanation,
    'INVALID_OVERALL_RISK_POSTURE',
    rules
  );

  // existingRiskAssessments: must match EVERY submitted existingRisk exactly once
  const riskMap = new Map(existingRisks.map((r) => [r.id, r]));
  const existingRiskAssessments: RiskExistingAssessment[] = [];
  const seenRiskIds = new Set<string>();

  if (
    !Array.isArray(parsed.existingRiskAssessments) ||
    parsed.existingRiskAssessments.length !== existingRisks.length
  ) {
    rules.push('INVALID_EXISTING_RISK_ASSESSMENTS_COUNT');
  } else {
    for (const entry of parsed.existingRiskAssessments) {
      if (!isPlainObject(entry) || !hasExactKeys(entry, REQUIRED_EXISTING_ASSESSMENT_KEYS)) {
        rules.push('INVALID_EXISTING_RISK_ASSESSMENT_ITEM');
        break;
      }
      if (typeof entry.riskId !== 'string' || !riskMap.has(entry.riskId)) {
        rules.push('UNKNOWN_RISK_ID');
        break;
      }
      if (seenRiskIds.has(entry.riskId)) {
        rules.push('DUPLICATE_RISK_ASSESSMENT');
        break;
      }
      seenRiskIds.add(entry.riskId);

      const supplied = riskMap.get(entry.riskId)!;
      const recommendedLikelihood = validateRiskScoreInt(
        entry.recommendedLikelihood,
        'INVALID_LIKELIHOOD_SCORE',
        rules
      );
      const recommendedImpact = validateRiskScoreInt(
        entry.recommendedImpact,
        'INVALID_IMPACT_SCORE',
        rules
      );
      const likelihoodRationale = validateRequiredText(
        entry.likelihoodRationale,
        STRING_LIMITS.explanation,
        'INVALID_LIKELIHOOD_RATIONALE',
        rules
      );
      const impactRationale = validateRequiredText(
        entry.impactRationale,
        STRING_LIMITS.explanation,
        'INVALID_IMPACT_RATIONALE',
        rules
      );
      const riskAnalysis = validateRequiredText(
        entry.riskAnalysis,
        STRING_LIMITS.explanation,
        'INVALID_RISK_ANALYSIS',
        rules
      );
      const mitigationSuggestions = validateStringList(
        entry.mitigationSuggestions,
        ARRAY_LIMITS.suggestionsPerRisk,
        STRING_LIMITS.item,
        'INVALID_MITIGATION_SUGGESTIONS',
        rules
      );
      const earlyWarningIndicators = validateStringList(
        entry.earlyWarningIndicators,
        ARRAY_LIMITS.suggestionsPerRisk,
        STRING_LIMITS.item,
        'INVALID_EARLY_WARNING_INDICATORS',
        rules
      );

      if (recommendedLikelihood !== null && recommendedImpact !== null) {
        existingRiskAssessments.push({
          riskId: supplied.id,
          riskCode: supplied.code,
          riskTitle: supplied.title,
          category: supplied.category,
          classification: 'ai_hypothesis',
          currentLikelihood: supplied.likelihood,
          currentImpact: supplied.impact,
          currentSeverity: computeServerSeverity(supplied.likelihood, supplied.impact),
          currentExposureEstimateUsd:
            supplied.exposureEstimateUsd === null
              ? null
              : supplied.exposureEstimateUsd === 0
                ? 0
                : supplied.exposureEstimateUsd,
          currentExposureStatus: resolveImpactStatus(supplied.exposureEstimateUsd),
          recommendedLikelihood,
          recommendedImpact,
          recommendedSeverity: computeServerSeverity(recommendedLikelihood, recommendedImpact),
          likelihoodRationale,
          impactRationale,
          riskAnalysis,
          mitigationSuggestions,
          earlyWarningIndicators,
        });
      }
    }
  }

  // suggestedNewRisks (0..6, deterministic server severity, exposureEstimateUsd strictly null)
  const suggestedNewRisks: SuggestedNewRisk[] = [];
  if (
    !Array.isArray(parsed.suggestedNewRisks) ||
    parsed.suggestedNewRisks.length > ARRAY_LIMITS.suggestedNewRisks
  ) {
    rules.push('INVALID_SUGGESTED_NEW_RISKS');
  } else {
    const existingTitleKeys = new Set(existingRisks.map((r) => r.title.replace(/\s+/g, ' ').trim().toLowerCase()));
    const seenSuggestedTitles = new Set<string>();
    for (let i = 0; i < parsed.suggestedNewRisks.length; i += 1) {
      const entry = parsed.suggestedNewRisks[i];
      if (!isPlainObject(entry) || !hasExactKeys(entry, REQUIRED_SUGGESTED_RISK_KEYS)) {
        rules.push('INVALID_SUGGESTED_RISK_ITEM');
        break;
      }
      const title = validateRequiredText(entry.title, STRING_LIMITS.title, 'INVALID_SUGGESTED_RISK_TITLE', rules);
      const titleKey = title.replace(/\s+/g, ' ').trim().toLowerCase();
      if (titleKey && existingTitleKeys.has(titleKey)) {
        rules.push('DUPLICATE_OF_EXISTING_RISK');
        break;
      }
      if (titleKey && seenSuggestedTitles.has(titleKey)) {
        rules.push('DUPLICATE_SUGGESTED_RISK_TITLE');
        break;
      }
      seenSuggestedTitles.add(titleKey);

      if (typeof entry.category !== 'string' || !ALLOWED_RISK_CATEGORIES.has(entry.category)) {
        rules.push('INVALID_SUGGESTED_RISK_CATEGORY');
      }
      const likelihood = validateRiskScoreInt(entry.likelihood, 'INVALID_SUGGESTED_LIKELIHOOD', rules);
      const impact = validateRiskScoreInt(entry.impact, 'INVALID_SUGGESTED_IMPACT', rules);
      const likelihoodRationale = validateRequiredText(
        entry.likelihoodRationale,
        STRING_LIMITS.explanation,
        'INVALID_SUGGESTED_LIKELIHOOD_RATIONALE',
        rules
      );
      const impactRationale = validateRequiredText(
        entry.impactRationale,
        STRING_LIMITS.explanation,
        'INVALID_SUGGESTED_IMPACT_RATIONALE',
        rules
      );
      const description = validateRequiredText(
        entry.description,
        STRING_LIMITS.explanation,
        'INVALID_SUGGESTED_RISK_DESCRIPTION',
        rules
      );
      const mitigationSuggestions = validateStringList(
        entry.mitigationSuggestions,
        ARRAY_LIMITS.suggestionsPerRisk,
        STRING_LIMITS.item,
        'INVALID_SUGGESTED_MITIGATIONS',
        rules
      );
      const earlyWarningIndicators = validateStringList(
        entry.earlyWarningIndicators,
        ARRAY_LIMITS.suggestionsPerRisk,
        STRING_LIMITS.item,
        'INVALID_SUGGESTED_INDICATORS',
        rules
      );
      const groundingNote = validateRequiredText(
        entry.groundingNote,
        STRING_LIMITS.item,
        'INVALID_SUGGESTED_GROUNDING_NOTE',
        rules
      );

      if (
        title &&
        typeof entry.category === 'string' &&
        ALLOWED_RISK_CATEGORIES.has(entry.category) &&
        likelihood !== null &&
        impact !== null
      ) {
        suggestedNewRisks.push({
          suggestionId: `sug-risk-${i + 1}`,
          classification: 'suggested_addition',
          title,
          category: entry.category as RiskCategory,
          likelihood,
          impact,
          severity: computeServerSeverity(likelihood, impact),
          exposureEstimateUsd: null,
          likelihoodRationale,
          impactRationale,
          description,
          mitigationSuggestions,
          earlyWarningIndicators,
          groundingNote,
        });
      }
    }
  }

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
    overallRiskPostureNote,
    ...existingRiskAssessments.flatMap((a) => [
      a.likelihoodRationale,
      a.impactRationale,
      a.riskAnalysis,
      ...a.mitigationSuggestions,
      ...a.earlyWarningIndicators,
    ]),
    ...suggestedNewRisks.flatMap((s) => [
      s.title,
      s.likelihoodRationale,
      s.impactRationale,
      s.description,
      ...s.mitigationSuggestions,
      ...s.earlyWarningIndicators,
      s.groundingNote,
    ]),
    ...missingEvidence.flatMap((m) => [m.gap, m.whyItMatters]),
    ...clarifyingQuestions.flatMap((q) => [q.question, q.purpose]),
    ...modelLimitations,
  ];

  checkRiskGrounding(textsToCheck, { problem, selectedOption, existingRisks, executionItems }, rules);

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
        autoAddedToRegister: false,
      },
      verifiedInputs: {
        classification: 'verified_input',
        problemTitle: problem.title,
        desiredOutcome: problem.desiredOutcome,
        impactValueStatus: resolveImpactStatus(suppliedImpactUsd),
        suppliedImpactUsd,
        selectedOptionLabel: selectedOption ? selectedOption.label : null,
        existingRisksCount: existingRisks.length,
        executionItemsCount: executionItems.length,
        constraintsCount: problem.constraints.length,
        evidenceLabelsCount: problem.evidenceSources.length,
      },
      overallRiskPosture: {
        classification: 'ai_hypothesis',
        note: overallRiskPostureNote,
      },
      existingRiskAssessments,
      suggestedNewRisks,
      missingEvidence,
      clarifyingQuestions,
      limitations: finalLimitations,
    },
  };
}

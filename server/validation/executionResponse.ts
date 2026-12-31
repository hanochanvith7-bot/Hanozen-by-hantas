import type { BrainProblemInput } from './brainRequest.ts';
import type { BrainErrorCode, ImpactValueStatus, InputCompletenessLevel } from './brainResponse.ts';
import type { DecisionOptionInput } from './decisionRequest.ts';
import { computeServerSeverity } from './riskRequest.ts';
import type { ExecutionStatusInput } from './riskRequest.ts';
import type {
  ExecutionContextItemInput,
  ExecutionRiskContextInput,
} from './executionRequest.ts';

export type OutcomeAlignmentAssessment = 'aligned' | 'partial' | 'at_risk' | 'unclear';
export type BlockerArea =
  | 'Blocker'
  | 'Schedule Risk'
  | 'Operational Risk'
  | 'Information Gap'
  | 'Outcome Gap';
export type PriorityLevel = 'High' | 'Moderate' | 'Low';

export interface ExecutionTaskAssessment {
  executionItemId: string;
  code: string;
  workstream: string;
  title: string;
  currentStatus: ExecutionStatusInput;
  currentProgress: number;
  dueDate: string;
  dependency: string;
  expectedOutcome: string;
  classification: 'ai_hypothesis';
  outcomeAlignmentAssessment: OutcomeAlignmentAssessment;
  progressVsOutcomeNote: string;
  clarityGaps: string[];
  blockerOrRiskNote: string;
  suggestedAdjustment: string;
}

export interface ExecutionDependencyObservation {
  classification: 'ai_hypothesis';
  observation: string;
  affectedCodes: string[];
  sequencingNote: string;
}

export interface ExecutionBlockerGap {
  classification: 'ai_hypothesis';
  area: BlockerArea;
  severity: PriorityLevel;
  description: string;
  relatedCodes: string[];
}

export interface SuggestedNextAction {
  suggestionId: string;
  classification: 'suggested_addition';
  priority: PriorityLevel;
  workstream: string;
  title: string;
  dependency: string;
  expectedOutcome: string;
  rationale: string;
  groundingNote: string;
}

export interface ExecutionAnalysisMeta {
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
  autoModifiedTasks: false;
}

export interface ExecutionAnalysisResponse {
  analysisMeta: ExecutionAnalysisMeta;
  verifiedInputs: {
    classification: 'verified_input';
    problemTitle: string;
    desiredOutcome: string;
    impactValueStatus: ImpactValueStatus;
    suppliedImpactUsd: number | null;
    selectedOptionLabel: string | null;
    totalTasksCount: number;
    completedCount: number;
    onTrackCount: number;
    atRiskCount: number;
    blockedCount: number;
    averageProgressPercent: number | null;
    existingRisksCount: number;
    constraintsCount: number;
    evidenceLabelsCount: number;
  };
  executionSummary: {
    classification: 'ai_hypothesis';
    note: string;
  };
  taskAssessments: ExecutionTaskAssessment[];
  dependencyObservations: ExecutionDependencyObservation[];
  blockersAndGaps: ExecutionBlockerGap[];
  suggestedNextActions: SuggestedNextAction[];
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

export interface ExecutionApiErrorResponse {
  error: {
    code: BrainErrorCode;
    message: string;
    requestId: string;
    retryable: boolean;
    details?: Array<{ field: string; message: string }>;
  };
}

export type ExecutionResponseValidationResult =
  | { ok: true; data: ExecutionAnalysisResponse }
  | { ok: false; ruleCodes: string[] };

export const MAX_RAW_EXECUTION_AI_OUTPUT_BYTES = 64 * 1024;

const REQUIRED_MODEL_KEYS = [
  'inputCompletenessLevel',
  'inputCompletenessBasis',
  'executionSummaryNote',
  'taskAssessments',
  'dependencyObservations',
  'blockersAndGaps',
  'suggestedNextActions',
  'missingEvidence',
  'clarifyingQuestions',
  'limitations',
] as const;

const REQUIRED_TASK_ASSESSMENT_KEYS = [
  'executionItemId',
  'outcomeAlignmentAssessment',
  'progressVsOutcomeNote',
  'clarityGaps',
  'blockerOrRiskNote',
  'suggestedAdjustment',
] as const;

const REQUIRED_DEPENDENCY_KEYS = ['observation', 'affectedCodes', 'sequencingNote'] as const;
const REQUIRED_BLOCKER_KEYS = ['area', 'severity', 'description', 'relatedCodes'] as const;
const REQUIRED_SUGGESTED_ACTION_KEYS = [
  'priority',
  'workstream',
  'title',
  'dependency',
  'expectedOutcome',
  'rationale',
  'groundingNote',
] as const;

const ALLOWED_MODEL_KEY_SET: ReadonlySet<string> = new Set(REQUIRED_MODEL_KEYS);
const COMPLETENESS_LEVELS: ReadonlySet<string> = new Set<InputCompletenessLevel>(['low', 'moderate', 'high']);
const ALIGNMENT_LEVELS: ReadonlySet<string> = new Set<OutcomeAlignmentAssessment>([
  'aligned',
  'partial',
  'at_risk',
  'unclear',
]);
const BLOCKER_AREAS: ReadonlySet<string> = new Set<BlockerArea>([
  'Blocker',
  'Schedule Risk',
  'Operational Risk',
  'Information Gap',
  'Outcome Gap',
]);
const PRIORITY_LEVELS: ReadonlySet<string> = new Set<PriorityLevel>(['High', 'Moderate', 'Low']);

const STRING_LIMITS = {
  title: 240,
  workstream: 120,
  dependency: 300,
  expectedOutcome: 500,
  explanation: 1_200,
  item: 500,
  limitation: 500,
} as const;

const ARRAY_LIMITS = {
  clarityGapsPerTask: 5,
  dependencyObservations: 8,
  blockersAndGaps: 8,
  codesPerEntry: 10,
  suggestedNextActions: 6,
  missingEvidence: 6,
  clarifyingQuestions: 6,
  limitations: 8,
} as const;

const NUMBER_WORD_VALUES: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

const SCALE_WORD_VALUES: Record<string, number> = {
  thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12,
};

const CURRENCY_WORD_TO_CODE: Record<string, string> = {
  dollar: 'USD', dollars: 'USD', usd: 'USD',
  euro: 'EUR', euros: 'EUR', eur: 'EUR',
  pound: 'GBP', pounds: 'GBP', gbp: 'GBP',
  yen: 'JPY', jpy: 'JPY',
  rupee: 'INR', rupees: 'INR', inr: 'INR',
  won: 'KRW', krw: 'KRW',
  cad: 'CAD', aud: 'AUD', chf: 'CHF', sgd: 'SGD', cny: 'CNY', rmb: 'CNY',
};

const CURRENCY_SYMBOL_TO_CODE: Record<string, string> = {
  '$': 'USD', '€': 'EUR', '£': 'GBP', '¥': 'JPY', '₹': 'INR', '₩': 'KRW',
};

const NON_PERSON_WORDS: ReadonlySet<string> = new Set([
  'risk', 'execution', 'operations', 'operation', 'procurement', 'finance', 'financial',
  'legal', 'compliance', 'quality', 'security', 'commercial', 'engineering', 'product',
  'customer', 'supplier', 'vendor', 'carrier', 'partner', 'team', 'committee', 'board',
  'leadership', 'management', 'executive', 'sponsor', 'owner', 'desk', 'office', 'unit',
  'division', 'department', 'group', 'task', 'item', 'milestone', 'workstream', 'pilot',
  'batch', 'phase', 'stage', 'gate', 'sign', 'off', 'review', 'plan', 'report', 'scorecard',
  'budget', 'cap', 'margin', 'freight', 'customs', 'clearance', 'pilot', 'testing', 'durability',
  'pack', 'packaging', 'secondary', 'primary', 'regional', 'global', 'munich', 'dach',
  'enterprise', 'account', 'accounts', 'playbook', 'checklist', 'data', 'analytics', 'market',
]);

const UNICODE_CONFUSABLES: Record<string, string> = {
  '\u2010': '-', '\u2011': '-', '\u2012': '-', '\u2013': '-', '\u2014': '-', '\u2212': '-',
  '\u2018': "'", '\u2019': "'", '\u201C': '"', '\u201D': '"',
  '\u00A0': ' ', '\u2002': ' ', '\u2003': ' ', '\u2009': ' ',
  '\u200B': '', '\u200C': '', '\u200D': '', '\uFEFF': '',
};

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
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasExactKeys(obj: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Object.keys(obj);
  if (keys.length !== expected.length) return false;
  return expected.every((k) => Object.prototype.hasOwnProperty.call(obj, k));
}

function normalizeForGrounding(text: string): string {
  let out = text.normalize('NFKC');
  out = out.replace(/[\u2010-\u2014\u2212\u2018\u2019\u201C\u201D\u00A0\u2002\u2003\u2009\u200B-\u200D\uFEFF]/g, (ch) =>
    Object.prototype.hasOwnProperty.call(UNICODE_CONFUSABLES, ch) ? UNICODE_CONFUSABLES[ch] : ch
  );
  return out.replace(/\s+/g, ' ').trim();
}

function normalizeTitleKey(title: string): string {
  return normalizeForGrounding(title)
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function validateRequiredText(
  raw: unknown,
  maxLen: number,
  ruleCode: string,
  rules: string[]
): string {
  if (typeof raw !== 'string' || hasControlChars(raw)) {
    rules.push(ruleCode);
    return '';
  }
  const trimmed = raw.replace(/\r\n/g, '\n').trim();
  if (trimmed.length === 0 || trimmed.length > maxLen) {
    rules.push(ruleCode);
    return '';
  }
  return trimmed;
}

function validateStringList(
  raw: unknown,
  maxItems: number,
  maxItemLen: number,
  ruleCode: string,
  rules: string[],
  minItems = 0
): string[] {
  if (!Array.isArray(raw) || raw.length < minItems || raw.length > maxItems) {
    rules.push(ruleCode);
    return [];
  }
  const out: string[] = [];
  for (const item of raw) {
    const clean = validateRequiredText(item, maxItemLen, ruleCode, rules);
    if (clean) out.push(clean);
  }
  return out;
}

function canonicalNumberKey(num: number): string {
  if (!Number.isFinite(num)) return String(num);
  if (Object.is(num, -0) || num === 0) return '0';
  const rounded = Number(num.toFixed(6));
  return String(rounded === 0 ? 0 : rounded);
}

function parseSpelledCompoundNumber(phrase: string): number | null {
  const cleaned = phrase.toLowerCase().replace(/-/g, ' ').replace(/\band\b/g, ' ').trim();
  if (!cleaned) return null;
  if (cleaned === 'half a' || cleaned === 'half an' || cleaned === 'a half') return 0.5;
  if (cleaned === 'quarter' || cleaned === 'a quarter') return 0.25;
  if (cleaned === 'a' || cleaned === 'an') return 1;

  const pointMatch = cleaned.match(/^(.+?)\s+point\s+([a-z]+)$/);
  if (pointMatch) {
    const whole = parseSpelledCompoundNumber(pointMatch[1]);
    const frac = NUMBER_WORD_VALUES[pointMatch[2]];
    if (whole !== null && frac !== undefined && frac < 10) {
      return whole + frac / 10;
    }
    return null;
  }

  const tokens = cleaned.split(/\s+/).filter(Boolean);
  let total = 0;
  let current = 0;
  let matched = false;
  for (const tok of tokens) {
    if (tok === 'a' || tok === 'an') {
      current = current === 0 ? 1 : current;
      matched = true;
      continue;
    }
    if (tok === 'half') {
      current = current === 0 ? 0.5 : current + 0.5;
      matched = true;
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(NUMBER_WORD_VALUES, tok)) {
      current += NUMBER_WORD_VALUES[tok];
      matched = true;
      continue;
    }
    if (tok === 'hundred') {
      current = (current === 0 ? 1 : current) * 100;
      matched = true;
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(SCALE_WORD_VALUES, tok)) {
      total += (current === 0 ? 1 : current) * SCALE_WORD_VALUES[tok];
      current = 0;
      matched = true;
      continue;
    }
    return null;
  }
  return matched ? total + current : null;
}

interface CurrencyMention {
  currency: string;
  valueKey: string;
  isNegative: boolean;
}

function parseMagnitudeToken(numStr: string, suffix: string | undefined): number | null {
  const num = Number(numStr.replace(/,/g, ''));
  if (!Number.isFinite(num)) return null;
  const s = (suffix ?? '').toLowerCase();
  if (s === 'k' || s === 'thousand') return num * 1e3;
  if (s === 'm' || s === 'mm' || s === 'mn' || s === 'million') return num * 1e6;
  if (s === 'b' || s === 'bn' || s === 'billion') return num * 1e9;
  if (s === 't' || s === 'trillion') return num * 1e12;
  return num;
}

function extractCurrencyMentions(text: string): CurrencyMention[] {
  const mentions: CurrencyMention[] = [];
  const seenSpans = new Set<string>();
  const addMention = (currency: string, val: number, isNegative: boolean, start: number, end: number) => {
    const span = `${start}:${end}`;
    if (seenSpans.has(span)) return;
    seenSpans.add(span);
    mentions.push({ currency, valueKey: canonicalNumberKey(Math.abs(val)), isNegative });
  };

  // Symbol-prefixed numeric currency: -$1.4M, $50,000, €200k
  const symPattern = /(-?)\s*([$€£¥₹₩])\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(k|mm|mn|m|bn|b|t|thousand|million|billion|trillion)?\b/gi;
  for (const m of text.matchAll(symPattern)) {
    const val = parseMagnitudeToken(m[3], m[4]);
    if (val === null) continue;
    const code = CURRENCY_SYMBOL_TO_CODE[m[2]] ?? 'ANY';
    addMention(code, val, m[1] === '-', m.index ?? 0, (m.index ?? 0) + m[0].length);
  }

  // ISO code prefix: USD 50,000, USD 1.4M
  const isoPrefixPattern = /(-?)\b(USD|EUR|GBP|JPY|INR|KRW|CAD|AUD|CHF|SGD|CNY|RMB)\s+(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(k|mm|mn|m|bn|b|t|thousand|million|billion|trillion)?\b/gi;
  for (const m of text.matchAll(isoPrefixPattern)) {
    const val = parseMagnitudeToken(m[3], m[4]);
    if (val === null) continue;
    const code = CURRENCY_WORD_TO_CODE[m[2].toLowerCase()] ?? m[2].toUpperCase();
    addMention(code, val, m[1] === '-', m.index ?? 0, (m.index ?? 0) + m[0].length);
  }

  // Numeric + currency word: 500k dollars, 1.4 million USD
  const numWordPattern = /(-?)\b(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(k|mm|mn|m|bn|b|t|thousand|million|billion|trillion)?\s+(dollars?|usd|euros?|eur|pounds?|gbp|yen|jpy|rupees?|inr|won|krw|cad|aud|chf|sgd|cny|rmb)\b/gi;
  for (const m of text.matchAll(numWordPattern)) {
    const val = parseMagnitudeToken(m[2], m[3]);
    if (val === null) continue;
    const code = CURRENCY_WORD_TO_CODE[m[4].toLowerCase()] ?? 'ANY';
    addMention(code, val, m[1] === '-', m.index ?? 0, (m.index ?? 0) + m[0].length);
  }

  // Compound spelled-out currency: "half a million dollars", "one hundred twenty thousand dollars"
  const numWordsCore =
    '(?:(?:half\\s+(?:a|an)|(?:a|an)|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|trillion|point|and)(?:[\\s-]+(?:a|an|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|trillion|point|and))*)';
  const spelledCurrencyPattern = new RegExp(
    `\\b(${numWordsCore})\\s+(dollars?|usd|euros?|eur|pounds?|gbp|yen|jpy|rupees?|inr|won|krw)\\b`,
    'gi'
  );
  for (const m of text.matchAll(spelledCurrencyPattern)) {
    const val = parseSpelledCompoundNumber(m[1]);
    if (val === null) continue;
    const code = CURRENCY_WORD_TO_CODE[m[2].toLowerCase()] ?? 'ANY';
    addMention(code, val, false, m.index ?? 0, (m.index ?? 0) + m[0].length);
  }

  const currencyPrefixSpelledPattern = new RegExp(
    `\\b(USD|EUR|GBP|JPY|INR|KRW|CAD|AUD|CHF|SGD|CNY|RMB)\\s+(${numWordsCore})\\b`,
    'gi'
  );
  for (const m of text.matchAll(currencyPrefixSpelledPattern)) {
    const val = parseSpelledCompoundNumber(m[2]);
    if (val === null) continue;
    const code = CURRENCY_WORD_TO_CODE[m[1].toLowerCase()] ?? m[1].toUpperCase();
    addMention(code, val, false, m.index ?? 0, (m.index ?? 0) + m[0].length);
  }

  // Bare financial context abbreviation: "cost of 500k", "exposure could reach 1.5M"
  const bareFinAbbrevPattern =
    /\b(?:cost|costs|loss|losses|exposure|budget|savings?|saving|value|revenue|margin|spend|expense|expenses|penalty|penalties|impact|shortfall|overrun|fee|fees|price|pricing|funding|investment|variance|reduction)\b[^.;:]{0,30}?\b(\d+(?:\.\d+)?)\s*(k|m|mm|mn|b|bn)\b/gi;
  for (const m of text.matchAll(bareFinAbbrevPattern)) {
    const val = parseMagnitudeToken(m[1], m[2]);
    if (val === null) continue;
    addMention('ANY', val, false, m.index ?? 0, (m.index ?? 0) + m[0].length);
  }

  return mentions;
}

interface PercentMention {
  key: string;
  numValue: number;
  index: number;
}

function extractPercentMentions(text: string): PercentMention[] {
  const out: PercentMention[] = [];
  for (const m of text.matchAll(/(-?\d+(?:\.\d+)?)\s*(?:%|percent\b|pct\b)/gi)) {
    const n = Number(m[1]);
    if (Number.isFinite(n)) {
      out.push({ key: `pct:${canonicalNumberKey(n)}`, numValue: n, index: m.index ?? 0 });
    }
  }
  for (const m of text.matchAll(/(-?\d+(?:\.\d+)?)\s*(?:percentage\s+points?|pp)\b/gi)) {
    const n = Number(m[1]);
    if (Number.isFinite(n)) {
      out.push({ key: `pp:${canonicalNumberKey(n)}`, numValue: n, index: m.index ?? 0 });
    }
  }
  for (const m of text.matchAll(/(-?\d+(?:\.\d+)?)\s*(?:basis\s+points?|bps?)\b/gi)) {
    const n = Number(m[1]);
    if (Number.isFinite(n)) {
      out.push({ key: `bps:${canonicalNumberKey(n)}`, numValue: n, index: m.index ?? 0 });
    }
  }
  const spelledPctPattern =
    /\b((?:half\s+(?:a|an)|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|point|and)(?:[\s-]+(?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|point|and))*)\s+(?:percent|pct|percentage\s+points?|basis\s+points?)\b/gi;
  for (const m of text.matchAll(spelledPctPattern)) {
    const val = parseSpelledCompoundNumber(m[1]);
    if (val === null) continue;
    const raw = m[0].toLowerCase();
    const kind = raw.includes('basis') ? 'bps' : raw.includes('point') ? 'pp' : 'pct';
    out.push({ key: `${kind}:${canonicalNumberKey(val)}`, numValue: val, index: m.index ?? 0 });
  }
  return out;
}

function extractPercents(text: string): string[] {
  return extractPercentMentions(text).map((m) => m.key);
}

function extractTimelineDurations(text: string): string[] {
  const out: string[] = [];
  const pattern = /\b(\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fourteen|thirty|sixty|ninety)\s*[-\s]?\s*(days?|weeks?|wks?|months?|quarters?|years?|yrs?|hours?|hrs?)\b/gi;
  for (const m of text.matchAll(pattern)) {
    const rawNum = m[1].toLowerCase();
    const num = /^\d/.test(rawNum) ? Number(rawNum) : NUMBER_WORD_VALUES[rawNum];
    if (num === undefined || !Number.isFinite(num)) continue;
    const unitRaw = m[2].toLowerCase();
    const unit = unitRaw.startsWith('day') ? 'day'
      : unitRaw.startsWith('w') ? 'week'
      : unitRaw.startsWith('mo') ? 'month'
      : unitRaw.startsWith('q') ? 'quarter'
      : unitRaw.startsWith('y') ? 'year'
      : 'hour';
    out.push(`${canonicalNumberKey(num)}:${unit}`);
  }
  return out;
}

function extractMultipliers(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(?<![A-Za-z0-9])(\d+(?:\.\d+)?)\s*x\b/gi)) {
    const n = Number(m[1]);
    if (Number.isFinite(n)) out.push(`${canonicalNumberKey(n)}x`);
  }
  return out;
}

const QUANTITY_UNIT_NORMALIZATION: Array<[RegExp, string]> = [
  [/^(?:engineers?|devs?|developers?)$/i, 'engineer'],
  [/^(?:employees?|staff|headcount|ftes?|workers?|personnel|people)$/i, 'headcount'],
  [/^(?:customers?|clients?)$/i, 'customer'],
  [/^(?:accounts?)$/i, 'account'],
  [/^(?:users?)$/i, 'user'],
  [/^(?:vendors?|suppliers?)$/i, 'vendor'],
  [/^(?:partners?)$/i, 'partner'],
  [/^(?:skus?)$/i, 'sku'],
  [/^(?:units?)$/i, 'unit'],
  [/^(?:orders?)$/i, 'order'],
  [/^(?:tickets?|requests?)$/i, 'ticket'],
  [/^(?:facilit(?:y|ies)|warehouses?|plants?|factor(?:y|ies)|stores?|branches?)$/i, 'facility'],
  [/^(?:regions?|countries?|markets?)$/i, 'region'],
  [/^(?:incidents?|breaches?|outages?)$/i, 'incident'],
  [/^(?:contracts?|deals?)$/i, 'contract'],
  [/^(?:shipments?|routes?|corridors?|lanes?)$/i, 'shipment'],
];

function extractQuantities(text: string): string[] {
  const out: string[] = [];
  const pattern =
    /\b(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s+(?:[a-z-]+\s+){0,2}(engineers?|devs?|developers?|employees?|staff|headcount|ftes?|workers?|personnel|people|customers?|clients?|accounts?|users?|vendors?|suppliers?|partners?|skus?|units?|orders?|tickets?|requests?|facilit(?:y|ies)|warehouses?|plants?|factor(?:y|ies)|stores?|branches?|regions?|countries?|markets?|incidents?|breaches?|outages?|contracts?|deals?|shipments?|routes?|corridors?|lanes?)\b/gi;
  for (const m of text.matchAll(pattern)) {
    const num = Number(m[1].replace(/,/g, ''));
    if (!Number.isFinite(num)) continue;
    const rawUnit = m[2].toLowerCase();
    let normUnit = rawUnit;
    for (const [rx, target] of QUANTITY_UNIT_NORMALIZATION) {
      if (rx.test(rawUnit)) {
        normUnit = target;
        break;
      }
    }
    out.push(`${canonicalNumberKey(num)}:${normUnit}`);
  }
  return out;
}

const DATE_PATTERNS: RegExp[] = [
  /\b\d{4}-\d{2}-\d{2}\b/g,
  /\b(?:FY|fy)\s*['’]?\d{2,4}\b/g,
  /\bQ[1-4]\s*(?:['’]?\d{2,4}|FY\s*\d{2,4})\b/gi,
  /\bH[12]\s*\d{4}\b/gi,
  /\b(?:1st|2nd|3rd|4th|first|second|third|fourth)\s+quarter\s+\d{4}\b/gi,
  /\b(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s+\d{4})?\b/gi,
  /\b(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\.?\s+\d{4}\b/gi,
  /\b(?:next|last|this)\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|week|month|quarter|year)\b/gi,
  /\bon\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi,
  /\b(?:tomorrow|yesterday|tonight)\b/gi,
  /\b(?:within|in)\s+(?:the\s+next\s+)?(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fourteen|thirty|sixty|ninety)\s+(?:days?|weeks?|months?|quarters?|years?)\b/gi,
  /\bover\s+the\s+next\s+(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fourteen|thirty|sixty|ninety)\s+(?:days?|weeks?|months?|quarters?|years?)\b/gi,
  /\b(?:19|20)\d{2}\b/g,
];

function extractDateTokens(text: string): string[] {
  const out: string[] = [];
  for (const base of DATE_PATTERNS) {
    const rx = new RegExp(base.source, base.flags);
    for (const m of text.matchAll(rx)) {
      out.push(m[0].toLowerCase().replace(/\s+/g, ' ').trim());
    }
  }
  return out;
}

const CLAIMED_DOC_READ_PATTERNS: RegExp[] = [
  /\b(?:i|we)\s+(?:reviewed|read|checked|opened|inspected|audited|verified|analyzed)\s+(?:the|your|all|those|these)\s+(?:document|documents|file|files|spreadsheet|sheet|pdf|deck|report|records?|logs?|contracts?|emails?)\b/gi,
  /\b(?:industry\s+benchmarks?|market\s+research|external\s+studies?|historical\s+records?)\s+(?:show|confirm|indicate|prove|demonstrate)\b/gi,
  /\b(?:records?|reports?|documents?|logs?|filings?)\s+(?:confirm|verify|prove|demonstrate|show\s+that)\b/gi,
  /\b(?:verified|confirmed|audited)\s+by\s+(?:finance|legal|compliance|audit|management|leadership|external\s+auditors?)\b/gi,
];

const UNVERIFIED_COMPLETION_CLAIM_PATTERNS: RegExp[] = [
  /\b(?:guaranteed|proven|certain)\s+to\s+(?:complete|deliver|finish|succeed|meet|eliminate|prevent|resolve)\b/gi,
  /\b(?:will|would)\s+(?:definitely|certainly|guaranteed|completely|fully|permanently)\s+(?:complete|deliver|finish|succeed|meet\s+the\s+deadline|eliminate|prevent|resolve)\b/gi,
  /\b(?:has|have)\s+(?:already\s+)?(?:been\s+)?(?:completed|finished|delivered|resolved|closed)\s+(?:the\s+|this\s+)?(?:workstream|task|milestone|deliverable|blocker|issue|item)\b/gi,
  /\b(?:milestone|task|workstream|deliverable)\s+(?:is|has\s+been)\s+(?:fully|completely|already)\s+(?:completed|finished|delivered|resolved)\b/gi,
];

const UNGROUNDED_OVERDUE_CLAIM_PATTERNS: RegExp[] = [
  /\b(?:is|are|has\s+become|became|now)\s+(?:overdue|past\s+due|delayed\s+past\s+(?:the\s+)?deadline)\b/gi,
  /\b(?:overdue|past\s+due)\s+(?:task|tasks|milestone|milestones|workstream|workstreams|deliverable|deliverables|item|items)\b/gi,
  /\b(EX-\d+)\s+(?:is|has\s+become|became)\s+(?:overdue|past\s+due)\b/gi,
  /\b(?:has\s+)?missed\s+(?:the\s+|its\s+)?(?:deadline|due\s+date)\b/gi,
  /\bdeadline\s+(?:has\s+been\s+)?missed\b/gi,
];

const TASK_STATUS_ASSERTION_PATTERNS: RegExp[] = [
  /\b(EX-\d+)\b[^.;:?!]{0,45}?\b(?:is|are|was|were|status(?:\s+is)?|marked(?:\s+as)?|currently|remains?|shown\s+as|reported\s+as)\s+(On Track|At Risk|Blocked|Completed|overdue|past due)\b/gi,
  /\b(On Track|At Risk|Blocked|Completed|overdue|past due)\b[^.;:?!]{0,35}?\b(EX-\d+)\b/gi,
];

const TASK_SPECIFIC_COMPLETION_PATTERNS: RegExp[] = [
  /\b(EX-\d+)\b[^.;:?!]{0,35}?\b(?:has\s+been|is|was)\s+(?:completed|finished|delivered|closed|resolved)\b/gi,
  /\b(?:completed|finished|delivered|resolved|closed)\s+(?:task|milestone|item)?\s*\b(EX-\d+)\b/gi,
];

const ALL_COMPLETED_CLAIM_PATTERNS: RegExp[] = [
  /\b(?:all|every)\s+(?:task|tasks|milestone|milestones|workstream|workstreams|deliverable|deliverables)\s+(?:is|are|have|has)(?:\s+been)?\s+(?:completed|finished|delivered|done)\b/gi,
];

const TASK_PROGRESS_ASSERTION_PATTERNS: RegExp[] = [
  /\b(EX-\d+)\b[^.;:?!]{0,45}?\b(?:at|is|are|progress(?:\s+is)?(?:\s+at)?|progress\s+of|reached|shows)\s+(\d{1,3})%(?!\d)/gi,
  /\b(\d{1,3})%(?!\d)\s*(?:progress|completion|complete)\b[^.;:?!]{0,35}?\b(EX-\d+)\b/gi,
];

const TASK_OWNERSHIP_CLAIM_PATTERNS: RegExp[] = [
  /\b(?:assigned\s+to|owned\s+by|owner\s*[:=]|lead\s*[:=]|assignee\s*[:=]|assigned\s+owner|ownership\s*[:=]|accountable\s+owner\s*[:=])\s+([A-Za-z0-9._\s-]+?)(?=[,.;:?!)]|$)/gi,
];

const REGULATION_OR_STANDARD_PATTERN =
  /\b(?:GDPR|CCPA|HIPAA|SOX|Sarbanes-Oxley|PCI[- ]DSS|SOC\s*2|ISO\s*27001|SEC\s+filings?|FDA\s+approval|FINRA|BASEL\s+III)\b/gi;
const HONORIFIC_NAME_PATTERN =
  /\b(?:Dr|Mr|Mrs|Ms|Prof)\.\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\b/g;
const ATTRIBUTION_NAME_PATTERN =
  /\b(?:contact|escalate(?:d)?\s+to|led\s+by|managed\s+by|owned\s+by|reported\s+by|according\s+to|approved\s+by|assigned\s+to|prepared\s+by|confirmed\s+by|reviewed\s+by|flagged\s+by|briefed\s+by)\s+(?:the\s+)?([A-Z][a-z]{2,}\s+[A-Z][a-z]{2,})\b/g;
const ROLE_TITLE_NAME_PATTERN =
  /\b(?:VP|SVP|EVP|CEO|CFO|COO|CTO|CIO|CISO|CMO|Director|Manager|Lead)\s+([A-Z][a-z]{2,}\s+[A-Z][a-z]{2,})\b/g;
const EMAIL_PATTERN = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PHONE_PATTERN = /(?<![A-Za-z0-9])(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?![A-Za-z0-9])/g;
const EXECUTION_CODE_REF_PATTERN = /\bEX-\d+\b/gi;
const RISK_CODE_REF_PATTERN = /\bRK-\d+\b/gi;

function isNegatedOrModalBefore(text: string, matchIndex: number): boolean {
  const rawPrefix = text.slice(Math.max(0, matchIndex - 52), matchIndex).toLowerCase();
  const clauseStart = Math.max(
    rawPrefix.lastIndexOf('.'),
    rawPrefix.lastIndexOf('!'),
    rawPrefix.lastIndexOf('?'),
    rawPrefix.lastIndexOf(';')
  );
  const prefix = clauseStart >= 0 ? rawPrefix.slice(clauseStart + 1) : rawPrefix;
  return (
    /\b(?:not|never|no|without|neither|nor|cannot|can't|won't|would|could|should|might|may|will|can|must|to|whether|if|unless|be|been\s+not|not\s+been|never\s+been|unable\s+to\s+be|need(?:s|ed)?\s+to|required\s+to|help|review)\s+(?:the\s+)?$/.test(prefix) ||
    /\b(?:has|have|had|was|were|is|are)\s+(?:not|never)(?:\s+been)?\s+(?:independently|externally)?\s*$/.test(prefix) ||
    /\b(?:not|never|neither)(?:\s+been)?\s+(?:(?:read|opened|reviewed|checked|inspected|audited|verified|validated|confirmed|accessed|provided|available|supplied)\s+)+(?:or|nor)\s+(?:been\s+)?$/.test(prefix)
  );
}

function isNegatedGuaranteeBefore(text: string, matchIndex: number): boolean {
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
  return /\b(?:no|none|neither|nothing|never|not|cannot|can't|zero)\b(?:\s+\w+){0,5}\s*(?:(?:is|are|was|were|be|been|can|could|should|will|would)\s+(?:also\s+|necessarily\s+|ever\s+)?)?$/.test(
    prefix
  );
}

function resolveImpactStatus(value: number | null): ImpactValueStatus {
  if (value === null) return 'not_provided';
  return value === 0 ? 'provided_zero' : 'provided_positive';
}

function buildExecutionGroundingCorpus(params: {
  problem: BrainProblemInput;
  selectedOption: DecisionOptionInput | null;
  executionItems: ExecutionContextItemInput[];
  existingRisks: ExecutionRiskContextInput[];
  avgProgress: number | null;
}) {
  const { problem, selectedOption, executionItems, existingRisks, avgProgress } = params;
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
    parts.push(
      selectedOption.label,
      selectedOption.summary,
      `$${selectedOption.estimatedCostUsd}`,
      `$${selectedOption.projectedValueUsd}`,
      `$${selectedOption.projectedValueUsd - selectedOption.estimatedCostUsd}`,
      `${selectedOption.timeToValueWeeks} weeks`,
      selectedOption.riskExposure,
      selectedOption.resourceDemand,
      `${selectedOption.strategicFit}`,
      ...selectedOption.keyAssumptions,
      ...selectedOption.tradeOffs,
      ...selectedOption.firstActions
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
      ex.dueDate,
      ex.expectedOutcome
    );
  }
  if (avgProgress !== null) {
    parts.push(`${avgProgress}%`);
  }
  for (const r of existingRisks) {
    parts.push(
      r.code,
      r.title,
      r.category,
      r.status,
      computeServerSeverity(r.likelihood, r.impact),
      ...(r.exposureEstimateUsd !== null ? [`$${r.exposureEstimateUsd}`] : [])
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
  const remainingPercents = new Set<string>();
  for (const ex of executionItems) {
    if (ex.progress > 0 && ex.progress < 100) {
      remainingPercents.add(`pct:${canonicalNumberKey(100 - ex.progress)}`);
    }
  }
  const durations = new Set<string>(extractTimelineDurations(corpus));
  const multipliers = new Set<string>(extractMultipliers(corpus));
  const quantities = new Set<string>(extractQuantities(corpus));
  const dateTokens = extractDateTokens(corpus).map((d) => d.toLowerCase().replace(/\s+/g, ' ').trim());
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
  const riskCodes = new Set<string>(existingRisks.map((r) => r.code.toUpperCase()));
  const suppliedTaskByCode = new Map(executionItems.map((ex) => [ex.code.toUpperCase(), ex]));
  const hasOverdueInCorpus = /\b(?:overdue|past\s+due|missed\s+deadline)\b/i.test(corpusLower);
  const allTasksCompleted = executionItems.length > 0 && executionItems.every((e) => e.status === 'Completed');

  return {
    corpusLower,
    currencyByUnit,
    currencyAnyUnit,
    percents,
    remainingPercents,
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
    suppliedTaskByCode,
    hasOverdueInCorpus,
    allTasksCompleted,
  };
}

interface ExecutionGroundingTextItem {
  text: string;
  completedTaskContext?: boolean;
}

function getSentenceSlice(text: string, matchIndex: number): string {
  const before = text.slice(0, matchIndex);
  const start = Math.max(before.lastIndexOf('.'), before.lastIndexOf('!'), before.lastIndexOf('?'), before.lastIndexOf('\n')) + 1;
  const after = text.slice(matchIndex);
  const endOffset = after.search(/[.!?\n]/);
  const end = endOffset >= 0 ? matchIndex + endOffset : text.length;
  return text.slice(start, end);
}

function checkExecutionGrounding(
  entries: Array<string | ExecutionGroundingTextItem>,
  params: {
    problem: BrainProblemInput;
    selectedOption: DecisionOptionInput | null;
    executionItems: ExecutionContextItemInput[];
    existingRisks: ExecutionRiskContextInput[];
    avgProgress: number | null;
  },
  rules: string[]
): void {
  const g = buildExecutionGroundingCorpus(params);

  for (const rawEntry of entries) {
    const rawText = typeof rawEntry === 'string' ? rawEntry : rawEntry.text;
    const completedTaskContext = typeof rawEntry === 'string' ? false : Boolean(rawEntry.completedTaskContext);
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

    for (const p of extractPercentMentions(text)) {
      if (!g.percents.has(p.key)) {
        const around = text.slice(Math.max(0, p.index - 40), p.index + 40).toLowerCase();
        const isAllowedRemainder =
          g.remainingPercents.has(p.key) &&
          /\b(?:remaining|left|to\s+go|to\s+complete|shortfall)\b/i.test(around);
        if (!isAllowedRemainder) {
          rules.push('UNGROUNDED_PERCENTAGE');
          break;
        }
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
      const norm = d.toLowerCase().replace(/\s+/g, ' ').trim();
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

    if (!g.hasOverdueInCorpus) {
      for (const basePattern of UNGROUNDED_OVERDUE_CLAIM_PATTERNS) {
        const regex = new RegExp(basePattern.source, 'gi');
        for (const match of text.matchAll(regex)) {
          if (match.index !== undefined && isNegatedGuaranteeBefore(text, match.index)) {
            continue;
          }
          rules.push('UNGROUNDED_OVERDUE_CLAIM');
          break;
        }
      }
    }

    for (const rx of TASK_STATUS_ASSERTION_PATTERNS) {
      const matcher = new RegExp(rx.source, 'gi');
      for (const match of text.matchAll(matcher)) {
        const isCodeFirst = match[1].toUpperCase().startsWith('EX-');
        const code = (isCodeFirst ? match[1] : match[2]).toUpperCase();
        const rawStatus = (isCodeFirst ? match[2] : match[1]).trim();
        const task = g.suppliedTaskByCode.get(code);
        if (!task) continue;
        const matchIdx = match.index ?? 0;
        if (isNegatedGuaranteeBefore(text, matchIdx)) {
          continue;
        }
        const matchedText = match[0];
        if (isCodeFirst) {
          // Do not bridge across a second distinct EX- code or multi-clause boundary
          const innerCodes = matchedText.match(/\bEX-\d+\b/gi) ?? [];
          if (innerCodes.length > 1) continue;
        } else {
          // Reverse (<Status> ... EX-###): do not jump across conjunctions/commas or post-copula phrases from prior clauses
          const gapStart = matchedText.indexOf(rawStatus) + rawStatus.length;
          const gapEnd = matchedText.toUpperCase().lastIndexOf(code);
          const gap = gapEnd > gapStart ? matchedText.slice(gapStart, gapEnd) : '';
          if (/[,()]|\b(?:and|or|while|but|whereas|yet|although|though)\b/i.test(gap)) {
            continue;
          }
          const prefixBeforeStatus = text.slice(Math.max(0, matchIdx - 48), matchIdx).toLowerCase();
          if (
            /\b(?:is|are|was|were|remains?|currently|marked\s+as|status(?:\s+is)?|shown\s+as|reported\s+as)\s+(?:currently\s+)?$/i.test(
              prefixBeforeStatus
            )
          ) {
            continue;
          }
          const sameClausePrefix = prefixBeforeStatus.split(/[.;:?!\n]/).pop() ?? '';
          if (/\bEX-\d+\b/i.test(sameClausePrefix)) {
            continue;
          }
        }
        const normAsserted = rawStatus.toLowerCase();
        if (normAsserted === 'overdue' || normAsserted === 'past due') {
          rules.push('UNGROUNDED_OVERDUE_CLAIM');
          break;
        }
        if (normAsserted === 'completed' && task.status !== 'Completed') {
          rules.push('UNGROUNDED_COMPLETION_CLAIM');
          break;
        }
        if (normAsserted !== task.status.toLowerCase()) {
          rules.push('CONTRADICTORY_TASK_STATUS');
          break;
        }
      }
    }

    for (const rx of TASK_SPECIFIC_COMPLETION_PATTERNS) {
      const matcher = new RegExp(rx.source, 'gi');
      for (const match of text.matchAll(matcher)) {
        const code = (match[1] ?? match[2] ?? '').toUpperCase();
        const task = g.suppliedTaskByCode.get(code);
        if (!task) continue;
        if (match.index !== undefined && isNegatedGuaranteeBefore(text, match.index)) {
          continue;
        }
        if (task.status !== 'Completed') {
          rules.push('UNGROUNDED_COMPLETION_CLAIM');
          break;
        }
      }
    }

    if (!g.allTasksCompleted) {
      for (const rx of ALL_COMPLETED_CLAIM_PATTERNS) {
        const matcher = new RegExp(rx.source, 'gi');
        for (const match of text.matchAll(matcher)) {
          if (match.index !== undefined && isNegatedGuaranteeBefore(text, match.index)) {
            continue;
          }
          rules.push('UNGROUNDED_COMPLETION_CLAIM');
          break;
        }
      }
    }

    for (const rx of TASK_PROGRESS_ASSERTION_PATTERNS) {
      const matcher = new RegExp(rx.source, 'gi');
      for (const match of text.matchAll(matcher)) {
        const isCodeFirst = match[1].toUpperCase().startsWith('EX-');
        const code = (isCodeFirst ? match[1] : match[2]).toUpperCase();
        const rawPct = isCodeFirst ? match[2] : match[1];
        const task = g.suppliedTaskByCode.get(code);
        if (!task) continue;
        const matchIdx = match.index ?? 0;
        if (isNegatedOrModalBefore(text, matchIdx)) {
          continue;
        }
        if (isCodeFirst) {
          const innerCodes = match[0].match(/\bEX-\d+\b/gi) ?? [];
          if (innerCodes.length > 1) continue;
        } else {
          const prefixBeforePct = text.slice(Math.max(0, matchIdx - 28), matchIdx).toLowerCase();
          if (/\b(?:remaining|left|shortfall)\b/.test(prefixBeforePct)) continue;
          if (/[,()]|\b(?:and|or|while|but|whereas)\b/i.test(match[0])) continue;
        }
        const pctNum = Number(rawPct);
        if (Number.isFinite(pctNum) && pctNum !== task.progress) {
          rules.push('CONTRADICTORY_TASK_PROGRESS');
          break;
        }
      }
    }

    for (const rx of TASK_OWNERSHIP_CLAIM_PATTERNS) {
      const matcher = new RegExp(rx.source, 'gi');
      for (const match of text.matchAll(matcher)) {
        if (match.index !== undefined && isNegatedOrModalBefore(text, match.index)) {
          continue;
        }
        rules.push('UNSUPPORTED_TASK_OWNERSHIP');
        break;
      }
    }

    for (let patIdx = 0; patIdx < UNVERIFIED_COMPLETION_CLAIM_PATTERNS.length; patIdx += 1) {
      const basePattern = UNVERIFIED_COMPLETION_CLAIM_PATTERNS[patIdx];
      const regex = new RegExp(basePattern.source, 'gi');
      for (const match of text.matchAll(regex)) {
        const matchIdx = match.index ?? 0;
        if (isNegatedGuaranteeBefore(text, matchIdx)) {
          continue;
        }
        // Patterns 2 & 3 assert an item is already completed: allow when the context is
        // specifically a task whose supplied status is 'Completed' (or a sentence naming only Completed EX- codes).
        if (patIdx >= 2) {
          if (completedTaskContext) {
            continue;
          }
          const sentence = getSentenceSlice(text, matchIdx);
          const sentenceCodes = sentence.match(EXECUTION_CODE_REF_PATTERN) ?? [];
          if (
            sentenceCodes.length > 0 &&
            sentenceCodes.every((c) => g.suppliedTaskByCode.get(c.toUpperCase())?.status === 'Completed')
          ) {
            continue;
          }
        }
        rules.push('UNGROUNDED_COMPLETION_CLAIM');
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
      if (!g.regulations.has(reg.toLowerCase().replace(/\s+/g, ' '))) {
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
      if (!g.phones.has(phone.replace(/\D/g, ''))) {
        rules.push('UNGROUNDED_CONTACT_INFO');
        break;
      }
    }
  }
}

export function validateAndAssembleExecutionResponse(params: {
  rawOutputText: string | undefined;
  requestId: string;
  caseId: string;
  caseCode: string;
  problem: BrainProblemInput;
  selectedOption: DecisionOptionInput | null;
  executionItems: ExecutionContextItemInput[];
  existingRisks: ExecutionRiskContextInput[];
  model: string;
  modelAvailabilityStatus?: 'provisional' | 'verified';
  timestamp?: string;
}): ExecutionResponseValidationResult {
  const {
    rawOutputText,
    requestId,
    caseId,
    caseCode,
    problem,
    selectedOption,
    executionItems,
    existingRisks,
    model,
  } = params;
  const modelAvailabilityStatus = params.modelAvailabilityStatus ?? 'provisional';
  const timestamp = params.timestamp ?? new Date().toISOString();

  if (typeof rawOutputText !== 'string' || rawOutputText.trim().length === 0) {
    return { ok: false, ruleCodes: ['EMPTY_OUTPUT'] };
  }
  if (Buffer.byteLength(rawOutputText, 'utf8') > MAX_RAW_EXECUTION_AI_OUTPUT_BYTES) {
    return { ok: false, ruleCodes: ['OUTPUT_TOO_LARGE'] };
  }
  const trimmed = rawOutputText.trim();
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
  const executionSummaryNote = validateRequiredText(
    parsed.executionSummaryNote,
    STRING_LIMITS.explanation,
    'INVALID_EXECUTION_SUMMARY',
    rules
  );

  // Server-computed deterministic metrics
  const totalTasksCount = executionItems.length;
  const completedCount = executionItems.filter((e) => e.status === 'Completed').length;
  const onTrackCount = executionItems.filter((e) => e.status === 'On Track').length;
  const atRiskCount = executionItems.filter((e) => e.status === 'At Risk').length;
  const blockedCount = executionItems.filter((e) => e.status === 'Blocked').length;
  const averageProgressPercent =
    totalTasksCount === 0
      ? null
      : Math.round(executionItems.reduce((sum, e) => sum + e.progress, 0) / totalTasksCount);

  const execMap = new Map(executionItems.map((e) => [e.id, e]));
  const execByCode = new Map(executionItems.map((e) => [e.code.trim().toUpperCase(), e]));
  const allowedCodeSet = new Set([
    ...executionItems.map((e) => e.code.toUpperCase()),
    ...existingRisks.map((r) => r.code.toUpperCase()),
  ]);

  // taskAssessments: exact 1-to-1 match with supplied executionItems
  const taskAssessments: ExecutionTaskAssessment[] = [];
  const seenExecIds = new Set<string>();
  if (
    !Array.isArray(parsed.taskAssessments) ||
    parsed.taskAssessments.length !== executionItems.length
  ) {
    rules.push('INVALID_TASK_ASSESSMENTS_COUNT');
  } else {
    for (const entry of parsed.taskAssessments) {
      if (!isPlainObject(entry) || !hasExactKeys(entry, REQUIRED_TASK_ASSESSMENT_KEYS)) {
        rules.push('INVALID_TASK_ASSESSMENT_ITEM');
        break;
      }
      const rawId = typeof entry.executionItemId === 'string' ? entry.executionItemId.trim() : '';
      const supplied =
        (typeof entry.executionItemId === 'string' ? execMap.get(entry.executionItemId) : undefined) ??
        (rawId ? execByCode.get(rawId.toUpperCase()) : undefined);
      if (!supplied) {
        rules.push('UNKNOWN_EXECUTION_ITEM_ID');
        break;
      }
      if (seenExecIds.has(supplied.id)) {
        rules.push('DUPLICATE_TASK_ASSESSMENT');
        break;
      }
      seenExecIds.add(supplied.id);
      if (
        typeof entry.outcomeAlignmentAssessment !== 'string' ||
        !ALIGNMENT_LEVELS.has(entry.outcomeAlignmentAssessment)
      ) {
        rules.push('INVALID_OUTCOME_ALIGNMENT');
        break;
      }
      const progressVsOutcomeNote = validateRequiredText(
        entry.progressVsOutcomeNote,
        STRING_LIMITS.explanation,
        'INVALID_PROGRESS_VS_OUTCOME_NOTE',
        rules
      );
      const clarityGaps = validateStringList(
        entry.clarityGaps,
        ARRAY_LIMITS.clarityGapsPerTask,
        STRING_LIMITS.item,
        'INVALID_CLARITY_GAPS',
        rules
      );
      const blockerOrRiskNote = validateRequiredText(
        entry.blockerOrRiskNote,
        STRING_LIMITS.explanation,
        'INVALID_BLOCKER_OR_RISK_NOTE',
        rules
      );
      const suggestedAdjustment = validateRequiredText(
        entry.suggestedAdjustment,
        STRING_LIMITS.item,
        'INVALID_SUGGESTED_ADJUSTMENT',
        rules
      );

      taskAssessments.push({
        executionItemId: supplied.id,
        code: supplied.code,
        workstream: supplied.workstream,
        title: supplied.title,
        currentStatus: supplied.status,
        currentProgress: supplied.progress === 0 ? 0 : supplied.progress,
        dueDate: supplied.dueDate,
        dependency: supplied.dependency,
        expectedOutcome: supplied.expectedOutcome,
        classification: 'ai_hypothesis',
        outcomeAlignmentAssessment: entry.outcomeAlignmentAssessment as OutcomeAlignmentAssessment,
        progressVsOutcomeNote,
        clarityGaps,
        blockerOrRiskNote,
        suggestedAdjustment,
      });
    }
  }

  // dependencyObservations
  const dependencyObservations: ExecutionDependencyObservation[] = [];
  if (
    !Array.isArray(parsed.dependencyObservations) ||
    parsed.dependencyObservations.length > ARRAY_LIMITS.dependencyObservations
  ) {
    rules.push('INVALID_DEPENDENCY_OBSERVATIONS');
  } else {
    for (const entry of parsed.dependencyObservations) {
      if (!isPlainObject(entry) || !hasExactKeys(entry, REQUIRED_DEPENDENCY_KEYS)) {
        rules.push('INVALID_DEPENDENCY_OBSERVATION_ITEM');
        break;
      }
      const observation = validateRequiredText(
        entry.observation,
        STRING_LIMITS.explanation,
        'INVALID_DEPENDENCY_OBSERVATION_ITEM',
        rules
      );
      const sequencingNote = validateRequiredText(
        entry.sequencingNote,
        STRING_LIMITS.item,
        'INVALID_DEPENDENCY_OBSERVATION_ITEM',
        rules
      );
      const affectedCodes = validateStringList(
        entry.affectedCodes,
        ARRAY_LIMITS.codesPerEntry,
        32,
        'INVALID_AFFECTED_CODES',
        rules
      ).map((c) => c.toUpperCase());
      if (executionItems.length > 0 && affectedCodes.length === 0) {
        rules.push('INVALID_AFFECTED_CODES');
      }
      for (const code of affectedCodes) {
        if (!allowedCodeSet.has(code)) {
          rules.push(code.startsWith('RK-') ? 'UNGROUNDED_RISK_REF' : 'UNGROUNDED_EXECUTION_REF');
          break;
        }
      }
      dependencyObservations.push({
        classification: 'ai_hypothesis',
        observation,
        affectedCodes: Array.from(new Set(affectedCodes)),
        sequencingNote,
      });
    }
  }

  // blockersAndGaps
  const blockersAndGaps: ExecutionBlockerGap[] = [];
  if (
    !Array.isArray(parsed.blockersAndGaps) ||
    parsed.blockersAndGaps.length > ARRAY_LIMITS.blockersAndGaps
  ) {
    rules.push('INVALID_BLOCKERS_AND_GAPS');
  } else {
    for (const entry of parsed.blockersAndGaps) {
      if (!isPlainObject(entry) || !hasExactKeys(entry, REQUIRED_BLOCKER_KEYS)) {
        rules.push('INVALID_BLOCKER_ITEM');
        break;
      }
      if (typeof entry.area !== 'string' || !BLOCKER_AREAS.has(entry.area)) {
        rules.push('INVALID_BLOCKER_AREA');
        break;
      }
      if (typeof entry.severity !== 'string' || !PRIORITY_LEVELS.has(entry.severity)) {
        rules.push('INVALID_BLOCKER_SEVERITY');
        break;
      }
      const description = validateRequiredText(
        entry.description,
        STRING_LIMITS.explanation,
        'INVALID_BLOCKER_ITEM',
        rules
      );
      const relatedCodes = validateStringList(
        entry.relatedCodes,
        ARRAY_LIMITS.codesPerEntry,
        32,
        'INVALID_RELATED_CODES',
        rules
      ).map((c) => c.toUpperCase());
      if (executionItems.length > 0 && relatedCodes.length === 0) {
        rules.push('INVALID_RELATED_CODES');
      }
      for (const code of relatedCodes) {
        if (!allowedCodeSet.has(code)) {
          rules.push(code.startsWith('RK-') ? 'UNGROUNDED_RISK_REF' : 'UNGROUNDED_EXECUTION_REF');
          break;
        }
      }
      blockersAndGaps.push({
        classification: 'ai_hypothesis',
        area: entry.area as BlockerArea,
        severity: entry.severity as PriorityLevel,
        description,
        relatedCodes: Array.from(new Set(relatedCodes)),
      });
    }
  }

  // suggestedNextActions (0..6, never duplicates existing task title or another suggestion, no contradictory suggestions)
  const existingTitleKeys = new Set(executionItems.map((e) => normalizeTitleKey(e.title)));
  const seenSuggestionTitles = new Set<string>();
  const suggestedNextActions: SuggestedNextAction[] = [];
  const STOP_VERB_REGEX = /^(?:cancel|halt|terminate|stop|abort|freeze|discontinue|abandon|pause|suspend|drop|reject)\b/i;
  const GO_VERB_REGEX = /^(?:accelerate|expand|proceed|continue|initiate|launch|start|advance|execute|resume|deploy|unblock|approve)\b/i;

  function extractActionIntent(rawTitle: string): { isStop: boolean; isGo: boolean; subject: string } {
    const norm = rawTitle.trim();
    const isStop = STOP_VERB_REGEX.test(norm);
    const isGo = GO_VERB_REGEX.test(norm);
    const subject = norm
      .toLowerCase()
      .replace(STOP_VERB_REGEX, '')
      .replace(GO_VERB_REGEX, '')
      .replace(/\b(?:the|a|an|with|for|our|to|of|and|in|on)\b/g, ' ')
      .replace(/[^\w\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { isStop, isGo, subject };
  }

  if (
    !Array.isArray(parsed.suggestedNextActions) ||
    parsed.suggestedNextActions.length > ARRAY_LIMITS.suggestedNextActions
  ) {
    rules.push('INVALID_SUGGESTED_ACTIONS');
  } else {
    for (let i = 0; i < parsed.suggestedNextActions.length; i += 1) {
      const entry = parsed.suggestedNextActions[i];
      if (!isPlainObject(entry) || !hasExactKeys(entry, REQUIRED_SUGGESTED_ACTION_KEYS)) {
        rules.push('INVALID_SUGGESTED_ACTION_ITEM');
        break;
      }
      if (typeof entry.priority !== 'string' || !PRIORITY_LEVELS.has(entry.priority)) {
        rules.push('INVALID_SUGGESTED_ACTION_PRIORITY');
        break;
      }
      const workstream = validateRequiredText(entry.workstream, STRING_LIMITS.workstream, 'INVALID_SUGGESTED_ACTION_ITEM', rules);
      const title = validateRequiredText(entry.title, STRING_LIMITS.title, 'INVALID_SUGGESTED_ACTION_ITEM', rules);
      const dependency = validateRequiredText(entry.dependency, STRING_LIMITS.dependency, 'INVALID_SUGGESTED_ACTION_ITEM', rules);
      const expectedOutcome = validateRequiredText(entry.expectedOutcome, STRING_LIMITS.expectedOutcome, 'INVALID_SUGGESTED_ACTION_ITEM', rules);
      const rationale = validateRequiredText(entry.rationale, STRING_LIMITS.explanation, 'INVALID_SUGGESTED_ACTION_ITEM', rules);
      const groundingNote = validateRequiredText(entry.groundingNote, STRING_LIMITS.item, 'INVALID_SUGGESTED_ACTION_ITEM', rules);

      if (title) {
        const key = normalizeTitleKey(title);
        if (existingTitleKeys.has(key)) {
          rules.push('DUPLICATE_OF_EXISTING_TASK');
          break;
        }
        if (seenSuggestionTitles.has(key)) {
          rules.push('DUPLICATE_SUGGESTED_ACTION');
          break;
        }
        seenSuggestionTitles.add(key);

        const intentCurrent = extractActionIntent(title);
        for (const existingSug of suggestedNextActions) {
          const intentPrev = extractActionIntent(existingSug.title);
          if (
            (intentCurrent.isStop && intentPrev.isGo) ||
            (intentCurrent.isGo && intentPrev.isStop)
          ) {
            if (
              intentCurrent.subject.length >= 4 &&
              intentPrev.subject.length >= 4 &&
              (intentCurrent.subject === intentPrev.subject ||
                intentCurrent.subject.includes(intentPrev.subject) ||
                intentPrev.subject.includes(intentCurrent.subject))
            ) {
              rules.push('CONTRADICTORY_SUGGESTED_ACTIONS');
              break;
            }
          }
        }
      }

      suggestedNextActions.push({
        suggestionId: `ex-sug-${i + 1}`,
        classification: 'suggested_addition',
        priority: entry.priority as PriorityLevel,
        workstream,
        title,
        dependency,
        expectedOutcome,
        rationale,
        groundingNote,
      });
    }
  }

  // missingEvidence
  const missingEvidence: Array<{ classification: 'suggested_addition'; gap: string; whyItMatters: string }> = [];
  if (
    !Array.isArray(parsed.missingEvidence) ||
    parsed.missingEvidence.length > ARRAY_LIMITS.missingEvidence
  ) {
    rules.push('INVALID_MISSING_EVIDENCE');
  } else {
    for (const entry of parsed.missingEvidence) {
      if (!isPlainObject(entry) || !hasExactKeys(entry, ['gap', 'whyItMatters'])) {
        rules.push('INVALID_MISSING_EVIDENCE_ITEM');
        break;
      }
      missingEvidence.push({
        classification: 'suggested_addition',
        gap: validateRequiredText(entry.gap, STRING_LIMITS.item, 'INVALID_MISSING_EVIDENCE_ITEM', rules),
        whyItMatters: validateRequiredText(entry.whyItMatters, STRING_LIMITS.item, 'INVALID_MISSING_EVIDENCE_ITEM', rules),
      });
    }
  }

  // clarifyingQuestions
  const clarifyingQuestions: Array<{ classification: 'suggested_addition'; question: string; purpose: string }> = [];
  if (
    !Array.isArray(parsed.clarifyingQuestions) ||
    parsed.clarifyingQuestions.length > ARRAY_LIMITS.clarifyingQuestions
  ) {
    rules.push('INVALID_CLARIFYING_QUESTIONS');
  } else {
    for (const entry of parsed.clarifyingQuestions) {
      if (!isPlainObject(entry) || !hasExactKeys(entry, ['question', 'purpose'])) {
        rules.push('INVALID_CLARIFYING_QUESTION_ITEM');
        break;
      }
      clarifyingQuestions.push({
        classification: 'suggested_addition',
        question: validateRequiredText(entry.question, STRING_LIMITS.item, 'INVALID_CLARIFYING_QUESTION_ITEM', rules),
        purpose: validateRequiredText(entry.purpose, STRING_LIMITS.item, 'INVALID_CLARIFYING_QUESTION_ITEM', rules),
      });
    }
  }

  // limitations (required non-empty, checked by grounding!)
  const limitations = validateStringList(
    parsed.limitations,
    ARRAY_LIMITS.limitations,
    STRING_LIMITS.limitation,
    'INVALID_LIMITATIONS',
    rules,
    1
  );

  if (rules.length > 0) {
    return { ok: false, ruleCodes: Array.from(new Set(rules)) };
  }

  const allAiTexts: ExecutionGroundingTextItem[] = [
    { text: inputCompletenessBasis },
    { text: executionSummaryNote },
    ...taskAssessments.flatMap((t) => {
      const completedTaskContext = t.currentStatus === 'Completed';
      return [
        { text: t.progressVsOutcomeNote, completedTaskContext },
        ...t.clarityGaps.map((text) => ({ text, completedTaskContext })),
        { text: t.blockerOrRiskNote, completedTaskContext },
        { text: t.suggestedAdjustment, completedTaskContext },
      ];
    }),
    ...dependencyObservations.flatMap((d) => [{ text: d.observation }, { text: d.sequencingNote }]),
    ...blockersAndGaps.map((b) => ({ text: b.description })),
    ...suggestedNextActions.flatMap((s) => [
      { text: s.workstream },
      { text: s.title },
      { text: s.dependency },
      { text: s.expectedOutcome },
      { text: s.rationale },
      { text: s.groundingNote },
    ]),
    ...missingEvidence.flatMap((m) => [{ text: m.gap }, { text: m.whyItMatters }]),
    ...clarifyingQuestions.flatMap((q) => [{ text: q.question }, { text: q.purpose }]),
    ...limitations.map((text) => ({ text })),
  ];

  checkExecutionGrounding(
    allAiTexts,
    { problem, selectedOption, executionItems, existingRisks, avgProgress: averageProgressPercent },
    rules
  );

  if (rules.length > 0) {
    return { ok: false, ruleCodes: Array.from(new Set(rules)) };
  }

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
        modelAvailabilityStatus,
        inputCompleteness: {
          level: rawCompleteness as InputCompletenessLevel,
          basis: inputCompletenessBasis,
          meaningNote:
            'Reflects how much structured context was supplied (not statistical certainty or delivery confidence).',
        },
        evidenceAccessNote:
          'Evidence entries are text labels only. Attached documents, spreadsheets, logs, and external sources were not read or verified.',
        autoSaved: false,
        autoModifiedTasks: false,
      },
      verifiedInputs: {
        classification: 'verified_input',
        problemTitle: problem.title,
        desiredOutcome: problem.desiredOutcome,
        impactValueStatus: resolveImpactStatus(problem.estimatedImpactUsd),
        suppliedImpactUsd: problem.estimatedImpactUsd,
        selectedOptionLabel: selectedOption ? selectedOption.label : null,
        totalTasksCount,
        completedCount,
        onTrackCount,
        atRiskCount,
        blockedCount,
        averageProgressPercent,
        existingRisksCount: existingRisks.length,
        constraintsCount: problem.constraints.length,
        evidenceLabelsCount: problem.evidenceSources.length,
      },
      executionSummary: {
        classification: 'ai_hypothesis',
        note: executionSummaryNote,
      },
      taskAssessments,
      dependencyObservations,
      blockersAndGaps,
      suggestedNextActions,
      missingEvidence,
      clarifyingQuestions,
      limitations,
    },
  };
}

import {
  INITIAL_CASES,
  INITIAL_DECISION_OPTIONS,
  INITIAL_EXECUTION_ITEMS,
  INITIAL_RISKS,
  computeSeverity,
} from '../data/sampleData';
import {
  BusinessCase,
  DecisionOption,
  ExecutionItem,
  ExecutionStatus,
  RiskItem,
  RiskSeverity,
  RiskStatus,
  UrgencyLevel,
  WorkflowStage,
} from '../types/hanozen';

export const STORAGE_KEY = 'hanozen_workspace_v1';
export const STORAGE_BACKUP_KEY = 'hanozen_workspace_v1_backup';
export const STORAGE_SCHEMA_VERSION = 1;

export interface WorkspaceCounters {
  nextCaseNum: number;
  nextExecNum: number;
  nextRiskNum: number;
}

export interface PersistedWorkspaceState {
  schemaVersion: number;
  updatedAt: string;
  cases: BusinessCase[];
  optionsByCase: Record<string, DecisionOption[]>;
  executionItems: ExecutionItem[];
  risks: RiskItem[];
  activeCaseId: string;
  counters: WorkspaceCounters;
}

export interface LoadWorkspaceResult {
  state: PersistedWorkspaceState;
  source: 'storage' | 'seed';
  warning?: string;
}

export interface SaveWorkspaceResult {
  ok: boolean;
  error?: string;
}

const VALID_STAGES: ReadonlySet<string> = new Set<WorkflowStage>([
  'Problem',
  'Intelligence',
  'Decision',
  'Execution',
  'Results',
]);

const VALID_URGENCY: ReadonlySet<string> = new Set<UrgencyLevel>([
  'Critical',
  'High',
  'Moderate',
]);

const VALID_OPTION_LEVELS: ReadonlySet<string> = new Set(['Low', 'Moderate', 'High']);

const VALID_EXEC_STATUS: ReadonlySet<string> = new Set<ExecutionStatus>([
  'On Track',
  'At Risk',
  'Blocked',
  'Completed',
]);

const VALID_RISK_CATEGORIES: ReadonlySet<string> = new Set<RiskItem['category']>([
  'Financial',
  'Operational',
  'Market',
  'Supply Chain',
  'Regulatory',
]);

const VALID_RISK_SEVERITY: ReadonlySet<string> = new Set<RiskSeverity>([
  'Critical',
  'High',
  'Moderate',
  'Low',
]);

const VALID_RISK_STATUS: ReadonlySet<string> = new Set<RiskStatus>([
  'Open',
  'Mitigating',
  'Accepted',
  'Resolved',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isRiskScore(value: unknown): value is 1 | 2 | 3 | 4 | 5 {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 5
  );
}

function isValidDecisionOption(value: unknown): value is DecisionOption {
  if (!isRecord(value)) return false;
  return (
    isString(value.id) &&
    value.id.trim().length > 0 &&
    isString(value.label) &&
    isString(value.summary) &&
    isFiniteNumber(value.estimatedCostUsd) &&
    isFiniteNumber(value.projectedValueUsd) &&
    isFiniteNumber(value.timeToValueWeeks) &&
    isString(value.riskExposure) &&
    VALID_OPTION_LEVELS.has(value.riskExposure) &&
    isString(value.resourceDemand) &&
    VALID_OPTION_LEVELS.has(value.resourceDemand) &&
    isFiniteNumber(value.strategicFit) &&
    isStringArray(value.keyAssumptions) &&
    isStringArray(value.tradeOffs) &&
    isStringArray(value.firstActions)
  );
}

function isValidBusinessCase(value: unknown): value is BusinessCase {
  if (!isRecord(value)) return false;
  return (
    isString(value.id) &&
    value.id.trim().length > 0 &&
    isString(value.code) &&
    isString(value.title) &&
    isString(value.businessUnit) &&
    isString(value.owner) &&
    isString(value.submittedDate) &&
    isString(value.targetHorizon) &&
    isString(value.urgency) &&
    VALID_URGENCY.has(value.urgency) &&
    isString(value.currentStage) &&
    VALID_STAGES.has(value.currentStage) &&
    (value.estimatedImpactUsd === null || isFiniteNumber(value.estimatedImpactUsd)) &&
    isString(value.summaryStatement) &&
    isString(value.backgroundContext) &&
    isString(value.desiredOutcome) &&
    isStringArray(value.constraints) &&
    isStringArray(value.stakeholders) &&
    isStringArray(value.evidenceSources) &&
    (value.selectedOptionId === null || isString(value.selectedOptionId)) &&
    (value.decisionConfirmedAt === null || isString(value.decisionConfirmedAt)) &&
    isString(value.decisionRationale) &&
    (value.isUserCreated === undefined || typeof value.isUserCreated === 'boolean')
  );
}

function isValidExecutionItem(value: unknown): value is ExecutionItem {
  if (!isRecord(value)) return false;
  return (
    isString(value.id) &&
    value.id.trim().length > 0 &&
    isString(value.caseId) &&
    isString(value.code) &&
    isString(value.workstream) &&
    isString(value.title) &&
    isString(value.owner) &&
    isString(value.dueDate) &&
    isFiniteNumber(value.progress) &&
    value.progress >= 0 &&
    value.progress <= 100 &&
    isString(value.status) &&
    VALID_EXEC_STATUS.has(value.status) &&
    isString(value.dependency) &&
    isString(value.expectedOutcome)
  );
}

function isValidRiskItem(value: unknown): value is RiskItem {
  if (!isRecord(value)) return false;
  return (
    isString(value.id) &&
    value.id.trim().length > 0 &&
    isString(value.caseId) &&
    isString(value.code) &&
    isString(value.title) &&
    isString(value.category) &&
    VALID_RISK_CATEGORIES.has(value.category) &&
    isString(value.owner) &&
    isRiskScore(value.likelihood) &&
    isRiskScore(value.impact) &&
    isString(value.severity) &&
    VALID_RISK_SEVERITY.has(value.severity) &&
    isString(value.status) &&
    VALID_RISK_STATUS.has(value.status) &&
    isString(value.lastReviewed) &&
    isFiniteNumber(value.exposureEstimateUsd) &&
    (value.exposureEstimateStatus === undefined ||
      value.exposureEstimateStatus === 'unestimated' ||
      value.exposureEstimateStatus === 'provided') &&
    isString(value.description) &&
    isString(value.mitigationPlan)
  );
}

function extractTrailingNumber(code: string): number {
  const match = /(\d+)$/.exec(code.trim());
  return match ? Number(match[1]) : 0;
}

export function deriveNextCounters(
  cases: BusinessCase[],
  executionItems: ExecutionItem[],
  risks: RiskItem[],
  candidate?: unknown
): WorkspaceCounters {
  const maxCase = cases.reduce((max, c) => Math.max(max, extractTrailingNumber(c.code)), 112);
  const maxExec = executionItems.reduce(
    (max, i) => Math.max(max, extractTrailingNumber(i.code)),
    500
  );
  const maxRisk = risks.reduce((max, r) => Math.max(max, extractTrailingNumber(r.code)), 40);

  const safeObj = isRecord(candidate) ? candidate : {};
  const candCase = isFiniteNumber(safeObj.nextCaseNum) ? Math.floor(safeObj.nextCaseNum) : 0;
  const candExec = isFiniteNumber(safeObj.nextExecNum) ? Math.floor(safeObj.nextExecNum) : 0;
  const candRisk = isFiniteNumber(safeObj.nextRiskNum) ? Math.floor(safeObj.nextRiskNum) : 0;

  return {
    nextCaseNum: Math.max(maxCase + 1, candCase, 113),
    nextExecNum: Math.max(maxExec + 1, candExec, 501),
    nextRiskNum: Math.max(maxRisk + 1, candRisk, 41),
  };
}

export function createSeedWorkspaceState(): PersistedWorkspaceState {
  const cases = INITIAL_CASES.map((c) => ({
    ...c,
    constraints: [...c.constraints],
    stakeholders: [...c.stakeholders],
    evidenceSources: [...c.evidenceSources],
  }));

  const optionsByCase: Record<string, DecisionOption[]> = {};
  for (const [caseId, options] of Object.entries(INITIAL_DECISION_OPTIONS)) {
    optionsByCase[caseId] = options.map((opt) => ({
      ...opt,
      keyAssumptions: [...opt.keyAssumptions],
      tradeOffs: [...opt.tradeOffs],
      firstActions: [...opt.firstActions],
    }));
  }

  const executionItems = INITIAL_EXECUTION_ITEMS.map((item) => ({ ...item }));
  const risks = INITIAL_RISKS.map((risk) => ({ ...risk }));

  return {
    schemaVersion: STORAGE_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    cases,
    optionsByCase,
    executionItems,
    risks,
    activeCaseId: cases[0].id,
    counters: deriveNextCounters(cases, executionItems, risks),
  };
}

function getLocalStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    return window.localStorage;
  } catch {
    return null;
  }
}

function backupRawCorruptPayload(storage: Storage, raw: string): void {
  try {
    storage.setItem(STORAGE_BACKUP_KEY, raw);
  } catch {
    // Ignore backup write failures (e.g., quota full) so app startup never crashes.
  }
}

function validateAndNormalizePayload(raw: unknown): PersistedWorkspaceState | null {
  if (!isRecord(raw)) return null;
  if (raw.schemaVersion !== STORAGE_SCHEMA_VERSION) return null;
  if (!Array.isArray(raw.cases) || raw.cases.length === 0) return null;

  const validCases = raw.cases.filter(isValidBusinessCase);
  if (validCases.length === 0) return null;

  // Deduplicate case IDs safely while keeping the first valid entry.
  const seenCaseIds = new Set<string>();
  const cases: BusinessCase[] = [];
  for (const c of validCases) {
    if (!seenCaseIds.has(c.id)) {
      seenCaseIds.add(c.id);
      cases.push(c);
    }
  }

  const optionsByCase: Record<string, DecisionOption[]> = {};
  if (isRecord(raw.optionsByCase)) {
    for (const [caseId, optList] of Object.entries(raw.optionsByCase)) {
      if (Array.isArray(optList)) {
        optionsByCase[caseId] = optList.filter(isValidDecisionOption);
      }
    }
  }

  // Ensure seeded sample cases still have options if missing from a partial payload.
  for (const [sampleCaseId, sampleOptions] of Object.entries(INITIAL_DECISION_OPTIONS)) {
    if (!optionsByCase[sampleCaseId] && seenCaseIds.has(sampleCaseId)) {
      optionsByCase[sampleCaseId] = sampleOptions.map((opt) => ({
        ...opt,
        keyAssumptions: [...opt.keyAssumptions],
        tradeOffs: [...opt.tradeOffs],
        firstActions: [...opt.firstActions],
      }));
    }
  }

  const executionItems = Array.isArray(raw.executionItems)
    ? raw.executionItems.filter(isValidExecutionItem)
    : [];

  const risks = Array.isArray(raw.risks)
    ? raw.risks.filter(isValidRiskItem).map((r) => ({
        ...r,
        severity: computeSeverity(r.likelihood, r.impact),
      }))
    : [];

  const activeCaseId =
    isString(raw.activeCaseId) && seenCaseIds.has(raw.activeCaseId)
      ? raw.activeCaseId
      : cases[0].id;

  const updatedAt =
    isString(raw.updatedAt) && raw.updatedAt.trim().length > 0
      ? raw.updatedAt
      : new Date().toISOString();

  return {
    schemaVersion: STORAGE_SCHEMA_VERSION,
    updatedAt,
    cases,
    optionsByCase,
    executionItems,
    risks,
    activeCaseId,
    counters: deriveNextCounters(cases, executionItems, risks, raw.counters),
  };
}

export function loadWorkspaceState(): LoadWorkspaceResult {
  const storage = getLocalStorage();
  if (!storage) {
    return {
      state: createSeedWorkspaceState(),
      source: 'seed',
      warning:
        'Browser local storage is unavailable. Changes can only be kept until this tab is refreshed.',
    };
  }

  let rawText: string | null = null;
  try {
    rawText = storage.getItem(STORAGE_KEY);
  } catch {
    return {
      state: createSeedWorkspaceState(),
      source: 'seed',
      warning:
        'Could not read saved browser data. Loaded default sample data instead.',
    };
  }

  if (rawText === null) {
    return {
      state: createSeedWorkspaceState(),
      source: 'seed',
    };
  }

  try {
    const parsed: unknown = JSON.parse(rawText);
    const validated = validateAndNormalizePayload(parsed);
    if (!validated) {
      backupRawCorruptPayload(storage, rawText);
      return {
        state: createSeedWorkspaceState(),
        source: 'seed',
        warning:
          'Saved local data format was unreadable or outdated. Restored sample data safely (previous data backed up locally).',
      };
    }

    return {
      state: validated,
      source: 'storage',
    };
  } catch {
    backupRawCorruptPayload(storage, rawText);
    return {
      state: createSeedWorkspaceState(),
      source: 'seed',
      warning:
        'Saved local data appeared corrupted. Restored sample data safely (previous data backed up locally).',
    };
  }
}

export function saveWorkspaceState(
  state: Omit<PersistedWorkspaceState, 'schemaVersion' | 'updatedAt'>
): SaveWorkspaceResult {
  const storage = getLocalStorage();
  if (!storage) {
    return {
      ok: false,
      error: 'Browser local storage is unavailable in this environment.',
    };
  }

  const payload: PersistedWorkspaceState = {
    schemaVersion: STORAGE_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    ...state,
  };

  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(payload));
    return { ok: true };
  } catch (err) {
    const isQuotaError =
      err instanceof DOMException &&
      (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED');

    return {
      ok: false,
      error: isQuotaError
        ? 'Browser storage quota is full. Changes could not be saved locally.'
        : 'Could not save changes to browser local storage.',
    };
  }
}

export function clearWorkspaceState(): boolean {
  const storage = getLocalStorage();
  if (!storage) return false;
  try {
    storage.removeItem(STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

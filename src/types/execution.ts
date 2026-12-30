import type {
  BrainErrorCode,
  BrainProblemPayload,
  BrainValidationIssue,
  ImpactValueStatus,
  InputCompletenessLevel,
} from './brain';
import type {
  DecisionOption,
  ExecutionStatus,
  RiskItem,
  RiskStatus,
} from './hanozen';

export type OutcomeAlignmentAssessment = 'aligned' | 'partial' | 'at_risk' | 'unclear';
export type BlockerArea =
  | 'Blocker'
  | 'Schedule Risk'
  | 'Operational Risk'
  | 'Information Gap'
  | 'Outcome Gap';
export type PriorityLevel = 'High' | 'Moderate' | 'Low';

export interface ExecutionContextItemPayload {
  id: string;
  code: string;
  workstream: string;
  title: string;
  status: ExecutionStatus;
  progress: number;
  dependency: string;
  dueDate: string;
  expectedOutcome: string;
}

export interface ExecutionRiskContextPayload {
  id: string;
  code: string;
  title: string;
  category: RiskItem['category'];
  likelihood: 1 | 2 | 3 | 4 | 5;
  impact: 1 | 2 | 3 | 4 | 5;
  status: RiskStatus;
  exposureEstimateUsd: number | null;
}

export interface ExecutionAnalysisRequest {
  requestId?: string;
  caseId: string;
  caseCode: string;
  problem: BrainProblemPayload;
  selectedOption: DecisionOption | null;
  executionItems: ExecutionContextItemPayload[];
  existingRisks: ExecutionRiskContextPayload[];
}

export interface ExecutionTaskAssessment {
  executionItemId: string;
  code: string;
  workstream: string;
  title: string;
  currentStatus: ExecutionStatus;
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

export type ExecutionClientErrorCode =
  | BrainErrorCode
  | 'CLIENT_VALIDATION_FAILED'
  | 'CLIENT_TIMEOUT'
  | 'REQUEST_CANCELLED'
  | 'NETWORK_ERROR'
  | 'INVALID_SERVER_RESPONSE';

export type ExecutionBuildResult =
  | {
      ok: true;
      payload: ExecutionAnalysisRequest;
      omittedStakeholdersCount: number;
    }
  | {
      ok: false;
      issues: BrainValidationIssue[];
    };

export interface ExecutionApiResultSuccess {
  ok: true;
  data: ExecutionAnalysisResponse;
  omittedStakeholdersCount: number;
}

export interface ExecutionApiResultFailure {
  ok: false;
  status: number | null;
  code: ExecutionClientErrorCode;
  message: string;
  requestId: string | null;
  retryable: boolean;
  retryAfterSeconds: number | null;
  details: BrainValidationIssue[];
}

export type ExecutionApiResult = ExecutionApiResultSuccess | ExecutionApiResultFailure;

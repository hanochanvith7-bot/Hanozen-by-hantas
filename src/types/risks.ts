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
  RiskSeverity,
  RiskStatus,
} from './hanozen';

export type RiskScore = 1 | 2 | 3 | 4 | 5;
export type RiskCategory = RiskItem['category'];

export interface RiskContextItemPayload {
  id: string;
  code: string;
  title: string;
  category: RiskCategory;
  likelihood: RiskScore;
  impact: RiskScore;
  status: RiskStatus;
  exposureEstimateUsd: number | null;
  description: string;
  mitigationPlan: string;
}

export interface RiskExecutionContextPayload {
  id: string;
  code: string;
  workstream: string;
  title: string;
  status: ExecutionStatus;
  progress: number;
  dependency: string;
  dueDate: string;
}

export interface RiskAnalysisRequest {
  requestId?: string;
  caseId: string;
  caseCode: string;
  problem: BrainProblemPayload;
  selectedOption: DecisionOption | null;
  existingRisks: RiskContextItemPayload[];
  executionItems: RiskExecutionContextPayload[];
}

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

export type RiskClientErrorCode =
  | BrainErrorCode
  | 'CLIENT_VALIDATION_FAILED'
  | 'CLIENT_TIMEOUT'
  | 'REQUEST_CANCELLED'
  | 'NETWORK_ERROR'
  | 'INVALID_SERVER_RESPONSE';

export type RiskBuildResult =
  | {
      ok: true;
      payload: RiskAnalysisRequest;
      omittedStakeholdersCount: number;
    }
  | {
      ok: false;
      issues: BrainValidationIssue[];
    };

export interface RiskApiResultSuccess {
  ok: true;
  data: RiskAnalysisResponse;
  omittedStakeholdersCount: number;
}

export interface RiskApiResultFailure {
  ok: false;
  status: number | null;
  code: RiskClientErrorCode;
  message: string;
  requestId: string | null;
  retryable: boolean;
  retryAfterSeconds: number | null;
  details: BrainValidationIssue[];
}

export type RiskApiResult = RiskApiResultSuccess | RiskApiResultFailure;

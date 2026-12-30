import type { BrainProblemPayload, BrainErrorCode, BrainValidationIssue, InputCompletenessLevel, ImpactValueStatus } from './brain';
import type { DecisionOption } from './hanozen';

export type ImplementationComplexityLevel = 'low' | 'moderate' | 'high';

export interface DecisionAnalysisRequest {
  requestId?: string;
  caseId: string;
  caseCode: string;
  problem: BrainProblemPayload;
  options: DecisionOption[];
}

export interface DecisionVerifiedOption {
  classification: 'verified_input';
  optionId: string;
  label: string;
  estimatedCostUsd: number;
  projectedValueUsd: number;
  netValueUsd: number;
  financialEstimateStatus: 'provided' | 'unestimated_or_zero';
  timeToValueWeeks: number;
  riskExposure: DecisionOption['riskExposure'];
  resourceDemand: DecisionOption['resourceDemand'];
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

export type DecisionClientErrorCode =
  | BrainErrorCode
  | 'CLIENT_VALIDATION_FAILED'
  | 'CLIENT_TIMEOUT'
  | 'REQUEST_CANCELLED'
  | 'NETWORK_ERROR'
  | 'INVALID_SERVER_RESPONSE';

export type DecisionBuildResult =
  | {
      ok: true;
      payload: DecisionAnalysisRequest;
      omittedStakeholdersCount: number;
    }
  | {
      ok: false;
      issues: BrainValidationIssue[];
    };

export interface DecisionApiResultSuccess {
  ok: true;
  data: DecisionAnalysisResponse;
  omittedStakeholdersCount: number;
}

export interface DecisionApiResultFailure {
  ok: false;
  status: number | null;
  code: DecisionClientErrorCode;
  message: string;
  requestId: string | null;
  retryable: boolean;
  retryAfterSeconds: number | null;
  details: BrainValidationIssue[];
}

export type DecisionApiResult = DecisionApiResultSuccess | DecisionApiResultFailure;

import type { UrgencyLevel } from './hanozen';

export type BrainSourceField =
  | 'title'
  | 'businessUnit'
  | 'urgency'
  | 'targetHorizon'
  | 'estimatedImpactUsd'
  | 'summaryStatement'
  | 'backgroundContext'
  | 'desiredOutcome'
  | 'constraints'
  | 'stakeholders'
  | 'evidenceSources';

export interface BrainProblemPayload {
  title: string;
  businessUnit: string;
  urgency: UrgencyLevel;
  targetHorizon: string;
  estimatedImpactUsd: number | null;
  summaryStatement: string;
  backgroundContext: string;
  desiredOutcome: string;
  constraints: string[];
  stakeholders: string[];
  evidenceSources: string[];
}

export interface BrainAnalysisRequest {
  requestId?: string;
  caseId: string;
  caseCode: string;
  problem: BrainProblemPayload;
}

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

export interface BrainAnalysisResponse {
  analysisMeta: BrainAnalysisMeta;
  verifiedInputs: BrainVerifiedInput[];
  problemFraming: {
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
  };
  rootCauseAnalysis: {
    statedCauses: Array<{
      classification: 'verified_input';
      sourceField: 'summaryStatement' | 'backgroundContext';
      statement: string;
    }>;
    aiHypotheses: Array<{
      classification: 'ai_hypothesis';
      hypothesis: string;
      evidenceNeeded: string;
    }>;
  };
  businessImpactReview: {
    suppliedImpactUsd: number | null;
    impactValueStatus: ImpactValueStatus;
    classification: 'verified_input' | 'suggested_addition';
    sourceField: 'estimatedImpactUsd';
    explanation: string;
    missingImpactInformation: BrainSuggestedNote[];
  };
  constraintReview: {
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
  };
  stakeholderReview: {
    suppliedFunctionalRoles: Array<{
      classification: 'verified_input';
      sourceField: 'stakeholders';
      role: string;
    }>;
    missingStakeholderInformation: BrainSuggestedNote[];
  };
  desiredOutcomeReview: {
    suppliedOutcome: {
      classification: 'verified_input';
      sourceField: 'desiredOutcome';
      text: string;
    };
    clarityAssessment: OutcomeClarityLevel;
    clarityExplanation: string;
    suggestedClarification: BrainSuggestedNote | null;
  };
  evidenceGaps: Array<{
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

export interface BrainValidationIssue {
  field: string;
  message: string;
}

export interface BrainApiErrorResponse {
  error: {
    code: BrainErrorCode;
    message: string;
    requestId: string;
    retryable: boolean;
    details?: BrainValidationIssue[];
  };
}

export type BrainClientErrorCode =
  | BrainErrorCode
  | 'CLIENT_VALIDATION_FAILED'
  | 'CLIENT_TIMEOUT'
  | 'REQUEST_CANCELLED'
  | 'NETWORK_ERROR'
  | 'INVALID_SERVER_RESPONSE';

export type BrainBuildResult =
  | {
      ok: true;
      payload: BrainAnalysisRequest;
      omittedStakeholdersCount: number;
    }
  | {
      ok: false;
      issues: BrainValidationIssue[];
    };

export interface BrainApiResultSuccess {
  ok: true;
  data: BrainAnalysisResponse;
  omittedStakeholdersCount: number;
}

export interface BrainApiResultFailure {
  ok: false;
  status: number | null;
  code: BrainClientErrorCode;
  message: string;
  requestId: string | null;
  retryable: boolean;
  retryAfterSeconds: number | null;
  details: BrainValidationIssue[];
}

export type BrainApiResult = BrainApiResultSuccess | BrainApiResultFailure;

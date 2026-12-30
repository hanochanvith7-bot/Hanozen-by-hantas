export type PageId =
  | 'home'
  | 'problem-input'
  | 'problem-summary'
  | 'decision-intelligence'
  | 'execution'
  | 'risk-radar';

export type WorkflowStage =
  | 'Problem'
  | 'Intelligence'
  | 'Decision'
  | 'Execution'
  | 'Results';

export type UrgencyLevel = 'Critical' | 'High' | 'Moderate';

export type ExecutionStatus =
  | 'On Track'
  | 'At Risk'
  | 'Blocked'
  | 'Completed';

export type RiskSeverity = 'Critical' | 'High' | 'Moderate' | 'Low';

export type RiskStatus = 'Open' | 'Mitigating' | 'Accepted' | 'Resolved';

export interface DecisionOption {
  id: string;
  label: string;
  summary: string;
  estimatedCostUsd: number;
  projectedValueUsd: number;
  timeToValueWeeks: number;
  riskExposure: 'Low' | 'Moderate' | 'High';
  resourceDemand: 'Low' | 'Moderate' | 'High';
  strategicFit: number; // 0-100 sample comparative index
  keyAssumptions: string[];
  tradeOffs: string[];
  firstActions: string[];
}

export interface BusinessCase {
  id: string;
  code: string;
  title: string;
  businessUnit: string;
  owner: string;
  submittedDate: string;
  targetHorizon: string;
  urgency: UrgencyLevel;
  currentStage: WorkflowStage;
  estimatedImpactUsd: number | null;
  summaryStatement: string;
  backgroundContext: string;
  desiredOutcome: string;
  constraints: string[];
  stakeholders: string[];
  evidenceSources: string[];
  selectedOptionId: string | null;
  decisionConfirmedAt: string | null;
  decisionRationale: string;
  isUserCreated?: boolean;
}

export interface ExecutionItem {
  id: string;
  caseId: string;
  code: string;
  workstream: string;
  title: string;
  owner: string;
  dueDate: string;
  progress: number; // 0-100
  status: ExecutionStatus;
  dependency: string;
  expectedOutcome: string;
}

export interface RiskItem {
  id: string;
  caseId: string;
  code: string;
  title: string;
  category: 'Financial' | 'Operational' | 'Market' | 'Supply Chain' | 'Regulatory';
  owner: string;
  likelihood: 1 | 2 | 3 | 4 | 5;
  impact: 1 | 2 | 3 | 4 | 5;
  severity: RiskSeverity;
  status: RiskStatus;
  lastReviewed: string;
  exposureEstimateUsd: number;
  exposureEstimateStatus?: 'unestimated' | 'provided';
  description: string;
  mitigationPlan: string;
}

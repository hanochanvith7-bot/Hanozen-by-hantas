import {
  BusinessCase,
  DecisionOption,
  ExecutionItem,
  RiskItem,
  WorkflowStage,
} from '../types/hanozen';

export const WORKFLOW_STAGES: {
  id: WorkflowStage;
  label: string;
  description: string;
  page: 'problem-input' | 'problem-summary' | 'decision-intelligence' | 'execution' | 'risk-radar';
}[] = [
  {
    id: 'Problem',
    label: 'Problem',
    description: 'Capture business context, scope, and constraints',
    page: 'problem-input',
  },
  {
    id: 'Intelligence',
    label: 'Intelligence',
    description: 'Organize executive summary and key assumptions',
    page: 'problem-summary',
  },
  {
    id: 'Decision',
    label: 'Decision',
    description: 'Compare trade-offs and confirm strategic option',
    page: 'decision-intelligence',
  },
  {
    id: 'Execution',
    label: 'Execution',
    description: 'Assign workstreams, owners, and delivery dates',
    page: 'execution',
  },
  {
    id: 'Results',
    label: 'Results',
    description: 'Review exposure, milestones, and outcome status',
    page: 'risk-radar',
  },
];

export const INITIAL_CASES: BusinessCase[] = [
  {
    id: 'case-margin',
    code: 'HZ-104',
    title: 'Regional Supply Cost Escalation & Gross Margin Recovery',
    businessUnit: 'Operations & Procurement',
    owner: 'Elena Vance (VP Operations)',
    submittedDate: '2026-11-18',
    targetHorizon: 'Q1–Q2 2027 (24 weeks)',
    urgency: 'Critical',
    currentStage: 'Decision',
    estimatedImpactUsd: 4200000,
    summaryStatement:
      'Freight surcharges and single-source packaging inflation eroded regional operating margin by 3.4 percentage points over the last two quarters.',
    backgroundContext:
      'Across three primary distribution corridors, spot-market carrier contracts reset above budget in Q3. Two legacy packaging vendors currently supply 78% of volume with minimal penalty clauses for late delivery. Without corrective action before Q2 renewal, annual EBITDA exposure reaches $4.2M.',
    desiredOutcome:
      'Recover at least 2.4 percentage points of gross margin by mid-2027 while keeping on-time-in-full delivery at or above 96.5%.',
    constraints: [
      'Capital expenditure cap of $1.2M for FY2027',
      'Zero service interruption for top 15 enterprise accounts',
      'Minimum 60-day transition notice under existing master service agreements',
    ],
    stakeholders: [
      'Chief Operating Officer',
      'VP Procurement',
      'Regional Distribution Directors',
      'Enterprise Account Management',
    ],
    evidenceSources: [
      'Q3 Freight Variance Ledger (Sample)',
      'Vendor Renewal Schedule FY2027 (Sample)',
      'SLA Performance Quarterly Review (Sample)',
    ],
    selectedOptionId: 'opt-margin-hybrid',
    decisionConfirmedAt: '2026-11-24',
    decisionRationale:
      'Balances rapid freight contract renegotiation with disciplined dual-sourcing to protect enterprise delivery SLAs without exceeding capital limits.',
  },
  {
    id: 'case-expansion',
    code: 'HZ-109',
    title: 'Mid-Market Enterprise Expansion into DACH Region',
    businessUnit: 'Commercial Strategy',
    owner: 'Marcus Lindholm (CRO)',
    submittedDate: '2026-12-02',
    targetHorizon: 'FY2027 (36 weeks)',
    urgency: 'High',
    currentStage: 'Intelligence',
    estimatedImpactUsd: 6800000,
    summaryStatement:
      'Inbound demand from German and Swiss industrial firms rose 31% year-over-year, creating an opportunity to establish direct commercial coverage.',
    backgroundContext:
      'Existing sales coverage relies on two indirect channel partners with high discount leakage (22% average) and slow enterprise deal velocity. Direct market presence could improve conversion efficiency, though hiring lead times and local compliance obligations raise upfront execution risk.',
    desiredOutcome:
      'Establish repeatable mid-market pipeline generating $6.8M qualified annual recurring revenue within 12 months of launch.',
    constraints: [
      'Maximum initial headcount allocation of 6 FTEs in Year 1',
      'Regional data residency and contractual compliance review prior to Q2',
      'Break-even payback window target under 18 months',
    ],
    stakeholders: [
      'Chief Revenue Officer',
      'Chief Financial Officer',
      'General Counsel',
      'Channel Partnerships Lead',
    ],
    evidenceSources: [
      'EMEA Inbound Pipeline Export (Sample)',
      'Partner Discount Audit 2026 (Sample)',
      'DACH Compensation Benchmark Sheet (Sample)',
    ],
    selectedOptionId: null,
    decisionConfirmedAt: null,
    decisionRationale: '',
  },
  {
    id: 'case-retention',
    code: 'HZ-112',
    title: 'Enterprise Account Renewal Variance & Onboarding Delay',
    businessUnit: 'Client Delivery',
    owner: 'Priya Nair (SVP Delivery)',
    submittedDate: '2026-12-10',
    targetHorizon: 'Q1 2027 (12 weeks)',
    urgency: 'High',
    currentStage: 'Execution',
    estimatedImpactUsd: 2900000,
    summaryStatement:
      'Extended implementation cycles beyond 60 days correlate strongly with lower year-two expansion rates across upper-tier accounts.',
    backgroundContext:
      'Sample cohort tracking indicates accounts completing kickoff-to-value in under 45 days renew at 94%, whereas delayed rollouts (75+ days) drop to 79%. Root causes include inconsistent handoff templates and unsequenced client data readiness checks.',
    desiredOutcome:
      'Compress median onboarding duration from 68 days to 42 days and safeguard $2.9M in upcoming H1 renewals.',
    constraints: [
      'No net increase to implementation engineering headcount in Q1',
      'Existing active client deployments must not slip delivery milestones',
      'Standardized templates must pass executive QA sign-off',
    ],
    stakeholders: [
      'SVP Client Delivery',
      'VP Customer Success',
      'Solutions Architecture Lead',
    ],
    evidenceSources: [
      'H1 Renewal Cohort Snapshot (Sample)',
      'Implementation Cycle Time Log (Sample)',
    ],
    selectedOptionId: 'opt-ret-playbook',
    decisionConfirmedAt: '2026-12-12',
    decisionRationale:
      'Standardizing handoff readiness gates captures immediate velocity gains using current delivery capacity.',
  },
];

export const INITIAL_DECISION_OPTIONS: Record<string, DecisionOption[]> = {
  'case-margin': [
    {
      id: 'opt-margin-hybrid',
      label: 'Option A: Dual-Source Packaging + Index-Linked Freight',
      summary:
        'Re-bid 40% of packaging volume to two regional suppliers while converting spot-lane carriers into capped index-linked annual agreements.',
      estimatedCostUsd: 680000,
      projectedValueUsd: 3850000,
      timeToValueWeeks: 14,
      riskExposure: 'Moderate',
      resourceDemand: 'Moderate',
      strategicFit: 88,
      keyAssumptions: [
        'Secondary suppliers pass quality audit within 6 weeks',
        'Fuel surcharge index stays within ±12% of Q4 baseline',
        'Legacy vendor honors 60-day volume step-down terms',
      ],
      tradeOffs: [
        'Moderate internal procurement workload during Q1 transition',
        'Requires small buffer inventory ($220K working capital) for 8 weeks',
      ],
      firstActions: [
        'Issue targeted RFP to 4 pre-screened regional packaging vendors',
        'Lock top 8 freight corridors onto capped rate schedules',
        'Brief top 15 accounts on proactive continuity plan',
      ],
    },
    {
      id: 'opt-margin-consolidate',
      label: 'Option B: Single Global Carrier Consolidation',
      summary:
        'Consolidate 90% of freight and warehousing spend with one tier-1 logistics provider in exchange for volume rebates.',
      estimatedCostUsd: 950000,
      projectedValueUsd: 4100000,
      timeToValueWeeks: 26,
      riskExposure: 'High',
      resourceDemand: 'High',
      strategicFit: 72,
      keyAssumptions: [
        'Global carrier guarantees regional capacity during peak season',
        'Integration fees remain fixed during contract rollout',
      ],
      tradeOffs: [
        'Heightened vendor lock-in and single-point failure risk',
        'Longer transition timeline delays margin benefit into Q4',
      ],
      firstActions: [
        'Complete joint network capacity assessment',
        'Negotiate SLA penalty clauses and exit ramps',
      ],
    },
    {
      id: 'opt-margin-pricing',
      label: 'Option C: Selective Freight Pass-Through Only',
      summary:
        'Leave current supply contracts intact and introduce quarterly surcharge adjustments for new and renewing contracts.',
      estimatedCostUsd: 140000,
      projectedValueUsd: 2150000,
      timeToValueWeeks: 6,
      riskExposure: 'High',
      resourceDemand: 'Low',
      strategicFit: 54,
      keyAssumptions: [
        'Renewal churn stays below 4% after surcharge notice',
        'Competitors mirror surcharge timing in target segments',
      ],
      tradeOffs: [
        'Does not resolve underlying cost inflation',
        'Elevated customer retention friction in price-sensitive accounts',
      ],
      firstActions: [
        'Segment customer base by contract margin and renewal window',
        'Draft commercial exception guidelines for account directors',
      ],
    },
  ],
  'case-expansion': [
    {
      id: 'opt-exp-hybrid',
      label: 'Option A: Direct Core Pod + Authorized Channels',
      summary:
        'Place 3 senior direct reps in Munich paired with restructured partner margins for sub-enterprise inbound leads.',
      estimatedCostUsd: 1150000,
      projectedValueUsd: 5400000,
      timeToValueWeeks: 22,
      riskExposure: 'Moderate',
      resourceDemand: 'Moderate',
      strategicFit: 86,
      keyAssumptions: [
        'Senior hiring completed within 90 days',
        'Local legal entity setup concludes before Q2 pipeline handoff',
      ],
      tradeOffs: [
        'Requires clear rules of engagement to avoid channel conflict',
        'Lower short-term peak upside than full flagship office',
      ],
      firstActions: [
        'Finalize territory split between direct team and existing partners',
        'Initiate executive search for Regional Sales Lead',
      ],
    },
    {
      id: 'opt-exp-full',
      label: 'Option B: Full Regional Subsidiary Launch',
      summary:
        'Open a dedicated Zurich or Munich office with 6 direct FTEs covering sales, solutions engineering, and customer success.',
      estimatedCostUsd: 2400000,
      projectedValueUsd: 6800000,
      timeToValueWeeks: 34,
      riskExposure: 'High',
      resourceDemand: 'High',
      strategicFit: 74,
      keyAssumptions: [
        'Conversion rates match mature North American benchmarks',
        'Partner agreements terminate cleanly with no pipeline loss',
      ],
      tradeOffs: [
        'Exceeds preferred Year 1 payback threshold under conservative demand',
        'High fixed payroll before pipeline validation',
      ],
      firstActions: [
        'Secure CFO sign-off on expanded capital envelope',
        'Select commercial real estate and payroll compliance partner',
      ],
    },
    {
      id: 'opt-exp-partner',
      label: 'Option C: Tiered Channel Renegotiation',
      summary:
        'Maintain indirect sales model while introducing stricter deal-registration rules and co-selling incentives.',
      estimatedCostUsd: 320000,
      projectedValueUsd: 2800000,
      timeToValueWeeks: 10,
      riskExposure: 'Low',
      resourceDemand: 'Low',
      strategicFit: 61,
      keyAssumptions: [
        'Partners accept reduced base margin in exchange for marketing funds',
      ],
      tradeOffs: [
        'Limited direct ownership of executive buyer relationships',
        'Slower enterprise feedback loop on product requirements',
      ],
      firstActions: [
        'Audit top 10 stalled DACH deals with partner executives',
        'Issue updated FY2027 rebate schedule',
      ],
    },
  ],
  'case-retention': [
    {
      id: 'opt-ret-playbook',
      label: 'Option A: Mandatory Pre-Kickoff Readiness Gates',
      summary:
        'Standardize onboarding intake with strict technical prerequisites and templated milestone sign-offs before kickoff clock starts.',
      estimatedCostUsd: 110000,
      projectedValueUsd: 2900000,
      timeToValueWeeks: 8,
      riskExposure: 'Low',
      resourceDemand: 'Moderate',
      strategicFit: 91,
      keyAssumptions: [
        'Sales teams adopt readiness checklist prior to deal close',
        'Two templates cover 85% of enterprise deployment patterns',
      ],
      tradeOffs: [
        'Adds 3–5 days pre-kickoff scrutiny on complex contracts',
      ],
      firstActions: [
        'Publish standardized data-readiness workbook',
        'Train account executives on kickoff eligibility criteria',
      ],
    },
    {
      id: 'opt-ret-outsourced',
      label: 'Option B: Third-Party Implementation Bench',
      summary:
        'Contract an external delivery partner to absorb peak onboarding backlog across Q1 renewals.',
      estimatedCostUsd: 540000,
      projectedValueUsd: 2650000,
      timeToValueWeeks: 12,
      riskExposure: 'Moderate',
      resourceDemand: 'Low',
      strategicFit: 68,
      keyAssumptions: [
        'External consultants clear certification within 3 weeks',
      ],
      tradeOffs: [
        'Higher per-account delivery cost and quality variance risk',
      ],
      firstActions: [
        'Shortlist two certified regional implementation partners',
      ],
    },
  ],
};

export const INITIAL_EXECUTION_ITEMS: ExecutionItem[] = [
  {
    id: 'ex-1',
    caseId: 'case-margin',
    code: 'EX-201',
    workstream: 'Procurement',
    title: 'Issue secondary packaging RFP to 4 qualified vendors',
    owner: 'David K.',
    dueDate: '2027-01-15',
    progress: 85,
    status: 'On Track',
    dependency: 'Spec sheet validation',
    expectedOutcome: '2 backup suppliers contracted with capped annual pricing',
  },
  {
    id: 'ex-2',
    caseId: 'case-margin',
    code: 'EX-202',
    workstream: 'Logistics',
    title: 'Renegotiate top 8 regional freight corridor contracts',
    owner: 'Elena V.',
    dueDate: '2027-01-29',
    progress: 60,
    status: 'At Risk',
    dependency: 'Carrier fuel surcharge cap agreement',
    expectedOutcome: 'Estimated $1.4M annualized freight variance reduction',
  },
  {
    id: 'ex-3',
    caseId: 'case-margin',
    code: 'EX-203',
    workstream: 'Quality',
    title: 'Complete pilot durability testing for alternate cartons',
    owner: 'Sarah M.',
    dueDate: '2027-02-12',
    progress: 25,
    status: 'Blocked',
    dependency: 'Sample batch customs clearance',
    expectedOutcome: 'Zero transit damage increase across pilot lanes',
  },
  {
    id: 'ex-4',
    caseId: 'case-margin',
    code: 'EX-204',
    workstream: 'Commercial',
    title: 'Conduct continuity briefings for top 15 accounts',
    owner: 'Jonathan P.',
    dueDate: '2027-01-10',
    progress: 100,
    status: 'Completed',
    dependency: 'Executive sign-off on talking points',
    expectedOutcome: '100% stakeholder alignment before transition window',
  },
  {
    id: 'ex-5',
    caseId: 'case-expansion',
    code: 'EX-301',
    workstream: 'Legal',
    title: 'Complete DACH entity & data residency compliance memo',
    owner: 'Claire B.',
    dueDate: '2027-02-05',
    progress: 40,
    status: 'On Track',
    dependency: 'External counsel engagement',
    expectedOutcome: 'Cleared operating structure for Munich commercial pod',
  },
  {
    id: 'ex-6',
    caseId: 'case-expansion',
    code: 'EX-302',
    workstream: 'Commercial',
    title: 'Draft partner channel vs direct territory rules',
    owner: 'Marcus L.',
    dueDate: '2027-01-22',
    progress: 70,
    status: 'On Track',
    dependency: 'Historical deal overlap audit',
    expectedOutcome: 'Documented compensation and deal-registration charter',
  },
  {
    id: 'ex-7',
    caseId: 'case-retention',
    code: 'EX-401',
    workstream: 'Delivery',
    title: 'Deploy pre-kickoff readiness checklist for new contracts',
    owner: 'Priya N.',
    dueDate: '2027-01-18',
    progress: 90,
    status: 'On Track',
    dependency: 'CRM stage gate configuration',
    expectedOutcome: 'All Q1 enterprise handoffs include verified data owner',
  },
  {
    id: 'ex-8',
    caseId: 'case-retention',
    code: 'EX-402',
    workstream: 'Enablement',
    title: 'Train 18 account executives on revised scoping playbook',
    owner: 'Hannah W.',
    dueDate: '2027-01-25',
    progress: 50,
    status: 'On Track',
    dependency: 'Playbook approval',
    expectedOutcome: 'Reduced post-sale scope rework across Q1 cohorts',
  },
];

export const INITIAL_RISKS: RiskItem[] = [
  {
    id: 'rk-1',
    caseId: 'case-margin',
    code: 'RK-11',
    title: 'Single-source packaging supplier exit retaliation',
    category: 'Supply Chain',
    owner: 'David K.',
    likelihood: 4,
    impact: 5,
    severity: 'Critical',
    status: 'Mitigating',
    lastReviewed: '2026-12-20',
    exposureEstimateUsd: 1600000,
    description:
      'Incumbent vendor could tighten credit terms or deprioritize surge orders upon receiving partial volume step-down notice.',
    mitigationPlan:
      'Build 4 weeks of safety stock across top 6 SKUs prior to formal notification and hold standby capacity option with Vendor #2.',
  },
  {
    id: 'rk-2',
    caseId: 'case-margin',
    code: 'RK-14',
    title: 'Regional diesel surcharge spikes above cap bands',
    category: 'Financial',
    owner: 'Elena V.',
    likelihood: 3,
    impact: 4,
    severity: 'High',
    status: 'Open',
    lastReviewed: '2026-12-22',
    exposureEstimateUsd: 890000,
    description:
      'Volatility in Q1–Q2 regional fuel markets could breach mid-tier collar thresholds in index-linked carrier agreements.',
    mitigationPlan:
      'Establish quarterly variance reviews and retain optionality to rebalance regional rail freight where lead time permits.',
  },
  {
    id: 'rk-3',
    caseId: 'case-margin',
    code: 'RK-19',
    title: 'Pilot carton transit damage exceeding 0.5% threshold',
    category: 'Operational',
    owner: 'Sarah M.',
    likelihood: 2,
    impact: 3,
    severity: 'Moderate',
    status: 'Open',
    lastReviewed: '2026-12-19',
    exposureEstimateUsd: 240000,
    description:
      'Alternate recycled-fiber cartons may show higher moisture sensitivity on humid southern routes.',
    mitigationPlan:
      'Require 21-day multi-climate stress test before scaling past 15% of total unit volume.',
  },
  {
    id: 'rk-4',
    caseId: 'case-expansion',
    code: 'RK-22',
    title: 'DACH direct vs indirect channel conflict',
    category: 'Market',
    owner: 'Marcus L.',
    likelihood: 4,
    impact: 4,
    severity: 'High',
    status: 'Open',
    lastReviewed: '2026-12-18',
    exposureEstimateUsd: 1100000,
    description:
      'Legacy channel partners may withhold active pipeline visibility if direct sales territories overlap unannounced.',
    mitigationPlan:
      'Ring-fence existing named accounts under partner protection for 12 months with transparent co-sell incentives.',
  },
  {
    id: 'rk-5',
    caseId: 'case-expansion',
    code: 'RK-27',
    title: 'Local employment & data residency filing delay',
    category: 'Regulatory',
    owner: 'Claire B.',
    likelihood: 2,
    impact: 4,
    severity: 'Moderate',
    status: 'Mitigating',
    lastReviewed: '2026-12-21',
    exposureEstimateUsd: 450000,
    description:
      'Delayed compliance certification could push Q2 enterprise contract signature dates into Q3.',
    mitigationPlan:
      'Engage accredited regional counsel prior to offer letters and use interim employer-of-record structure if needed.',
  },
  {
    id: 'rk-6',
    caseId: 'case-retention',
    code: 'RK-31',
    title: 'Resistance to strict pre-kickoff sales gate',
    category: 'Operational',
    owner: 'Priya N.',
    likelihood: 3,
    impact: 2,
    severity: 'Low',
    status: 'Accepted',
    lastReviewed: '2026-12-24',
    exposureEstimateUsd: 180000,
    description:
      'Quarter-end pressure may tempt deal teams to submit incomplete technical readiness packets.',
    mitigationPlan:
      'Require VP-level sign-off for any readiness waiver and track waiver count inside weekly executive review.',
  },
];

export const HERO_BANNER_IMAGE =
  '/src/assets/images/hanozen_hero_architecture_1798524651523.jpg';

export const LATTICE_IMAGE =
  '/src/assets/images/hanozen_strategic_lattice_1798524651407.jpg';

export function formatCurrencyCompact(value: number | null): string {
  if (value === null) {
    return 'Not provided';
  }
  if (Math.abs(value) >= 1_000_000) {
    return `$${(value / 1_000_000).toFixed(2).replace(/\.00$/, '')}M`;
  }
  if (Math.abs(value) >= 1_000) {
    return `$${Math.round(value / 1_000)}K`;
  }
  return `$${value.toLocaleString()}`;
}

export function computeSeverity(likelihood: number, impact: number): RiskItem['severity'] {
  const score = likelihood * impact;
  if (score >= 16) return 'Critical';
  if (score >= 10) return 'High';
  if (score >= 6) return 'Moderate';
  return 'Low';
}

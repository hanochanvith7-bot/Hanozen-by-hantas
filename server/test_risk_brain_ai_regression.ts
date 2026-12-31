import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import {
  RISK_GEMINI_SCHEMA,
  RISK_SYSTEM_INSTRUCTION,
} from './prompts/riskPrompt.ts';
import {
  BRAIN_SYSTEM_INSTRUCTION,
  buildBrainUserPrompt,
} from './prompts/brainPrompt.ts';
import { validateAndAssembleRiskResponse } from './validation/riskResponse.ts';
import { validateAndAssembleBrainResponse } from './validation/brainResponse.ts';
import { createRisksRouter } from './routes/risks.ts';
import { createBrainRouter } from './routes/brain.ts';
import type { BrainProblemInput } from './validation/brainRequest.ts';
import type { DecisionOptionInput } from './validation/decisionRequest.ts';
import type { ExecutionItemInput, ExistingRiskInput } from './validation/riskRequest.ts';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL  ${name}`);
    console.error(err);
  }
}

function hasMaxItems(node: unknown): boolean {
  if (Array.isArray(node)) {
    return node.some(hasMaxItems);
  }
  if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (k === 'maxItems') return true;
      if (hasMaxItems(v)) return true;
    }
  }
  return false;
}

const sampleProblem: BrainProblemInput = {
  title: 'Regional Supply Cost Escalation',
  businessUnit: 'Operations & Procurement',
  urgency: 'Critical',
  targetHorizon: 'Q1–Q2 2027 (24 weeks)',
  estimatedImpactUsd: 4200000,
  summaryStatement:
    'Freight surcharges and packaging inflation eroded regional operating margin by 3.4 percentage points over the last two quarters.',
  backgroundContext:
    'Across three primary distribution corridors, spot-market carrier contracts reset above budget in Q3. Two legacy packaging vendors currently supply 78% of volume with minimal penalty clauses for late delivery.',
  desiredOutcome:
    'Recover at least 2.4 percentage points of gross margin by mid-2027 while keeping delivery at or above 96.5%.',
  constraints: ['Capital expenditure cap of $1.2M for FY2027'],
  stakeholders: ['Chief Operating Officer', 'VP Procurement'],
  evidenceSources: ['Q3 Freight Variance Ledger (Sample)'],
};

const sampleNegativeOption: DecisionOptionInput = {
  id: 'opt-neg',
  label: 'Buffer Stock Pilot',
  summary: 'Temporary safety stock expansion.',
  estimatedCostUsd: 500000,
  projectedValueUsd: 300000,
  timeToValueWeeks: 12,
  riskExposure: 'Moderate',
  resourceDemand: 'Moderate',
  strategicFit: 3,
  keyAssumptions: ['Demand remains stable'],
  tradeOffs: ['Higher carrying cost'],
  firstActions: ['Confirm warehouse slots'],
};

const sampleRisks: ExistingRiskInput[] = [
  {
    id: 'risk-1',
    code: 'RK-11',
    title: 'Carrier Spot Rate Spike',
    category: 'Supply Chain',
    likelihood: 4,
    impact: 4,
    exposureEstimateUsd: 1200000,
    status: 'Open',
    description: 'Spot-market freight resets remain volatile.',
    mitigationPlan: 'Negotiate lane contracts.',
  },
];

const sampleExecItems: ExecutionItemInput[] = [
  {
    id: 'ex-1',
    code: 'EX-01',
    workstream: 'Procurement',
    title: 'Issue packaging RFP',
    status: 'On Track',
    progress: 40,
    dependency: 'Baseline volume export',
    dueDate: '2027-01-15',
  },
];

function makeBaseRiskModelOutput(overrides: Record<string, unknown> = {}) {
  return {
    inputCompletenessLevel: 'moderate',
    inputCompletenessBasis: 'Supplied context covers operational scope and one risk item.',
    overallRiskPostureNote: 'Exposure depends on contract resets and vendor concentration.',
    existingRiskAssessments: [
      {
        riskId: 'risk-1',
        recommendedLikelihood: 4,
        recommendedImpact: 4,
        likelihoodRationale: 'Contracts already reset above budget.',
        impactRationale: 'Margin impact remains significant.',
        riskAnalysis: 'Review EX-01 progress prior to renewal.',
        mitigationSuggestions: ['Compare alternate lane carriers pending owner review.'],
        earlyWarningIndicators: ['Track lane quote variance before Q1 2027.'],
      },
    ],
    suggestedNewRisks: [
      {
        title: 'Headcount Constraint and Hiring Lead Time Vulnerability',
        category: 'Operational',
        likelihood: 3,
        impact: 3,
        likelihoodRationale: 'Resource availability may constrain execution.',
        impactRationale: 'Delays could compress the target horizon.',
        description: 'Limited staffing capacity could slow transition activities across FY 2027.',
        mitigationSuggestions: ['Review staffing needs with leadership.'],
        earlyWarningIndicators: ['Monitor milestone slippage past Jan 15, 2027.'],
        groundingNote: 'Derived from stated constraints and execution timeline.',
      },
    ],
    missingEvidence: [
      { gap: 'Underlying ledger contents', whyItMatters: 'Only text labels were provided.' },
    ],
    clarifyingQuestions: [
      { question: 'Which lane carries highest volatility?', purpose: 'Prioritize review.' },
    ],
    limitations: [
      'No external benchmarks or financial exposures were independently audited or verified.',
    ],
    ...overrides,
  };
}

function makeBaseBrainModelOutput(overrides: Record<string, unknown> = {}) {
  return {
    inputCompletenessLevel: 'moderate',
    inputCompletenessBasis: 'Executive summary and context provide core framing details.',
    framingNote: '',
    statedCauses: [
      {
        sourceField: 'backgroundContext',
        statement:
          'Across three primary distribution corridors, spot-market carrier contracts reset above budget in Q3.',
      },
    ],
    aiHypotheses: [
      {
        hypothesis: 'Single-source concentration limits negotiating leverage.',
        evidenceNeeded: 'Historical renewal pricing terms.',
      },
    ],
    impactExplanation: 'Supplied impact estimate is $4.2M annually.',
    missingImpactInformation: ['Breakdown by corridor'],
    constraintConflicts: [],
    constraintInformationGaps: ['Capex allocation schedule'],
    missingStakeholderInformation: ['Legal review owner'],
    outcomeClarity: 'clear',
    outcomeClarityExplanation: 'Target margin and delivery thresholds are explicitly defined.',
    outcomeSuggestedClarification: '',
    evidenceGaps: [
      { gap: 'Source document contents', whyItMatters: 'Evidence entries are labels only.' },
    ],
    clarifyingQuestions: [
      { question: 'What notice window applies to each vendor?', purpose: 'Sequence transition.' },
    ],
    limitations: [
      'No external benchmarks or financial exposures were independently audited or verified.',
    ],
    ...overrides,
  };
}

async function runHttpRequest(
  app: express.Express,
  path: string,
  body: unknown
): Promise<{ status: number; json: Record<string, unknown> }> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  try {
    const res = await fetch(`http://127.0.0.1:${address.port}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = (await res.json()) as Record<string, unknown>;
    return { status: res.status, json };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

console.log('Risk Radar & Brain AI Regression Tests');

await test('RISK_GEMINI_SCHEMA omits nested maxItems to prevent Gemini 400 too-many-states error', () => {
  assert.equal(hasMaxItems(RISK_GEMINI_SCHEMA), false);
  assert.match(RISK_SYSTEM_INSTRUCTION, /0 to 6 items/);
  assert.match(RISK_SYSTEM_INSTRUCTION, /0-5 concise items/);
  assert.match(RISK_SYSTEM_INSTRUCTION, /1-8 items/);
});

await test('BRAIN prompt instructs verbatim copying for statedCauses', () => {
  assert.match(BRAIN_SYSTEM_INSTRUCTION, /VERBATIM word-for-word/);
  const userPrompt = buildBrainUserPrompt(sampleProblem);
  assert.match(userPrompt, /verbatim word-for-word/i);
});

await test('Risk response accepts passive negative disclaimer, Lead Time Vulnerability, -$200k net, quarter range, ISO date, FY space, and markdown fence', () => {
  const raw = JSON.stringify(
    makeBaseRiskModelOutput({
      overallRiskPostureNote:
        'Selected option carries -$200,000 net value across Q2 2027 and should be reviewed by Jan 15, 2027.',
    })
  );
  const fenced = `\`\`\`json\n${raw}\n\`\`\``;
  const res = validateAndAssembleRiskResponse({
    rawOutputText: fenced,
    requestId: 'req-risk-ok-1',
    caseId: 'case-margin',
    caseCode: 'HZ-104',
    problem: sampleProblem,
    selectedOption: sampleNegativeOption,
    existingRisks: sampleRisks,
    executionItems: sampleExecItems,
    model: 'gemini-3.5-flash-lite',
  });
  assert.equal(res.ok, true, res.ok ? '' : `Failed rules: ${res.ruleCodes.join(', ')}`);
  if (res.ok) {
    assert.equal(res.data.analysisMeta.autoSaved, false);
    assert.equal(res.data.analysisMeta.autoAddedToRegister, false);
  }
});

await test('Risk response still rejects affirmative or post-comma-and evidence claims', () => {
  for (const badNote of [
    'External benchmarks were independently audited.',
    'No risk was found, and figures were independently audited.',
    'I have reviewed the attached spreadsheet.',
  ]) {
    const res = validateAndAssembleRiskResponse({
      rawOutputText: JSON.stringify(makeBaseRiskModelOutput({ overallRiskPostureNote: badNote })),
      requestId: 'req-risk-bad-ev',
      caseId: 'case-margin',
      caseCode: 'HZ-104',
      problem: sampleProblem,
      selectedOption: null,
      existingRisks: sampleRisks,
      executionItems: sampleExecItems,
      model: 'gemini-3.5-flash-lite',
    });
    assert.equal(res.ok, false, `Expected rejection for: ${badNote}`);
    if (!res.ok) {
      assert.ok(res.ruleCodes.includes('UNGROUNDED_EVIDENCE_CLAIM'), `Got: ${res.ruleCodes.join(', ')}`);
    }
  }
});

await test('Risk response still rejects fabricated person names after Lead or Director and fabricated RK codes', () => {
  const res = validateAndAssembleRiskResponse({
    rawOutputText: JSON.stringify(
      makeBaseRiskModelOutput({
        overallRiskPostureNote: 'Escalate review to Director Sarah Johnson before renewal.',
      })
    ),
    requestId: 'req-risk-bad-name',
    caseId: 'case-margin',
    caseCode: 'HZ-104',
    problem: sampleProblem,
    selectedOption: null,
    existingRisks: sampleRisks,
    executionItems: sampleExecItems,
    model: 'gemini-3.5-flash-lite',
  });
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.ok(res.ruleCodes.includes('UNGROUNDED_PERSON_NAME'), `Got: ${res.ruleCodes.join(', ')}`);
  }

  const badRef = validateAndAssembleRiskResponse({
    rawOutputText: JSON.stringify(
      makeBaseRiskModelOutput({
        overallRiskPostureNote: 'Track mitigation against RK-999 before renewal.',
      })
    ),
    requestId: 'req-risk-bad-ref',
    caseId: 'case-margin',
    caseCode: 'HZ-104',
    problem: sampleProblem,
    selectedOption: null,
    existingRisks: sampleRisks,
    executionItems: sampleExecItems,
    model: 'gemini-3.5-flash-lite',
  });
  assert.equal(badRef.ok, false);
  if (!badRef.ok) {
    assert.ok(badRef.ruleCodes.includes('UNGROUNDED_RISK_REF'), `Got: ${badRef.ruleCodes.join(', ')}`);
  }

  const suppliedIdRef = validateAndAssembleRiskResponse({
    rawOutputText: JSON.stringify(
      makeBaseRiskModelOutput({
        overallRiskPostureNote: 'Track mitigation against RK-11 and supplied id risk-1 before renewal.',
      })
    ),
    requestId: 'req-risk-ok-ref',
    caseId: 'case-margin',
    caseCode: 'HZ-104',
    problem: sampleProblem,
    selectedOption: null,
    existingRisks: sampleRisks,
    executionItems: sampleExecItems,
    model: 'gemini-3.5-flash-lite',
  });
  assert.equal(suppliedIdRef.ok, true);
});

await test('Brain response accepts verbatim statedCauses, passive negative disclaimer, Lead Time Vulnerability, and markdown fence', () => {
  const raw = JSON.stringify(
    makeBaseBrainModelOutput({
      framingNote: 'Monitor Headcount Constraint and Hiring Lead Time Vulnerability.',
    })
  );
  const fenced = `\`\`\`json\n${raw}\n\`\`\``;
  const res = validateAndAssembleBrainResponse({
    rawOutputText: fenced,
    requestId: 'req-brain-ok-1',
    caseId: 'case-margin',
    caseCode: 'HZ-104',
    problem: sampleProblem,
    model: 'gemini-3.5-flash-lite',
  });
  assert.equal(res.ok, true, res.ok ? '' : `Failed rules: ${res.ruleCodes.join(', ')}`);
  if (res.ok) {
    assert.equal(res.data.analysisMeta.autoSaved, false);
  }
});

await test('Brain response still rejects reordered/paraphrased statedCauses and affirmative evidence claims', () => {
  const reordered = validateAndAssembleBrainResponse({
    rawOutputText: JSON.stringify(
      makeBaseBrainModelOutput({
        statedCauses: [
          {
            sourceField: 'backgroundContext',
            statement:
              'Spot-market carrier contracts reset above budget in Q3 across three primary distribution corridors.',
          },
        ],
      })
    ),
    requestId: 'req-brain-bad-cause',
    caseId: 'case-margin',
    caseCode: 'HZ-104',
    problem: sampleProblem,
    model: 'gemini-3.5-flash-lite',
  });
  assert.equal(reordered.ok, false);
  if (!reordered.ok) {
    assert.ok(reordered.ruleCodes.includes('UNGROUNDED_STATED_CAUSE'));
  }

  const affirmed = validateAndAssembleBrainResponse({
    rawOutputText: JSON.stringify(
      makeBaseBrainModelOutput({
        impactExplanation: 'No data was provided, and figures were independently verified.',
      })
    ),
    requestId: 'req-brain-bad-ev',
    caseId: 'case-margin',
    caseCode: 'HZ-104',
    problem: sampleProblem,
    model: 'gemini-3.5-flash-lite',
  });
  assert.equal(affirmed.ok, false);
  if (!affirmed.ok) {
    assert.ok(affirmed.ruleCodes.includes('UNGROUNDED_EVIDENCE_READ_CLAIM'));
  }
});

await test('Risk and Brain routes extract JSON from outputs/steps arrays and preserve advisory flags', async () => {
  const logs: Array<Record<string, unknown>> = [];
  const riskApp = express();
  riskApp.use(
    '/api/ai/risks',
    createRisksRouter({
      isConfigured: () => true,
      resolveModel: () => ({ ok: true, model: 'gemini-3.5-flash-lite' }),
      logger: (entry) => logs.push(entry as unknown as Record<string, unknown>),
      getClient: () => ({
        interactions: {
          async create() {
            return {
              outputs: [{ type: 'text', text: JSON.stringify(makeBaseRiskModelOutput()) }],
            };
          },
        },
      }),
    })
  );

  const riskRes = await runHttpRequest(riskApp, '/api/ai/risks', {
    requestId: 'req-risk-outputs-1',
    caseId: 'case-margin',
    caseCode: 'HZ-104',
    problem: sampleProblem,
    selectedOption: null,
    existingRisks: sampleRisks,
    executionItems: sampleExecItems,
  });
  assert.equal(riskRes.status, 200);
  assert.equal((riskRes.json.analysisMeta as Record<string, unknown>).autoSaved, false);
  assert.equal((riskRes.json.analysisMeta as Record<string, unknown>).autoAddedToRegister, false);

  const brainApp = express();
  brainApp.use(
    '/api/ai/brain',
    createBrainRouter({
      isConfigured: () => true,
      resolveModel: () => ({ ok: true, model: 'gemini-3.5-flash-lite' }),
      logger: (entry) => logs.push(entry as unknown as Record<string, unknown>),
      getClient: () => ({
        interactions: {
          async create() {
            return {
              steps: [
                {
                  type: 'model_output',
                  content: [{ type: 'text', text: JSON.stringify(makeBaseBrainModelOutput()) }],
                },
              ],
            };
          },
        },
      }),
    })
  );

  const brainRes = await runHttpRequest(brainApp, '/api/ai/brain', {
    requestId: 'req-brain-steps-1',
    caseId: 'case-margin',
    caseCode: 'HZ-104',
    problem: sampleProblem,
  });
  assert.equal(brainRes.status, 200);
  assert.equal((brainRes.json.analysisMeta as Record<string, unknown>).autoSaved, false);
  assert.equal(logs.length, 0);
});

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}

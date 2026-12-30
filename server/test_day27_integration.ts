import { validateBrainRequest } from './validation/brainRequest.js';
import { validateDecisionRequest } from './validation/decisionRequest.js';
import { validateRiskRequest } from './validation/riskRequest.js';
import { validateExecutionRequest } from './validation/executionRequest.js';
import {
  INITIAL_CASES,
  INITIAL_EXECUTION_ITEMS,
  INITIAL_RISKS,
  INITIAL_DECISION_OPTIONS,
} from '../src/data/sampleData.js';
import { computeServerSeverity } from './validation/riskRequest.js';
import {
  buildExecutionRequestFromCase,
  buildExecutionContextSignature,
  isValidExecutionSuccessPayload,
} from '../src/lib/executionApi.js';
import {
  loadWorkspaceState,
  STORAGE_KEY,
  STORAGE_SCHEMA_VERSION,
} from '../src/lib/storage.js';

let passed = 0;
let failed = 0;

function assert(cond: boolean, name: string, detail?: string) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.error(`  ✗ FAIL: ${name}${detail ? ` -> ${detail}` : ''}`);
  }
}

async function runDay27IntegrationSuite() {
  console.log('--- DAY 27 FULL SYSTEM INTEGRATION & RELIABILITY SUITE ---');

  const caseMargin = INITIAL_CASES.find((p) => p.id === 'case-margin')!;
  const caseSupply = INITIAL_CASES.find((p) => p.id !== 'case-margin') ?? INITIAL_CASES[1];
  const optionsMargin = INITIAL_DECISION_OPTIONS[caseMargin.id] ?? [];
  const optionsSupply = INITIAL_DECISION_OPTIONS[caseSupply.id] ?? [];
  const execMargin = INITIAL_EXECUTION_ITEMS.filter((e) => e.caseId === caseMargin.id);
  const execSupply = INITIAL_EXECUTION_ITEMS.filter((e) => e.caseId === caseSupply.id);
  const risksMargin = INITIAL_RISKS.filter((r) => r.caseId === caseMargin.id);
  const risksSupply = INITIAL_RISKS.filter((r) => r.caseId === caseSupply.id);

  // 1. Cross-Module Context Isolation & Case Switching Integrity
  console.log('\n[1. Cross-Module Context Isolation & Case Switching]');
  const reqMargin = buildExecutionRequestFromCase(caseMargin, execMargin, optionsMargin, risksMargin);
  const reqSupply = buildExecutionRequestFromCase(caseSupply, execSupply, optionsSupply, risksSupply);

  assert(reqMargin.ok && reqSupply.ok, 'Successfully builds execution requests for distinct active cases');
  if (reqMargin.ok && reqSupply.ok) {
    assert(reqMargin.payload.caseId !== reqSupply.payload.caseId, 'Distinct cases have isolated caseIds');
    assert(
      reqMargin.payload.executionItems.every((e) => execMargin.some((em) => em.code === e.code)),
      'Execution items remain strictly scoped to active case margin'
    );
    assert(
      reqSupply.payload.executionItems.every((e) => execSupply.some((es) => es.code === e.code)),
      'Execution items remain strictly scoped to active case supply'
    );
  }

  // 2. Deterministic Context Signatures
  console.log('\n[2. Context Signatures Across Modules]');
  const sig1 = buildExecutionContextSignature(caseMargin, execMargin, optionsMargin, risksMargin);
  const sig2 = buildExecutionContextSignature(caseMargin, execMargin, optionsMargin, risksMargin);
  assert(sig1 === sig2, 'Execution context signature is strictly deterministic');

  const modifiedCase = { ...caseMargin, estimatedImpactUsd: 0 };
  const sigZero = buildExecutionContextSignature(modifiedCase, execMargin, optionsMargin, risksMargin);
  assert(sig1 !== sigZero, 'Changing impact from positive to zero updates context signature (distinct from null)');

  // 3. Four AI Endpoint Request Validations
  console.log('\n[3. Four AI Endpoint Request Contracts]');
  // Brain
  const brainVal = validateBrainRequest({
    caseId: caseMargin.id,
    caseCode: caseMargin.code,
    problem: {
      title: caseMargin.title,
      businessUnit: caseMargin.businessUnit,
      urgency: caseMargin.urgency,
      targetHorizon: caseMargin.targetHorizon,
      estimatedImpactUsd: caseMargin.estimatedImpactUsd,
      summaryStatement: caseMargin.summaryStatement,
      backgroundContext: caseMargin.backgroundContext,
      desiredOutcome: caseMargin.desiredOutcome,
      constraints: caseMargin.constraints,
      stakeholders: caseMargin.stakeholders,
      evidenceSources: caseMargin.evidenceSources,
    },
  });
  assert(brainVal.ok, 'Brain AI request validation strict contract passes');

  // Decision
  const decVal = validateDecisionRequest({
    caseId: caseMargin.id,
    caseCode: caseMargin.code,
    problem: brainVal.ok ? brainVal.data.problem : ({} as any),
    options: optionsMargin.map((o) => ({
      id: o.id,
      label: o.label,
      summary: o.summary,
      estimatedCostUsd: o.estimatedCostUsd,
      projectedValueUsd: o.projectedValueUsd,
      timeToValueWeeks: o.timeToValueWeeks,
      riskExposure: o.riskExposure,
      resourceDemand: o.resourceDemand,
      strategicFit: o.strategicFit,
      keyAssumptions: o.keyAssumptions,
      tradeOffs: o.tradeOffs,
      firstActions: o.firstActions,
    })),
  });
  assert(decVal.ok, 'Decision AI request validation strict contract passes');

  // Risk
  const riskVal = validateRiskRequest({
    caseId: caseMargin.id,
    caseCode: caseMargin.code,
    problem: brainVal.ok ? brainVal.data.problem : ({} as any),
    selectedOption: optionsMargin[0] ?? null,
    existingRisks: risksMargin.map((r) => ({
      id: r.id,
      code: r.code,
      title: r.title,
      category: r.category,
      likelihood: r.likelihood,
      impact: r.impact,
      status: r.status,
      exposureEstimateUsd: r.exposureEstimateUsd,
    })),
  });
  assert(riskVal.ok, 'Risk Radar AI request validation strict contract passes');

  // Execution
  const execVal = validateExecutionRequest(reqMargin.ok ? reqMargin.payload : {});
  assert(execVal.ok, 'Execution Engine AI request validation strict contract passes');

  // 4. Null vs Explicit Zero and Data Distinctness
  console.log('\n[4. Null vs Zero & Data Integrity]');
  assert(caseMargin.estimatedImpactUsd !== 0 && caseMargin.estimatedImpactUsd !== null, 'Case margin impact is positive');
  assert(computeServerSeverity(1, 5) === 'Low', 'Risk severity math parity correct for (1,5)');
  assert(computeServerSeverity(5, 5) === 'Critical', 'Risk severity math parity correct for (5,5)');

  // 5. LocalStorage V1 Workspace Compatibility
  console.log('\n[5. Workspace Persistence & Schema Version]');
  assert(STORAGE_KEY === 'hanozen_workspace_v1', 'Storage key is hanozen_workspace_v1');
  assert(STORAGE_SCHEMA_VERSION === 1, 'Schema version is 1');
  const workspace = loadWorkspaceState();
  assert(workspace.state.schemaVersion === 1, 'Loaded workspace conforms to schema version 1');
  assert(workspace.state.cases.length >= 2, 'Workspace contains multiple test cases');

  console.log(`\n========================================`);
  console.log(`DAY 27 RESULTS: ${passed} passed, ${failed} failed`);
  console.log(`========================================\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

runDay27IntegrationSuite().catch((err) => {
  console.error('Fatal integration test error:', err);
  process.exit(1);
});

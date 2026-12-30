import { validateBrainRequest } from './validation/brainRequest.js';
import { validateDecisionRequest } from './validation/decisionRequest.js';
import { validateRiskRequest } from './validation/riskRequest.js';
import { validateExecutionRequest } from './validation/executionRequest.js';
import { validateAndAssembleExecutionResponse } from './validation/executionResponse.js';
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
  saveWorkspaceState,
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

async function runDay29ReleaseSuite() {
  console.log('--- DAY 29 FINAL PRODUCT TESTING & LAUNCH READINESS SUITE ---');

  const caseMargin = INITIAL_CASES.find((p) => p.id === 'case-margin')!;
  const options = INITIAL_DECISION_OPTIONS[caseMargin.id] ?? [];
  const execItems = INITIAL_EXECUTION_ITEMS.filter((e) => e.caseId === caseMargin.id);
  const risks = INITIAL_RISKS.filter((r) => r.caseId === caseMargin.id);

  // 1. Product & AI Endpoints Contract Audit
  console.log('\n[1. Four AI Endpoints Contract Audit]');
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
  assert(brainVal.ok, 'Brain AI endpoint request contract valid');

  const decVal = validateDecisionRequest({
    caseId: caseMargin.id,
    caseCode: caseMargin.code,
    problem: brainVal.ok ? brainVal.data.problem : ({} as any),
    options: options.map((o) => ({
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
  assert(decVal.ok, 'Decision Intelligence AI endpoint request contract valid');

  const riskVal = validateRiskRequest({
    caseId: caseMargin.id,
    caseCode: caseMargin.code,
    problem: brainVal.ok ? brainVal.data.problem : ({} as any),
    selectedOption: options[0] ?? null,
    existingRisks: risks.map((r) => ({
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
  assert(riskVal.ok, 'Risk Radar AI endpoint request contract valid');

  const clientReq = buildExecutionRequestFromCase(caseMargin, execItems, options, risks);
  assert(clientReq.ok, 'Client execution request builder valid');
  if (!clientReq.ok) throw new Error('Failed to build client execution request');

  const execVal = validateExecutionRequest(clientReq.payload);
  assert(execVal.ok, 'Execution Engine AI endpoint request contract valid');

  // 2. End-to-End Workflow & Case Switching Integrity
  console.log('\n[2. End-to-End Workflow & Case Switching]');
  const caseSupply = INITIAL_CASES.find((p) => p.id !== 'case-margin') ?? INITIAL_CASES[1];
  const execSupply = INITIAL_EXECUTION_ITEMS.filter((e) => e.caseId === caseSupply.id);
  const optionsSupply = INITIAL_DECISION_OPTIONS[caseSupply.id] ?? [];
  const risksSupply = INITIAL_RISKS.filter((r) => r.caseId === caseSupply.id);

  const clientReqSupply = buildExecutionRequestFromCase(caseSupply, execSupply, optionsSupply, risksSupply);
  assert(clientReqSupply.ok, 'Case supply execution request built successfully');
  if (clientReqSupply.ok) {
    assert(clientReqSupply.payload.caseId !== clientReq.payload.caseId, 'Active case switching maintains isolated case data');
  }

  // 3. Security, Privacy & Data Minimization
  console.log('\n[3. Security & Privacy Data Minimization]');
  const maliciousReq = {
    ...clientReq.payload,
    __proto__: { injected: true },
    apiKey: 'secret_exposed_key',
    internalSecret: 'confidential',
  };
  const malVal = validateExecutionRequest(maliciousReq);
  assert(!malVal.ok, 'Rejects requests with unknown/forbidden keys or prototype pollution');

  // 4. Data Persistence & Schema v1 Integrity
  console.log('\n[4. Data Persistence & Schema v1 Compliance]');
  assert(STORAGE_KEY === 'hanozen_workspace_v1', 'Storage key matches hanozen_workspace_v1');
  assert(STORAGE_SCHEMA_VERSION === 1, 'Storage schema version is 1');

  const store = new Map<string, string>();
  (globalThis as any).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    },
  };

  const loaded = loadWorkspaceState();
  assert(loaded.state.schemaVersion === 1, 'Loaded workspace conforms to schema v1');
  const saveRes = saveWorkspaceState(loaded.state);
  assert(saveRes.ok, 'Workspace successfully saved to localStorage');
  delete (globalThis as any).window;

  // 5. Risk Severity Parity Check
  console.log('\n[5. Risk Severity Math Parity]');
  assert(computeServerSeverity(1, 1) === 'Low', 'Severity (1,1) -> Low');
  assert(computeServerSeverity(2, 3) === 'Moderate', 'Severity (2,3) -> Moderate');
  assert(computeServerSeverity(3, 4) === 'High', 'Severity (3,4) -> High');
  assert(computeServerSeverity(5, 5) === 'Critical', 'Severity (5,5) -> Critical');

  console.log(`\n========================================`);
  console.log(`DAY 29 RELEASE RESULTS: ${passed} passed, ${failed} failed`);
  console.log(`========================================\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

runDay29ReleaseSuite().catch((err) => {
  console.error('Fatal Day 29 release suite error:', err);
  process.exit(1);
});

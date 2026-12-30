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

async function runDay28ReliabilitySuite() {
  console.log('--- DAY 28 FINAL SYSTEM RELIABILITY & UX HARDENING SUITE ---');

  const caseMargin = INITIAL_CASES.find((p) => p.id === 'case-margin')!;
  const options = INITIAL_DECISION_OPTIONS[caseMargin.id] ?? [];
  const execItems = INITIAL_EXECUTION_ITEMS.filter((e) => e.caseId === caseMargin.id);
  const risks = INITIAL_RISKS.filter((r) => r.caseId === caseMargin.id);

  // 1. Data Integrity & Schema v1 Recovery
  console.log('\n[1. Data Integrity & Schema v1 Recovery]');
  assert(STORAGE_KEY === 'hanozen_workspace_v1', 'Storage key is hanozen_workspace_v1');
  assert(STORAGE_SCHEMA_VERSION === 1, 'Schema version is 1');

  const loaded = loadWorkspaceState();
  assert(loaded.source === 'seed' || loaded.source === 'storage', 'loadWorkspaceState loads safely');
  assert(loaded.state.schemaVersion === 1, 'Loaded state schemaVersion is 1');
  assert(Array.isArray(loaded.state.cases) && loaded.state.cases.length > 0, 'Loaded state contains valid cases');

  // Provide mock window.localStorage for Node environment test
  const store = new Map<string, string>();
  (globalThis as any).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    },
  };

  const saveResult = saveWorkspaceState(loaded.state);
  assert(saveResult.ok, 'saveWorkspaceState successfully persists state with mock localStorage');

  const reloaded = loadWorkspaceState();
  assert(reloaded.state.cases.length === loaded.state.cases.length, 'Reloaded state preserves cases count');

  // Clean up mock window
  delete (globalThis as any).window;

  // 2. Null vs Zero Financial Grounding
  console.log('\n[2. Null vs Zero Financial Grounding]');
  const caseWithZeroImpact = { ...caseMargin, estimatedImpactUsd: 0 };
  const reqZero = buildExecutionRequestFromCase(caseWithZeroImpact, execItems, options, risks);
  assert(reqZero.ok, 'Builds request successfully when impact is explicit zero');
  if (reqZero.ok) {
    const valZero = validateExecutionRequest(reqZero.payload);
    assert(valZero.ok, 'Validates request with explicit zero impact');
  }

  const caseWithNullImpact = { ...caseMargin, estimatedImpactUsd: null };
  const reqNull = buildExecutionRequestFromCase(caseWithNullImpact, execItems, options, risks);
  assert(reqNull.ok, 'Builds request successfully when impact is null');
  if (reqNull.ok) {
    const valNull = validateExecutionRequest(reqNull.payload);
    assert(valNull.ok, 'Validates request with null impact');
  }

  // 3. Cross-Module Contract & Parity Verification
  console.log('\n[3. Cross-Module Contract & Parity Verification]');
  const clientReq = buildExecutionRequestFromCase(caseMargin, execItems, options, risks);
  assert(clientReq.ok, 'Client execution request built successfully');
  if (!clientReq.ok) throw new Error('Failed to build client request');

  if (clientReq.ok) {
    const backendReq = validateExecutionRequest(clientReq.payload);
    assert(backendReq.ok, 'Backend validation accepts client execution request');

    if (backendReq.ok) {
      const normalized = backendReq.data;
      const signature = buildExecutionContextSignature(caseMargin, execItems, options, risks);
      assert(typeof signature === 'string' && signature.length > 10, 'Deterministic execution context signature computed');

      const validAiResponse = {
        inputCompletenessLevel: 'high',
        inputCompletenessBasis: 'Analysis based strictly on submitted execution workstreams and active risks.',
        executionSummaryNote: 'Average progress is 68%. Review EX-201 alongside RK-11.',
        taskAssessments: normalized.executionItems.map((item) => ({
          executionItemId: item.id,
          outcomeAlignmentAssessment: 'aligned',
          progressVsOutcomeNote: `Progress of ${item.progress}% tracked against planned horizon.`,
          clarityGaps: ['Ownership assignment pending operational handover.'],
          blockerOrRiskNote: 'Dependencies require coordinated timeline reviews.',
          suggestedAdjustment: 'Maintain schedule rhythm through weekly tracking.',
        })),
        dependencyObservations: [
          {
            observation: 'EX-201 and EX-202 share common execution constraints.',
            affectedCodes: ['EX-201', 'EX-202'],
            sequencingNote: 'Sequence EX-201 prior to subsequent expansion phases.',
          },
        ],
        blockersAndGaps: [
          {
            area: 'Operational Risk',
            severity: 'Moderate',
            description: 'Standard operating procedures pending final signoff.',
            relatedCodes: ['EX-201'],
          },
        ],
        suggestedNextActions: [
          {
            priority: 'High',
            workstream: 'Operations',
            title: 'Conduct weekly cross-functional execution sync',
            dependency: 'EX-201',
            expectedOutcome: 'Align delivery schedules and reduce friction.',
            rationale: 'Mitigate risk of delivery delays.',
            groundingNote: 'Based directly on observed dependency patterns.',
          },
        ],
        missingEvidence: [
          {
            gap: 'Detailed resource allocation breakdown',
            whyItMatters: 'Ensures dedicated capacity for upcoming deliverables.',
          },
        ],
        clarifyingQuestions: [
          {
            question: 'Are external vendor timelines finalized for current milestones?',
            purpose: 'Validates delivery feasibility without making assumptions.',
          },
        ],
        limitations: [
          'This assessment is strictly advisory and grounded only in the provided workspace data.',
          'Operational decisions remain solely with executive management.',
        ],
      };

      const assembled = validateAndAssembleExecutionResponse({
        rawOutputText: JSON.stringify(validAiResponse),
        requestId: normalized.requestId,
        caseId: normalized.caseId,
        caseCode: normalized.caseCode,
        problem: normalized.problem,
        selectedOption: normalized.selectedOption,
        executionItems: normalized.executionItems,
        existingRisks: normalized.existingRisks,
        model: 'gemini-2.5-flash',
      });
      assert(assembled.ok, 'Backend successfully validates and assembles execution response');

      if (assembled.ok) {
        const feOk = isValidExecutionSuccessPayload((assembled as any).data, clientReq.payload);
        assert(feOk, 'Frontend isValidExecutionSuccessPayload accepts assembled response');
      }
    }
  }

  // 4. Security & Data Minimization Audit Checks
  console.log('\n[4. Security & Data Minimization Audit]');
  const maliciousPayload = {
    ...clientReq.payload,
    __proto__: { injected: true },
    apiKey: 'secret_exposed_key',
    internalSecret: '12345',
  };
  const secCheck = validateExecutionRequest(maliciousPayload);
  assert(!secCheck.ok, 'Rejects requests containing forbidden keys or prototype pollution attempts');

  // 5. Risk Severity Math Parity
  console.log('\n[5. Risk Severity Math Parity Check]');
  assert(computeServerSeverity(1, 1) === 'Low', 'Severity (1,1) -> Low');
  assert(computeServerSeverity(2, 3) === 'Moderate', 'Severity (2,3) -> Moderate');
  assert(computeServerSeverity(3, 4) === 'High', 'Severity (3,4) -> High');
  assert(computeServerSeverity(5, 5) === 'Critical', 'Severity (5,5) -> Critical');

  console.log(`\n========================================`);
  console.log(`DAY 28 RESULTS: ${passed} passed, ${failed} failed`);
  console.log(`========================================\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

runDay28ReliabilitySuite().catch((err) => {
  console.error('Fatal Day 28 reliability test error:', err);
  process.exit(1);
});

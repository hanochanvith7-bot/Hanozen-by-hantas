import express from 'express';
import type { Request, Response } from 'express';
import { validateExecutionRequest } from './validation/executionRequest.js';
import { validateAndAssembleExecutionResponse } from './validation/executionResponse.js';
import { validateBrainRequest } from './validation/brainRequest.js';
import { validateDecisionRequest } from './validation/decisionRequest.js';
import { validateRiskRequest, computeServerSeverity } from './validation/riskRequest.js';
import { createExecutionRouter } from './routes/execution.js';
import {
  INITIAL_CASES,
  INITIAL_EXECUTION_ITEMS,
  INITIAL_RISKS,
  INITIAL_DECISION_OPTIONS,
} from '../src/data/sampleData.js';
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

async function runRegressionSuite() {
  console.log('--- DAY 26 COMPREHENSIVE REGRESSION SUITE ---');

  const caseMargin = INITIAL_CASES.find((p) => p.id === 'case-margin')!;
  const options = INITIAL_DECISION_OPTIONS[caseMargin.id] ?? [];
  const execItems = INITIAL_EXECUTION_ITEMS.filter((e) => e.caseId === caseMargin.id).slice(0, 4);
  const risks = INITIAL_RISKS.filter((r) => r.caseId === caseMargin.id).slice(0, 3);

  // 1. Build and Validate Client Request
  console.log('\n[1. Execution Request Validation]');
  const clientReq = buildExecutionRequestFromCase(caseMargin, execItems, options, risks);
  assert(clientReq.ok, 'Client buildExecutionRequestFromCase builds valid request');
  if (!clientReq.ok) throw new Error('Failed to build client request');

  const reqCheck = validateExecutionRequest(clientReq.payload);
  assert(reqCheck.ok, 'Backend validateExecutionRequest accepts built payload');

  const signature = buildExecutionContextSignature(caseMargin, execItems, options, risks);
  assert(typeof signature === 'string' && signature.length > 10, 'Computes deterministic execution contextSignature');

  const signature2 = buildExecutionContextSignature(caseMargin, execItems, options, risks);
  assert(signature === signature2, 'Context signature is strictly deterministic across calls');

  // Rejects unknown prototype / extra keys
  const maliciousReq = {
    ...clientReq.payload,
    __proto__: { injected: true },
    apiKey: 'secret_12345',
  };
  const malCheck = validateExecutionRequest(maliciousReq);
  assert(!malCheck.ok, 'Rejects payload with forbidden/unknown keys (e.g. apiKey)');

  // Rejects empty body
  const emptyCheck = validateExecutionRequest({});
  assert(!emptyCheck.ok, 'Rejects empty body payload');

  // 2. Base Valid Response Validation
  console.log('\n[2. Execution Response Validation - Base Valid Response]');
  const normalizedReq = (reqCheck as any).data;
  const validAiResponse = {
    inputCompletenessLevel: 'high',
    inputCompletenessBasis: 'Analysis based strictly on 4 submitted execution workstreams and 3 active risks.',
    executionSummaryNote: 'Average reported progress is 68%. Review EX-201 alongside RK-11.',
    taskAssessments: normalizedReq.executionItems.map((item: any) => ({
      executionItemId: item.id,
      outcomeAlignmentAssessment: 'aligned',
      progressVsOutcomeNote: `Progress of ${item.progress}% tracked against initial planned horizon.`,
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
        rationale: 'Mitigate risk of delivery delays across interdependent streams.',
        groundingNote: 'Based directly on observed dependency patterns between EX-201 and EX-202.',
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

  const rawJson = JSON.stringify(validAiResponse);
  const baseResult = validateAndAssembleExecutionResponse({
    rawOutputText: rawJson,
    requestId: normalizedReq.requestId,
    caseId: normalizedReq.caseId,
    caseCode: normalizedReq.caseCode,
    problem: normalizedReq.problem,
    selectedOption: normalizedReq.selectedOption,
    executionItems: normalizedReq.executionItems,
    existingRisks: normalizedReq.existingRisks,
    model: 'gemini-2.5-flash',
  });
  assert(baseResult.ok, 'Base valid AI response passes validation completely');

  // 3. Contradictory Task Progress
  console.log('\n[3. Advanced Grounding: Contradictory Task Progress]');
  const ex202 = execItems.find((e) => e.code === 'EX-202');
  const contradictoryPct = ex202 ? (ex202.progress === 85 ? 40 : 85) : 85;
  const contradictedProgressResponse = JSON.parse(rawJson);
  contradictedProgressResponse.executionSummaryNote = `EX-202 reached ${contradictoryPct}% progress.`;
  const progResult = validateAndAssembleExecutionResponse({
    rawOutputText: JSON.stringify(contradictedProgressResponse),
    requestId: normalizedReq.requestId,
    caseId: normalizedReq.caseId,
    caseCode: normalizedReq.caseCode,
    problem: normalizedReq.problem,
    selectedOption: normalizedReq.selectedOption,
    executionItems: normalizedReq.executionItems,
    existingRisks: normalizedReq.existingRisks,
    model: 'gemini-2.5-flash',
  });
  assert(
    !progResult.ok && progResult.ruleCodes.includes('CONTRADICTORY_TASK_PROGRESS'),
    `Catches contradictory task progress (EX-202 asserted at ${contradictoryPct}%)`,
    progResult.ok ? 'Unexpected success' : progResult.ruleCodes.join(', ')
  );

  // 4. Ungrounded Overdue Claims
  console.log('\n[4. Advanced Grounding: Ungrounded Overdue Claims]');
  const overdueClaimResponse = JSON.parse(rawJson);
  overdueClaimResponse.executionSummaryNote = 'EX-201 is overdue and has missed the deadline.';
  const overdueResult = validateAndAssembleExecutionResponse({
    rawOutputText: JSON.stringify(overdueClaimResponse),
    requestId: normalizedReq.requestId,
    caseId: normalizedReq.caseId,
    caseCode: normalizedReq.caseCode,
    problem: normalizedReq.problem,
    selectedOption: normalizedReq.selectedOption,
    executionItems: normalizedReq.executionItems,
    existingRisks: normalizedReq.existingRisks,
    model: 'gemini-2.5-flash',
  });
  assert(
    !overdueResult.ok && overdueResult.ruleCodes.includes('UNGROUNDED_OVERDUE_CLAIM'),
    'Catches ungrounded overdue claim when no overdue tasks exist in corpus',
    overdueResult.ok ? 'Unexpected success' : overdueResult.ruleCodes.join(', ')
  );

  // Negated overdue claim must be accepted
  const negatedOverdueResponse = JSON.parse(rawJson);
  negatedOverdueResponse.executionSummaryNote = 'No milestone is overdue. Review EX-201 alongside RK-11.';
  const negatedOverdueResult = validateAndAssembleExecutionResponse({
    rawOutputText: JSON.stringify(negatedOverdueResponse),
    requestId: normalizedReq.requestId,
    caseId: normalizedReq.caseId,
    caseCode: normalizedReq.caseCode,
    problem: normalizedReq.problem,
    selectedOption: normalizedReq.selectedOption,
    executionItems: normalizedReq.executionItems,
    existingRisks: normalizedReq.existingRisks,
    model: 'gemini-2.5-flash',
  });
  assert(
    negatedOverdueResult.ok,
    'Accepts valid negated overdue caveat ("No milestone is overdue")',
    negatedOverdueResult.ok ? '' : (negatedOverdueResult as any).ruleCodes.join(', ')
  );

  // 5. Ungrounded Completion Claims
  console.log('\n[5. Advanced Grounding: Ungrounded Completion Claims]');
  const incompleteItem = execItems.find((e) => e.status !== 'Completed') ?? execItems[0];
  const completionClaimResponse = JSON.parse(rawJson);
  completionClaimResponse.executionSummaryNote = `${incompleteItem.code} has been completed.`;
  const completionResult = validateAndAssembleExecutionResponse({
    rawOutputText: JSON.stringify(completionClaimResponse),
    requestId: normalizedReq.requestId,
    caseId: normalizedReq.caseId,
    caseCode: normalizedReq.caseCode,
    problem: normalizedReq.problem,
    selectedOption: normalizedReq.selectedOption,
    executionItems: normalizedReq.executionItems,
    existingRisks: normalizedReq.existingRisks,
    model: 'gemini-2.5-flash',
  });
  assert(
    !completionResult.ok && completionResult.ruleCodes.includes('UNGROUNDED_COMPLETION_CLAIM'),
    `Catches ungrounded completion claim for incomplete task ${incompleteItem.code}`,
    completionResult.ok ? 'Unexpected success' : completionResult.ruleCodes.join(', ')
  );

  // Claim that "all tasks are completed" when not all completed
  const allCompletedClaimResponse = JSON.parse(rawJson);
  allCompletedClaimResponse.executionSummaryNote = 'All tasks have been completed successfully.';
  const allCompletedResult = validateAndAssembleExecutionResponse({
    rawOutputText: JSON.stringify(allCompletedClaimResponse),
    requestId: normalizedReq.requestId,
    caseId: normalizedReq.caseId,
    caseCode: normalizedReq.caseCode,
    problem: normalizedReq.problem,
    selectedOption: normalizedReq.selectedOption,
    executionItems: normalizedReq.executionItems,
    existingRisks: normalizedReq.existingRisks,
    model: 'gemini-2.5-flash',
  });
  assert(
    !allCompletedResult.ok && allCompletedResult.ruleCodes.includes('UNGROUNDED_COMPLETION_CLAIM'),
    'Catches premature "all tasks completed" assertion',
    allCompletedResult.ok ? 'Unexpected success' : allCompletedResult.ruleCodes.join(', ')
  );

  // 6. Contradictory Task Status
  console.log('\n[6. Advanced Grounding: Contradictory Task Status]');
  const wrongStatusResponse = JSON.parse(rawJson);
  wrongStatusResponse.executionSummaryNote = 'EX-201 is Blocked by operational hurdles.';
  const statusResult = validateAndAssembleExecutionResponse({
    rawOutputText: JSON.stringify(wrongStatusResponse),
    requestId: normalizedReq.requestId,
    caseId: normalizedReq.caseId,
    caseCode: normalizedReq.caseCode,
    problem: normalizedReq.problem,
    selectedOption: normalizedReq.selectedOption,
    executionItems: normalizedReq.executionItems,
    existingRisks: normalizedReq.existingRisks,
    model: 'gemini-2.5-flash',
  });
  assert(
    !statusResult.ok && statusResult.ruleCodes.includes('CONTRADICTORY_TASK_STATUS'),
    'Catches contradictory status assertion for EX-201',
    statusResult.ok ? 'Unexpected success' : statusResult.ruleCodes.join(', ')
  );

  // 7. Unsupported Task Ownership
  console.log('\n[7. Advanced Grounding: Unsupported Task Ownership]');
  const ownershipClaimResponse = JSON.parse(rawJson);
  ownershipClaimResponse.suggestedNextActions[0].rationale = 'This task is assigned to Johnathan Doe.';
  const ownershipResult = validateAndAssembleExecutionResponse({
    rawOutputText: JSON.stringify(ownershipClaimResponse),
    requestId: normalizedReq.requestId,
    caseId: normalizedReq.caseId,
    caseCode: normalizedReq.caseCode,
    problem: normalizedReq.problem,
    selectedOption: normalizedReq.selectedOption,
    executionItems: normalizedReq.executionItems,
    existingRisks: normalizedReq.existingRisks,
    model: 'gemini-2.5-flash',
  });
  assert(
    !ownershipResult.ok && ownershipResult.ruleCodes.includes('UNSUPPORTED_TASK_OWNERSHIP'),
    'Catches unsupported task ownership claim in suggestions',
    ownershipResult.ok ? 'Unexpected success' : ownershipResult.ruleCodes.join(', ')
  );

  // 8. Fabricated Figures
  console.log('\n[8. Advanced Grounding: Fabricated Figures]');
  const fabricatedCurrencyResponse = JSON.parse(rawJson);
  fabricatedCurrencyResponse.suggestedNextActions[0].rationale = 'This will save $9,999,999 in direct fees.';
  const currResult = validateAndAssembleExecutionResponse({
    rawOutputText: JSON.stringify(fabricatedCurrencyResponse),
    requestId: normalizedReq.requestId,
    caseId: normalizedReq.caseId,
    caseCode: normalizedReq.caseCode,
    problem: normalizedReq.problem,
    selectedOption: normalizedReq.selectedOption,
    executionItems: normalizedReq.executionItems,
    existingRisks: normalizedReq.existingRisks,
    model: 'gemini-2.5-flash',
  });
  assert(
    !currResult.ok && currResult.ruleCodes.includes('UNGROUNDED_CURRENCY'),
    'Catches fabricated currency amount ($9,999,999)',
    currResult.ok ? 'Unexpected success' : currResult.ruleCodes.join(', ')
  );

  const fabricatedDateResponse = JSON.parse(rawJson);
  fabricatedDateResponse.suggestedNextActions[0].expectedOutcome = 'Target completion by 2029-12-31.';
  const dateResult = validateAndAssembleExecutionResponse({
    rawOutputText: JSON.stringify(fabricatedDateResponse),
    requestId: normalizedReq.requestId,
    caseId: normalizedReq.caseId,
    caseCode: normalizedReq.caseCode,
    problem: normalizedReq.problem,
    selectedOption: normalizedReq.selectedOption,
    executionItems: normalizedReq.executionItems,
    existingRisks: normalizedReq.existingRisks,
    model: 'gemini-2.5-flash',
  });
  assert(
    !dateResult.ok && dateResult.ruleCodes.includes('UNGROUNDED_DATE'),
    'Catches ungrounded future date (2029-12-31)',
    dateResult.ok ? 'Unexpected success' : dateResult.ruleCodes.join(', ')
  );

  // 9. Suggestions Deduplication: Punctuation & Contradictory Actions
  console.log('\n[9. Suggestions Deduplication & Contradiction]');
  const dupActionResponse = JSON.parse(rawJson);
  dupActionResponse.suggestedNextActions = [
    {
      priority: 'High',
      workstream: 'Operations',
      title: 'Conduct weekly cross-functional execution sync',
      dependency: 'EX-201',
      expectedOutcome: 'Outcome A',
      rationale: 'Rationale A',
      groundingNote: 'Note A',
    },
    {
      priority: 'Moderate',
      workstream: 'Operations',
      title: 'Conduct weekly cross functional execution sync!', // punctuation variant
      dependency: 'EX-201',
      expectedOutcome: 'Outcome B',
      rationale: 'Rationale B',
      groundingNote: 'Note B',
    },
  ];
  const dupActionResult = validateAndAssembleExecutionResponse({
    rawOutputText: JSON.stringify(dupActionResponse),
    requestId: normalizedReq.requestId,
    caseId: normalizedReq.caseId,
    caseCode: normalizedReq.caseCode,
    problem: normalizedReq.problem,
    selectedOption: normalizedReq.selectedOption,
    executionItems: normalizedReq.executionItems,
    existingRisks: normalizedReq.existingRisks,
    model: 'gemini-2.5-flash',
  });
  assert(
    !dupActionResult.ok && dupActionResult.ruleCodes.includes('DUPLICATE_SUGGESTED_ACTION'),
    'Rejects punctuation-variant duplicate suggestions',
    dupActionResult.ok ? 'Unexpected success' : dupActionResult.ruleCodes.join(', ')
  );

  // Contradictory action directives
  const contraActionResponse = JSON.parse(rawJson);
  contraActionResponse.suggestedNextActions = [
    {
      priority: 'High',
      workstream: 'Operations',
      title: 'Cancel the supplier consolidation rollout',
      dependency: 'EX-201',
      expectedOutcome: 'Outcome A',
      rationale: 'Rationale A',
      groundingNote: 'Note A',
    },
    {
      priority: 'High',
      workstream: 'Operations',
      title: 'Accelerate the supplier consolidation rollout',
      dependency: 'EX-201',
      expectedOutcome: 'Outcome B',
      rationale: 'Rationale B',
      groundingNote: 'Note B',
    },
  ];
  const contraActionResult = validateAndAssembleExecutionResponse({
    rawOutputText: JSON.stringify(contraActionResponse),
    requestId: normalizedReq.requestId,
    caseId: normalizedReq.caseId,
    caseCode: normalizedReq.caseCode,
    problem: normalizedReq.problem,
    selectedOption: normalizedReq.selectedOption,
    executionItems: normalizedReq.executionItems,
    existingRisks: normalizedReq.existingRisks,
    model: 'gemini-2.5-flash',
  });
  assert(
    !contraActionResult.ok && contraActionResult.ruleCodes.includes('CONTRADICTORY_SUGGESTED_ACTIONS'),
    'Rejects contradictory suggested action directives (Cancel vs Accelerate rollout)',
    contraActionResult.ok ? 'Unexpected success' : contraActionResult.ruleCodes.join(', ')
  );

  // 10. Dependency and Blocker Grounding
  console.log('\n[10. Dependency and Blocker Grounding]');
  const ungroundedCodeResponse = JSON.parse(rawJson);
  ungroundedCodeResponse.dependencyObservations[0].affectedCodes = ['EX-999'];
  const ungroundedCodeResult = validateAndAssembleExecutionResponse({
    rawOutputText: JSON.stringify(ungroundedCodeResponse),
    requestId: normalizedReq.requestId,
    caseId: normalizedReq.caseId,
    caseCode: normalizedReq.caseCode,
    problem: normalizedReq.problem,
    selectedOption: normalizedReq.selectedOption,
    executionItems: normalizedReq.executionItems,
    existingRisks: normalizedReq.existingRisks,
    model: 'gemini-2.5-flash',
  });
  assert(
    !ungroundedCodeResult.ok && ungroundedCodeResult.ruleCodes.includes('UNGROUNDED_EXECUTION_REF'),
    'Catches ungrounded task reference code EX-999',
    ungroundedCodeResult.ok ? 'Unexpected success' : ungroundedCodeResult.ruleCodes.join(', ')
  );

  // 11. Frontend Payload Validation
  console.log('\n[11. Frontend Payload Validation]');
  assert(
    isValidExecutionSuccessPayload((baseResult as any).data, clientReq.payload),
    'Frontend isValidExecutionSuccessPayload accepts valid assembled data'
  );

  const invalidFrontendPayload = JSON.parse(JSON.stringify((baseResult as any).data));
  invalidFrontendPayload.dependencyObservations[0].affectedCodes = [];
  assert(
    !isValidExecutionSuccessPayload(invalidFrontendPayload, clientReq.payload),
    'Frontend rejects dependency observation with empty affectedCodes when tasks exist'
  );

  // 12. Output Size Bounds
  console.log('\n[12. Output Size Bounds]');
  const paddedOutput = ' '.repeat(70000) + rawJson;
  const oversizedResult = validateAndAssembleExecutionResponse({
    rawOutputText: paddedOutput,
    requestId: normalizedReq.requestId,
    caseId: normalizedReq.caseId,
    caseCode: normalizedReq.caseCode,
    problem: normalizedReq.problem,
    selectedOption: normalizedReq.selectedOption,
    executionItems: normalizedReq.executionItems,
    existingRisks: normalizedReq.existingRisks,
    model: 'gemini-2.5-flash',
  });
  assert(
    !oversizedResult.ok && oversizedResult.ruleCodes.includes('OUTPUT_TOO_LARGE'),
    'Enforces MAX_RAW_EXECUTION_AI_OUTPUT_BYTES limit on raw output'
  );

  // 13. Severity Parity Check
  console.log('\n[13. Severity Parity Check]');
  assert(computeServerSeverity(1, 1) === 'Low', 'Severity (1,1) is Low');
  assert(computeServerSeverity(1, 5) === 'Low', 'Severity (1,5) is Low (score 5 < 6)');
  assert(computeServerSeverity(2, 3) === 'Moderate', 'Severity (2,3) is Moderate (score 6)');
  assert(computeServerSeverity(3, 3) === 'Moderate', 'Severity (3,3) is Moderate (score 9)');
  assert(computeServerSeverity(3, 4) === 'High', 'Severity (3,4) is High (score 12)');
  assert(computeServerSeverity(5, 5) === 'Critical', 'Severity (5,5) is Critical (score 25)');

  // 14. Negated Caveats Composite Test
  console.log('\n[14. Negated Caveats Composite]');
  const negatedCompositeResponse = JSON.parse(rawJson);
  negatedCompositeResponse.executionSummaryNote =
    'Average reported progress is 68%. No task is guaranteed to complete on time. No milestone is overdue. Review EX-201 alongside RK-11. Attached documents were not reviewed or verified.';
  const negCompResult = validateAndAssembleExecutionResponse({
    rawOutputText: JSON.stringify(negatedCompositeResponse),
    requestId: normalizedReq.requestId,
    caseId: normalizedReq.caseId,
    caseCode: normalizedReq.caseCode,
    problem: normalizedReq.problem,
    selectedOption: normalizedReq.selectedOption,
    executionItems: normalizedReq.executionItems,
    existingRisks: normalizedReq.existingRisks,
    model: 'gemini-2.5-flash',
  });
  assert(
    negCompResult.ok,
    'Accepts composite realistic response with negative guarantees & unreviewed source caveats',
    negCompResult.ok ? '' : (negCompResult as any).ruleCodes.join(', ')
  );

  // 15. Cross-Module Parity: Brain AI Request & Response
  console.log('\n[15. Brain AI Cross-Module Parity]');
  const brainReq = validateBrainRequest({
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
  assert(brainReq.ok, 'Brain AI request validation passes for case-margin');

  // 16. Cross-Module Parity: Decision AI Request & Response
  console.log('\n[16. Decision Intelligence AI Cross-Module Parity]');
  const decisionReq = validateDecisionRequest({
    caseId: caseMargin.id,
    caseCode: caseMargin.code,
    problem: (brainReq as any).data.problem,
    options: options.map((opt) => ({
      id: opt.id,
      label: opt.label,
      summary: opt.summary,
      estimatedCostUsd: opt.estimatedCostUsd,
      projectedValueUsd: opt.projectedValueUsd,
      timeToValueWeeks: opt.timeToValueWeeks,
      riskExposure: opt.riskExposure,
      resourceDemand: opt.resourceDemand,
      strategicFit: opt.strategicFit,
      keyAssumptions: opt.keyAssumptions,
      tradeOffs: opt.tradeOffs,
      firstActions: opt.firstActions,
    })),
  });
  assert(decisionReq.ok, 'Decision AI request validation passes');

  // 17. Cross-Module Parity: Risk Radar AI Request & Response
  console.log('\n[17. Risk Radar AI Cross-Module Parity]');
  const riskReq = validateRiskRequest({
    caseId: caseMargin.id,
    caseCode: caseMargin.code,
    problem: (brainReq as any).data.problem,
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
  assert(riskReq.ok, 'Risk Radar AI request validation passes');

  // 18. LocalStorage V1 Workspace Persistence & Schema Integrity
  console.log('\n[18. Workspace Persistence & Schema Version]');
  assert(STORAGE_KEY === 'hanozen_workspace_v1', 'Storage key matches hanozen_workspace_v1');
  assert(STORAGE_SCHEMA_VERSION === 1, 'Storage schema version matches 1');

  // In Node environment without DOM localStorage, loadWorkspaceState safely falls back to seed
  const loaded = loadWorkspaceState();
  assert(loaded.source === 'seed' || loaded.source === 'storage', 'loadWorkspaceState executes safely');
  assert(loaded.state.schemaVersion === 1, 'Loaded workspace state schemaVersion is 1');
  assert(Array.isArray(loaded.state.cases) && loaded.state.cases.length > 0, 'Loaded state has cases');
  assert(Array.isArray(loaded.state.executionItems), 'Loaded state has executionItems');

  // 19. Router Middleware & Safety
  console.log('\n[19. Router Middleware & Disconnect Protection]');
  let routerLogs: any[] = [];
  const testRouter = createExecutionRouter({
    isConfigured: () => false,
    logger: (entry) => routerLogs.push(entry),
    rateLimitMax: 2,
    rateLimitWindowMs: 60000,
  });
  assert(typeof testRouter === 'function', 'createExecutionRouter instantiates Express Router');

  console.log(`\n========================================`);
  console.log(`RESULTS: ${passed} passed, ${failed} failed`);
  console.log(`========================================\n`);

  if (failed > 0) {
    process.exit(1);
  }
}

runRegressionSuite().catch((err) => {
  console.error('Fatal regression error:', err);
  process.exit(1);
});

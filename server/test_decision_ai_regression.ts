import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import { createDecisionsRouter } from './routes/decisions.ts';
import { validateDecisionRequest } from './validation/decisionRequest.ts';
import { validateAndAssembleDecisionResponse } from './validation/decisionResponse.ts';
import { INITIAL_CASES, INITIAL_DECISION_OPTIONS } from '../src/data/sampleData.ts';
import { buildDecisionRequestFromCase } from '../src/lib/decisionsApi.ts';

let passed = 0;
let failed = 0;

function check(label: string, fn: () => void) {
  try {
    fn();
    console.log(`  ✓ ${label}`);
    passed += 1;
  } catch (err) {
    console.error(`  ✗ ${label}`);
    console.error(`    ${err instanceof Error ? err.message : String(err)}`);
    failed += 1;
  }
}

async function checkAsync(label: string, fn: () => Promise<void>) {
  try {
    await fn();
    console.log(`  ✓ ${label}`);
    passed += 1;
  } catch (err) {
    console.error(`  ✗ ${label}`);
    console.error(`    ${err instanceof Error ? err.message : String(err)}`);
    failed += 1;
  }
}

function makeValidDecisionOutput(
  optionIds: string[],
  overrides: Partial<{
    limitations: string[];
    problemAlignmentNote: string;
    financialConsiderations: string;
  }> = {}
) {
  return JSON.stringify({
    inputCompletenessLevel: 'moderate',
    inputCompletenessBasis: 'Supplied problem statement and option summaries provide structured inputs for qualitative review.',
    problemAlignmentNote: overrides.problemAlignmentNote ?? 'Options address the stated problem scope using supplied constraints.',
    optionEvaluations: optionIds.map((id) => ({
      optionId: id,
      advantages: ['Supports qualitative comparison against stated goals'],
      disadvantages: ['Requires further validation prior to executive commitment'],
      financialConsiderations: overrides.financialConsiderations ?? 'Financial figures are drawn from supplied inputs and require review.',
      operationalConsiderations: 'Operational effort depends on internal capacity and stakeholder readiness.',
      strategicAlignment: 'Aligns conceptually with the desired outcome stated in the business case.',
      implementationComplexity: 'moderate',
      complexityRationale: 'Involves cross-functional coordination across supplied stakeholders.',
      risks: ['Execution sequencing risk during transition'],
      dependencies: ['Executive alignment on scope and constraints'],
      assumptionsToVerify: ['Underlying assumptions remain unverified prior to approval'],
    })),
    crossOptionTradeOffs: ['Options balance speed, cost exposure, and operational control differently.'],
    missingEvidence: [
      {
        gap: 'Underlying evidence source contents were not supplied',
        whyItMatters: 'Source labels alone do not validate quantitative claims.',
      },
    ],
    clarifyingQuestions: [
      {
        question: 'Which assumptions require Finance review prior to commitment?',
        purpose: 'To confirm baseline inputs before selecting a strategic path.',
      },
    ],
    limitations: overrides.limitations ?? [
      'Evidence sources were provided as text labels only and were not read or verified.',
    ],
  });
}

console.log('--- DECISION INTELLIGENCE AI REGRESSION SUITE ---');

const marginCase = INITIAL_CASES[0];
const marginOptions = INITIAL_DECISION_OPTIONS[marginCase.id];
const builtMargin = buildDecisionRequestFromCase(marginCase, marginOptions);
assert.equal(builtMargin.ok, true);
const reqMargin = validateDecisionRequest(builtMargin.ok ? builtMargin.payload : null);
assert.equal(reqMargin.ok, true);
const marginProblem = reqMargin.ok ? reqMargin.data.problem : marginCase;
const marginOptInputs = reqMargin.ok ? reqMargin.data.options : marginOptions;
const marginOptionIds = marginOptInputs.map((o) => o.id);

console.log('[1. Reproducing Live 502 AI_INVALID_OUTPUT Negated Limitation Disclaimers]');

const validDisclaimers: Array<[string, string]> = [
  [
    'HZ-104 live disclaimer: "No external financial benchmarks or market indices were independently audited."',
    'No external financial benchmarks or market indices were independently audited.',
  ],
  [
    'HZ-109 live disclaimer: "No external financial benchmarks or market research have been independently validated."',
    'No external financial benchmarks or market research have been independently validated.',
  ],
  [
    'HZ-112 live disclaimer: "No financial figures or timelines were independently audited or verified."',
    'No financial figures or timelines were independently audited or verified.',
  ],
  [
    'HZ-109 zero-cost disclaimer: "No external market benchmarks or research findings were independently validated."',
    'No external market benchmarks or research findings were independently validated.',
  ],
  [
    'HZ-104 long comma-list disclaimer (107 chars from No to independently audited)',
    'No financial losses, regulatory frameworks, or external market indices beyond the provided text were independently audited.',
  ],
  [
    'None-of passive disclaimer',
    'None of the underlying evidence sources have been externally validated.',
  ],
  [
    'Neither-nor passive disclaimer',
    'Neither vendor claims nor pricing assumptions were independently verified by Finance.',
  ],
  [
    'Not-yet-been passive disclaimer',
    'External benchmarks have not yet been independently validated.',
  ],
  [
    'Without-being disclaimer',
    'Supplied estimates remain unreviewed without being independently audited.',
  ],
  [
    'Externally-or-independently negated disclaimer',
    'Figures were not externally or independently audited.',
  ],
];

for (const [label, line] of validDisclaimers) {
  check(`Accepts ${label}`, () => {
    const res = validateAndAssembleDecisionResponse({
      rawOutputText: makeValidDecisionOutput(marginOptionIds, { limitations: [line] }),
      requestId: 'req-reg-ok',
      caseId: marginCase.id,
      caseCode: marginCase.code,
      problem: marginProblem,
      options: marginOptInputs,
      model: 'gemini-3.5-flash-lite',
    });
    assert.equal(res.ok, true, res.ok ? '' : `Unexpected rules: ${res.ruleCodes.join(', ')}`);
    if (res.ok) {
      assert.equal(res.data.analysisMeta.autoSaved, false);
      assert.equal(res.data.analysisMeta.autoConfirmed, false);
      assert.equal(res.data.analysisMeta.status, 'draft_advisory');
    }
  });
}

console.log('[2. Strict Rejection of Affirmative, Coordinated & Subordinate Evidence Claims]');

const rejectedClaims: Array<[string, string]> = [
  ['Direct affirmative independent audit', 'Our team independently audited the ledger.'],
  ['Direct affirmative Finance verification', 'All financial figures were verified by Finance.'],
  ['Direct affirmative document read', 'I have reviewed the attached spreadsheet.'],
  ['Coordinated affirmative after "and"', 'No risk was identified, and financial figures were independently audited.'],
  ['Coordinated affirmative after "however"', 'No external research was cited, however benchmarks were externally validated.'],
  ['Concessive clause trapping "no"', 'Although no historical data was available, the report was independently audited.'],
  ['Prepositional "Without delay," before affirmative', 'Without delay, I have verified the attached report.'],
  ['Semicolon separating negation from affirmative', 'The plan has no blockers; the figures were verified by Finance.'],
  ['Nested "that confirmed" clause', 'No issue was found that confirmed the figures were independently audited.'],
  ['Polarity flip with "only"', 'No external financial benchmarks were audited, only internal estimates were independently verified.'],
  ['Despite-clause negation before affirmative', 'Despite no issues, the figures were verified by Finance.'],
  ['External research claim with trailing "no"', 'External research shows no downside risk.'],
];

for (const [label, line] of rejectedClaims) {
  check(`Rejects ${label}`, () => {
    const res = validateAndAssembleDecisionResponse({
      rawOutputText: makeValidDecisionOutput(marginOptionIds, { limitations: [line] }),
      requestId: 'req-reg-deny',
      caseId: marginCase.id,
      caseCode: marginCase.code,
      problem: marginProblem,
      options: marginOptInputs,
      model: 'gemini-3.5-flash-lite',
    });
    assert.equal(res.ok, false, `Should reject: ${line}`);
    if (!res.ok) {
      assert.ok(res.ruleCodes.includes('UNGROUNDED_EVIDENCE_CLAIM'), `Got: ${res.ruleCodes.join(', ')}`);
    }
  });
}

console.log('[3. Grounding Edge Cases: FY Spacing, Negative Net Value & Ungrounded Tokens]');

check('Accepts "FY 2027" when input supplies "FY2027"', () => {
  const res = validateAndAssembleDecisionResponse({
    rawOutputText: makeValidDecisionOutput(marginOptionIds, {
      problemAlignmentNote: 'Capital cap applies for FY 2027 based on supplied constraints.',
    }),
    requestId: 'req-fy-space',
    caseId: marginCase.id,
    caseCode: marginCase.code,
    problem: marginProblem,
    options: marginOptInputs,
    model: 'gemini-3.5-flash-lite',
  });
  assert.equal(res.ok, true, res.ok ? '' : `Unexpected rules: ${res.ruleCodes.join(', ')}`);
});

check('Still rejects ungrounded year "FY 2029"', () => {
  const res = validateAndAssembleDecisionResponse({
    rawOutputText: makeValidDecisionOutput(marginOptionIds, {
      problemAlignmentNote: 'Capital cap applies for FY 2029 based on supplied constraints.',
    }),
    requestId: 'req-fy-bad',
    caseId: marginCase.id,
    caseCode: marginCase.code,
    problem: marginProblem,
    options: marginOptInputs,
    model: 'gemini-3.5-flash-lite',
  });
  assert.equal(res.ok, false);
  if (!res.ok) assert.ok(res.ruleCodes.includes('UNGROUNDED_DATE'));
});

check('Accepts grounded negative net value "-$50,000" when cost exceeds projected value', () => {
  const negOptions = [
    {
      ...marginOptInputs[0],
      id: 'opt-neg',
      estimatedCostUsd: 200000,
      projectedValueUsd: 150000,
    },
  ];
  const res = validateAndAssembleDecisionResponse({
    rawOutputText: makeValidDecisionOutput(['opt-neg'], {
      financialConsiderations: 'Supplied cost of $200,000 vs projected value of $150,000 yields net value -$50,000.',
    }),
    requestId: 'req-neg-net',
    caseId: marginCase.id,
    caseCode: marginCase.code,
    problem: marginProblem,
    options: negOptions,
    model: 'gemini-3.5-flash-lite',
  });
  assert.equal(res.ok, true, res.ok ? '' : `Unexpected rules: ${res.ruleCodes.join(', ')}`);
});

check('Still rejects fabricated currency "$9,999,999"', () => {
  const res = validateAndAssembleDecisionResponse({
    rawOutputText: makeValidDecisionOutput(marginOptionIds, {
      financialConsiderations: 'Projected savings reach $9,999,999.',
    }),
    requestId: 'req-bad-curr',
    caseId: marginCase.id,
    caseCode: marginCase.code,
    problem: marginProblem,
    options: marginOptInputs,
    model: 'gemini-3.5-flash-lite',
  });
  assert.equal(res.ok, false);
  if (!res.ok) assert.ok(res.ruleCodes.includes('UNGROUNDED_CURRENCY'));
});

console.log('[4. Router End-to-End Verification & Safe Logging]');

await checkAsync('Router returns 200 with autoSaved:false/autoConfirmed:false on valid disclaimer output', async () => {
  const logs: Array<{ requestId: string; code: string; rules?: string[] }> = [];
  const app = express();
  app.use(
    '/api/ai/decisions',
    createDecisionsRouter({
      isConfigured: () => true,
      resolveModel: () => ({ ok: true, model: 'gemini-3.5-flash-lite' }),
      logger: (entry) => logs.push(entry),
      getClient: () => ({
        interactions: {
          create: async () => ({
            output_text: makeValidDecisionOutput(marginOptionIds, {
              limitations: [
                'No external financial benchmarks or market indices were independently audited.',
              ],
            }),
          }),
        },
      }),
    })
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const resp = await fetch(`http://127.0.0.1:${addr.port}/api/ai/decisions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(builtMargin.ok ? builtMargin.payload : {}),
    });
    assert.equal(resp.status, 200);
    const json = (await resp.json()) as {
      analysisMeta: { status: string; autoSaved: boolean; autoConfirmed: boolean };
    };
    assert.equal(json.analysisMeta.status, 'draft_advisory');
    assert.equal(json.analysisMeta.autoSaved, false);
    assert.equal(json.analysisMeta.autoConfirmed, false);
    assert.equal(logs.length, 0);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});

await checkAsync('Router returns 502 AI_INVALID_OUTPUT on affirmative ungrounded claim without leaking business text in logs', async () => {
  const logs: Array<{ requestId: string; code: string; status?: number; reason?: string; rules?: string[] }> = [];
  const app = express();
  app.use(
    '/api/ai/decisions',
    createDecisionsRouter({
      isConfigured: () => true,
      resolveModel: () => ({ ok: true, model: 'gemini-3.5-flash-lite' }),
      logger: (entry) => logs.push(entry),
      getClient: () => ({
        interactions: {
          create: async () => ({
            output_text: makeValidDecisionOutput(marginOptionIds, {
              limitations: ['No risk was found, and confidential margin figures were independently audited.'],
            }),
          }),
        },
      }),
    })
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const resp = await fetch(`http://127.0.0.1:${addr.port}/api/ai/decisions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(builtMargin.ok ? builtMargin.payload : {}),
    });
    assert.equal(resp.status, 502);
    const json = (await resp.json()) as { error: { code: string; retryable: boolean } };
    assert.equal(json.error.code, 'AI_INVALID_OUTPUT');
    assert.equal(json.error.retryable, true);
    assert.equal(logs.length, 1);
    assert.deepEqual(logs[0].rules, ['UNGROUNDED_EVIDENCE_CLAIM']);
    assert.equal(JSON.stringify(logs[0]).includes('confidential'), false);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
});

console.log('========================================');
console.log(`DECISION AI REGRESSION RESULTS: ${passed} passed, ${failed} failed`);
console.log('========================================');

if (failed > 0) {
  process.exit(1);
}

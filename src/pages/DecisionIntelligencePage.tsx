import { useState, useEffect, useMemo, useRef } from 'react';
import { ArrowRight, Check, Sparkles, Loader2, RotateCcw, X, AlertTriangle } from 'lucide-react';
import { BusinessCase, DecisionOption, PageId } from '../types/hanozen';
import {
  DecisionAnalysisResponse,
  DecisionApiResultFailure,
} from '../types/decisions';
import {
  buildDecisionContextSignature,
  buildDecisionRequestFromCase,
  evaluateDecisionsWithAI,
} from '../lib/decisionsApi';
import { LATTICE_IMAGE, formatCurrencyCompact } from '../data/sampleData';
import { SafeImage } from '../components/SafeImage';

type EvaluationViewState =
  | { status: 'idle' }
  | { status: 'loading'; caseId: string }
  | { status: 'success'; data: DecisionAnalysisResponse; omittedStakeholdersCount: number }
  | { status: 'error'; error: DecisionApiResultFailure };

function formatImpactStatusLabel(
  status: DecisionAnalysisResponse['verifiedInputs']['impactValueStatus'],
  suppliedImpactUsd: number | null
): string {
  if (status === 'not_provided') return 'Not provided (unknown)';
  if (status === 'provided_zero') return '$0 (explicitly provided)';
  return suppliedImpactUsd !== null
    ? `${formatCurrencyCompact(suppliedImpactUsd)} (user-supplied)`
    : 'Not provided';
}

function complexityBadgeClasses(level: 'low' | 'moderate' | 'high'): string {
  if (level === 'high') return 'text-[#FCA5A5] bg-[#B91C1C]/20 border-[#B91C1C]/50';
  if (level === 'moderate') return 'text-amber-300 bg-amber-500/15 border-amber-500/40';
  return 'text-emerald-300 bg-emerald-500/15 border-emerald-500/40';
}

function getDecisionErrorGuidance(error: DecisionApiResultFailure): string {
  switch (error.code) {
    case 'GEMINI_NOT_CONFIGURED':
      return 'Check that GEMINI_API_KEY is configured on the server and GEMINI_BRAIN_MODEL is unset or set to a supported model (gemini-3.5-flash-lite, gemini-helium, or gemini-4-hydrogen).';
    case 'AI_INVALID_OUTPUT':
      return 'The AI evaluation did not pass strict grounding or schema checks. Try running the evaluation again.';
    case 'AI_RATE_LIMITED':
    case 'RATE_LIMITED':
      return 'Too many evaluation requests were sent in a short window. Wait for the countdown to finish and retry.';
    case 'AI_TIMEOUT':
    case 'CLIENT_TIMEOUT':
      return 'The server or AI model took longer than expected to respond. Wait a moment and try again.';
    case 'NETWORK_ERROR':
      return 'Unable to reach the HANOZEN backend endpoint. Confirm the server is running and your connection is active.';
    case 'CLIENT_VALIDATION_FAILED':
    case 'INVALID_REQUEST':
      return 'Review the highlighted decision options or business case fields before re-running the evaluation.';
    case 'REQUEST_CANCELLED':
      return 'The evaluation request did not finish cleanly. Click Retry Evaluation to run it again.';
    case 'INVALID_SERVER_RESPONSE':
      return 'The server returned an unreadable or mismatched response payload. Confirm the backend is healthy and retry.';
    case 'AI_SERVICE_ERROR':
    default:
      return 'The AI service encountered an error processing this request. Review server configuration or try again in a moment.';
  }
}

interface DecisionIntelligencePageProps {
  activeCase: BusinessCase;
  options: DecisionOption[];
  onConfirmDecision: (
    caseId: string,
    optionId: string,
    rationale: string,
    seedFirstActions: boolean
  ) => void;
  onNavigate: (page: PageId) => void;
}

export function DecisionIntelligencePage({
  activeCase,
  options,
  onConfirmDecision,
  onNavigate,
}: DecisionIntelligencePageProps) {
  const [candidateId, setCandidateId] = useState<string>(
    activeCase.selectedOptionId || options[0]?.id || ''
  );
  const [rationale, setRationale] = useState<string>(
    activeCase.decisionRationale || ''
  );
  const [seedActions, setSeedActions] = useState<boolean>(true);
  const [evalState, setEvalState] = useState<EvaluationViewState>({ status: 'idle' });
  const [retryRemainingSeconds, setRetryRemainingSeconds] = useState<number>(0);

  const abortControllerRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef<boolean>(false);
  const retryTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const retryDeadlineMsRef = useRef<number>(0);
  const attemptIdRef = useRef<number>(0);
  const activeCaseIdRef = useRef<string>(activeCase.id);
  const aiPanelRef = useRef<HTMLDivElement | null>(null);

  activeCaseIdRef.current = activeCase.id;

  const clearRetryTimer = () => {
    if (retryTimerRef.current !== null) {
      clearInterval(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    retryDeadlineMsRef.current = 0;
    setRetryRemainingSeconds(0);
  };

  const startRetryCountdown = (seconds: number) => {
    clearRetryTimer();
    const clamped = Math.max(0, Math.min(Math.ceil(seconds), 3600));
    if (clamped <= 0) return;
    retryDeadlineMsRef.current = Date.now() + clamped * 1000;
    setRetryRemainingSeconds(clamped);
    retryTimerRef.current = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((retryDeadlineMsRef.current - Date.now()) / 1000));
      setRetryRemainingSeconds(remaining);
      if (remaining <= 0 && retryTimerRef.current !== null) {
        clearInterval(retryTimerRef.current);
        retryTimerRef.current = null;
        retryDeadlineMsRef.current = 0;
      }
    }, 500);
  };

  useEffect(() => {
    setCandidateId(activeCase.selectedOptionId || options[0]?.id || '');
    setRationale(activeCase.decisionRationale || '');
  }, [activeCase.id, activeCase.selectedOptionId, activeCase.decisionRationale, options]);

  const contextSignature = useMemo(
    () => buildDecisionContextSignature(activeCase, options),
    [activeCase, options]
  );
  const contextSignatureRef = useRef<string>(contextSignature);
  contextSignatureRef.current = contextSignature;

  useEffect(() => {
    attemptIdRef.current += 1;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    inFlightRef.current = false;
    clearRetryTimer();
    setEvalState({ status: 'idle' });
  }, [contextSignature]);

  useEffect(() => {
    if (evalState.status === 'success' || evalState.status === 'error') {
      const el = aiPanelRef.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        if (rect.top < 72 || rect.top > window.innerHeight - 100) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
    }
  }, [evalState.status]);

  useEffect(() => {
    return () => {
      attemptIdRef.current += 1;
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
      inFlightRef.current = false;
      if (retryTimerRef.current !== null) {
        clearInterval(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, []);

  const handleCancelEvaluation = () => {
    attemptIdRef.current += 1;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    inFlightRef.current = false;
    clearRetryTimer();
    setEvalState({ status: 'idle' });
  };

  const handleEvaluateWithAI = async () => {
    if (inFlightRef.current) return;
    if (options.length === 0) return;
    if (retryDeadlineMsRef.current > Date.now()) return;

    const prepared = buildDecisionRequestFromCase(activeCase, options);
    if (!prepared.ok) {
      setEvalState({
        status: 'error',
        error: {
          ok: false,
          status: null,
          code: 'CLIENT_VALIDATION_FAILED',
          message:
            'This decision context could not be sent for evaluation. Please review the highlighted fields.',
          requestId: null,
          retryable: false,
          retryAfterSeconds: null,
          details: prepared.issues,
        },
      });
      return;
    }

    const attemptId = attemptIdRef.current + 1;
    attemptIdRef.current = attemptId;
    const requestedCaseId = activeCase.id;
    const requestedSignature = contextSignature;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    inFlightRef.current = true;
    clearRetryTimer();
    setEvalState({ status: 'loading', caseId: requestedCaseId });

    try {
      const result = await evaluateDecisionsWithAI(activeCase, options, {
        signal: controller.signal,
        prepared,
      });

      if (
        attemptIdRef.current !== attemptId ||
        activeCaseIdRef.current !== requestedCaseId ||
        contextSignatureRef.current !== requestedSignature
      ) {
        return;
      }

      if (result.ok) {
        if (result.data.analysisMeta.caseId !== requestedCaseId) {
          setEvalState({
            status: 'error',
            error: {
              ok: false,
              status: 200,
              code: 'INVALID_SERVER_RESPONSE',
              message: 'Returned evaluation did not match the active business case.',
              requestId: result.data.analysisMeta.requestId,
              retryable: true,
              retryAfterSeconds: null,
              details: [],
            },
          });
          return;
        }
        setEvalState({
          status: 'success',
          data: result.data,
          omittedStakeholdersCount: result.omittedStakeholdersCount,
        });
      } else {
        if (result.code === 'REQUEST_CANCELLED') {
          setEvalState({
            status: 'error',
            error: {
              ...result,
              message:
                'The AI decision evaluation request was interrupted before completion. Please try again.',
              retryable: true,
            },
          });
          return;
        }
        setEvalState({ status: 'error', error: result });
        if (result.retryable && result.retryAfterSeconds && result.retryAfterSeconds > 0) {
          startRetryCountdown(result.retryAfterSeconds);
        }
      }
    } catch {
      if (
        attemptIdRef.current !== attemptId ||
        activeCaseIdRef.current !== requestedCaseId ||
        contextSignatureRef.current !== requestedSignature
      ) {
        return;
      }
      setEvalState({
        status: 'error',
        error: {
          ok: false,
          status: null,
          code: 'NETWORK_ERROR',
          message:
            'An unexpected error interrupted decision evaluation. Confirm the server is running and try again.',
          requestId: null,
          retryable: true,
          retryAfterSeconds: null,
          details: [],
        },
      });
    } finally {
      if (attemptIdRef.current === attemptId) {
        abortControllerRef.current = null;
        inFlightRef.current = false;
      }
    }
  };

  const activeOption = options.find((o) => o.id === candidateId) || options[0];
  const maxFinancialValue = Math.max(
    1,
    ...options.flatMap((o) => [o.projectedValueUsd, o.estimatedCostUsd])
  );
  const isEvaluating = evalState.status === 'loading';

  const handleConfirm = () => {
    if (!activeOption) return;
    onConfirmDecision(
      activeCase.id,
      activeOption.id,
      rationale.trim() ||
        `Selected ${activeOption.label} based on comparative cost, timeline, and risk trade-offs.`,
      seedActions
    );
  };

  return (
    <div className="space-y-8">
      {/* Header Split with Strategic Lattice Visual */}
      <section className="grid grid-cols-1 lg:grid-cols-12 items-stretch bg-[#1E293B] border border-slate-700/70 rounded-lg overflow-hidden">
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400 mb-2">
              <span>
                <span className="font-semibold text-[#F8FAFC]">HANOZEN</span> by{' '}
                <span className="font-semibold text-[#93C5FD]">HANTAS</span>
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums text-slate-300">
                {activeCase.code}
              </span>
              <span aria-hidden="true">·</span>
              <span>Stage 03 · Decision Intelligence</span>
              <span aria-hidden="true">·</span>
              <span>Sample Comparison Data</span>
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F8FAFC] leading-tight text-balance">
              {activeCase.title}
            </h1>
            <p className="mt-3 text-sm text-slate-300 leading-relaxed max-w-2xl">
              Compare structured strategic pathways across estimated cost, projected
              annual value, time to impact, and operating risk exposure. Figures shown
              are illustrative sample inputs for decision review.
            </p>
          </div>

          <div className="mt-6 pt-5 border-t border-slate-700/60 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-x-8 gap-y-3 text-xs">
              <div>
                <span className="text-slate-400 block">Decision Status</span>
                <span className="text-[#F8FAFC] font-medium mt-0.5 block">
                  {activeCase.selectedOptionId
                    ? `Confirmed (${activeCase.decisionConfirmedAt})`
                    : 'Pending Selection'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Options Evaluated</span>
                <span className="font-mono tabular-nums text-[#F8FAFC] font-medium mt-0.5 block">
                  {options.length} Scenarios
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Target Impact</span>
                <span className="font-mono tabular-nums text-[#F8FAFC] font-medium mt-0.5 block">
                  {activeCase.estimatedImpactUsd === null
                    ? 'Not Provided (Unknown)'
                    : activeCase.estimatedImpactUsd === 0
                      ? '$0 (Supplied)'
                      : formatCurrencyCompact(activeCase.estimatedImpactUsd)}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isEvaluating && (
                <button
                  type="button"
                  onClick={handleCancelEvaluation}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#101827] hover:bg-slate-800 border border-slate-600 text-slate-200 rounded-md transition-colors cursor-pointer min-h-[38px]"
                >
                  <X className="w-3.5 h-3.5" />
                  Cancel
                </button>
              )}
              <button
                type="button"
                onClick={handleEvaluateWithAI}
                disabled={isEvaluating || options.length === 0 || retryRemainingSeconds > 0}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-700 disabled:text-slate-400 disabled:cursor-not-allowed text-[#F8FAFC] rounded-md transition-colors cursor-pointer min-h-[38px]"
              >
                {isEvaluating ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Evaluating Options…
                  </>
                ) : retryRemainingSeconds > 0 ? (
                  <>
                    <RotateCcw className="w-3.5 h-3.5" />
                    Retry in {retryRemainingSeconds}s
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    Evaluate Options with AI
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 relative min-h-[200px] lg:min-h-full bg-[#0B111D]">
          <SafeImage
            src={LATTICE_IMAGE}
            alt="Layered matte slate architectural plates representing structured business decision pathways"
            fallbackTitle="Decision Trade-Off Matrix"
            className="w-full h-full object-cover absolute inset-0"
          />
          <div
            className="absolute inset-0 bg-gradient-to-t from-[#0B111D]/80 via-transparent to-transparent"
            aria-hidden="true"
          />
        </div>
      </section>

      {/* Strategic Options Grid */}
      <section aria-labelledby="options-heading" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
          <div>
            <h2
              id="options-heading"
              className="font-display text-xl font-semibold text-[#F8FAFC]"
            >
              Strategic Options Matrix
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Click any option to inspect its assumptions, trade-offs, and initial execution steps.
            </p>
          </div>
          <span className="text-xs text-slate-400">
            Manual executive review · No automated scoring claims
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
          {options.map((opt) => {
            const isSelected = opt.id === activeOption?.id;
            const isConfirmed = opt.id === activeCase.selectedOptionId;
            const netValue = opt.projectedValueUsd - opt.estimatedCostUsd;

            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setCandidateId(opt.id)}
                className={`text-left flex flex-col justify-between p-5 rounded-lg border transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#243247] border-[#B91C1C]'
                    : 'bg-[#1E293B] border-slate-700/70 hover:border-slate-500'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs mb-2">
                    <span
                      className={`font-medium ${
                        isConfirmed
                          ? 'text-emerald-400'
                          : isSelected
                            ? 'text-[#EF4444]'
                            : 'text-slate-400'
                      }`}
                    >
                      {isConfirmed
                        ? 'Confirmed Option'
                        : isSelected
                          ? 'Selected for Review'
                          : 'Alternative'}
                    </span>
                    <span className="font-mono tabular-nums text-slate-400">
                      {opt.timeToValueWeeks} wks
                    </span>
                  </div>

                  <h3 className="font-display text-base font-semibold text-[#F8FAFC] leading-snug">
                    {opt.label}
                  </h3>
                  <p className="mt-2 text-xs text-slate-300 leading-relaxed">
                    {opt.summary}
                  </p>
                </div>

                <div className="mt-5 pt-4 border-t border-slate-700/60 space-y-2.5 text-xs">
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <div className="text-slate-400">Est. Cost</div>
                      <div className="font-mono tabular-nums font-medium text-[#F8FAFC] mt-0.5">
                        {formatCurrencyCompact(opt.estimatedCostUsd)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Net Gain</div>
                      <div className="font-mono tabular-nums font-medium text-[#F8FAFC] mt-0.5">
                        {formatCurrencyCompact(netValue)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Risk</div>
                      <div
                        className={`font-medium mt-0.5 ${
                          opt.riskExposure === 'High'
                            ? 'text-[#EF4444]'
                            : opt.riskExposure === 'Moderate'
                              ? 'text-amber-400'
                              : 'text-emerald-400'
                        }`}
                      >
                        {opt.riskExposure}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                    <span>Resource: {opt.resourceDemand}</span>
                    <span className="font-mono tabular-nums">Fit: {opt.strategicFit}/100</span>
                  </div>
                  {opt.estimatedCostUsd === 0 && opt.projectedValueUsd === 0 && (
                    <div className="text-[11px] text-amber-300/90">
                      Financial figures unestimated or $0 — confirm with Finance before approval.
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Value vs Cost Comparison + Active Option Detail */}
      {activeOption && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Financial Comparison Bars (5 cols) */}
          <section className="lg:col-span-5 bg-[#1E293B] border border-slate-700/70 rounded-lg p-6 space-y-5">
            <div>
              <h3 className="font-display text-base font-semibold text-[#F8FAFC]">
                Cost vs. Projected Value (Sample)
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                Relative annualized estimates across all options in this case.
              </p>
            </div>

            <div className="space-y-5">
              {options.map((opt) => {
                const valuePct = Math.round(
                  (opt.projectedValueUsd / maxFinancialValue) * 100
                );
                const costPct = Math.round(
                  (opt.estimatedCostUsd / maxFinancialValue) * 100
                );
                const focused = opt.id === activeOption.id;
                return (
                  <div
                    key={opt.id}
                    className={`space-y-2 pb-4 border-b border-slate-700/50 last:border-b-0 last:pb-0 ${
                      focused ? 'opacity-100' : 'opacity-70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-[#F8FAFC] truncate">
                        {opt.label.split(':')[0]}
                      </span>
                      <span className="font-mono tabular-nums text-slate-400 shrink-0">
                        {opt.timeToValueWeeks} wks
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center gap-3">
                        <span className="w-12 text-[11px] text-slate-400 shrink-0">
                          Value
                        </span>
                        <div className="flex-1 h-2 bg-[#101827] rounded overflow-hidden">
                          <div
                            className={`h-full rounded ${
                              focused ? 'bg-[#F8FAFC]' : 'bg-slate-400'
                            }`}
                            style={{ width: `${valuePct}%` }}
                          />
                        </div>
                        <span className="w-14 text-right font-mono tabular-nums text-[11px] text-[#F8FAFC] shrink-0">
                          {formatCurrencyCompact(opt.projectedValueUsd)}
                        </span>
                      </div>

                      <div className="flex items-center gap-3">
                        <span className="w-12 text-[11px] text-slate-400 shrink-0">
                          Cost
                        </span>
                        <div className="flex-1 h-2 bg-[#101827] rounded overflow-hidden">
                          <div
                            className="h-full rounded bg-[#B91C1C]"
                            style={{ width: `${costPct}%` }}
                          />
                        </div>
                        <span className="w-14 text-right font-mono tabular-nums text-[11px] text-slate-300 shrink-0">
                          {formatCurrencyCompact(opt.estimatedCostUsd)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Right: Deep Dive + Confirmation Form (7 cols) */}
          <section className="lg:col-span-7 bg-[#1E293B] border border-slate-700/70 rounded-lg divide-y divide-slate-700/60">
            <div className="p-6">
              <div className="text-xs text-slate-400 mb-1">
                Selected Option Detail
              </div>
              <h3 className="font-display text-lg font-semibold text-[#F8FAFC]">
                {activeOption.label}
              </h3>
              {activeOption.estimatedCostUsd === 0 && activeOption.projectedValueUsd === 0 && (
                <p className="mt-2 text-xs text-amber-300/90">
                  Financial figures are unestimated or $0 — verify actual cost and value with Finance before confirmation.
                </p>
              )}

              <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div>
                  <h4 className="text-xs font-medium text-slate-400 mb-2">
                    Key Assumptions to Verify
                  </h4>
                  <ul className="space-y-2 text-xs text-slate-300 leading-relaxed">
                    {activeOption.keyAssumptions.map((item) => (
                      <li key={item} className="pb-2 border-b border-slate-700/40 last:border-b-0 last:pb-0">
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <h4 className="text-xs font-medium text-slate-400 mb-2">
                    Trade-Offs & Constraints
                  </h4>
                  <ul className="space-y-2 text-xs text-slate-300 leading-relaxed">
                    {activeOption.tradeOffs.map((item) => (
                      <li key={item} className="pb-2 border-b border-slate-700/40 last:border-b-0 last:pb-0">
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <label
                  htmlFor="decision-rationale"
                  className="block text-xs font-medium text-slate-200 mb-2"
                >
                  Executive Decision Rationale
                </label>
                <textarea
                  id="decision-rationale"
                  rows={2}
                  value={rationale}
                  onChange={(e) => setRationale(e.target.value)}
                  placeholder="Record why this option aligns best with capital limits, timing, and risk appetite."
                  className="w-full bg-[#101827] border border-slate-700 rounded-md px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#B91C1C]"
                />
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={seedActions}
                  onChange={(e) => setSeedActions(e.target.checked)}
                  className="mt-0.5 accent-[#B91C1C]"
                />
                <span>
                  Create starter workstream items in Execution Dashboard from this
                  option&apos;s first actions ({activeOption.firstActions.length} items,
                  only if not already added).
                </span>
              </label>

              <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => onNavigate('execution')}
                  className="text-xs font-medium text-slate-300 hover:text-[#F8FAFC] underline underline-offset-4 cursor-pointer"
                >
                  Skip to Execution Dashboard
                </button>
                <button
                  type="button"
                  onClick={handleConfirm}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-[#B91C1C] hover:bg-[#991B1B] text-[#F8FAFC] rounded-md transition-colors cursor-pointer min-h-[42px]"
                >
                  {activeCase.selectedOptionId === activeOption.id ? (
                    <>
                      <Check className="w-4 h-4" />
                      Update Decision & Open Execution
                    </>
                  ) : (
                    <>
                      Confirm Decision
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* AI Decision Evaluation Draft Section (Never Auto-Saved or Auto-Confirmed) */}
      <div ref={aiPanelRef} className="scroll-mt-20 space-y-6">
        {evalState.status === 'loading' && (
          <section
            aria-live="polite"
            className="bg-[#1E293B] border border-[#2563EB]/50 rounded-lg p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3">
              <Loader2 className="w-5 h-5 text-[#93C5FD] animate-spin shrink-0 mt-0.5" />
              <div>
                <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                  Running AI Option Evaluation Draft…
                </h2>
                <p className="mt-1 text-xs text-slate-300 leading-relaxed">
                  Evaluating {options.length} scenarios against your submitted problem brief on the server.
                  Output will be displayed as an unapproved advisory draft only and will not modify or confirm your decision.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCancelEvaluation}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#101827] hover:bg-slate-800 border border-slate-600 text-slate-200 rounded-md cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
              Cancel Evaluation
            </button>
          </section>
        )}

        {evalState.status === 'error' && (
          <section
            role="alert"
            className="bg-[#1E293B] border border-[#B91C1C]/70 rounded-lg p-6 space-y-4"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-[#FCA5A5] shrink-0 mt-0.5" />
                <div>
                  <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                    AI Decision Evaluation Unavailable
                  </h2>
                  <p className="mt-1 text-sm text-slate-200">{evalState.error.message}</p>
                  <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
                    {getDecisionErrorGuidance(evalState.error)}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums text-slate-400">
                    <span>Code: {evalState.error.code}</span>
                    {evalState.error.status !== null && <span>HTTP {evalState.error.status}</span>}
                    {evalState.error.requestId && <span>Request ID: {evalState.error.requestId}</span>}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEvalState({ status: 'idle' })}
                className="text-xs text-slate-400 hover:text-[#F8FAFC] cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>

            {evalState.error.details.length > 0 && (
              <ul className="bg-[#101827] border border-slate-700/70 rounded-md p-3.5 space-y-1.5 text-xs text-slate-300">
                {evalState.error.details.map((issue, idx) => (
                  <li key={`${issue.field}-${idx}`}>
                    <span className="font-mono text-[#FCA5A5]">{issue.field}:</span>{' '}
                    {issue.message}
                  </li>
                ))}
              </ul>
            )}

            {evalState.error.code !== 'CLIENT_VALIDATION_FAILED' && (
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleEvaluateWithAI}
                  disabled={retryRemainingSeconds > 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-700 disabled:text-slate-400 disabled:cursor-not-allowed text-[#F8FAFC] rounded-md cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {retryRemainingSeconds > 0 ? `Retry (${retryRemainingSeconds}s)` : 'Retry Evaluation'}
                </button>
                <span className="text-[11px] text-slate-400">
                  No fallback or synthetic AI output has been generated.
                </span>
              </div>
            )}
          </section>
        )}

        {evalState.status === 'success' && (
          <section
            aria-labelledby="ai-decision-draft-heading"
            className="bg-[#1E293B] border border-[#2563EB]/60 rounded-lg overflow-hidden"
          >
          {/* Draft Banner & Metadata */}
          <div className="p-6 bg-[#101827]/70 border-b border-slate-700/70 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium mb-2">
                  <span className="text-amber-300 border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 rounded">
                    Unapproved Draft · Not Saved · Not Confirmed
                  </span>
                  <span className="text-emerald-300 border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 rounded">
                    Verified Input
                  </span>
                  <span className="text-amber-300 border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 rounded">
                    AI Hypothesis (Unverified)
                  </span>
                  <span className="text-sky-300 border border-sky-500/40 bg-sky-500/10 px-2 py-0.5 rounded">
                    Suggested Addition
                  </span>
                </div>
                <h2
                  id="ai-decision-draft-heading"
                  className="font-display text-lg font-semibold text-[#F8FAFC]"
                >
                  AI-Assisted Decision Evaluation Draft
                </h2>
                <p className="mt-1 text-xs text-slate-300 leading-relaxed max-w-3xl">
                  This evaluation is advisory only. It never alters your financial calculations,
                  never saves to local storage, and never confirms a decision on your behalf.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEvalState({ status: 'idle' })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1E293B] hover:bg-slate-700 border border-slate-600 text-slate-200 rounded-md cursor-pointer shrink-0 self-start"
              >
                <X className="w-3.5 h-3.5" />
                Dismiss Draft
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[11px] pt-3 border-t border-slate-700/60">
              <div>
                <span className="text-slate-400 block">Request ID</span>
                <span className="font-mono text-slate-200 break-all">
                  {evalState.data.analysisMeta.requestId}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Model</span>
                <span className="font-mono text-slate-200">
                  {evalState.data.analysisMeta.model} (
                  {evalState.data.analysisMeta.modelAvailabilityStatus === 'provisional'
                    ? 'Provisional'
                    : 'Verified'}
                  )
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Generated</span>
                <span className="font-mono tabular-nums text-slate-200">
                  {evalState.data.analysisMeta.timestamp}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block">Input Completeness</span>
                <span className="text-slate-200 capitalize">
                  {evalState.data.analysisMeta.inputCompleteness.level} —{' '}
                  {evalState.data.analysisMeta.inputCompleteness.basis}
                </span>
              </div>
            </div>

            <div className="space-y-1 text-[11px] text-slate-400">
              <p>{evalState.data.analysisMeta.inputCompleteness.meaningNote}</p>
              <p>{evalState.data.analysisMeta.evidenceAccessNote}</p>
              {evalState.omittedStakeholdersCount > 0 && (
                <p className="text-amber-300/90">
                  {evalState.omittedStakeholdersCount} stakeholder{' '}
                  {evalState.omittedStakeholdersCount === 1 ? 'entry was' : 'entries were'} omitted
                  because they matched the case owner name.
                </p>
              )}
            </div>
          </div>

          <div className="p-6 space-y-8">
            {/* Verified Inputs Summary */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                  Verified Deterministic Inputs
                </h3>
                <span className="text-[11px] font-medium text-emerald-300">
                  Verified Input
                </span>
              </div>
              <div className="bg-[#101827] border border-emerald-500/30 rounded-md p-4 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div>
                    <span className="text-slate-400 block">Problem Title</span>
                    <span className="text-[#F8FAFC] font-medium">
                      {evalState.data.verifiedInputs.problemTitle}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Supplied Target Impact</span>
                    <span className="font-mono tabular-nums text-[#F8FAFC]">
                      {formatImpactStatusLabel(
                        evalState.data.verifiedInputs.impactValueStatus,
                        evalState.data.verifiedInputs.suppliedImpactUsd
                      )}
                    </span>
                  </div>
                  <div className="md:col-span-2">
                    <span className="text-slate-400 block">Desired Outcome</span>
                    <span className="text-slate-200">
                      {evalState.data.verifiedInputs.desiredOutcome}
                    </span>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-t border-slate-700/70">
                    <thead>
                      <tr className="text-slate-400 border-b border-slate-700/60">
                        <th className="py-2 pr-3 font-medium">Option</th>
                        <th className="py-2 pr-3 font-medium">Cost</th>
                        <th className="py-2 pr-3 font-medium">Value</th>
                        <th className="py-2 pr-3 font-medium">Net Value</th>
                        <th className="py-2 pr-3 font-medium">Weeks</th>
                        <th className="py-2 font-medium">Fit / Risk / Resource</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {evalState.data.verifiedInputs.options.map((vo) => (
                        <tr key={vo.optionId} className="text-slate-200">
                          <td className="py-2 pr-3 font-medium text-[#F8FAFC]">
                            {vo.label}
                            {vo.financialEstimateStatus === 'unestimated_or_zero' && (
                              <span className="block text-[11px] font-normal text-amber-300/90">
                                Unestimated or $0
                              </span>
                            )}
                          </td>
                          <td className="py-2 pr-3 font-mono tabular-nums">
                            {formatCurrencyCompact(vo.estimatedCostUsd)}
                          </td>
                          <td className="py-2 pr-3 font-mono tabular-nums">
                            {formatCurrencyCompact(vo.projectedValueUsd)}
                          </td>
                          <td className="py-2 pr-3 font-mono tabular-nums">
                            {formatCurrencyCompact(vo.netValueUsd)}
                          </td>
                          <td className="py-2 pr-3 font-mono tabular-nums">{vo.timeToValueWeeks}</td>
                          <td className="py-2 text-slate-300">
                            {vo.strategicFit}/100 · {vo.riskExposure} · {vo.resourceDemand}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Problem Alignment */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                  Problem & Outcome Alignment
                </h3>
                <span className="text-[11px] font-medium text-amber-300">
                  AI Hypothesis (Unverified)
                </span>
              </div>
              <p className="bg-[#101827] border border-amber-500/30 rounded-md p-4 text-xs text-slate-200 leading-relaxed">
                {evalState.data.problemAlignment.note}
              </p>
            </div>

            {/* Per-Option AI Evaluations */}
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                  Scenario-by-Scenario Evaluation
                </h3>
                <span className="text-[11px] font-medium text-amber-300">
                  AI Hypothesis (Unverified)
                </span>
              </div>

              <div className="space-y-4">
                {evalState.data.optionEvaluations.map((ev) => (
                  <article
                    key={ev.optionId}
                    className="bg-[#101827] border border-slate-700/80 rounded-md p-5 space-y-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800">
                      <h4 className="font-display text-sm font-semibold text-[#F8FAFC]">
                        {ev.optionLabel}
                      </h4>
                      <span
                        className={`text-[11px] font-medium px-2 py-0.5 rounded border capitalize ${complexityBadgeClasses(
                          ev.implementationComplexity
                        )}`}
                      >
                        Complexity: {ev.implementationComplexity}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                      <div>
                        <h5 className="font-medium text-emerald-300 mb-1.5">Advantages</h5>
                        <ul className="space-y-1 text-slate-300 list-disc list-inside">
                          {ev.advantages.map((item, idx) => (
                            <li key={idx}>{item}</li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <h5 className="font-medium text-[#FCA5A5] mb-1.5">Disadvantages</h5>
                        <ul className="space-y-1 text-slate-300 list-disc list-inside">
                          {ev.disadvantages.map((item, idx) => (
                            <li key={idx}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs pt-2 border-t border-slate-800">
                      <div>
                        <h5 className="font-medium text-slate-300 mb-1">Financial Considerations</h5>
                        <p className="text-slate-400 leading-relaxed">{ev.financialConsiderations}</p>
                      </div>
                      <div>
                        <h5 className="font-medium text-slate-300 mb-1">Operational Considerations</h5>
                        <p className="text-slate-400 leading-relaxed">{ev.operationalConsiderations}</p>
                      </div>
                      <div>
                        <h5 className="font-medium text-slate-300 mb-1">Strategic Alignment</h5>
                        <p className="text-slate-400 leading-relaxed">{ev.strategicAlignment}</p>
                      </div>
                    </div>

                    <div className="text-xs text-slate-400">
                      <span className="font-medium text-slate-300">Complexity Rationale: </span>
                      {ev.complexityRationale}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs pt-2 border-t border-slate-800">
                      <div>
                        <h5 className="font-medium text-amber-300 mb-1.5">Risks</h5>
                        <ul className="space-y-1 text-slate-300 list-disc list-inside">
                          {ev.risks.map((item, idx) => (
                            <li key={idx}>{item}</li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <h5 className="font-medium text-slate-300 mb-1.5">Dependencies</h5>
                        <ul className="space-y-1 text-slate-300 list-disc list-inside">
                          {ev.dependencies.map((item, idx) => (
                            <li key={idx}>{item}</li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <h5 className="font-medium text-slate-300 mb-1.5">Assumptions to Verify</h5>
                        <ul className="space-y-1 text-slate-300 list-disc list-inside">
                          {ev.assumptionsToVerify.map((item, idx) => (
                            <li key={idx}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </div>

            {/* Cross-Option Trade-Offs */}
            {evalState.data.crossOptionTradeOffs.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                    Cross-Option Trade-Offs
                  </h3>
                  <span className="text-[11px] font-medium text-amber-300">
                    AI Hypothesis (Unverified)
                  </span>
                </div>
                <ul className="bg-[#101827] border border-amber-500/30 rounded-md p-4 space-y-2 text-xs text-slate-200 list-disc list-inside">
                  {evalState.data.crossOptionTradeOffs.map((item, idx) => (
                    <li key={idx}>{item.description}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Missing Evidence & Clarifying Questions */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                    Missing Evidence to Gather
                  </h3>
                  <span className="text-[11px] font-medium text-sky-300">
                    Suggested Addition
                  </span>
                </div>
                <ul className="bg-[#101827] border border-sky-500/30 rounded-md p-4 space-y-3 text-xs">
                  {evalState.data.missingEvidence.map((item, idx) => (
                    <li key={idx} className="pb-2.5 border-b border-slate-800 last:border-b-0 last:pb-0">
                      <div className="text-[#F8FAFC] font-medium">{item.gap}</div>
                      <div className="text-slate-400 mt-0.5">{item.whyItMatters}</div>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                    Clarifying Questions
                  </h3>
                  <span className="text-[11px] font-medium text-sky-300">
                    Suggested Addition
                  </span>
                </div>
                <ul className="bg-[#101827] border border-sky-500/30 rounded-md p-4 space-y-3 text-xs">
                  {evalState.data.clarifyingQuestions.map((item, idx) => (
                    <li key={idx} className="pb-2.5 border-b border-slate-800 last:border-b-0 last:pb-0">
                      <div className="text-[#F8FAFC] font-medium">{item.question}</div>
                      <div className="text-slate-400 mt-0.5">{item.purpose}</div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Limitations & Advisory Notice */}
            <div className="bg-[#101827] border border-slate-700/70 rounded-md p-4 space-y-2">
              <h3 className="font-display text-xs font-semibold text-slate-200 uppercase tracking-wide">
                Limitations & Non-Approval Notice
              </h3>
              <ul className="space-y-1.5 text-xs text-slate-400 list-disc list-inside">
                {evalState.data.limitations.map((lim, idx) => (
                  <li key={idx}>{lim}</li>
                ))}
              </ul>
            </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

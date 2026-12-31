import { useState, useEffect, useRef } from 'react';
import { ArrowRight, Edit3, Check, X, Sparkles, Loader2, RotateCcw } from 'lucide-react';
import { BusinessCase, PageId, UrgencyLevel } from '../types/hanozen';
import { formatCurrencyCompact } from '../data/sampleData';
import { analyzeBusinessCaseWithBrain, buildBrainRequestFromCase } from '../lib/brainApi';
import type {
  BrainAnalysisResponse,
  BrainApiResultFailure,
  BrainSourceField,
  InputCompletenessLevel,
  OutcomeClarityLevel,
} from '../types/brain';

const SOURCE_FIELD_LABELS: Record<BrainSourceField, string> = {
  title: 'Case Title',
  businessUnit: 'Business Unit',
  urgency: 'Urgency',
  targetHorizon: 'Target Horizon',
  estimatedImpactUsd: 'Estimated Annual Impact (USD)',
  summaryStatement: 'Executive Summary',
  backgroundContext: 'Operational Context',
  desiredOutcome: 'Desired Outcome',
  constraints: 'Operating Constraints',
  stakeholders: 'Stakeholder Roles',
  evidenceSources: 'Reference Sources',
};

const COMPLETENESS_LEVEL_LABELS: Record<InputCompletenessLevel, string> = {
  low: 'Low',
  moderate: 'Moderate',
  high: 'High',
};

const OUTCOME_CLARITY_LABELS: Record<OutcomeClarityLevel, string> = {
  clear: 'Clear',
  partially_clear: 'Partially Clear',
  unclear: 'Unclear',
};

function formatIssueFieldLabel(field: string): string {
  if (field.startsWith('problem.')) {
    const key = field.slice('problem.'.length);
    if (key in SOURCE_FIELD_LABELS) {
      return SOURCE_FIELD_LABELS[key as BrainSourceField];
    }
  }
  return field;
}

type BrainPanelState =
  | { status: 'idle' }
  | { status: 'loading'; caseId: string }
  | {
      status: 'success';
      caseId: string;
      data: BrainAnalysisResponse;
      omittedStakeholdersCount: number;
    }
  | {
      status: 'error';
      caseId: string;
      error: BrainApiResultFailure;
      omittedStakeholdersCount: number;
    };

function formatOmittedStakeholderNotice(count: number): string {
  const noun = count === 1 ? 'entry was' : 'entries were';
  return `${count} executive owner ${noun} excluded from stakeholders before sending for privacy; provide functional roles only.`;
}

interface ProblemSummaryPageProps {
  activeCase: BusinessCase;
  cases: BusinessCase[];
  onSelectCase: (caseId: string) => void;
  onUpdateCase: (caseId: string, patch: Partial<BusinessCase>) => void;
  onNavigate: (page: PageId) => void;
}

export function ProblemSummaryPage({
  activeCase,
  cases,
  onSelectCase,
  onUpdateCase,
  onNavigate,
}: ProblemSummaryPageProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [draftSummary, setDraftSummary] = useState(activeCase.summaryStatement);
  const [draftContext, setDraftContext] = useState(activeCase.backgroundContext);
  const [draftOutcome, setDraftOutcome] = useState(activeCase.desiredOutcome);
  const [draftUrgency, setDraftUrgency] = useState<UrgencyLevel>(activeCase.urgency);
  const [analysisState, setAnalysisState] = useState<BrainPanelState>({ status: 'idle' });
  const [retryRemainingSeconds, setRetryRemainingSeconds] = useState(0);

  const abortControllerRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);
  const retryTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const retryDeadlineMsRef = useRef<number | null>(null);
  const attemptIdRef = useRef(0);
  const activeCaseIdRef = useRef(activeCase.id);
  const aiPanelRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (analysisState.status === 'loading' || analysisState.status === 'error' || analysisState.status === 'success') {
      aiPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [analysisState.status]);

  const clearRetryCountdown = () => {
    if (retryTimerRef.current !== null) {
      clearInterval(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    retryDeadlineMsRef.current = null;
    setRetryRemainingSeconds(0);
  };

  const startRetryCountdown = (seconds: number | null) => {
    clearRetryCountdown();
    if (seconds === null || seconds <= 0) {
      return;
    }
    const deadlineMs = Date.now() + seconds * 1000;
    retryDeadlineMsRef.current = deadlineMs;
    setRetryRemainingSeconds(Math.ceil(seconds));
    retryTimerRef.current = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000));
      setRetryRemainingSeconds(remaining);
      if (remaining <= 0 && retryTimerRef.current !== null) {
        clearInterval(retryTimerRef.current);
        retryTimerRef.current = null;
        retryDeadlineMsRef.current = null;
      }
    }, 1000);
  };

  useEffect(() => {
    setDraftSummary(activeCase.summaryStatement);
    setDraftContext(activeCase.backgroundContext);
    setDraftOutcome(activeCase.desiredOutcome);
    setDraftUrgency(activeCase.urgency);
    setIsEditing(false);
  }, [activeCase.id, activeCase.summaryStatement, activeCase.backgroundContext, activeCase.desiredOutcome, activeCase.urgency]);

  useEffect(() => {
    activeCaseIdRef.current = activeCase.id;
    attemptIdRef.current += 1;
    inFlightRef.current = false;
    clearRetryCountdown();
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setAnalysisState({ status: 'idle' });
  }, [activeCase.id]);

  useEffect(() => {
    return () => {
      attemptIdRef.current += 1;
      inFlightRef.current = false;
      if (retryTimerRef.current !== null) {
        clearInterval(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      retryDeadlineMsRef.current = null;
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
        abortControllerRef.current = null;
      }
    };
  }, []);

  const handleSave = () => {
    onUpdateCase(activeCase.id, {
      summaryStatement: draftSummary.trim() || activeCase.summaryStatement,
      backgroundContext: draftContext.trim() || activeCase.backgroundContext,
      desiredOutcome: draftOutcome.trim() || activeCase.desiredOutcome,
      urgency: draftUrgency,
    });
    setIsEditing(false);
  };

  const handleCancelAnalysis = () => {
    attemptIdRef.current += 1;
    inFlightRef.current = false;
    clearRetryCountdown();
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setAnalysisState({ status: 'idle' });
  };

  const handleAnalyzeBrief = async () => {
    if (
      inFlightRef.current ||
      analysisState.status === 'loading' ||
      isEditing ||
      (retryDeadlineMsRef.current !== null && retryDeadlineMsRef.current > Date.now())
    ) {
      return;
    }

    inFlightRef.current = true;
    clearRetryCountdown();

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    const attemptId = attemptIdRef.current + 1;
    attemptIdRef.current = attemptId;
    const requestedCaseId = activeCase.id;

    // Build once and pass the validated result directly to avoid redundant construction.
    const prepared = buildBrainRequestFromCase(activeCase);
    const omittedStakeholdersCount = prepared.ok ? prepared.omittedStakeholdersCount : 0;

    setAnalysisState({ status: 'loading', caseId: requestedCaseId });

    try {
      const result = await analyzeBusinessCaseWithBrain(activeCase, {
        signal: controller.signal,
        prepared,
      });

      if (
        attemptId !== attemptIdRef.current ||
        requestedCaseId !== activeCaseIdRef.current
      ) {
        return;
      }

      if (result.ok) {
        if (result.data.analysisMeta.caseId !== requestedCaseId) {
          setAnalysisState({
            status: 'error',
            caseId: requestedCaseId,
            error: {
              ok: false,
              status: 200,
              code: 'INVALID_SERVER_RESPONSE',
              message: 'Returned analysis did not match the active business case.',
              requestId: result.data.analysisMeta.requestId,
              retryable: true,
              retryAfterSeconds: null,
              details: [],
            },
            omittedStakeholdersCount,
          });
          return;
        }
        setAnalysisState({
          status: 'success',
          caseId: requestedCaseId,
          data: result.data,
          omittedStakeholdersCount: result.omittedStakeholdersCount,
        });
        return;
      }

      if (result.code === 'REQUEST_CANCELLED') {
        setAnalysisState({
          status: 'error',
          caseId: requestedCaseId,
          error: {
            ...result,
            message: 'Analysis request was interrupted before completion. Please try again.',
            retryable: true,
          },
          omittedStakeholdersCount,
        });
        return;
      }

      if (result.retryable && result.retryAfterSeconds !== null && result.retryAfterSeconds > 0) {
        startRetryCountdown(result.retryAfterSeconds);
      }

      setAnalysisState({
        status: 'error',
        caseId: requestedCaseId,
        error: result,
        omittedStakeholdersCount,
      });
    } catch {
      if (
        attemptId !== attemptIdRef.current ||
        requestedCaseId !== activeCaseIdRef.current
      ) {
        return;
      }
      setAnalysisState({
        status: 'error',
        caseId: requestedCaseId,
        error: {
          ok: false,
          status: null,
          code: 'NETWORK_ERROR',
          message: 'An unexpected error occurred while requesting brief analysis. Please try again.',
          requestId: null,
          retryable: true,
          retryAfterSeconds: null,
          details: [],
        },
        omittedStakeholdersCount,
      });
    } finally {
      if (attemptId === attemptIdRef.current) {
        inFlightRef.current = false;
        abortControllerRef.current = null;
      }
    }
  };

  const isAnalyzeDisabled =
    isEditing || analysisState.status === 'loading' || retryRemainingSeconds > 0;

  return (
    <div className="space-y-6">
      {/* Header & Case Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-800 pb-5">
        <div className="max-w-3xl">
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
            <span>{activeCase.businessUnit}</span>
            <span aria-hidden="true">·</span>
            <span>Submitted {activeCase.submittedDate}</span>
            <span aria-hidden="true">·</span>
            <span>
              {activeCase.isUserCreated ? 'Saved Locally' : 'Sample Data'}
            </span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F8FAFC] text-balance leading-tight">
            {activeCase.title}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {!isEditing ? (
            <button
              type="button"
              onClick={() => setIsEditing(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-200 bg-[#1E293B] hover:bg-slate-700 border border-slate-700 rounded-md transition-colors cursor-pointer min-h-[40px]"
            >
              <Edit3 className="w-3.5 h-3.5" strokeWidth={1.75} />
              Edit Brief
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#16A34A] hover:bg-[#15803D] text-[#F8FAFC] rounded-md cursor-pointer min-h-[40px]"
              >
                <Check className="w-3.5 h-3.5" />
                Save Changes
              </button>
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-300 hover:text-[#F8FAFC] cursor-pointer min-h-[40px]"
              >
                <X className="w-3.5 h-3.5" />
                Cancel
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleAnalyzeBrief}
            disabled={isAnalyzeDisabled}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-200 bg-[#1E293B] hover:bg-slate-700 disabled:opacity-60 disabled:cursor-not-allowed border border-slate-700 rounded-md transition-colors cursor-pointer min-h-[40px]"
          >
            {analysisState.status === 'loading' ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.75} />
                Analyzing…
              </>
            ) : retryRemainingSeconds > 0 ? (
              <>
                <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
                Retry in {retryRemainingSeconds}s
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" strokeWidth={1.75} />
                Analyze Brief
              </>
            )}
          </button>

          {analysisState.status === 'loading' && (
            <button
              type="button"
              onClick={handleCancelAnalysis}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-300 hover:text-[#F8FAFC] cursor-pointer min-h-[40px]"
            >
              <X className="w-3.5 h-3.5" />
              Cancel
            </button>
          )}

          <button
            type="button"
            onClick={() => onNavigate('decision-intelligence')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium bg-[#B91C1C] hover:bg-[#991B1B] text-[#F8FAFC] rounded-md transition-colors cursor-pointer min-h-[40px]"
          >
            Compare Decisions
            <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>
      </div>

      {/* Case Switcher Tabs */}
      <div
        className="flex items-center gap-1 overflow-x-auto pb-1"
        role="tablist"
        aria-label="Switch active business case"
      >
        {cases.map((c) => {
          const active = c.id === activeCase.id;
          return (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelectCase(c.id)}
              className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-[#1E293B] text-[#F8FAFC] border border-slate-600'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <span className="font-mono tabular-nums mr-1.5">{c.code}</span>
              {c.title.length > 34 ? `${c.title.slice(0, 34)}…` : c.title}
            </button>
          );
        })}
      </div>

      {/* Two-Column Executive Brief Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Left: Narrative Brief (2 cols) */}
        <div className="lg:col-span-2 bg-[#1E293B] border border-slate-700/70 rounded-lg divide-y divide-slate-700/60">
          <div className="p-6">
            <h2 className="text-xs font-medium text-slate-400 mb-2">
              01. Executive Summary
            </h2>
            {isEditing ? (
              <textarea
                rows={3}
                value={draftSummary}
                onChange={(e) => setDraftSummary(e.target.value)}
                aria-label="Edit executive summary"
                className="w-full bg-[#101827] border border-slate-600 rounded-md px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]"
              />
            ) : (
              <p className="text-base sm:text-lg text-[#F8FAFC] font-medium leading-relaxed">
                {activeCase.summaryStatement}
              </p>
            )}
          </div>

          <div className="p-6">
            <h2 className="text-xs font-medium text-slate-400 mb-2">
              02. Operational Context & Root Drivers
            </h2>
            {isEditing ? (
              <textarea
                rows={4}
                value={draftContext}
                onChange={(e) => setDraftContext(e.target.value)}
                aria-label="Edit operational context"
                className="w-full bg-[#101827] border border-slate-600 rounded-md px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]"
              />
            ) : (
              <p className="text-sm text-slate-300 leading-relaxed max-w-[68ch]">
                {activeCase.backgroundContext}
              </p>
            )}
          </div>

          <div className="p-6">
            <h2 className="text-xs font-medium text-slate-400 mb-2">
              03. Desired Measurable Outcome
            </h2>
            {isEditing ? (
              <textarea
                rows={2}
                value={draftOutcome}
                onChange={(e) => setDraftOutcome(e.target.value)}
                aria-label="Edit desired outcome"
                className="w-full bg-[#101827] border border-slate-600 rounded-md px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]"
              />
            ) : (
              <p className="text-sm text-slate-200 leading-relaxed max-w-[68ch]">
                {activeCase.desiredOutcome}
              </p>
            )}
          </div>

          <div className="p-6">
            <h2 className="text-xs font-medium text-slate-400 mb-3">
              04. Reference Inputs & Evidence
            </h2>
            <ul className="space-y-2 text-sm text-slate-300">
              {activeCase.evidenceSources.map((src, idx) => (
                <li
                  key={src}
                  className="flex items-start gap-3 py-1.5 border-b border-slate-700/40 last:border-b-0"
                >
                  <span className="font-mono tabular-nums text-xs text-slate-500 mt-0.5">
                    0{idx + 1}
                  </span>
                  <span>{src}</span>
                </li>
              ))}
            </ul>
            <p className="mt-4 text-xs text-slate-400">
              Note: This view structures your entered facts for executive review. Optional
              AI-assisted Brain analysis is user-triggered via Analyze Brief and remains an
              unapproved draft in temporary memory until you review it.
            </p>
          </div>
        </div>

        {/* Right: Structured Governance Profile */}
        <aside className="bg-[#1E293B] border border-slate-700/70 rounded-lg divide-y divide-slate-700/60">
          <div className="p-5 grid grid-cols-2 gap-4">
            <div>
              <div className="text-xs text-slate-400">Est. Annual Impact</div>
              <div className="mt-1 font-mono tabular-nums text-xl font-semibold text-[#F8FAFC]">
                {formatCurrencyCompact(activeCase.estimatedImpactUsd)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Urgency</div>
              {isEditing ? (
                <select
                  value={draftUrgency}
                  onChange={(e) => setDraftUrgency(e.target.value as UrgencyLevel)}
                  aria-label="Edit urgency"
                  className="mt-1 w-full bg-[#101827] border border-slate-600 rounded px-2 py-1 text-xs text-[#F8FAFC]"
                >
                  <option value="Moderate">Moderate</option>
                  <option value="High">High</option>
                  <option value="Critical">Critical</option>
                </select>
              ) : (
                <div
                  className={`mt-1 text-base font-semibold ${
                    activeCase.urgency === 'Critical'
                      ? 'text-[#EF4444]'
                      : activeCase.urgency === 'High'
                        ? 'text-amber-400'
                        : 'text-slate-200'
                  }`}
                >
                  {activeCase.urgency}
                </div>
              )}
            </div>
          </div>

          <div className="p-5 space-y-3 text-sm">
            <div>
              <div className="text-xs text-slate-400">Executive Owner</div>
              <div className="mt-0.5 text-[#F8FAFC] font-medium">
                {activeCase.owner}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Target Horizon</div>
              <div className="mt-0.5 text-slate-200">{activeCase.targetHorizon}</div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Workflow Stage</div>
              <div className="mt-0.5 text-slate-200">{activeCase.currentStage}</div>
            </div>
          </div>

          <div className="p-5">
            <h3 className="text-xs font-medium text-slate-400 mb-3">
              Operating Constraints
            </h3>
            <ul className="space-y-2.5 text-xs text-slate-300 leading-relaxed">
              {activeCase.constraints.map((item) => (
                <li key={item} className="pb-2 border-b border-slate-700/40 last:border-b-0 last:pb-0">
                  {item}
                </li>
              ))}
            </ul>
          </div>

          <div className="p-5">
            <h3 className="text-xs font-medium text-slate-400 mb-3">
              Stakeholders
            </h3>
            <div className="text-xs text-slate-300 leading-relaxed">
              {activeCase.stakeholders.join(' · ')}
            </div>
          </div>
        </aside>
      </div>

      {/* Temporary Unapproved Analysis Draft (Component State Only — Never Auto-Saved) */}
      {analysisState.status === 'loading' && analysisState.caseId === activeCase.id && (
        <section
          ref={aiPanelRef}
          aria-live="polite"
          className="scroll-mt-20 bg-[#1E293B] border border-slate-700/70 rounded-lg p-6 flex items-center justify-between gap-4"
        >
          <div className="flex items-center gap-3 text-sm text-slate-200">
            <Loader2 className="w-4 h-4 animate-spin text-slate-300 shrink-0" />
            <span>Requesting advisory draft analysis for {activeCase.code}…</span>
          </div>
          <button
            type="button"
            onClick={handleCancelAnalysis}
            className="text-xs font-medium text-slate-300 hover:text-[#F8FAFC] cursor-pointer shrink-0"
          >
            Cancel
          </button>
        </section>
      )}

      {analysisState.status === 'error' && analysisState.caseId === activeCase.id && (
        <section
          ref={aiPanelRef}
          role="alert"
          className="scroll-mt-20 bg-[#B91C1C]/15 border border-[#B91C1C]/70 rounded-lg p-5 space-y-3"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-[#FCA5A5]">
                Analysis Request Failed
              </h2>
              <p className="text-sm text-slate-200">
                {analysisState.error.message}
              </p>
              {analysisState.error.code === 'GEMINI_NOT_CONFIGURED' && (
                <p className="text-xs text-amber-300/90">
                  Ask your administrator to verify server-side AI configuration before retrying.
                </p>
              )}
              {analysisState.error.code === 'AI_INVALID_OUTPUT' && (
                <p className="text-xs text-slate-300">
                  The draft was rejected by grounding or schema safety checks. Retrying may produce a valid draft.
                </p>
              )}
              {retryRemainingSeconds > 0 ? (
                <p className="text-xs text-slate-300">
                  Retry available in {retryRemainingSeconds} second{retryRemainingSeconds === 1 ? '' : 's'}.
                </p>
              ) : (
                analysisState.error.retryAfterSeconds !== null && analysisState.error.retryAfterSeconds > 0 && (
                  <p className="text-xs text-slate-300">
                    Recommended wait elapsed. You may retry now.
                  </p>
                )
              )}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono text-slate-400">
                <span>Code: {analysisState.error.code}</span>
                {analysisState.error.status !== null && <span>HTTP {analysisState.error.status}</span>}
                {analysisState.error.requestId && <span>Request ID: {analysisState.error.requestId}</span>}
              </div>
              {analysisState.omittedStakeholdersCount > 0 && (
                <p className="text-xs text-amber-300">
                  {formatOmittedStakeholderNotice(analysisState.omittedStakeholdersCount)}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {analysisState.error.code !== 'CLIENT_VALIDATION_FAILED' && (
                <button
                  type="button"
                  onClick={handleAnalyzeBrief}
                  disabled={isAnalyzeDisabled}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1E293B] hover:bg-slate-700 disabled:opacity-60 disabled:cursor-not-allowed border border-slate-600 text-[#F8FAFC] rounded-md cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {retryRemainingSeconds > 0 ? `Retry (${retryRemainingSeconds}s)` : 'Retry'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  clearRetryCountdown();
                  setAnalysisState({ status: 'idle' });
                }}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:text-[#F8FAFC] cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          </div>

          {analysisState.error.details.length > 0 && (
            <ul className="space-y-1 text-xs text-[#FCA5A5] border-t border-[#B91C1C]/40 pt-3">
              {analysisState.error.details.map((issue, idx) => (
                <li key={`${issue.field}-${idx}`}>
                  <span className="font-medium">{formatIssueFieldLabel(issue.field)}</span>: {issue.message}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {analysisState.status === 'success' && analysisState.caseId === activeCase.id && (
        <section
          ref={aiPanelRef}
          aria-label="Unapproved analysis draft"
          className="scroll-mt-20 bg-[#1E293B] border border-slate-600 rounded-lg divide-y divide-slate-700/60"
        >
          <div className="p-6 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                <span className="font-semibold text-amber-400">
                  Unapproved Draft · Not Saved
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{analysisState.data.analysisMeta.requestId}</span>
                <span aria-hidden="true">·</span>
                <span>
                  Model: {analysisState.data.analysisMeta.model} (
                  {analysisState.data.analysisMeta.modelAvailabilityStatus === 'provisional'
                    ? 'Provisional'
                    : 'Verified'}
                  )
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {analysisState.data.analysisMeta.timestamp}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Input completeness: {COMPLETENESS_LEVEL_LABELS[analysisState.data.analysisMeta.inputCompleteness.level]}
                </span>
              </div>
              <h2 className="font-display text-lg font-bold text-[#F8FAFC]">
                Advisory Analysis Draft
              </h2>
              <p className="text-xs text-slate-300 leading-relaxed max-w-3xl">
                {analysisState.data.analysisMeta.inputCompleteness.basis}{' '}
                ({analysisState.data.analysisMeta.inputCompleteness.meaningNote})
              </p>
              <p className="text-xs text-slate-400">
                {analysisState.data.analysisMeta.evidenceAccessNote}
              </p>
              <div className="flex flex-wrap items-center gap-4 pt-1 text-[11px] font-medium">
                <span className="text-emerald-400">Verified Input</span>
                <span className="text-amber-400">AI Hypothesis (Unverified)</span>
                <span className="text-sky-400">Suggested Addition</span>
              </div>
              {analysisState.omittedStakeholdersCount > 0 && (
                <p className="text-xs text-amber-300">
                  {formatOmittedStakeholderNotice(analysisState.omittedStakeholdersCount)}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setAnalysisState({ status: 'idle' })}
              className="px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-[#F8FAFC] bg-[#101827] border border-slate-700 rounded-md cursor-pointer shrink-0"
            >
              Dismiss Draft
            </button>
          </div>

          {/* Verified Inputs & Problem Framing Note */}
          <div className="p-6 space-y-4">
            <h3 className="text-xs font-medium text-slate-400">
              Verified Inputs (Copied from Request · Not AI-Generated)
            </h3>
            {analysisState.data.verifiedInputs.length === 0 ? (
              <p className="text-xs text-slate-400">No verified inputs listed.</p>
            ) : (
              <ul className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                {analysisState.data.verifiedInputs.map((item, idx) => (
                  <li
                    key={`${item.sourceField}-${idx}`}
                    className="bg-[#101827] border border-slate-700/70 rounded-md p-3 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-emerald-400 font-medium">Verified Input</span>
                      <span className="text-[11px] text-slate-400">
                        {SOURCE_FIELD_LABELS[item.sourceField]}
                      </span>
                    </div>
                    <p className="text-slate-200 leading-relaxed break-words">{item.value}</p>
                  </li>
                ))}
              </ul>
            )}
            {analysisState.data.problemFraming.framingNote && (
              <div className="bg-[#101827] border border-slate-700/70 rounded-md p-3.5 text-xs space-y-1">
                <div className="text-sky-400 font-medium">
                  Suggested Addition · Problem Framing Note
                </div>
                <p className="text-slate-200 leading-relaxed">
                  {analysisState.data.problemFraming.framingNote.text}
                </p>
              </div>
            )}
          </div>

          {/* Root Cause Analysis & Business Impact Review */}
          <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-4">
              <div className="space-y-2">
                <h3 className="text-xs font-medium text-slate-400">
                  Root Cause · Stated Causes (Verified Input)
                </h3>
                {analysisState.data.rootCauseAnalysis.statedCauses.length === 0 ? (
                  <p className="text-xs text-slate-400">No stated causes extracted.</p>
                ) : (
                  <ul className="space-y-2">
                    {analysisState.data.rootCauseAnalysis.statedCauses.map((item, idx) => (
                      <li
                        key={`${item.sourceField}-${idx}`}
                        className="bg-[#101827] border border-slate-700/70 rounded-md p-3 text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-emerald-400 font-medium">Verified Input</span>
                          <span className="text-[11px] text-slate-400">
                            {SOURCE_FIELD_LABELS[item.sourceField]}
                          </span>
                        </div>
                        <p className="text-slate-200 leading-relaxed">{item.statement}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-medium text-slate-400">
                  Root Cause · AI Hypotheses (Unverified)
                </h3>
                {analysisState.data.rootCauseAnalysis.aiHypotheses.length === 0 ? (
                  <p className="text-xs text-slate-400">No hypotheses returned.</p>
                ) : (
                  <ul className="space-y-3">
                    {analysisState.data.rootCauseAnalysis.aiHypotheses.map((item, idx) => (
                      <li key={idx} className="bg-[#101827] border border-slate-700/70 rounded-md p-3.5 text-xs space-y-1.5">
                        <div className="text-amber-400 font-medium">AI Hypothesis</div>
                        <p className="text-slate-200 leading-relaxed">{item.hypothesis}</p>
                        <p className="text-slate-400">
                          Evidence needed: {item.evidenceNeeded}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="space-y-3">
              <h3 className="text-xs font-medium text-slate-400">
                Business Impact Review
              </h3>
              <div className="bg-[#101827] border border-slate-700/70 rounded-md p-3.5 text-xs space-y-2">
                <div className="font-mono text-slate-200">
                  {analysisState.data.businessImpactReview.impactValueStatus === 'not_provided'
                    ? 'Impact value: Not provided'
                    : analysisState.data.businessImpactReview.impactValueStatus === 'provided_zero'
                      ? 'Impact value: $0 (explicitly supplied zero)'
                      : `Impact value: $${(analysisState.data.businessImpactReview.suppliedImpactUsd ?? 0).toLocaleString()} (verified input)`}
                </div>
                <p className="text-slate-300 leading-relaxed">
                  {analysisState.data.businessImpactReview.explanation}
                </p>
              </div>
              {analysisState.data.businessImpactReview.missingImpactInformation.length > 0 && (
                <div className="bg-[#101827] border border-slate-700/70 rounded-md p-3.5 text-xs space-y-1.5">
                  <div className="text-sky-400 font-medium">
                    Suggested Addition · Missing Impact Information
                  </div>
                  <ul className="space-y-1 text-slate-200 leading-relaxed">
                    {analysisState.data.businessImpactReview.missingImpactInformation.map((item, idx) => (
                      <li key={idx}>• {item.text}</li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="bg-[#101827] border border-slate-700/70 rounded-md p-3.5 text-xs space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-300 font-medium">Outcome Clarity Assessment</span>
                  <span className="text-slate-200 font-medium">
                    {OUTCOME_CLARITY_LABELS[analysisState.data.desiredOutcomeReview.clarityAssessment]}
                  </span>
                </div>
                <p className="text-slate-300 leading-relaxed">
                  {analysisState.data.desiredOutcomeReview.clarityExplanation}
                </p>
                {analysisState.data.desiredOutcomeReview.suggestedClarification && (
                  <div className="pt-2 border-t border-slate-700/50 space-y-1">
                    <div className="text-sky-400 font-medium">
                      Suggested Addition · Outcome Clarification
                    </div>
                    <p className="text-slate-200 leading-relaxed">
                      {analysisState.data.desiredOutcomeReview.suggestedClarification.text}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Constraint Review & Stakeholder Review */}
          <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-3">
              <h3 className="text-xs font-medium text-slate-400">
                Constraint Review
              </h3>
              {analysisState.data.constraintReview.suppliedConstraints.length === 0 ? (
                <p className="text-xs text-slate-400">No constraints supplied.</p>
              ) : (
                <ul className="space-y-1.5 text-xs">
                  {analysisState.data.constraintReview.suppliedConstraints.map((item, idx) => (
                    <li key={idx} className="bg-[#101827] border border-slate-700/70 rounded-md p-2.5 space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-emerald-400 font-medium">Verified Input</span>
                        <span className="text-[11px] text-slate-400">
                          {SOURCE_FIELD_LABELS[item.sourceField]}
                        </span>
                      </div>
                      <p className="text-slate-200 leading-relaxed">{item.text}</p>
                    </li>
                  ))}
                </ul>
              )}
              {analysisState.data.constraintReview.possibleConflicts.length > 0 && (
                <div className="bg-[#101827] border border-slate-700/70 rounded-md p-3 text-xs space-y-1.5">
                  <div className="text-amber-400 font-medium">AI Hypothesis · Possible Conflicts</div>
                  <ul className="space-y-1 text-slate-200 leading-relaxed">
                    {analysisState.data.constraintReview.possibleConflicts.map((item, idx) => (
                      <li key={idx}>• {item.description}</li>
                    ))}
                  </ul>
                </div>
              )}
              {analysisState.data.constraintReview.informationGaps.length > 0 && (
                <div className="bg-[#101827] border border-slate-700/70 rounded-md p-3 text-xs space-y-1.5">
                  <div className="text-sky-400 font-medium">Suggested Addition · Constraint Gaps</div>
                  <ul className="space-y-1 text-slate-200 leading-relaxed">
                    {analysisState.data.constraintReview.informationGaps.map((item, idx) => (
                      <li key={idx}>• {item.text}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="space-y-3">
              <h3 className="text-xs font-medium text-slate-400">
                Stakeholder Review (Functional Roles)
              </h3>
              {analysisState.data.stakeholderReview.suppliedFunctionalRoles.length === 0 ? (
                <p className="text-xs text-slate-400">No functional stakeholder roles included in request.</p>
              ) : (
                <ul className="space-y-1.5 text-xs">
                  {analysisState.data.stakeholderReview.suppliedFunctionalRoles.map((item, idx) => (
                    <li key={idx} className="bg-[#101827] border border-slate-700/70 rounded-md p-2.5 flex items-center justify-between gap-2">
                      <span className="text-slate-200">{item.role}</span>
                      <span className="text-emerald-400 font-medium shrink-0">Verified Input</span>
                    </li>
                  ))}
                </ul>
              )}
              {analysisState.data.stakeholderReview.missingStakeholderInformation.length > 0 && (
                <div className="bg-[#101827] border border-slate-700/70 rounded-md p-3 text-xs space-y-1.5">
                  <div className="text-sky-400 font-medium">Suggested Addition · Missing Stakeholder Information</div>
                  <ul className="space-y-1 text-slate-200 leading-relaxed">
                    {analysisState.data.stakeholderReview.missingStakeholderInformation.map((item, idx) => (
                      <li key={idx}>• {item.text}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>

          <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-2">
              <h3 className="text-xs font-medium text-slate-400">
                Evidence Gaps (Suggested Addition)
              </h3>
              {analysisState.data.evidenceGaps.length === 0 ? (
                <p className="text-xs text-slate-400">No evidence gaps listed.</p>
              ) : (
                <ul className="space-y-2 text-xs text-slate-300">
                  {analysisState.data.evidenceGaps.map((item, idx) => (
                    <li key={idx} className="pb-2 border-b border-slate-700/40 last:border-b-0 last:pb-0">
                      <p className="text-slate-200">{item.gap}</p>
                      <p className="text-slate-400 mt-0.5">{item.whyItMatters}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-medium text-slate-400">
                Clarifying Questions (Suggested Addition)
              </h3>
              {analysisState.data.clarifyingQuestions.length === 0 ? (
                <p className="text-xs text-slate-400">No clarifying questions listed.</p>
              ) : (
                <ul className="space-y-2 text-xs text-slate-300">
                  {analysisState.data.clarifyingQuestions.map((item, idx) => (
                    <li key={idx} className="pb-2 border-b border-slate-700/40 last:border-b-0 last:pb-0">
                      <p className="text-slate-200">{item.question}</p>
                      <p className="text-slate-400 mt-0.5">{item.purpose}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="p-6 space-y-2">
            <h3 className="text-xs font-medium text-slate-400">
              Limitations &amp; Advisory Notice
            </h3>
            <ul className="space-y-1 text-xs text-slate-400 leading-relaxed">
              {analysisState.data.limitations.map((lim, idx) => (
                <li key={idx}>• {lim}</li>
              ))}
            </ul>
            <p className="text-xs text-slate-400 pt-2">
              This draft is held in temporary memory only and has not altered your saved case or browser storage.
            </p>
          </div>
        </section>
      )}
    </div>
  );
}

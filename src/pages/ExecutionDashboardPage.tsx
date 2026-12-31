import { useState, useMemo, useRef, useEffect, FormEvent } from 'react';
import {
  Plus,
  Trash2,
  ArrowRight,
  Sparkles,
  Loader2,
  RotateCcw,
  X,
  AlertTriangle,
  CheckSquare,
} from 'lucide-react';
import {
  BusinessCase,
  DecisionOption,
  ExecutionItem,
  ExecutionStatus,
  PageId,
  RiskItem,
} from '../types/hanozen';
import {
  ExecutionAnalysisResponse,
  ExecutionApiResultFailure,
  OutcomeAlignmentAssessment,
  PriorityLevel,
  SuggestedNextAction,
} from '../types/execution';
import {
  analyseExecutionWithAI,
  buildExecutionContextSignature,
  buildExecutionRequestFromCase,
} from '../lib/executionApi';
import { formatCurrencyCompact } from '../data/sampleData';

type ExecutionEvalViewState =
  | { status: 'idle' }
  | { status: 'loading'; caseId: string }
  | { status: 'success'; data: ExecutionAnalysisResponse; omittedStakeholdersCount: number }
  | { status: 'error'; error: ExecutionApiResultFailure };

interface ExecutionDashboardPageProps {
  activeCase: BusinessCase;
  executionItems: ExecutionItem[];
  options: DecisionOption[];
  risks: RiskItem[];
  onUpdateItem: (id: string, patch: Partial<ExecutionItem>) => void;
  onAddItem: (item: Omit<ExecutionItem, 'id' | 'code'>) => void;
  onDeleteItem: (id: string) => void;
  onNavigate: (page: PageId) => void;
}

const STATUS_OPTIONS: ExecutionStatus[] = [
  'On Track',
  'At Risk',
  'Blocked',
  'Completed',
];

function normalizeTaskTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatImpactLabel(
  status: ExecutionAnalysisResponse['verifiedInputs']['impactValueStatus'],
  value: number | null
): string {
  if (status === 'not_provided') return 'Not provided (unknown)';
  if (status === 'provided_zero') return '$0 (explicitly provided)';
  return value !== null ? `${formatCurrencyCompact(value)} (user-supplied)` : 'Not provided (unknown)';
}

function alignmentLabel(val: OutcomeAlignmentAssessment): string {
  if (val === 'aligned') return 'Aligned';
  if (val === 'partial') return 'Partial';
  if (val === 'at_risk') return 'At Risk';
  return 'Unclear';
}

function alignmentClass(val: OutcomeAlignmentAssessment): string {
  if (val === 'aligned') return 'text-emerald-300 border-emerald-500/40 bg-emerald-500/10';
  if (val === 'at_risk') return 'text-[#FCA5A5] border-[#B91C1C]/50 bg-[#B91C1C]/15';
  if (val === 'partial') return 'text-amber-300 border-amber-500/40 bg-amber-500/10';
  return 'text-slate-300 border-slate-600 bg-slate-700/30';
}

function priorityClass(val: PriorityLevel): string {
  if (val === 'High') return 'text-[#FCA5A5]';
  if (val === 'Moderate') return 'text-amber-300';
  return 'text-emerald-300';
}

function getExecutionErrorGuidance(error: ExecutionApiResultFailure): string {
  switch (error.code) {
    case 'GEMINI_NOT_CONFIGURED':
      return 'Check that GEMINI_API_KEY is configured on the server and GEMINI_BRAIN_MODEL is unset or set to a supported model (gemini-3.5-flash-lite, gemini-helium, or gemini-4-hydrogen).';
    case 'AI_INVALID_OUTPUT':
      return 'The AI response did not pass strict grounding or schema checks. Try running the analysis again.';
    case 'AI_RATE_LIMITED':
    case 'RATE_LIMITED':
      return 'Too many analysis requests were sent in a short window. Wait for the countdown to finish and retry.';
    case 'AI_TIMEOUT':
    case 'CLIENT_TIMEOUT':
      return 'The server or AI model took longer than expected to respond. Wait a moment and try again.';
    case 'NETWORK_ERROR':
      return 'Unable to reach the HANOZEN backend endpoint. Confirm the server is running and your connection is active.';
    case 'CLIENT_VALIDATION_FAILED':
    case 'INVALID_REQUEST':
      return 'Review the highlighted execution or business case fields before re-running the analysis.';
    case 'REQUEST_CANCELLED':
      return 'The analysis request did not finish cleanly. Click Retry Analysis to run it again.';
    case 'INVALID_SERVER_RESPONSE':
      return 'The server returned an unreadable or mismatched response payload. Confirm the backend is healthy and retry.';
    case 'AI_SERVICE_ERROR':
    default:
      return 'The AI service encountered an error processing this request. Review server configuration or try again in a moment.';
  }
}

export function ExecutionDashboardPage({
  activeCase,
  executionItems,
  options,
  risks,
  onUpdateItem,
  onAddItem,
  onDeleteItem,
  onNavigate,
}: ExecutionDashboardPageProps) {
  const [scope, setScope] = useState<'active' | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<'All' | ExecutionStatus>('All');
  const [showAddForm, setShowAddForm] = useState(false);

  // Add item form state
  const [title, setTitle] = useState('');
  const [workstream, setWorkstream] = useState('Operations');
  const [owner, setOwner] = useState('');
  const [dueDate, setDueDate] = useState('2027-02-28');
  const [expectedOutcome, setExpectedOutcome] = useState('');

  // AI Execution Analysis draft state (in-memory only — never auto-saved or auto-applied)
  const [evalState, setEvalState] = useState<ExecutionEvalViewState>({ status: 'idle' });
  const [retryRemainingSeconds, setRetryRemainingSeconds] = useState<number>(0);
  const [selectedActionIds, setSelectedActionIds] = useState<Record<string, boolean>>({});
  const [addedFeedback, setAddedFeedback] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef<boolean>(false);
  const retryTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const retryDeadlineMsRef = useRef<number>(0);
  const attemptIdRef = useRef<number>(0);
  const activeCaseIdRef = useRef<string>(activeCase.id);
  const aiPanelRef = useRef<HTMLDivElement | null>(null);
  activeCaseIdRef.current = activeCase.id;

  const contextSignature = useMemo(
    () => buildExecutionContextSignature(activeCase, executionItems, options, risks),
    [activeCase, executionItems, options, risks]
  );
  const contextSignatureRef = useRef<string>(contextSignature);
  contextSignatureRef.current = contextSignature;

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

  // Invalidate any in-flight or stale draft analysis whenever case, option, task, or risk context changes
  useEffect(() => {
    attemptIdRef.current += 1;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    inFlightRef.current = false;
    clearRetryTimer();
    setSelectedActionIds({});
    setAddedFeedback(null);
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

  const handleCancelAnalysis = () => {
    attemptIdRef.current += 1;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    inFlightRef.current = false;
    setEvalState({ status: 'idle' });
  };

  const handleAnalyseExecution = async () => {
    if (inFlightRef.current) return;
    if (retryDeadlineMsRef.current > Date.now()) return;

    const prepared = buildExecutionRequestFromCase(activeCase, executionItems, options, risks);
    if (!prepared.ok) {
      setEvalState({
        status: 'error',
        error: {
          ok: false,
          status: null,
          code: 'CLIENT_VALIDATION_FAILED',
          message:
            'This execution context could not be sent for analysis. Please review the highlighted fields.',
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
    setSelectedActionIds({});
    setAddedFeedback(null);
    setEvalState({ status: 'loading', caseId: requestedCaseId });

    try {
      const result = await analyseExecutionWithAI(activeCase, executionItems, options, risks, {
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
              message: 'Returned execution analysis did not match the active business case.',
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
              message: 'The AI execution analysis request was interrupted before completion. Please try again.',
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
            'An unexpected error interrupted execution analysis. Confirm the server is running and try again.',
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

  const activeCaseTaskTitleKeys = useMemo(
    () =>
      new Set(
        executionItems
          .filter((ex) => ex.caseId === activeCase.id)
          .map((ex) => normalizeTaskTitleKey(ex.title))
      ),
    [executionItems, activeCase.id]
  );

  const activeCaseTaskCount = useMemo(
    () => executionItems.filter((ex) => ex.caseId === activeCase.id).length,
    [executionItems, activeCase.id]
  );

  const addableActions = useMemo(
    () =>
      evalState.status === 'success'
        ? evalState.data.suggestedNextActions.filter(
            (s) => !activeCaseTaskTitleKeys.has(normalizeTaskTitleKey(s.title))
          )
        : [],
    [evalState, activeCaseTaskTitleKeys]
  );

  const selectedActionsCount =
    evalState.status === 'success'
      ? evalState.data.suggestedNextActions.filter(
          (s) =>
            selectedActionIds[s.suggestionId] &&
            !activeCaseTaskTitleKeys.has(normalizeTaskTitleKey(s.title))
        ).length
      : 0;

  const toggleActionSelection = (suggestionId: string) => {
    setSelectedActionIds((prev) => ({
      ...prev,
      [suggestionId]: !prev[suggestionId],
    }));
  };

  const handleAddSelectedActions = (suggestions: SuggestedNextAction[]) => {
    const existingKeys = new Set(activeCaseTaskTitleKeys);
    const chosen = suggestions.filter((s) => selectedActionIds[s.suggestionId]);
    if (chosen.length === 0) return;

    let added = 0;
    for (const s of chosen) {
      const key = normalizeTaskTitleKey(s.title);
      if (existingKeys.has(key)) continue;
      existingKeys.add(key);
      onAddItem({
        caseId: activeCase.id,
        workstream: s.workstream,
        title: s.title,
        owner: 'Pending Assignment',
        dueDate: '2027-02-28',
        progress: 0,
        status: 'On Track',
        dependency: s.dependency,
        expectedOutcome: s.expectedOutcome,
      });
      added += 1;
    }
    setSelectedActionIds({});
    if (added > 0) {
      setAddedFeedback(`Added ${added} selected action${added === 1 ? '' : 's'} to ${activeCase.code}.`);
    } else {
      setAddedFeedback('Selected actions already exist on this execution board.');
    }
  };

  const isAnalysing = evalState.status === 'loading';

  const scopedItems = useMemo(
    () =>
      scope === 'active'
        ? executionItems.filter((item) => item.caseId === activeCase.id)
        : executionItems,
    [executionItems, scope, activeCase.id]
  );

  const visibleItems = useMemo(
    () =>
      statusFilter === 'All'
        ? scopedItems
        : scopedItems.filter((item) => item.status === statusFilter),
    [scopedItems, statusFilter]
  );

  const stats = useMemo(() => {
    const total = scopedItems.length;
    const avg =
      total === 0
        ? 0
        : Math.round(
            scopedItems.reduce((sum, item) => sum + item.progress, 0) / total
          );
    const completed = scopedItems.filter((i) => i.status === 'Completed').length;
    const attention = scopedItems.filter(
      (i) => i.status === 'At Risk' || i.status === 'Blocked'
    ).length;
    return { total, avg, completed, attention };
  }, [scopedItems]);

  const handleAddSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !owner.trim()) return;
    onAddItem({
      caseId: activeCase.id,
      workstream: workstream.trim() || 'Operations',
      title: title.trim(),
      owner: owner.trim(),
      dueDate: dueDate || '2027-02-28',
      progress: 0,
      status: 'On Track',
      dependency: 'Pending kickoff alignment',
      expectedOutcome:
        expectedOutcome.trim() || 'Deliverable verified by executive owner',
    });
    setTitle('');
    setOwner('');
    setExpectedOutcome('');
    setShowAddForm(false);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <p className="text-xs text-slate-400 mb-1.5">
            <span className="font-semibold text-[#F8FAFC]">HANOZEN</span> by{' '}
            <span className="font-semibold text-[#93C5FD]">HANTAS</span> · Stage 04 · Execution Engine · Local Browser Tracker
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F8FAFC]">
            Execution Dashboard
          </h1>
          <p className="mt-2 text-sm text-slate-300 max-w-2xl leading-relaxed">
            Manage workstreams, adjust completion progress, and update delivery status
            directly. All edits are saved locally in this browser (no cloud sync).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isAnalysing && (
            <button
              type="button"
              onClick={handleCancelAnalysis}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium bg-[#101827] hover:bg-slate-800 border border-slate-600 text-slate-200 rounded-md transition-colors cursor-pointer min-h-[40px]"
            >
              <X className="w-4 h-4" />
              Cancel
            </button>
          )}
          <button
            type="button"
            onClick={handleAnalyseExecution}
            disabled={isAnalysing || retryRemainingSeconds > 0}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-700 disabled:text-slate-400 disabled:cursor-not-allowed text-[#F8FAFC] rounded-md transition-colors cursor-pointer whitespace-nowrap min-h-[40px]"
          >
            {isAnalysing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Analysing Execution…
              </>
            ) : retryRemainingSeconds > 0 ? (
              <>
                <RotateCcw className="w-4 h-4" />
                Retry in {retryRemainingSeconds}s
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                Analyse Execution with AI
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium bg-[#B91C1C] hover:bg-[#991B1B] text-[#F8FAFC] rounded-md transition-colors cursor-pointer min-h-[40px]"
          >
            <Plus className="w-4 h-4" />
            Add Workstream
          </button>
          <button
            type="button"
            onClick={() => onNavigate('risk-radar')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-[#1E293B] hover:bg-slate-700 border border-slate-700 rounded-md transition-colors cursor-pointer min-h-[40px]"
          >
            Inspect Risk Radar
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Add Workstream Inline Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddSubmit}
          className="bg-[#1E293B] border border-slate-600 rounded-lg p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-[#F8FAFC]">
              New Workstream for {activeCase.code}
            </h2>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="text-xs text-slate-400 hover:text-[#F8FAFC] cursor-pointer"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="md:col-span-2">
              <label
                htmlFor="exec-title"
                className="block text-xs text-slate-300 mb-1.5"
              >
                Action / Milestone Title *
              </label>
              <input
                id="exec-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Finalize carrier SLA addendum"
                className="w-full bg-[#101827] border border-slate-700 rounded-md px-3 py-2 text-sm text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]"
              />
            </div>

            <div>
              <label
                htmlFor="exec-workstream"
                className="block text-xs text-slate-300 mb-1.5"
              >
                Workstream
              </label>
              <input
                id="exec-workstream"
                type="text"
                value={workstream}
                onChange={(e) => setWorkstream(e.target.value)}
                className="w-full bg-[#101827] border border-slate-700 rounded-md px-3 py-2 text-sm text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]"
              />
            </div>

            <div>
              <label
                htmlFor="exec-owner"
                className="block text-xs text-slate-300 mb-1.5"
              >
                Owner *
              </label>
              <input
                id="exec-owner"
                type="text"
                required
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                placeholder="e.g., Marcus L."
                className="w-full bg-[#101827] border border-slate-700 rounded-md px-3 py-2 text-sm text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]"
              />
            </div>

            <div>
              <label
                htmlFor="exec-due"
                className="block text-xs text-slate-300 mb-1.5"
              >
                Target Date
              </label>
              <input
                id="exec-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full bg-[#101827] border border-slate-700 rounded-md px-3 py-2 text-sm font-mono text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]"
              />
            </div>

            <div className="md:col-span-2 lg:col-span-3">
              <label
                htmlFor="exec-outcome"
                className="block text-xs text-slate-300 mb-1.5"
              >
                Expected Outcome
              </label>
              <input
                id="exec-outcome"
                type="text"
                value={expectedOutcome}
                onChange={(e) => setExpectedOutcome(e.target.value)}
                placeholder="Concrete deliverable or measurable checkpoint"
                className="w-full bg-[#101827] border border-slate-700 rounded-md px-3 py-2 text-sm text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium bg-[#B91C1C] hover:bg-[#991B1B] text-[#F8FAFC] rounded-md cursor-pointer"
            >
              Save Workstream
            </button>
          </div>
        </form>
      )}

      {/* Metrics Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 bg-[#1E293B] border border-slate-700/70 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-700/70">
        <div className="px-5 py-4">
          <div className="text-xs text-slate-400">Workstreams</div>
          <div className="mt-1 font-mono tabular-nums text-2xl font-semibold text-[#F8FAFC]">
            {stats.total}
          </div>
        </div>
        <div className="px-5 py-4 border-l border-slate-700/70 lg:border-l-0">
          <div className="text-xs text-slate-400">Avg. Completion</div>
          <div className="mt-1 font-mono tabular-nums text-2xl font-semibold text-[#F8FAFC]">
            {stats.avg}%
          </div>
        </div>
        <div className="px-5 py-4">
          <div className="text-xs text-slate-400">Completed</div>
          <div className="mt-1 font-mono tabular-nums text-2xl font-semibold text-emerald-400">
            {stats.completed}
          </div>
        </div>
        <div className="px-5 py-4 border-l border-slate-700/70 lg:border-l-0">
          <div className="text-xs text-slate-400">At Risk / Blocked</div>
          <div className="mt-1 font-mono tabular-nums text-2xl font-semibold text-[#EF4444]">
            {stats.attention}
          </div>
        </div>
      </section>

      {/* AI Execution Analysis Draft Panel (Never Auto-Saves or Auto-Modifies Tasks) */}
      <div ref={aiPanelRef} className="space-y-4 scroll-mt-20">
        {evalState.status === 'loading' && (
          <section
            aria-live="polite"
            className="bg-[#1E293B] border border-[#2563EB]/50 rounded-lg p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3">
              <Loader2 className="w-5 h-5 text-[#93C5FD] animate-spin shrink-0 mt-0.5" />
              <div>
                <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                  Running AI Execution Analysis Draft…
                </h2>
                <p className="mt-1 text-xs text-slate-300 leading-relaxed">
                  Reviewing {activeCase.code} ({activeCaseTaskCount} workstream
                  {activeCaseTaskCount === 1 ? '' : 's'}) on the server. Output is an unapproved
                  advisory draft only and will never automatically create, edit, delete, or complete tasks.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCancelAnalysis}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#101827] hover:bg-slate-800 border border-slate-600 text-slate-200 rounded-md cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
              Cancel Analysis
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
                    AI Execution Analysis Unavailable
                  </h2>
                  <p className="mt-1 text-sm text-slate-200">{evalState.error.message}</p>
                  <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
                    {getExecutionErrorGuidance(evalState.error)}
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
                  onClick={handleAnalyseExecution}
                  disabled={retryRemainingSeconds > 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-700 disabled:text-slate-400 disabled:cursor-not-allowed text-[#F8FAFC] rounded-md cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {retryRemainingSeconds > 0 ? `Retry (${retryRemainingSeconds}s)` : 'Retry Analysis'}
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
            aria-labelledby="ai-execution-draft-heading"
            className="bg-[#1E293B] border border-[#2563EB]/60 rounded-lg overflow-hidden"
          >
            {/* Draft Banner */}
            <div className="p-6 bg-[#101827]/70 border-b border-slate-700/70 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium mb-2">
                    <span className="text-amber-300 border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 rounded">
                      Unapproved Draft · Not Saved · Tasks Not Automatically Modified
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
                    id="ai-execution-draft-heading"
                    className="font-display text-lg font-semibold text-[#F8FAFC]"
                  >
                    AI-Assisted Execution Review ({evalState.data.analysisMeta.caseCode})
                  </h2>
                  <p className="mt-1 text-xs text-slate-300 leading-relaxed max-w-3xl">
                    Advisory execution assessment only. Progress averages and task counts are computed
                    deterministically on the server. No workstream is created, modified, deleted, or
                    completed unless you explicitly select and confirm actions below.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedActionIds({});
                    setAddedFeedback(null);
                    setEvalState({ status: 'idle' });
                  }}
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
                    because they matched an owner name.
                  </p>
                )}
              </div>
            </div>

            <div className="p-6 space-y-8">
              {/* Verified Inputs */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                    Verified Execution Scope
                  </h3>
                  <span className="text-[11px] font-medium text-emerald-300">Verified Input</span>
                </div>
                <div className="bg-[#101827] border border-emerald-500/30 rounded-md p-4 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                  <div>
                    <span className="text-slate-400 block">Problem Title</span>
                    <span className="text-[#F8FAFC] font-medium">
                      {evalState.data.verifiedInputs.problemTitle}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Supplied Target Impact</span>
                    <span className="font-mono tabular-nums text-[#F8FAFC]">
                      {formatImpactLabel(
                        evalState.data.verifiedInputs.impactValueStatus,
                        evalState.data.verifiedInputs.suppliedImpactUsd
                      )}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Confirmed Decision</span>
                    <span className="text-slate-200">
                      {evalState.data.verifiedInputs.selectedOptionLabel || 'None confirmed yet'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Tasks (Completed / Active / Attention)</span>
                    <span className="font-mono tabular-nums text-slate-200">
                      {evalState.data.verifiedInputs.completedCount} /{' '}
                      {evalState.data.verifiedInputs.onTrackCount} /{' '}
                      {evalState.data.verifiedInputs.atRiskCount +
                        evalState.data.verifiedInputs.blockedCount}{' '}
                      ({evalState.data.verifiedInputs.totalTasksCount} total)
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Avg. Completion (Server-Computed)</span>
                    <span className="font-mono tabular-nums text-slate-200">
                      {evalState.data.verifiedInputs.averageProgressPercent === null
                        ? 'N/A (0 tasks)'
                        : `${evalState.data.verifiedInputs.averageProgressPercent}%`}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Linked Risks / Constraints / Evidence Labels</span>
                    <span className="font-mono tabular-nums text-slate-200">
                      {evalState.data.verifiedInputs.existingRisksCount} /{' '}
                      {evalState.data.verifiedInputs.constraintsCount} /{' '}
                      {evalState.data.verifiedInputs.evidenceLabelsCount}
                    </span>
                  </div>
                </div>
              </div>

              {/* Execution Summary */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                    Overall Execution Assessment
                  </h3>
                  <span className="text-[11px] font-medium text-amber-300">
                    AI Hypothesis (Unverified)
                  </span>
                </div>
                <p className="bg-[#101827] border border-amber-500/30 rounded-md p-4 text-xs text-slate-200 leading-relaxed">
                  {evalState.data.executionSummary.note}
                </p>
              </div>

              {/* Task Assessments */}
              {evalState.data.taskAssessments.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                      Workstream Progress &amp; Outcome Review
                    </h3>
                    <span className="text-[11px] font-medium text-amber-300">
                      AI Hypothesis (Unverified)
                    </span>
                  </div>
                  <div className="space-y-3">
                    {evalState.data.taskAssessments.map((t) => (
                      <article
                        key={t.executionItemId}
                        className="bg-[#101827] border border-slate-700/80 rounded-md p-4 space-y-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
                          <div>
                            <span className="font-mono text-slate-400 mr-2">{t.code}</span>
                            <span className="font-display text-sm font-semibold text-[#F8FAFC]">
                              {t.title}
                            </span>
                            <span className="ml-2 text-slate-400">
                              · {t.workstream} · {t.currentStatus} · {t.currentProgress}%
                            </span>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded border text-[11px] font-medium ${alignmentClass(
                              t.outcomeAlignmentAssessment
                            )}`}
                          >
                            Outcome Alignment: {alignmentLabel(t.outcomeAlignmentAssessment)}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-slate-300">
                          <div>
                            <span className="font-medium text-slate-400 block mb-0.5">
                              Progress vs. Expected Outcome
                            </span>
                            <p className="leading-relaxed">{t.progressVsOutcomeNote}</p>
                          </div>
                          <div>
                            <span className="font-medium text-slate-400 block mb-0.5">
                              Blocker or Delivery Risk Note
                            </span>
                            <p className="leading-relaxed">{t.blockerOrRiskNote}</p>
                          </div>
                        </div>

                        {t.clarityGaps.length > 0 && (
                          <div>
                            <span className="font-medium text-sky-300 block mb-1">
                              Missing or Unclear Task Details
                            </span>
                            <ul className="space-y-1 text-slate-300 list-disc list-inside">
                              {t.clarityGaps.map((g, idx) => (
                                <li key={idx}>{g}</li>
                              ))}
                            </ul>
                          </div>
                        )}

                        <p className="text-[11px] text-slate-300 pt-2 border-t border-slate-800">
                          <span className="font-medium text-emerald-300">Advisory Adjustment: </span>
                          {t.suggestedAdjustment}
                        </p>
                      </article>
                    ))}
                  </div>
                </div>
              )}

              {/* Dependency Observations & Blockers/Gaps */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {evalState.data.dependencyObservations.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                        Dependency &amp; Sequencing Observations
                      </h3>
                      <span className="text-[11px] font-medium text-amber-300">AI Hypothesis</span>
                    </div>
                    <ul className="bg-[#101827] border border-slate-700/80 rounded-md p-4 space-y-3 text-xs">
                      {evalState.data.dependencyObservations.map((d, idx) => (
                        <li
                          key={idx}
                          className="pb-2.5 border-b border-slate-800 last:border-b-0 last:pb-0 space-y-1"
                        >
                          <div className="text-[#F8FAFC] font-medium leading-relaxed">
                            {d.observation}
                          </div>
                          <div className="text-slate-400 leading-relaxed">{d.sequencingNote}</div>
                          {d.affectedCodes.length > 0 && (
                            <div className="font-mono text-[11px] text-[#93C5FD]">
                              Refs: {d.affectedCodes.join(', ')}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {evalState.data.blockersAndGaps.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                        Blockers &amp; Implementation Gaps
                      </h3>
                      <span className="text-[11px] font-medium text-amber-300">AI Hypothesis</span>
                    </div>
                    <ul className="bg-[#101827] border border-slate-700/80 rounded-md p-4 space-y-3 text-xs">
                      {evalState.data.blockersAndGaps.map((b, idx) => (
                        <li
                          key={idx}
                          className="pb-2.5 border-b border-slate-800 last:border-b-0 last:pb-0 space-y-1"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-[#F8FAFC]">{b.area}</span>
                            <span className={`font-mono text-[11px] font-medium ${priorityClass(b.severity)}`}>
                              {b.severity}
                            </span>
                          </div>
                          <div className="text-slate-300 leading-relaxed">{b.description}</div>
                          {b.relatedCodes.length > 0 && (
                            <div className="font-mono text-[11px] text-[#93C5FD]">
                              Refs: {b.relatedCodes.join(', ')}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Suggested Next Actions (Explicit Checkbox Selection Required) */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                      Suggested Next Actions (Select to Add Manually)
                    </h3>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      None are added automatically. Selected actions start at 0% progress with owner
                      set to Pending Assignment until you update them.
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    {evalState.data.suggestedNextActions.length > 1 && addableActions.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const allSelected = addableActions.every(
                            (s) => selectedActionIds[s.suggestionId]
                          );
                          if (allSelected) {
                            setSelectedActionIds({});
                          } else {
                            const next: Record<string, boolean> = {};
                            for (const s of addableActions) next[s.suggestionId] = true;
                            setSelectedActionIds(next);
                          }
                        }}
                        className="text-[11px] font-medium text-[#93C5FD] hover:text-[#F8FAFC] underline-offset-2 hover:underline cursor-pointer"
                      >
                        {addableActions.every((s) => selectedActionIds[s.suggestionId])
                          ? 'Clear selection'
                          : `Select all (${addableActions.length})`}
                      </button>
                    )}
                    <span className="text-[11px] font-medium text-sky-300">Suggested Addition</span>
                  </div>
                </div>

                {addedFeedback && (
                  <div className="bg-emerald-500/10 border border-emerald-500/40 rounded-md px-3.5 py-2 text-xs text-emerald-200">
                    {addedFeedback}
                  </div>
                )}

                {evalState.data.suggestedNextActions.length === 0 ? (
                  <p className="bg-[#101827] border border-slate-700/70 rounded-md p-4 text-xs text-slate-400">
                    No additional candidate actions were suggested for the supplied execution context.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {evalState.data.suggestedNextActions.map((s) => {
                      const checked = Boolean(selectedActionIds[s.suggestionId]);
                      const alreadyExists = activeCaseTaskTitleKeys.has(normalizeTaskTitleKey(s.title));
                      return (
                        <article
                          key={s.suggestionId}
                          className={`bg-[#101827] border rounded-md p-4 space-y-2.5 text-xs transition-colors ${
                            checked ? 'border-sky-500/70' : 'border-slate-700/80'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3 pb-2 border-b border-slate-800">
                            <label className="flex items-start gap-2.5 cursor-pointer select-none flex-1 min-w-[200px]">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={alreadyExists}
                                onChange={() => toggleActionSelection(s.suggestionId)}
                                className="mt-0.5 accent-[#2563EB]"
                              />
                              <span>
                                <span className="font-display text-sm font-semibold text-[#F8FAFC] block">
                                  {s.title}
                                </span>
                                <span className="text-slate-400">
                                  {s.workstream}
                                  {alreadyExists ? ' · Already on Board' : ''}
                                </span>
                              </span>
                            </label>
                            <span className={`font-mono text-[11px] font-medium shrink-0 ${priorityClass(s.priority)}`}>
                              Priority: {s.priority}
                            </span>
                          </div>

                          <p className="text-slate-200 leading-relaxed">{s.rationale}</p>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-slate-300">
                            <div>
                              <span className="font-medium text-slate-400 block mb-0.5">Dependency</span>
                              <p>{s.dependency}</p>
                            </div>
                            <div>
                              <span className="font-medium text-slate-400 block mb-0.5">Expected Outcome</span>
                              <p>{s.expectedOutcome}</p>
                            </div>
                          </div>
                          <p className="text-[11px] text-slate-400">
                            <span className="font-medium text-slate-300">Grounding Note: </span>
                            {s.groundingNote}
                          </p>
                        </article>
                      );
                    })}

                    <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
                      <button
                        type="button"
                        disabled={selectedActionsCount === 0}
                        onClick={() =>
                          handleAddSelectedActions(evalState.data.suggestedNextActions)
                        }
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#B91C1C] hover:bg-[#991B1B] disabled:bg-slate-700 disabled:text-slate-400 disabled:cursor-not-allowed text-[#F8FAFC] rounded-md transition-colors cursor-pointer"
                      >
                        <CheckSquare className="w-3.5 h-3.5" />
                        Add Selected Actions to Execution Board ({selectedActionsCount})
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Missing Evidence & Clarifying Questions */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {evalState.data.missingEvidence.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                        Missing Evidence
                      </h3>
                      <span className="text-[11px] font-medium text-sky-300">Suggested Addition</span>
                    </div>
                    <ul className="bg-[#101827] border border-sky-500/30 rounded-md p-4 space-y-3 text-xs">
                      {evalState.data.missingEvidence.map((item, idx) => (
                        <li key={idx} className="pb-2.5 border-b border-slate-800 last:border-b-0 last:pb-0">
                          <div className="font-medium text-[#F8FAFC]">{item.gap}</div>
                          <div className="text-slate-400 mt-0.5 leading-relaxed">
                            {item.whyItMatters}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {evalState.data.clarifyingQuestions.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                        Clarifying Questions
                      </h3>
                      <span className="text-[11px] font-medium text-sky-300">Suggested Addition</span>
                    </div>
                    <ul className="bg-[#101827] border border-sky-500/30 rounded-md p-4 space-y-3 text-xs">
                      {evalState.data.clarifyingQuestions.map((item, idx) => (
                        <li key={idx} className="pb-2.5 border-b border-slate-800 last:border-b-0 last:pb-0">
                          <div className="font-medium text-[#F8FAFC]">{item.question}</div>
                          <div className="text-slate-400 mt-0.5 leading-relaxed">
                            {item.purpose}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Limitations */}
              <div className="space-y-2 pt-2 border-t border-slate-700/70">
                <h3 className="font-display text-xs font-semibold text-slate-300 uppercase tracking-wide">
                  Limitations &amp; Governance Notes
                </h3>
                <ul className="space-y-1.5 text-xs text-slate-400 list-disc list-inside leading-relaxed">
                  {evalState.data.limitations.map((lim, idx) => (
                    <li key={idx}>{lim}</li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        )}
      </div>

      {/* Toolbar Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 bg-[#0B111D] p-1 rounded-md border border-slate-800 w-fit">
          <button
            type="button"
            onClick={() => setScope('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
              scope === 'all'
                ? 'bg-[#1E293B] text-[#F8FAFC]'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            All Cases
          </button>
          <button
            type="button"
            onClick={() => setScope('active')}
            className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
              scope === 'active'
                ? 'bg-[#1E293B] text-[#F8FAFC]'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {activeCase.code} Only
          </button>
        </div>

        <div className="flex items-center gap-1 bg-[#0B111D] p-1 rounded-md border border-slate-800 overflow-x-auto">
          {(['All', ...STATUS_OPTIONS] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                statusFilter === st
                  ? 'bg-[#1E293B] text-[#F8FAFC]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Execution Table */}
      <div className="bg-[#1E293B] border border-slate-700/70 rounded-lg overflow-hidden">
        {visibleItems.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm text-slate-300">
              No execution workstreams match this view yet.
            </p>
            <button
              type="button"
              onClick={() => {
                setStatusFilter('All');
                setShowAddForm(true);
              }}
              className="mt-3 text-xs font-medium text-[#EF4444] hover:text-[#F8FAFC] underline underline-offset-4 cursor-pointer"
            >
              Add the first workstream
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-700/80 text-[11px] font-medium text-slate-400">
                  <th className="py-3 px-4 whitespace-nowrap">Code</th>
                  <th className="py-3 px-4">Milestone &amp; Outcome</th>
                  <th className="py-3 px-4 whitespace-nowrap">Owner</th>
                  <th className="py-3 px-4 whitespace-nowrap">Due Date</th>
                  <th className="py-3 px-4 min-w-[180px]">Progress</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-700/50 text-sm">
                {visibleItems.map((item) => (
                  <tr
                    key={item.id}
                    className="hover:bg-slate-800/50 transition-colors"
                  >
                    <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-300 whitespace-nowrap align-top">
                      {item.code}
                    </td>
                    <td className="py-3.5 px-4 min-w-[260px] align-top">
                      <div className="font-medium text-[#F8FAFC] leading-snug">
                        {item.title}
                      </div>
                      <div className="mt-0.5 text-xs text-slate-400">
                        {item.workstream} · {item.expectedOutcome}
                      </div>
                      {item.dependency && (
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          Dependency: {item.dependency}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-300 whitespace-nowrap align-top">
                      {item.owner}
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-300 whitespace-nowrap align-top">
                      {item.dueDate}
                    </td>
                    <td className="py-3.5 px-4 align-top">
                      <div className="flex items-center gap-2.5">
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={5}
                          value={item.progress}
                          aria-label={`Progress for ${item.title}`}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            onUpdateItem(item.id, {
                              progress: val,
                              status:
                                val === 100
                                  ? 'Completed'
                                  : item.status === 'Completed'
                                    ? 'On Track'
                                    : item.status,
                            });
                          }}
                          className="w-24 accent-[#B91C1C] cursor-pointer"
                        />
                        <span className="font-mono tabular-nums text-xs text-[#F8FAFC] w-9 text-right">
                          {item.progress}%
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap align-top">
                      <select
                        value={item.status}
                        aria-label={`Status for ${item.title}`}
                        onChange={(e) => {
                          const nextStatus = e.target.value as ExecutionStatus;
                          onUpdateItem(item.id, {
                            status: nextStatus,
                            progress:
                              nextStatus === 'Completed' ? 100 : item.progress,
                          });
                        }}
                        className={`bg-[#101827] border border-slate-700 rounded px-2 py-1 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-[#B91C1C] cursor-pointer ${
                          item.status === 'Blocked' || item.status === 'At Risk'
                            ? 'text-[#EF4444]'
                            : item.status === 'Completed'
                              ? 'text-emerald-400'
                              : 'text-[#F8FAFC]'
                        }`}
                      >
                        {STATUS_OPTIONS.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3.5 px-4 text-right align-top">
                      <button
                        type="button"
                        onClick={() => onDeleteItem(item.id)}
                        aria-label={`Delete ${item.title}`}
                        className="p-1.5 text-slate-400 hover:text-[#EF4444] transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

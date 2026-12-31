import { useState, useMemo, useRef, useEffect, FormEvent } from 'react';
import { Plus, Sparkles, Loader2, RotateCcw, X, AlertTriangle, CheckSquare } from 'lucide-react';
import {
  BusinessCase,
  DecisionOption,
  ExecutionItem,
  RiskItem,
  RiskSeverity,
  RiskStatus,
} from '../types/hanozen';
import {
  RiskAnalysisResponse,
  RiskApiResultFailure,
  SuggestedNewRisk,
} from '../types/risks';
import {
  buildRiskContextSignature,
  buildRiskRequestFromCase,
  evaluateRisksWithAI,
} from '../lib/risksApi';
import { computeSeverity, formatCurrencyCompact } from '../data/sampleData';

type RiskEvaluationViewState =
  | { status: 'idle' }
  | { status: 'loading'; caseId: string }
  | { status: 'success'; data: RiskAnalysisResponse; omittedStakeholdersCount: number }
  | { status: 'error'; error: RiskApiResultFailure };

interface RiskRadarPageProps {
  activeCase: BusinessCase;
  risks: RiskItem[];
  options: DecisionOption[];
  executionItems: ExecutionItem[];
  onUpdateRisk: (id: string, patch: Partial<RiskItem>) => void;
  onAddRisk: (risk: Omit<RiskItem, 'id' | 'code' | 'severity' | 'lastReviewed'>) => void;
}

const SEVERITY_FILTERS: ('All' | RiskSeverity)[] = [
  'All',
  'Critical',
  'High',
  'Moderate',
  'Low',
];

const RISK_CATEGORIES: RiskItem['category'][] = [
  'Financial',
  'Operational',
  'Market',
  'Supply Chain',
  'Regulatory',
];

const RISK_STATUS_OPTIONS: RiskStatus[] = [
  'Open',
  'Mitigating',
  'Accepted',
  'Resolved',
];

function getCellTint(likelihood: number, impact: number): string {
  const score = likelihood * impact;
  if (score >= 16) return 'bg-[#B91C1C]/35 border-[#B91C1C]/50';
  if (score >= 10) return 'bg-[#B91C1C]/18 border-slate-700/70';
  if (score >= 6) return 'bg-amber-500/12 border-slate-700/70';
  return 'bg-[#101827]/70 border-slate-800';
}

function formatImpactStatusLabel(
  status: RiskAnalysisResponse['verifiedInputs']['impactValueStatus'],
  suppliedImpactUsd: number | null
): string {
  if (status === 'not_provided') return 'Not provided (unknown)';
  if (status === 'provided_zero') return '$0 (explicitly provided)';
  return suppliedImpactUsd !== null
    ? `${formatCurrencyCompact(suppliedImpactUsd)} (user-supplied)`
    : 'Not provided';
}

function severityTextClass(severity: RiskSeverity): string {
  if (severity === 'Critical' || severity === 'High') return 'text-[#EF4444]';
  if (severity === 'Moderate') return 'text-amber-400';
  return 'text-emerald-400';
}

function normalizeRiskTitleKey(title: string): string {
  return title.replace(/\s+/g, ' ').trim().toLowerCase();
}

function formatRiskExposure(risk: RiskItem): string {
  if (risk.exposureEstimateStatus === 'unestimated') return 'Unestimated';
  return formatCurrencyCompact(risk.exposureEstimateUsd);
}

function formatAssessmentExposure(
  status: RiskAnalysisResponse['existingRiskAssessments'][number]['currentExposureStatus'],
  exposureUsd: number | null
): string {
  if (status === 'not_provided') return 'Unknown (not provided)';
  if (status === 'provided_zero') return '$0 (explicitly provided)';
  return exposureUsd !== null ? formatCurrencyCompact(exposureUsd) : 'Unknown (not provided)';
}

function parseStrictNonNegativeUsd(
  raw: string
): { ok: true; value: number; status: 'unestimated' | 'provided' } | { ok: false } {
  const cleaned = raw.trim().replace(/[$,\s]/g, '');
  if (cleaned.length === 0) return { ok: true, value: 0, status: 'unestimated' };
  if (!/^\d+(?:\.\d{1,2})?$/.test(cleaned)) return { ok: false };
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1_000_000_000_000) return { ok: false };
  return { ok: true, value: parsed === 0 ? 0 : parsed, status: 'provided' };
}

export function RiskRadarPage({
  activeCase,
  risks,
  options,
  executionItems,
  onUpdateRisk,
  onAddRisk,
}: RiskRadarPageProps) {
  const [scope, setScope] = useState<'active' | 'all'>('all');
  const [severityFilter, setSeverityFilter] = useState<'All' | RiskSeverity>('All');
  const [selectedRiskId, setSelectedRiskId] = useState<string | null>(
    risks[0]?.id || null
  );
  const [showAddForm, setShowAddForm] = useState(false);

  // Add risk form state (no misleading hardcoded exposure default)
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<RiskItem['category']>('Operational');
  const [owner, setOwner] = useState('');
  const [likelihood, setLikelihood] = useState<1 | 2 | 3 | 4 | 5>(3);
  const [impact, setImpact] = useState<1 | 2 | 3 | 4 | 5>(4);
  const [exposureUsd, setExposureUsd] = useState('');
  const [exposureError, setExposureError] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [mitigationPlan, setMitigationPlan] = useState('');

  // AI Risk Analysis draft state (local-only, never auto-saved or auto-added)
  const [evalState, setEvalState] = useState<RiskEvaluationViewState>({ status: 'idle' });
  const [retryRemainingSeconds, setRetryRemainingSeconds] = useState<number>(0);
  const [selectedSuggestionIds, setSelectedSuggestionIds] = useState<Record<string, boolean>>({});
  const [addedFeedback, setAddedFeedback] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef<boolean>(false);
  const retryTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const retryDeadlineMsRef = useRef<number>(0);
  const attemptIdRef = useRef<number>(0);
  const activeCaseIdRef = useRef<string>(activeCase.id);
  const aiPanelRef = useRef<HTMLElement | null>(null);
  activeCaseIdRef.current = activeCase.id;

  const contextSignature = useMemo(
    () => buildRiskContextSignature(activeCase, risks, options, executionItems),
    [activeCase, risks, options, executionItems]
  );
  const contextSignatureRef = useRef<string>(contextSignature);
  contextSignatureRef.current = contextSignature;

  useEffect(() => {
    if (evalState.status === 'loading' || evalState.status === 'error' || evalState.status === 'success') {
      aiPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [evalState.status]);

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

  // Invalidate in-flight or stale draft results whenever active case or context changes
  useEffect(() => {
    attemptIdRef.current += 1;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    inFlightRef.current = false;
    clearRetryTimer();
    setSelectedSuggestionIds({});
    setAddedFeedback(null);
    setEvalState({ status: 'idle' });
  }, [contextSignature]);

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

  const handleEvaluateRisksWithAI = async () => {
    if (inFlightRef.current) return;
    if (retryDeadlineMsRef.current > Date.now()) return;

    const prepared = buildRiskRequestFromCase(activeCase, risks, options, executionItems);
    if (!prepared.ok) {
      setEvalState({
        status: 'error',
        error: {
          ok: false,
          status: null,
          code: 'CLIENT_VALIDATION_FAILED',
          message:
            'This risk context could not be sent for evaluation. Please review the highlighted fields.',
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
    setSelectedSuggestionIds({});
    setAddedFeedback(null);
    setEvalState({ status: 'loading', caseId: requestedCaseId });

    try {
      const result = await evaluateRisksWithAI(activeCase, risks, options, executionItems, {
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
              message: 'Returned risk analysis did not match the active business case.',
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
              message: 'Risk analysis request was interrupted before completion. Please try again.',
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
          message: 'An unexpected error occurred while requesting risk analysis. Please try again.',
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

  const toggleSuggestionSelection = (suggestionId: string) => {
    setSelectedSuggestionIds((prev) => ({
      ...prev,
      [suggestionId]: !prev[suggestionId],
    }));
  };

  const handleAddSelectedSuggestions = (suggestions: SuggestedNewRisk[]) => {
    const existingCaseTitles = new Set(
      risks
        .filter((r) => r.caseId === activeCase.id)
        .map((r) => normalizeRiskTitleKey(r.title))
    );
    const chosen = suggestions.filter((s) => selectedSuggestionIds[s.suggestionId]);
    if (chosen.length === 0) return;

    let added = 0;
    for (const s of chosen) {
      const key = normalizeRiskTitleKey(s.title);
      if (existingCaseTitles.has(key)) continue;
      existingCaseTitles.add(key);
      onAddRisk({
        caseId: activeCase.id,
        title: s.title,
        category: s.category,
        owner: 'Pending Assignment',
        likelihood: s.likelihood,
        impact: s.impact,
        status: 'Open',
        exposureEstimateUsd: 0,
        exposureEstimateStatus: 'unestimated',
        description: s.description,
        mitigationPlan:
          s.mitigationSuggestions.length > 0
            ? s.mitigationSuggestions.join(' | ')
            : '',
      });
      added += 1;
    }
    setSelectedSuggestionIds({});
    if (added > 0) {
      setAddedFeedback(`Added ${added} selected risk item${added === 1 ? '' : 's'} to ${activeCase.code}.`);
    } else {
      setAddedFeedback('Selected risks already exist in this case register.');
    }
  };

  const isEvaluating = evalState.status === 'loading';

  const scopedRisks = useMemo(
    () =>
      scope === 'active'
        ? risks.filter((r) => r.caseId === activeCase.id)
        : risks,
    [risks, scope, activeCase.id]
  );

  const visibleRisks = useMemo(
    () =>
      severityFilter === 'All'
        ? scopedRisks
        : scopedRisks.filter((r) => r.severity === severityFilter),
    [scopedRisks, severityFilter]
  );

  const selectedRisk =
    visibleRisks.find((r) => r.id === selectedRiskId) ||
    visibleRisks[0] ||
    null;

  const totalOpenExposure = useMemo(
    () =>
      scopedRisks
        .filter((r) => r.status !== 'Resolved' && r.exposureEstimateStatus !== 'unestimated')
        .reduce((sum, r) => sum + r.exposureEstimateUsd, 0),
    [scopedRisks]
  );

  const openUnestimatedCount = useMemo(
    () =>
      scopedRisks.filter(
        (r) => r.status !== 'Resolved' && r.exposureEstimateStatus === 'unestimated'
      ).length,
    [scopedRisks]
  );

  const handleAddSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !owner.trim()) return;
    const parsedExposure = parseStrictNonNegativeUsd(exposureUsd);
    if (!parsedExposure.ok) {
      setExposureError('Enter a non-negative dollar amount (numbers only, up to 2 decimals) or leave blank.');
      return;
    }
    setExposureError(null);
    onAddRisk({
      caseId: activeCase.id,
      title: title.trim(),
      category,
      owner: owner.trim(),
      likelihood,
      impact,
      status: 'Open',
      exposureEstimateUsd: parsedExposure.value,
      exposureEstimateStatus: parsedExposure.status,
      description: description.trim(),
      mitigationPlan: mitigationPlan.trim(),
    });
    setTitle('');
    setOwner('');
    setExposureUsd('');
    setDescription('');
    setMitigationPlan('');
    setShowAddForm(false);
  };

  const activeCaseRiskCount = useMemo(
    () => risks.filter((r) => r.caseId === activeCase.id).length,
    [risks, activeCase.id]
  );

  const activeCaseTitleKeys = useMemo(
    () =>
      new Set(
        risks
          .filter((r) => r.caseId === activeCase.id)
          .map((r) => normalizeRiskTitleKey(r.title))
      ),
    [risks, activeCase.id]
  );

  const addableSuggestions = useMemo(
    () =>
      evalState.status === 'success'
        ? evalState.data.suggestedNewRisks.filter(
            (s) => !activeCaseTitleKeys.has(normalizeRiskTitleKey(s.title))
          )
        : [],
    [evalState, activeCaseTitleKeys]
  );

  const selectedSuggestionsCount =
    evalState.status === 'success'
      ? evalState.data.suggestedNewRisks.filter(
          (s) =>
            selectedSuggestionIds[s.suggestionId] &&
            !activeCaseTitleKeys.has(normalizeRiskTitleKey(s.title))
        ).length
      : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <p className="text-xs text-slate-400 mb-1.5">
            <span className="font-semibold text-[#F8FAFC]">HANOZEN</span> by{' '}
            <span className="font-semibold text-[#93C5FD]">HANTAS</span> · Stage 05 · Results &amp; Risk Radar · Sample Exposure Data
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F8FAFC]">
            Risk Radar
          </h1>
          <p className="mt-2 text-sm text-slate-300 max-w-2xl leading-relaxed">
            Visualize likelihood versus impact across strategic decisions, review
            estimated financial exposure, and update mitigation status saved locally in this browser.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isEvaluating && (
            <button
              type="button"
              onClick={handleCancelEvaluation}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-medium bg-[#101827] hover:bg-slate-800 border border-slate-600 text-slate-200 rounded-md transition-colors cursor-pointer min-h-[40px]"
            >
              <X className="w-4 h-4" />
              Cancel
            </button>
          )}
          <button
            type="button"
            onClick={handleEvaluateRisksWithAI}
            disabled={isEvaluating || retryRemainingSeconds > 0}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium bg-[#2563EB] hover:bg-[#1D4ED8] disabled:bg-slate-700 disabled:text-slate-400 disabled:cursor-not-allowed text-[#F8FAFC] rounded-md transition-colors cursor-pointer whitespace-nowrap min-h-[40px]"
          >
            {isEvaluating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Analyzing Risks…
              </>
            ) : retryRemainingSeconds > 0 ? (
              <>
                <RotateCcw className="w-4 h-4" />
                Retry in {retryRemainingSeconds}s
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                Evaluate Risks with AI
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium bg-[#B91C1C] hover:bg-[#991B1B] text-[#F8FAFC] rounded-md transition-colors cursor-pointer whitespace-nowrap min-h-[40px]"
          >
            <Plus className="w-4 h-4" />
            Log Risk Item
          </button>
        </div>
      </div>

      {/* Add Risk Inline Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddSubmit}
          className="bg-[#1E293B] border border-slate-600 rounded-lg p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-[#F8FAFC]">
              Log New Risk for {activeCase.code}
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
                htmlFor="risk-title"
                className="block text-xs text-slate-300 mb-1.5"
              >
                Risk Title *
              </label>
              <input
                id="risk-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Delayed supplier tooling approval"
                className="w-full bg-[#101827] border border-slate-700 rounded-md px-3 py-2 text-sm text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]"
              />
            </div>

            <div>
              <label
                htmlFor="risk-category"
                className="block text-xs text-slate-300 mb-1.5"
              >
                Category
              </label>
              <select
                id="risk-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as RiskItem['category'])}
                className="w-full bg-[#101827] border border-slate-700 rounded-md px-3 py-2 text-sm text-[#F8FAFC]"
              >
                {RISK_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="risk-owner"
                className="block text-xs text-slate-300 mb-1.5"
              >
                Risk Owner *
              </label>
              <input
                id="risk-owner"
                type="text"
                required
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                placeholder="e.g., David K."
                className="w-full bg-[#101827] border border-slate-700 rounded-md px-3 py-2 text-sm text-[#F8FAFC]"
              />
            </div>

            <div>
              <label
                htmlFor="risk-likelihood"
                className="block text-xs text-slate-300 mb-1.5"
              >
                Likelihood (1–5)
              </label>
              <select
                id="risk-likelihood"
                value={likelihood}
                onChange={(e) =>
                  setLikelihood(Number(e.target.value) as 1 | 2 | 3 | 4 | 5)
                }
                className="w-full bg-[#101827] border border-slate-700 rounded-md px-3 py-2 text-sm font-mono text-[#F8FAFC]"
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="risk-impact"
                className="block text-xs text-slate-300 mb-1.5"
              >
                Impact (1–5)
              </label>
              <select
                id="risk-impact"
                value={impact}
                onChange={(e) =>
                  setImpact(Number(e.target.value) as 1 | 2 | 3 | 4 | 5)
                }
                className="w-full bg-[#101827] border border-slate-700 rounded-md px-3 py-2 text-sm font-mono text-[#F8FAFC]"
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="risk-exposure"
                className="block text-xs text-slate-300 mb-1.5"
              >
                Est. Exposure (USD, optional)
              </label>
              <input
                id="risk-exposure"
                type="text"
                inputMode="decimal"
                placeholder="Blank if unestimated"
                value={exposureUsd}
                onChange={(e) => {
                  setExposureUsd(e.target.value);
                  if (exposureError) setExposureError(null);
                }}
                className="w-full bg-[#101827] border border-slate-700 rounded-md px-3 py-2 text-sm font-mono tabular-nums text-[#F8FAFC] placeholder:text-slate-500"
              />
              {exposureError && (
                <p className="mt-1 text-[11px] text-[#FCA5A5]">{exposureError}</p>
              )}
            </div>

            <div className="flex flex-col justify-end text-xs text-slate-400 pb-2">
              Computed Severity:{' '}
              <span className="font-semibold text-[#F8FAFC]">
                {computeSeverity(likelihood, impact)}
              </span>
            </div>

            <div className="md:col-span-2">
              <label
                htmlFor="risk-desc"
                className="block text-xs text-slate-300 mb-1.5"
              >
                Risk Description
              </label>
              <input
                id="risk-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Brief summary of the threat trigger"
                className="w-full bg-[#101827] border border-slate-700 rounded-md px-3 py-2 text-sm text-[#F8FAFC]"
              />
            </div>

            <div className="md:col-span-2">
              <label
                htmlFor="risk-mitigation"
                className="block text-xs text-slate-300 mb-1.5"
              >
                Mitigation Plan
              </label>
              <input
                id="risk-mitigation"
                type="text"
                value={mitigationPlan}
                onChange={(e) => setMitigationPlan(e.target.value)}
                placeholder="Preventive action or contingency buffer"
                className="w-full bg-[#101827] border border-slate-700 rounded-md px-3 py-2 text-sm text-[#F8FAFC]"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium bg-[#B91C1C] hover:bg-[#991B1B] text-[#F8FAFC] rounded-md cursor-pointer"
            >
              Add to Radar
            </button>
          </div>
        </form>
      )}

      {/* Filter Bar + Open Exposure */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 bg-[#0B111D] p-1 rounded-md border border-slate-800">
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
            {SEVERITY_FILTERS.map((sev) => (
              <button
                key={sev}
                type="button"
                onClick={() => setSeverityFilter(sev)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  severityFilter === sev
                    ? 'bg-[#1E293B] text-[#F8FAFC]'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {sev}
              </button>
            ))}
          </div>
        </div>

        <div className="text-xs text-slate-400">
          Open Est. Exposure:{' '}
          <span className="font-mono tabular-nums text-sm font-semibold text-[#F8FAFC]">
            {formatCurrencyCompact(totalOpenExposure)}
          </span>
          {openUnestimatedCount > 0 && (
            <span className="ml-1.5 text-[11px] text-amber-300/90">
              ({openUnestimatedCount} unestimated)
            </span>
          )}
        </div>
      </div>

      {/* 5x5 Interactive Matrix + Detail Spotlight */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Matrix */}
        <section className="lg:col-span-7 bg-[#1E293B] border border-slate-700/70 rounded-lg p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
              Likelihood × Impact Matrix
            </h2>
            <span className="text-xs text-slate-400">
              Select a plotted code to inspect
            </span>
          </div>

          <div className="flex gap-2">
            <div className="flex flex-col justify-between py-3 pr-1 text-[10px] font-mono text-slate-400 select-none">
              {[5, 4, 3, 2, 1].map((row) => (
                <span key={row} className="h-12 flex items-center justify-end">
                  L{row}
                </span>
              ))}
            </div>

            <div className="flex-1 grid grid-cols-5 gap-1.5">
              {[5, 4, 3, 2, 1].map((rowLikelihood) =>
                [1, 2, 3, 4, 5].map((colImpact) => {
                  const cellRisks = visibleRisks.filter(
                    (r) => r.likelihood === rowLikelihood && r.impact === colImpact
                  );
                  return (
                    <div
                      key={`${rowLikelihood}-${colImpact}`}
                      className={`h-12 sm:h-14 rounded border flex flex-wrap items-center justify-center gap-1 p-1 ${getCellTint(
                        rowLikelihood,
                        colImpact
                      )}`}
                    >
                      {cellRisks.map((rk) => {
                        const isSelected = selectedRisk?.id === rk.id;
                        return (
                          <button
                            key={rk.id}
                            type="button"
                            onClick={() => setSelectedRiskId(rk.id)}
                            className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-[#F8FAFC] text-[#101827]'
                                : 'bg-[#0B111D]/90 text-[#F8FAFC] hover:bg-[#B91C1C]'
                            }`}
                          >
                            {rk.code}
                          </button>
                        );
                      })}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          <div className="flex gap-2 mt-2">
            <div className="w-6 shrink-0" aria-hidden="true" />
            <div className="flex-1 grid grid-cols-5 text-center text-[10px] font-mono text-slate-400">
              {[1, 2, 3, 4, 5].map((col) => (
                <span key={col}>I{col}</span>
              ))}
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <span>Vertical: Likelihood (L1 Rare – L5 Likely)</span>
            <span>Horizontal: Impact (I1 Minor – I5 Severe)</span>
          </div>
        </section>

        {/* Risk Detail Panel */}
        <aside className="lg:col-span-5 bg-[#1E293B] border border-slate-700/70 rounded-lg p-6">
          {selectedRisk ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-mono tabular-nums text-slate-300">
                  {selectedRisk.code} · {selectedRisk.category}
                </span>
                <span
                  className={`font-semibold ${
                    selectedRisk.severity === 'Critical' ||
                    selectedRisk.severity === 'High'
                      ? 'text-[#EF4444]'
                      : selectedRisk.severity === 'Moderate'
                        ? 'text-amber-400'
                        : 'text-emerald-400'
                  }`}
                >
                  {selectedRisk.severity}
                </span>
              </div>

              <h3 className="font-display text-lg font-semibold text-[#F8FAFC] leading-snug">
                {selectedRisk.title}
              </h3>

              <div className="grid grid-cols-3 gap-3 py-3 border-y border-slate-700/60 text-xs">
                <div>
                  <div className="text-slate-400">Exposure</div>
                  <div
                    className={`mt-0.5 font-mono tabular-nums font-medium ${
                      selectedRisk.exposureEstimateStatus === 'unestimated'
                        ? 'text-amber-300'
                        : 'text-[#F8FAFC]'
                    }`}
                  >
                    {formatRiskExposure(selectedRisk)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">L × I Score</div>
                  <div className="mt-0.5 font-mono tabular-nums font-medium text-[#F8FAFC]">
                    {selectedRisk.likelihood} × {selectedRisk.impact}
                  </div>
                </div>
                <div>
                  <div className="text-slate-400">Owner</div>
                  <div className="mt-0.5 text-slate-200 truncate">
                    {selectedRisk.owner}
                  </div>
                </div>
              </div>

              <div>
                <h4 className="text-xs font-medium text-slate-400 mb-1">
                  Risk Description
                </h4>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {selectedRisk.description}
                </p>
              </div>

              <div>
                <h4 className="text-xs font-medium text-slate-400 mb-1">
                  Mitigation Plan
                </h4>
                <p className="text-xs text-slate-200 leading-relaxed">
                  {selectedRisk.mitigationPlan}
                </p>
              </div>

              <div className="pt-2 flex items-center justify-between gap-3">
                <label
                  htmlFor="detail-risk-status"
                  className="text-xs text-slate-400"
                >
                  Update Status
                </label>
                <select
                  id="detail-risk-status"
                  value={selectedRisk.status}
                  onChange={(e) =>
                    onUpdateRisk(selectedRisk.id, {
                      status: e.target.value as RiskStatus,
                    })
                  }
                  className="bg-[#101827] border border-slate-700 rounded-md px-3 py-1.5 text-xs font-medium text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#B91C1C] cursor-pointer"
                >
                  {RISK_STATUS_OPTIONS.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <div className="py-12 text-center text-sm text-slate-400">
              No risks match the selected filter.
            </div>
          )}
        </aside>
      </div>

      {/* Risk Register Table */}
      <section className="bg-[#1E293B] border border-slate-700/70 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-700/70 flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
            Risk Register
          </h2>
          <span className="font-mono tabular-nums text-xs text-slate-400">
            {visibleRisks.length} items
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-700/80 text-[11px] font-medium text-slate-400">
                <th className="py-3 px-4 whitespace-nowrap">Code</th>
                <th className="py-3 px-4">Risk Item</th>
                <th className="py-3 px-4 whitespace-nowrap">Severity</th>
                <th className="py-3 px-4 whitespace-nowrap">L × I</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Exposure</th>
                <th className="py-3 px-4 whitespace-nowrap">Owner</th>
                <th className="py-3 px-4 whitespace-nowrap">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700/50 text-sm">
              {visibleRisks.map((rk) => {
                const isSelected = selectedRisk?.id === rk.id;
                return (
                  <tr
                    key={rk.id}
                    onClick={() => setSelectedRiskId(rk.id)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-[#263449]/70' : 'hover:bg-slate-800/50'
                    }`}
                  >
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-300 whitespace-nowrap">
                      {rk.code}
                    </td>
                    <td className="py-3 px-4 min-w-[240px]">
                      <div className="font-medium text-[#F8FAFC] leading-snug">
                        {rk.title}
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        {rk.category} · Reviewed {rk.lastReviewed}
                      </div>
                    </td>
                    <td
                      className={`py-3 px-4 text-xs font-medium whitespace-nowrap ${
                        rk.severity === 'Critical' || rk.severity === 'High'
                          ? 'text-[#EF4444]'
                          : rk.severity === 'Moderate'
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                      }`}
                    >
                      {rk.severity}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-xs text-slate-300 whitespace-nowrap">
                      {rk.likelihood} × {rk.impact}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums text-xs whitespace-nowrap ${
                        rk.exposureEstimateStatus === 'unestimated'
                          ? 'text-amber-300'
                          : 'text-[#F8FAFC]'
                      }`}
                    >
                      {formatRiskExposure(rk)}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-300 whitespace-nowrap">
                      {rk.owner}
                    </td>
                    <td
                      className="py-3 px-4 whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <select
                        value={rk.status}
                        aria-label={`Status for ${rk.title}`}
                        onChange={(e) =>
                          onUpdateRisk(rk.id, {
                            status: e.target.value as RiskStatus,
                          })
                        }
                        className="bg-[#101827] border border-slate-700 rounded px-2 py-1 text-xs text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#B91C1C] cursor-pointer"
                      >
                        {RISK_STATUS_OPTIONS.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* AI Risk Analysis Draft Section (Never Auto-Saved or Auto-Added to Register) */}
      {evalState.status === 'loading' && (
        <section
          ref={aiPanelRef}
          aria-live="polite"
          className="scroll-mt-20 bg-[#1E293B] border border-[#2563EB]/50 rounded-lg p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <Loader2 className="w-5 h-5 text-[#93C5FD] animate-spin shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                Running AI Risk Analysis Draft…
              </h2>
              <p className="mt-1 text-xs text-slate-300 leading-relaxed">
                Evaluating {activeCase.code} ({activeCaseRiskCount} existing risk
                {activeCaseRiskCount === 1 ? '' : 's'}) on the server. Output is an unapproved
                advisory draft only and will never automatically create or modify risk items.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCancelEvaluation}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#101827] hover:bg-slate-800 border border-slate-600 text-slate-200 rounded-md cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
            Cancel Analysis
          </button>
        </section>
      )}

      {evalState.status === 'error' && (
        <section
          ref={aiPanelRef}
          role="alert"
          className="scroll-mt-20 bg-[#1E293B] border border-[#B91C1C]/70 rounded-lg p-6 space-y-4"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#FCA5A5] shrink-0 mt-0.5" />
              <div>
                <h2 className="font-display text-base font-semibold text-[#F8FAFC]">
                  AI Risk Analysis Unavailable
                </h2>
                <p className="mt-1 text-sm text-slate-200">{evalState.error.message}</p>
                {evalState.error.code === 'GEMINI_NOT_CONFIGURED' && (
                  <p className="mt-1 text-xs text-amber-300/90">
                    Ask your administrator to verify server-side AI configuration before retrying.
                  </p>
                )}
                {evalState.error.code === 'AI_SERVICE_ERROR' && !evalState.error.retryable && (
                  <p className="mt-1 text-xs text-amber-300/90">
                    The server reported a configuration or schema error. Confirm the server configuration and retry.
                  </p>
                )}
                {evalState.error.code === 'AI_INVALID_OUTPUT' && (
                  <p className="mt-1 text-xs text-slate-300">
                    The draft was rejected by grounding or schema safety checks. Retrying may produce a valid draft.
                  </p>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums text-slate-400">
                  <span>Code: {evalState.error.code}</span>
                  {evalState.error.status !== null && <span>HTTP {evalState.error.status}</span>}
                  {evalState.error.requestId && <span>Request ID: {evalState.error.requestId}</span>}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                clearRetryTimer();
                setEvalState({ status: 'idle' });
              }}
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
                onClick={handleEvaluateRisksWithAI}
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
          ref={aiPanelRef}
          aria-labelledby="ai-risk-draft-heading"
          className="scroll-mt-20 bg-[#1E293B] border border-[#2563EB]/60 rounded-lg overflow-hidden"
        >
          {/* Draft Banner & Metadata */}
          <div className="p-6 bg-[#101827]/70 border-b border-slate-700/70 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium mb-2">
                  <span className="text-amber-300 border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 rounded">
                    Unapproved Draft · Not Saved · Not Automatically Added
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
                  id="ai-risk-draft-heading"
                  className="font-display text-lg font-semibold text-[#F8FAFC]"
                >
                  AI-Assisted Risk Radar Draft ({evalState.data.analysisMeta.caseCode})
                </h2>
                <p className="mt-1 text-xs text-slate-300 leading-relaxed max-w-3xl">
                  Advisory analysis only. Severity scores are computed deterministically from
                  likelihood × impact on the server. AI suggestions are never saved or added to the
                  register unless you explicitly check and add them below.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedSuggestionIds({});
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
            {/* Verified Inputs Summary */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                  Verified Context Scope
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
                    {formatImpactStatusLabel(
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
                  <span className="text-slate-400 block">Existing Risks Reviewed</span>
                  <span className="font-mono tabular-nums text-slate-200">
                    {evalState.data.verifiedInputs.existingRisksCount}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Execution Items Included</span>
                  <span className="font-mono tabular-nums text-slate-200">
                    {evalState.data.verifiedInputs.executionItemsCount}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Constraints / Evidence Labels</span>
                  <span className="font-mono tabular-nums text-slate-200">
                    {evalState.data.verifiedInputs.constraintsCount} /{' '}
                    {evalState.data.verifiedInputs.evidenceLabelsCount}
                  </span>
                </div>
              </div>
            </div>

            {/* Overall Risk Posture */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                  Overall Risk Posture
                </h3>
                <span className="text-[11px] font-medium text-amber-300">
                  AI Hypothesis (Unverified)
                </span>
              </div>
              <p className="bg-[#101827] border border-amber-500/30 rounded-md p-4 text-xs text-slate-200 leading-relaxed">
                {evalState.data.overallRiskPosture.note}
              </p>
            </div>

            {/* Existing Risk Assessments */}
            {evalState.data.existingRiskAssessments.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                    Review of Existing Register Risks
                  </h3>
                  <span className="text-[11px] font-medium text-amber-300">
                    AI Hypothesis (Unverified)
                  </span>
                </div>
                <div className="space-y-3">
                  {evalState.data.existingRiskAssessments.map((a) => (
                    <article
                      key={a.riskId}
                      className="bg-[#101827] border border-slate-700/80 rounded-md p-4 space-y-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
                        <div>
                          <span className="font-mono text-slate-400 mr-2">{a.riskCode}</span>
                          <span className="font-display text-sm font-semibold text-[#F8FAFC]">
                            {a.riskTitle}
                          </span>
                          <span className="ml-2 text-slate-400">· {a.category}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
                          <span className="text-slate-400">
                            Current: L{a.currentLikelihood}×I{a.currentImpact}{' '}
                            <span className={severityTextClass(a.currentSeverity)}>
                              ({a.currentSeverity})
                            </span>
                          </span>
                          <span className="text-slate-300">
                            Suggested: L{a.recommendedLikelihood}×I{a.recommendedImpact}{' '}
                            <span className={severityTextClass(a.recommendedSeverity)}>
                              ({a.recommendedSeverity})
                            </span>
                          </span>
                        </div>
                      </div>

                      <div className="text-[11px] text-slate-400">
                        Current Exposure:{' '}
                        <span
                          className={`font-mono tabular-nums ${
                            a.currentExposureStatus === 'not_provided'
                              ? 'text-amber-300'
                              : 'text-slate-200'
                          }`}
                        >
                          {formatAssessmentExposure(
                            a.currentExposureStatus,
                            a.currentExposureEstimateUsd
                          )}
                        </span>
                      </div>

                      <p className="text-slate-200 leading-relaxed">{a.riskAnalysis}</p>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-slate-300">
                        <div>
                          <span className="font-medium text-slate-400 block mb-0.5">
                            Likelihood Rationale
                          </span>
                          <p className="leading-relaxed">{a.likelihoodRationale}</p>
                        </div>
                        <div>
                          <span className="font-medium text-slate-400 block mb-0.5">
                            Impact Rationale
                          </span>
                          <p className="leading-relaxed">{a.impactRationale}</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-800">
                        <div>
                          <h5 className="font-medium text-emerald-300 mb-1">
                            Mitigation Suggestions
                          </h5>
                          <ul className="space-y-1 text-slate-300 list-disc list-inside">
                            {a.mitigationSuggestions.map((m, idx) => (
                              <li key={idx}>{m}</li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <h5 className="font-medium text-amber-300 mb-1">
                            Early Warning Indicators
                          </h5>
                          <ul className="space-y-1 text-slate-300 list-disc list-inside">
                            {a.earlyWarningIndicators.map((w, idx) => (
                              <li key={idx}>{w}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            )}

            {/* Suggested New Risks with Manual Checkbox Selection */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-sm font-semibold text-[#F8FAFC]">
                    Suggested New Risks (Select to Add Manually)
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    None are added automatically. Exposure stays unestimated until you enter a
                    verified figure.
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {evalState.data.suggestedNewRisks.length > 1 && addableSuggestions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const allSelected = addableSuggestions.every(
                          (s) => selectedSuggestionIds[s.suggestionId]
                        );
                        if (allSelected) {
                          setSelectedSuggestionIds({});
                        } else {
                          const next: Record<string, boolean> = {};
                          for (const s of addableSuggestions) {
                            next[s.suggestionId] = true;
                          }
                          setSelectedSuggestionIds(next);
                        }
                      }}
                      className="text-[11px] font-medium text-[#93C5FD] hover:text-[#F8FAFC] underline-offset-2 hover:underline cursor-pointer"
                    >
                      {addableSuggestions.every((s) => selectedSuggestionIds[s.suggestionId])
                        ? 'Clear selection'
                        : `Select all (${addableSuggestions.length})`}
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

              {evalState.data.suggestedNewRisks.length === 0 ? (
                <p className="bg-[#101827] border border-slate-700/70 rounded-md p-4 text-xs text-slate-400">
                  No additional candidate risks were suggested for the supplied context.
                </p>
              ) : (
                <div className="space-y-3">
                  {evalState.data.suggestedNewRisks.map((s) => {
                    const checked = Boolean(selectedSuggestionIds[s.suggestionId]);
                    const alreadyExists = activeCaseTitleKeys.has(normalizeRiskTitleKey(s.title));
                    return (
                      <article
                        key={s.suggestionId}
                        className={`bg-[#101827] border rounded-md p-4 space-y-3 text-xs transition-colors ${
                          checked ? 'border-sky-500/70' : 'border-slate-700/80'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3 pb-2 border-b border-slate-800">
                          <label className="flex items-start gap-2.5 cursor-pointer select-none flex-1 min-w-[200px]">
                            <input
                              type="checkbox"
                              checked={checked}
                              disabled={alreadyExists}
                              onChange={() => toggleSuggestionSelection(s.suggestionId)}
                              className="mt-0.5 accent-[#2563EB]"
                            />
                            <span>
                              <span className="font-display text-sm font-semibold text-[#F8FAFC] block">
                                {s.title}
                              </span>
                              <span className="text-slate-400">
                                {s.category}
                                {alreadyExists ? ' · Already in Register' : ''}
                              </span>
                            </span>
                          </label>

                          <div className="font-mono tabular-nums text-right shrink-0">
                            <div className="text-slate-200">
                              L{s.likelihood} × I{s.impact} ·{' '}
                              <span className={severityTextClass(s.severity)}>{s.severity}</span>
                            </div>
                            <div className="text-[11px] text-amber-300/90">
                              Exposure: Unestimated
                            </div>
                          </div>
                        </div>

                        <p className="text-slate-200 leading-relaxed">{s.description}</p>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-slate-300">
                          <div>
                            <span className="font-medium text-slate-400 block mb-0.5">
                              Likelihood Rationale
                            </span>
                            <p className="leading-relaxed">{s.likelihoodRationale}</p>
                          </div>
                          <div>
                            <span className="font-medium text-slate-400 block mb-0.5">
                              Impact Rationale
                            </span>
                            <p className="leading-relaxed">{s.impactRationale}</p>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-800">
                          <div>
                            <h5 className="font-medium text-emerald-300 mb-1">
                              Suggested Mitigations
                            </h5>
                            <ul className="space-y-1 text-slate-300 list-disc list-inside">
                              {s.mitigationSuggestions.map((m, idx) => (
                                <li key={idx}>{m}</li>
                              ))}
                            </ul>
                          </div>
                          <div>
                            <h5 className="font-medium text-amber-300 mb-1">
                              Early Warning Indicators
                            </h5>
                            <ul className="space-y-1 text-slate-300 list-disc list-inside">
                              {s.earlyWarningIndicators.map((w, idx) => (
                                <li key={idx}>{w}</li>
                              ))}
                            </ul>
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
                      disabled={selectedSuggestionsCount === 0}
                      onClick={() =>
                        handleAddSelectedSuggestions(evalState.data.suggestedNewRisks)
                      }
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#B91C1C] hover:bg-[#991B1B] disabled:bg-slate-700 disabled:text-slate-400 disabled:cursor-not-allowed text-[#F8FAFC] rounded-md transition-colors cursor-pointer"
                    >
                      <CheckSquare className="w-3.5 h-3.5" />
                      Add Selected Risks to Register ({selectedSuggestionsCount})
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
                    <span className="text-[11px] font-medium text-sky-300">
                      Suggested Addition
                    </span>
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
                    <span className="text-[11px] font-medium text-sky-300">
                      Suggested Addition
                    </span>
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
  );
}

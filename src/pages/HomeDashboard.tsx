import { useState, useMemo } from 'react';
import {
  ArrowRight,
  Brain,
  GitBranch,
  PlaySquare,
  ShieldAlert,
  Search,
} from 'lucide-react';
import {
  BusinessCase,
  ExecutionItem,
  PageId,
  RiskItem,
  WorkflowStage,
} from '../types/hanozen';
import { HERO_BANNER_IMAGE, formatCurrencyCompact } from '../data/sampleData';
import { SafeImage } from '../components/SafeImage';
import { HanozenLogo, HantasLogo } from '../components/HanozenLogo';

interface HomeDashboardProps {
  cases: BusinessCase[];
  executionItems: ExecutionItem[];
  risks: RiskItem[];
  activeCaseId: string;
  onSelectCase: (caseId: string) => void;
  onNavigate: (page: PageId) => void;
}

const STAGE_FILTERS: ('All' | WorkflowStage)[] = [
  'All',
  'Problem',
  'Intelligence',
  'Decision',
  'Execution',
  'Results',
];

export function HomeDashboard({
  cases,
  executionItems,
  risks,
  activeCaseId,
  onSelectCase,
  onNavigate,
}: HomeDashboardProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [stageFilter, setStageFilter] = useState<'All' | WorkflowStage>('All');

  const totalValueAtStake = useMemo(
    () => cases.reduce((sum, item) => sum + (item.estimatedImpactUsd ?? 0), 0),
    [cases]
  );

  const onTrackOrDoneCount = useMemo(
    () =>
      executionItems.filter(
        (item) => item.status === 'On Track' || item.status === 'Completed'
      ).length,
    [executionItems]
  );

  const avgExecutionProgress = useMemo(() => {
    if (executionItems.length === 0) return 0;
    const total = executionItems.reduce((sum, item) => sum + item.progress, 0);
    return Math.round(total / executionItems.length);
  }, [executionItems]);

  const highCriticalOpenRisks = useMemo(
    () =>
      risks.filter(
        (risk) =>
          (risk.severity === 'Critical' || risk.severity === 'High') &&
          risk.status !== 'Resolved'
      ).length,
    [risks]
  );

  const filteredCases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cases.filter((c) => {
      const matchesStage = stageFilter === 'All' || c.currentStage === stageFilter;
      const matchesQuery =
        q === '' ||
        c.title.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.businessUnit.toLowerCase().includes(q) ||
        c.owner.toLowerCase().includes(q);
      return matchesStage && matchesQuery;
    });
  }, [cases, searchQuery, stageFilter]);

  const modules = [
    {
      index: '01',
      title: 'HANOZEN Brain',
      icon: Brain,
      page: 'problem-summary' as PageId,
      stat: `${cases.length} Structured Briefs`,
      description:
        'Organize executive problem definitions, constraints, evidence sources, and stakeholder scope into one clear decision brief.',
      actionLabel: 'Open Summary',
    },
    {
      index: '02',
      title: 'Decision Intelligence',
      icon: GitBranch,
      page: 'decision-intelligence' as PageId,
      stat: `${cases.filter((c) => c.selectedOptionId).length} of ${cases.length} Selected`,
      description:
        'Compare strategic options side by side across cost, projected value, timeline, assumptions, and risk exposure.',
      actionLabel: 'Compare Options',
    },
    {
      index: '03',
      title: 'Execution Engine',
      icon: PlaySquare,
      page: 'execution' as PageId,
      stat: `${avgExecutionProgress}% Avg. Progress`,
      description:
        'Translate approved decisions into accountable workstreams, target dates, delivery dependencies, and status tracking.',
      actionLabel: 'View Execution',
    },
    {
      index: '04',
      title: 'Risk Radar',
      icon: ShieldAlert,
      page: 'risk-radar' as PageId,
      stat: `${highCriticalOpenRisks} Priority Open`,
      description:
        'Monitor likelihood versus impact exposure across active cases and record mitigation actions with named owners.',
      actionLabel: 'Inspect Risks',
    },
  ];

  return (
    <div className="space-y-8">
      {/* Executive Hero Banner */}
      <section className="relative overflow-hidden rounded-lg bg-[#0B111D] border border-slate-800">
        <SafeImage
          src={HERO_BANNER_IMAGE}
          alt="Minimalist dark navy executive architecture corridor with crimson light reflection"
          fallbackTitle="HANOZEN Strategic Command"
          className="w-full h-full object-cover absolute inset-0 opacity-75"
        />
        <div
          className="absolute inset-0 bg-gradient-to-r from-[#0B111D] via-[#0B111D]/90 to-[#101827]/45"
          aria-hidden="true"
        />
        <div className="relative z-10 px-6 py-10 sm:px-10 sm:py-12 lg:py-14 max-w-2xl">
          <div className="flex flex-wrap items-center gap-3 mb-5">
            <HanozenLogo size="lg" />
            <span className="text-xs text-slate-400">by</span>
            <HantasLogo size="sm" />
          </div>
          <p className="text-xs font-medium tracking-wide text-slate-300 mb-3">
            <span className="text-[#F8FAFC] font-semibold">HANOZEN</span> by{' '}
            <span className="text-[#93C5FD] font-semibold">HANTAS</span> · Business Decision Intelligence · Sample Data
          </p>
          <h1 className="font-display text-3xl sm:text-4xl lg:text-[2.75rem] font-bold tracking-tight text-[#F8FAFC] leading-[1.12] text-balance">
            Where Intelligence Becomes Action.
          </h1>
          <p className="mt-4 text-sm sm:text-base text-slate-300 leading-relaxed max-w-xl">
            A structured workspace prototype for business owners and corporate executives
            to move from problem framing to disciplined decisions, accountable execution,
            and ongoing risk oversight.
          </p>
          <div className="mt-7 flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => onNavigate('problem-input')}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-[#B91C1C] hover:bg-[#991B1B] text-[#F8FAFC] rounded-md transition-colors cursor-pointer min-h-[42px]"
            >
              Submit Business Problem
              <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('problem-summary')}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 text-sm font-medium text-slate-200 hover:text-[#F8FAFC] underline underline-offset-4 decoration-slate-500 hover:decoration-[#B91C1C] transition-colors cursor-pointer min-h-[42px]"
            >
              Review Active Case Brief
            </button>
          </div>
        </div>
      </section>

      {/* Full-Width 4-Column KPI Strip */}
      <section
        aria-label="Portfolio summary metrics"
        className="grid grid-cols-2 lg:grid-cols-4 bg-[#1E293B] border border-slate-700/70 rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-slate-700/70"
      >
        <button
          type="button"
          onClick={() => {
            document
              .getElementById('business-cases-section')
              ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
          className="px-5 py-5 text-left hover:bg-[#243247]/60 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#B91C1C]"
        >
          <div className="text-xs text-slate-400">Active Cases</div>
          <div className="mt-1.5 font-mono tabular-nums text-2xl sm:text-3xl font-semibold text-[#F8FAFC]">
            {cases.length}
          </div>
          <div className="mt-1 text-xs text-slate-400">
            View Business Cases
          </div>
        </button>
        <div className="px-5 py-5 border-l border-slate-700/70 lg:border-l-0">
          <div className="text-xs text-slate-400">Est. Value at Stake</div>
          <div className="mt-1.5 font-mono tabular-nums text-2xl sm:text-3xl font-semibold text-[#F8FAFC]">
            {formatCurrencyCompact(totalValueAtStake)}
          </div>
          <div className="mt-1 text-xs text-slate-400">
            Annualized impact
          </div>
        </div>
        <div className="px-5 py-5">
          <div className="text-xs text-slate-400">Workstreams On Track</div>
          <div className="mt-1.5 font-mono tabular-nums text-2xl sm:text-3xl font-semibold text-[#F8FAFC]">
            {onTrackOrDoneCount} / {executionItems.length}
          </div>
          <div className="mt-1 text-xs text-slate-400">
            {avgExecutionProgress}% avg. completion
          </div>
        </div>
        <div className="px-5 py-5 border-l border-slate-700/70 lg:border-l-0">
          <div className="text-xs text-slate-400">Open Priority Risks</div>
          <div className="mt-1.5 font-mono tabular-nums text-2xl sm:text-3xl font-semibold text-[#EF4444]">
            {highCriticalOpenRisks}
          </div>
          <div className="mt-1 text-xs text-slate-400">
            High or Critical severity
          </div>
        </div>
      </section>

      {/* Business Cases Portfolio Table */}
      <section
        id="business-cases-section"
        aria-labelledby="portfolio-heading"
        className="space-y-4 scroll-mt-24"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-baseline gap-2.5">
              <h2
                id="portfolio-heading"
                className="font-display text-xl sm:text-2xl font-semibold text-[#F8FAFC]"
              >
                Business Cases
              </h2>
              <span className="font-mono tabular-nums text-xs text-slate-400">
                {filteredCases.length === cases.length
                  ? `${cases.length} total`
                  : `${filteredCases.length} of ${cases.length} shown`}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Select a case to load it across Problem Summary, Decision Intelligence, Execution, and Risk Radar.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="relative">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                strokeWidth={1.75}
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search cases..."
                aria-label="Search business cases"
                className="w-full sm:w-56 bg-[#1E293B] border border-slate-700/80 rounded-md pl-9 pr-3 py-2 text-xs text-[#F8FAFC] placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#B91C1C]"
              />
            </div>

            <div
              className="flex items-center gap-1 bg-[#0B111D] p-1 rounded-md border border-slate-800 overflow-x-auto"
              role="group"
              aria-label="Filter cases by workflow stage"
            >
              {STAGE_FILTERS.map((stage) => (
                <button
                  key={stage}
                  type="button"
                  onClick={() => setStageFilter(stage)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    stageFilter === stage
                      ? 'bg-[#1E293B] text-[#F8FAFC]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {stage}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="bg-[#1E293B] border border-slate-700/70 rounded-lg overflow-hidden">
          {filteredCases.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <p className="text-sm text-slate-300">
                No cases match your current search or stage filter.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setStageFilter('All');
                }}
                className="mt-3 text-xs font-medium text-[#EF4444] hover:text-[#F8FAFC] underline underline-offset-4 cursor-pointer"
              >
                Clear filters
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-700/80 text-[11px] font-medium text-slate-400">
                    <th className="py-3 px-4 whitespace-nowrap">Code</th>
                    <th className="py-3 px-4">Business Case</th>
                    <th className="py-3 px-4 whitespace-nowrap">Stage</th>
                    <th className="py-3 px-4 whitespace-nowrap">Urgency</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Est. Impact</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-700/50 text-sm">
                  {filteredCases.map((c) => {
                    const isActive = c.id === activeCaseId;
                    return (
                      <tr
                        key={c.id}
                        className={`transition-colors ${
                          isActive ? 'bg-[#263449]/70' : 'hover:bg-slate-800/50'
                        }`}
                      >
                        <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-slate-300 whitespace-nowrap">
                          {c.code}
                        </td>
                        <td className="py-3.5 px-4 min-w-[260px]">
                          <div className="font-medium text-[#F8FAFC] leading-snug">
                            {c.title}
                          </div>
                          <div className="mt-0.5 text-xs text-slate-400">
                            {c.businessUnit} · {c.owner}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-300 whitespace-nowrap">
                          {c.currentStage}
                        </td>
                        <td
                          className={`py-3.5 px-4 text-xs font-medium whitespace-nowrap ${
                            c.urgency === 'Critical'
                              ? 'text-[#EF4444]'
                              : c.urgency === 'High'
                                ? 'text-amber-400'
                                : 'text-slate-300'
                          }`}
                        >
                          {c.urgency}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-xs text-[#F8FAFC] whitespace-nowrap">
                          {formatCurrencyCompact(c.estimatedImpactUsd)}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              onSelectCase(c.id);
                              onNavigate('problem-summary');
                            }}
                            className="text-xs font-medium text-slate-200 hover:text-[#EF4444] underline underline-offset-4 cursor-pointer"
                          >
                            {isActive ? 'View Active' : 'Open Brief'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* Main Dashboard: 4 Core Platform Modules */}
      <section aria-labelledby="modules-heading">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-5">
          <div>
            <h2
              id="modules-heading"
              className="font-display text-xl sm:text-2xl font-semibold text-[#F8FAFC]"
            >
              Core Platform Modules
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Navigate directly into any pillar of the HANOZEN decision cycle.
            </p>
          </div>
          <span className="text-xs text-slate-400">
            4 modules · Demonstration data
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {modules.map((mod) => {
            const Icon = mod.icon;
            return (
              <button
                key={mod.title}
                type="button"
                onClick={() => onNavigate(mod.page)}
                className="group text-left bg-[#1E293B] hover:bg-[#243247] border border-slate-700/70 hover:border-slate-600 rounded-lg p-6 transition-colors flex flex-col justify-between cursor-pointer"
              >
                <div>
                  <div className="flex items-center justify-between gap-4 mb-4">
                    <div className="flex items-center gap-3">
                      <span className="font-mono tabular-nums text-xs text-[#EF4444] font-medium">
                        {mod.index}.
                      </span>
                      <Icon
                        className="w-5 h-5 text-slate-300 group-hover:text-[#F8FAFC] transition-colors"
                        strokeWidth={1.6}
                      />
                    </div>
                    <span className="font-mono tabular-nums text-xs text-slate-400">
                      {mod.stat}
                    </span>
                  </div>
                  <h3 className="font-display text-lg font-semibold text-[#F8FAFC]">
                    {mod.title}
                  </h3>
                  <p className="mt-2 text-sm text-slate-300 leading-relaxed">
                    {mod.description}
                  </p>
                </div>

                <div className="mt-6 pt-4 border-t border-slate-700/60 flex items-center justify-between text-xs font-medium text-slate-200 group-hover:text-[#F8FAFC]">
                  <span>{mod.actionLabel}</span>
                  <ArrowRight
                    className="w-4 h-4 text-[#EF4444] transition-transform group-hover:translate-x-1"
                    strokeWidth={1.75}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}

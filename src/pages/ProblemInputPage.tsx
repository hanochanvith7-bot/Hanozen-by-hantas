import { useState, FormEvent } from 'react';
import { ArrowRight, RotateCcw } from 'lucide-react';
import { BusinessCase, UrgencyLevel } from '../types/hanozen';

interface ProblemInputPageProps {
  onCreateCase: (newCase: Omit<BusinessCase, 'id' | 'code' | 'submittedDate' | 'currentStage' | 'selectedOptionId' | 'decisionConfirmedAt' | 'decisionRationale'>) => void;
  onCancel: () => void;
}

const BUSINESS_UNITS = [
  'Operations & Procurement',
  'Commercial Strategy',
  'Finance & FP&A',
  'Client Delivery',
  'Product & Engineering',
  'People & Organization',
];

const MAX_IMPACT_USD = 1_000_000_000_000;
const FIELD_LIMITS = {
  titleMax: 160,
  targetHorizonMax: 80,
  summaryStatementMax: 2000,
  backgroundContextMax: 4000,
  desiredOutcomeMax: 1200,
  constraintsMaxItems: 20,
  constraintsItemMax: 300,
  stakeholdersMaxItems: 20,
  stakeholdersItemMax: 120,
  evidenceSourcesMaxItems: 20,
  evidenceSourcesItemMax: 200,
} as const;

export function ProblemInputPage({ onCreateCase, onCancel }: ProblemInputPageProps) {
  const [title, setTitle] = useState('');
  const [businessUnit, setBusinessUnit] = useState(BUSINESS_UNITS[0]);
  const [owner, setOwner] = useState('');
  const [urgency, setUrgency] = useState<UrgencyLevel>('High');
  const [targetHorizon, setTargetHorizon] = useState('Q2 2027 (16 weeks)');
  const [estimatedImpactUsd, setEstimatedImpactUsd] = useState('');
  const [summaryStatement, setSummaryStatement] = useState('');
  const [backgroundContext, setBackgroundContext] = useState('');
  const [desiredOutcome, setDesiredOutcome] = useState('');
  const [constraintsText, setConstraintsText] = useState('');
  const [stakeholdersText, setStakeholdersText] = useState('');
  const [evidenceText, setEvidenceText] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleLoadExample = () => {
    setTitle('Warehouse Overtime & Shift Balancing Across North Hub');
    setBusinessUnit('Operations & Procurement');
    setOwner('Daniel Brooks (Director of Distribution)');
    setUrgency('High');
    setTargetHorizon('Q1–Q2 2027 (18 weeks)');
    setEstimatedImpactUsd('1850000');
    setSummaryStatement(
      'Unplanned weekend overtime rose 24% over the last quarter due to late inbound dock arrivals and uneven shift allocation.'
    );
    setBackgroundContext(
      'Peak wholesale orders cluster between Wednesday and Friday, overloading day-shift pickers while Monday capacity stays 22% underutilized. Current scheduling runs off static weekly spreadsheets.'
    );
    setDesiredOutcome(
      'Reduce overtime payroll expense by 18% within 16 weeks while keeping same-day dispatch compliance above 97%.'
    );
    setConstraintsText(
      'No permanent facility expansion budget in H1 2027\nUnion shift-notice minimum of 14 calendar days\nMaintain existing safety inspection intervals'
    );
    setStakeholdersText(
      'VP Operations, Regional HR Lead, North Hub Shift Supervisors, Key Retail Accounts'
    );
    setEvidenceText(
      'Q4 Payroll Overtime Export (Sample)\nInbound Dock Arrival Log (Sample)'
    );
    setErrorMessage(null);
  };

  const handleClear = () => {
    setTitle('');
    setOwner('');
    setSummaryStatement('');
    setBackgroundContext('');
    setDesiredOutcome('');
    setConstraintsText('');
    setStakeholdersText('');
    setEvidenceText('');
    setEstimatedImpactUsd('');
    setErrorMessage(null);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();

    if (!title.trim() || !owner.trim() || !summaryStatement.trim() || !desiredOutcome.trim()) {
      setErrorMessage(
        'Please complete the Problem Title, Executive Owner, Summary Statement, and Desired Outcome before generating the summary.'
      );
      return;
    }

    const trimmedImpact = estimatedImpactUsd.trim();
    let parsedImpact: number | null = null;
    if (trimmedImpact.length > 0) {
      const cleanedImpact = trimmedImpact.replace(/[$,\s]/g, '');
      if (!/^\d+(?:\.\d+)?$/.test(cleanedImpact)) {
        setErrorMessage(
          'Estimated Impact (USD) must be blank or a valid non-negative number (for example, 0 or 1500000).'
        );
        return;
      }
      const numericImpact = Number(cleanedImpact);
      if (!Number.isFinite(numericImpact) || numericImpact < 0 || numericImpact > MAX_IMPACT_USD) {
        setErrorMessage(
          'Estimated Impact (USD) must be between 0 and 1,000,000,000,000.'
        );
        return;
      }
      parsedImpact = numericImpact === 0 ? 0 : numericImpact;
    }

    const constraints = constraintsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    const stakeholders = stakeholdersText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const evidenceSources = evidenceText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    if (constraints.length > FIELD_LIMITS.constraintsMaxItems) {
      setErrorMessage(`Please enter no more than ${FIELD_LIMITS.constraintsMaxItems} constraints.`);
      return;
    }
    if (constraints.some((c) => c.length > FIELD_LIMITS.constraintsItemMax)) {
      setErrorMessage(`Each constraint must be ${FIELD_LIMITS.constraintsItemMax} characters or fewer.`);
      return;
    }
    if (stakeholders.length > FIELD_LIMITS.stakeholdersMaxItems) {
      setErrorMessage(`Please enter no more than ${FIELD_LIMITS.stakeholdersMaxItems} stakeholder roles.`);
      return;
    }
    if (stakeholders.some((s) => s.length > FIELD_LIMITS.stakeholdersItemMax)) {
      setErrorMessage(`Each stakeholder role must be ${FIELD_LIMITS.stakeholdersItemMax} characters or fewer.`);
      return;
    }
    if (evidenceSources.length > FIELD_LIMITS.evidenceSourcesMaxItems) {
      setErrorMessage(`Please enter no more than ${FIELD_LIMITS.evidenceSourcesMaxItems} reference sources.`);
      return;
    }
    if (evidenceSources.some((eItem) => eItem.length > FIELD_LIMITS.evidenceSourcesItemMax)) {
      setErrorMessage(`Each reference source must be ${FIELD_LIMITS.evidenceSourcesItemMax} characters or fewer.`);
      return;
    }

    setErrorMessage(null);
    onCreateCase({
      title: title.trim(),
      businessUnit,
      owner: owner.trim(),
      targetHorizon: targetHorizon.trim() || 'Q2 2027 (16 weeks)',
      urgency,
      estimatedImpactUsd: parsedImpact,
      summaryStatement: summaryStatement.trim(),
      backgroundContext:
        backgroundContext.trim() ||
        'Initial problem context submitted through the HANOZEN intake form. Further operational evidence can be refined in Problem Summary.',
      desiredOutcome: desiredOutcome.trim(),
      constraints:
        constraints.length > 0
          ? constraints
          : ['Confirm budget threshold with Finance prior to execution'],
      stakeholders:
        stakeholders.length > 0 ? stakeholders : ['Executive Sponsor'],
      evidenceSources:
        evidenceSources.length > 0
          ? evidenceSources
          : ['User-submitted intake notes (Saved locally)'],
      isUserCreated: true,
    });
  };

  return (
    <div className="max-w-4xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <p className="text-xs text-slate-400 mb-1.5">
            <span className="font-semibold text-[#F8FAFC]">HANOZEN</span> by{' '}
            <span className="font-semibold text-[#93C5FD]">HANTAS</span> · Stage 01 · Problem Framing · Saved Locally in Browser
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F8FAFC]">
            Business Problem Input
          </h1>
          <p className="mt-2 text-sm text-slate-300 max-w-2xl leading-relaxed">
            Define the operational or strategic challenge in structured terms. Submitting
            saves a new case in this browser and opens its Problem Summary view, where
            optional, user-triggered AI-assisted Brain analysis is available as an
            unapproved draft until reviewed.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleLoadExample}
            className="px-3.5 py-2 text-xs font-medium text-slate-200 bg-[#1E293B] hover:bg-slate-700 border border-slate-700 rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            Load Example
          </button>
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-400 hover:text-[#F8FAFC] transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Clear
          </button>
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="bg-[#B91C1C]/15 border border-[#B91C1C]/70 rounded-md px-4 py-3 text-sm text-[#FCA5A5]"
        >
          {errorMessage}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="bg-[#1E293B] border border-slate-700/70 rounded-lg p-6 sm:p-8 space-y-6"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="md:col-span-2">
            <label
              htmlFor="problem-title"
              className="block text-xs font-medium text-slate-200 mb-2"
            >
              Problem Title <span className="text-[#EF4444]">*</span>
            </label>
            <input
              id="problem-title"
              type="text"
              maxLength={FIELD_LIMITS.titleMax}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Margin compression across mid-tier logistics contracts"
              className="w-full bg-[#101827] border border-slate-700 rounded-md px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#B91C1C]"
            />
          </div>

          <div>
            <label
              htmlFor="business-unit"
              className="block text-xs font-medium text-slate-200 mb-2"
            >
              Business Unit
            </label>
            <select
              id="business-unit"
              value={businessUnit}
              onChange={(e) => setBusinessUnit(e.target.value)}
              className="w-full bg-[#101827] border border-slate-700 rounded-md px-3.5 py-2.5 text-sm text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]"
            >
              {BUSINESS_UNITS.map((unit) => (
                <option key={unit} value={unit}>
                  {unit}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="case-owner"
              className="block text-xs font-medium text-slate-200 mb-2"
            >
              Executive Owner <span className="text-[#EF4444]">*</span>
            </label>
            <input
              id="case-owner"
              type="text"
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
              placeholder="e.g., Elena Vance (VP Operations)"
              className="w-full bg-[#101827] border border-slate-700 rounded-md px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#B91C1C]"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-200 mb-2">
              Urgency Level
            </span>
            <div className="grid grid-cols-3 gap-1 bg-[#101827] border border-slate-700 p-1 rounded-md">
              {(['Moderate', 'High', 'Critical'] as UrgencyLevel[]).map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setUrgency(level)}
                  className={`py-2 text-xs font-medium rounded transition-colors cursor-pointer ${
                    urgency === level
                      ? level === 'Critical'
                        ? 'bg-[#B91C1C] text-[#F8FAFC]'
                        : 'bg-[#1E293B] text-[#F8FAFC]'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {level}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="target-horizon"
                className="block text-xs font-medium text-slate-200 mb-2"
              >
                Target Horizon
              </label>
              <input
                id="target-horizon"
                type="text"
                maxLength={FIELD_LIMITS.targetHorizonMax}
                value={targetHorizon}
                onChange={(e) => setTargetHorizon(e.target.value)}
                className="w-full bg-[#101827] border border-slate-700 rounded-md px-3 py-2.5 text-sm text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]"
              />
            </div>

            <div>
              <label
                htmlFor="estimated-impact"
                className="block text-xs font-medium text-slate-200 mb-2"
              >
                Est. Impact (USD)
              </label>
              <input
                id="estimated-impact"
                type="text"
                inputMode="decimal"
                value={estimatedImpactUsd}
                onChange={(e) => setEstimatedImpactUsd(e.target.value)}
                placeholder="Optional (blank = not provided)"
                className="w-full bg-[#101827] border border-slate-700 rounded-md px-3 py-2.5 text-sm font-mono tabular-nums text-[#F8FAFC] placeholder:font-sans placeholder:text-xs placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#B91C1C]"
              />
            </div>
          </div>
        </div>

        <div className="pt-5 border-t border-slate-700/70 space-y-5">
          <div>
            <label
              htmlFor="summary-statement"
              className="block text-xs font-medium text-slate-200 mb-2"
            >
              Problem Summary Statement <span className="text-[#EF4444]">*</span>
            </label>
            <textarea
              id="summary-statement"
              rows={2}
              maxLength={FIELD_LIMITS.summaryStatementMax}
              value={summaryStatement}
              onChange={(e) => setSummaryStatement(e.target.value)}
              placeholder="Summarize the issue in one or two clear sentences for executive leadership."
              className="w-full bg-[#101827] border border-slate-700 rounded-md px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#B91C1C]"
            />
          </div>

          <div>
            <label
              htmlFor="background-context"
              className="block text-xs font-medium text-slate-200 mb-2"
            >
              Operational Context & Drivers
            </label>
            <textarea
              id="background-context"
              rows={3}
              maxLength={FIELD_LIMITS.backgroundContextMax}
              value={backgroundContext}
              onChange={(e) => setBackgroundContext(e.target.value)}
              placeholder="Provide key numbers, operational bottlenecks, or recent triggers."
              className="w-full bg-[#101827] border border-slate-700 rounded-md px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#B91C1C]"
            />
          </div>

          <div>
            <label
              htmlFor="desired-outcome"
              className="block text-xs font-medium text-slate-200 mb-2"
            >
              Desired Measurable Outcome <span className="text-[#EF4444]">*</span>
            </label>
            <textarea
              id="desired-outcome"
              rows={2}
              maxLength={FIELD_LIMITS.desiredOutcomeMax}
              value={desiredOutcome}
              onChange={(e) => setDesiredOutcome(e.target.value)}
              placeholder="e.g., Recover 2.0 points of gross margin while keeping SLA compliance above 96%."
              className="w-full bg-[#101827] border border-slate-700 rounded-md px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#B91C1C]"
            />
          </div>
        </div>

        <div className="pt-5 border-t border-slate-700/70 grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <label
              htmlFor="constraints"
              className="block text-xs font-medium text-slate-200 mb-2"
            >
              Key Constraints (one per line)
            </label>
            <textarea
              id="constraints"
              rows={3}
              value={constraintsText}
              onChange={(e) => setConstraintsText(e.target.value)}
              placeholder="Budget cap, timeline deadline, contractual notice period..."
              className="w-full bg-[#101827] border border-slate-700 rounded-md px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#B91C1C]"
            />
          </div>

          <div className="space-y-4">
            <div>
              <label
                htmlFor="stakeholders"
                className="block text-xs font-medium text-slate-200 mb-2"
              >
                Key Stakeholders (comma separated)
              </label>
              <input
                id="stakeholders"
                type="text"
                value={stakeholdersText}
                onChange={(e) => setStakeholdersText(e.target.value)}
                placeholder="CFO, VP Operations, Legal Counsel"
                className="w-full bg-[#101827] border border-slate-700 rounded-md px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#B91C1C]"
              />
            </div>

            <div>
              <label
                htmlFor="evidence-sources"
                className="block text-xs font-medium text-slate-200 mb-2"
              >
                Reference Sources (one per line)
              </label>
              <textarea
                id="evidence-sources"
                rows={3}
                value={evidenceText}
                onChange={(e) => setEvidenceText(e.target.value)}
                placeholder={'Q4 Cost Variance Ledger\nInbound Dock Arrival Log'}
                className="w-full bg-[#101827] border border-slate-700 rounded-md px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#B91C1C]"
              />
            </div>
          </div>
        </div>

        <div className="pt-6 border-t border-slate-700/70 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-4">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2.5 text-sm font-medium text-slate-300 hover:text-[#F8FAFC] transition-colors cursor-pointer"
          >
            Back to Dashboard
          </button>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-2 px-6 py-2.5 text-sm font-medium bg-[#B91C1C] hover:bg-[#991B1B] text-[#F8FAFC] rounded-md transition-colors cursor-pointer min-h-[44px]"
          >
            Create Problem Summary
            <ArrowRight className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>
      </form>
    </div>
  );
}

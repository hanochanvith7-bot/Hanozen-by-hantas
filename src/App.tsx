import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { Layout } from './components/Layout';
import { HomeDashboard } from './pages/HomeDashboard';
import { ProblemInputPage } from './pages/ProblemInputPage';
import { ProblemSummaryPage } from './pages/ProblemSummaryPage';
import { DecisionIntelligencePage } from './pages/DecisionIntelligencePage';
import { ExecutionDashboardPage } from './pages/ExecutionDashboardPage';
import { RiskRadarPage } from './pages/RiskRadarPage';
import { computeSeverity } from './data/sampleData';
import {
  clearWorkspaceState,
  createSeedWorkspaceState,
  loadWorkspaceState,
  saveWorkspaceState,
} from './lib/storage';
import { applyDecisionConfirmation } from './lib/decisionWorkflow';
import {
  BusinessCase,
  DecisionOption,
  ExecutionItem,
  PageId,
  RiskItem,
} from './types/hanozen';

function buildTemplateOptionsForNewCase(newCase: BusinessCase): DecisionOption[] {
  const hasPositiveImpact =
    newCase.estimatedImpactUsd !== null && newCase.estimatedImpactUsd > 0;
  const optACost = hasPositiveImpact
    ? Math.round((newCase.estimatedImpactUsd as number) * 0.16)
    : 0;
  const optAValue = hasPositiveImpact
    ? Math.round((newCase.estimatedImpactUsd as number) * 0.85)
    : 0;
  const optBCost = hasPositiveImpact
    ? Math.round((newCase.estimatedImpactUsd as number) * 0.34)
    : 0;
  const optBValue = hasPositiveImpact
    ? Math.round((newCase.estimatedImpactUsd as number) * 1.05)
    : 0;
  const unestimatedNote =
    newCase.estimatedImpactUsd === null
      ? 'No business impact estimate was supplied — enter verified cost and value figures with Finance before commitment.'
      : newCase.estimatedImpactUsd === 0
        ? 'Supplied business impact is $0 — confirm with Finance whether cost or value estimates apply.'
        : null;

  return [
    {
      id: `${newCase.id}-opt-a`,
      label: 'Option A: Phased Operational Redesign (Template)',
      summary:
        'Targeted process adjustments and staged milestones to capture value within existing capital limits.',
      estimatedCostUsd: optACost,
      projectedValueUsd: optAValue,
      timeToValueWeeks: 12,
      riskExposure: 'Moderate',
      resourceDemand: 'Moderate',
      strategicFit: 84,
      keyAssumptions: [
        ...(unestimatedNote ? [unestimatedNote] : []),
        'Validate baseline metrics before Stage 1 kickoff',
        'Confirm cross-functional stakeholder capacity',
      ],
      tradeOffs: [
        'Sample template option — replace with verified finance inputs',
      ],
      firstActions: [
        'Confirm baseline scope with Executive Sponsor',
        'Assign workstream leads and milestone dates',
      ],
    },
    {
      id: `${newCase.id}-opt-b`,
      label: 'Option B: Rapid Full-Scale Investment (Template)',
      summary:
        'Accelerate rollout through dedicated external support and expanded upfront budget commitment.',
      estimatedCostUsd: optBCost,
      projectedValueUsd: optBValue,
      timeToValueWeeks: 8,
      riskExposure: 'High',
      resourceDemand: 'High',
      strategicFit: 72,
      keyAssumptions: [
        ...(unestimatedNote ? [unestimatedNote] : []),
        'Executive committee approves accelerated capital envelope',
      ],
      tradeOffs: [
        'Higher execution risk if adoption lags schedule',
      ],
      firstActions: [
        'Prepare capital request for CFO sign-off',
      ],
    },
  ];
}

export default function App() {
  const [initialLoad] = useState(() => loadWorkspaceState());
  const [activePage, setActivePage] = useState<PageId>('home');
  const [workspace, setWorkspace] = useState(() => ({
    cases: initialLoad.state.cases,
    optionsByCase: initialLoad.state.optionsByCase,
    executionItems: initialLoad.state.executionItems,
    risks: initialLoad.state.risks,
    activeCaseId: initialLoad.state.activeCaseId,
    counters: initialLoad.state.counters,
  }));
  const [toastMessage, setToastMessage] = useState<string | null>(
    initialLoad.warning ?? null
  );
  const skipInitialPersistRef = useRef<boolean>(
    initialLoad.source === 'storage' || Boolean(initialLoad.warning)
  );
  const storageErrorShownRef = useRef<boolean>(false);

  const { cases, optionsByCase, executionItems, risks, activeCaseId } = workspace;

  const activeCase = useMemo(
    () => cases.find((c) => c.id === activeCaseId) || cases[0],
    [cases, activeCaseId]
  );

  const activeCaseOptions = useMemo(
    () => optionsByCase[activeCase.id] || [],
    [optionsByCase, activeCase.id]
  );

  const notify = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  useEffect(() => {
    if (skipInitialPersistRef.current) {
      skipInitialPersistRef.current = false;
      return;
    }

    const result = saveWorkspaceState(workspace);
    if (!result.ok) {
      if (!storageErrorShownRef.current) {
        storageErrorShownRef.current = true;
        setToastMessage(result.error || 'Could not save changes to this browser.');
      }
    } else {
      storageErrorShownRef.current = false;
    }
  }, [workspace]);

  const handleNavigate = useCallback((page: PageId) => {
    setActivePage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleSelectCase = useCallback((caseId: string) => {
    setWorkspace((prev) => {
      if (!prev.cases.some((c) => c.id === caseId) || prev.activeCaseId === caseId) {
        return prev;
      }
      return {
        ...prev,
        activeCaseId: caseId,
      };
    });
  }, []);

  const handleCreateCase = useCallback(
    (
      draft: Omit<
        BusinessCase,
        | 'id'
        | 'code'
        | 'submittedDate'
        | 'currentStage'
        | 'selectedOptionId'
        | 'decisionConfirmedAt'
        | 'decisionRationale'
      >
    ) => {
      const today = new Date().toISOString().slice(0, 10);
      const newId = `case-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const expectedCode = `HZ-${workspace.counters.nextCaseNum}`;

      setWorkspace((prev) => {
        const nextCaseNum = prev.counters.nextCaseNum;
        const createdCode = `HZ-${nextCaseNum}`;
        const newCase: BusinessCase = {
          ...draft,
          id: newId,
          code: createdCode,
          submittedDate: today,
          currentStage: 'Intelligence',
          selectedOptionId: null,
          decisionConfirmedAt: null,
          decisionRationale: '',
        };

        return {
          ...prev,
          cases: [newCase, ...prev.cases],
          optionsByCase: {
            ...prev.optionsByCase,
            [newId]: buildTemplateOptionsForNewCase(newCase),
          },
          activeCaseId: newId,
          counters: {
            ...prev.counters,
            nextCaseNum: nextCaseNum + 1,
          },
        };
      });

      setActivePage('problem-summary');
      notify(
        `Created ${expectedCode} and saved to this browser. Opening Problem Summary.`
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [workspace.counters.nextCaseNum, notify]
  );

  const handleUpdateCase = useCallback(
    (caseId: string, patch: Partial<BusinessCase>) => {
      setWorkspace((prev) => ({
        ...prev,
        cases: prev.cases.map((c) => (c.id === caseId ? { ...c, ...patch } : c)),
      }));
      notify('Problem brief updated and saved in this browser.');
    },
    [notify]
  );

  const handleConfirmDecision = useCallback(
    (
      caseId: string,
      optionId: string,
      rationale: string,
      seedFirstActions: boolean
    ) => {
      const today = new Date().toISOString().slice(0, 10);
      const preview = applyDecisionConfirmation(workspace, {
        caseId,
        optionId,
        rationale,
        seedFirstActions,
        confirmedDate: today,
      });

      if (!preview.ok) {
        notify(
          preview.reason === 'OPTION_NOT_FOUND'
            ? 'Selected decision option does not belong to this business case.'
            : 'Target business case could not be found.'
        );
        return;
      }

      setWorkspace((prev) => {
        const applied = applyDecisionConfirmation(prev, {
          caseId,
          optionId,
          rationale,
          seedFirstActions,
          confirmedDate: today,
        });
        return applied.ok && applied.nextState ? applied.nextState : prev;
      });

      setActivePage('execution');
      notify(
        preview.addedExecutionCount > 0
          ? `Decision confirmed and saved in this browser. Added ${preview.addedExecutionCount} starter workstream${preview.addedExecutionCount === 1 ? '' : 's'}.`
          : 'Decision confirmed and saved in this browser. Moved case to Execution Dashboard.'
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [workspace, notify]
  );

  const handleUpdateExecutionItem = useCallback(
    (id: string, patch: Partial<ExecutionItem>) => {
      setWorkspace((prev) => ({
        ...prev,
        executionItems: prev.executionItems.map((item) =>
          item.id === id ? { ...item, ...patch } : item
        ),
      }));
    },
    []
  );

  const handleAddExecutionItem = useCallback(
    (item: Omit<ExecutionItem, 'id' | 'code'>) => {
      const cleanTitle = item.title.trim();
      const cleanOwner = item.owner.trim();
      if (
        !cleanTitle ||
        !cleanOwner ||
        typeof item.progress !== 'number' ||
        !Number.isFinite(item.progress) ||
        item.progress < 0 ||
        item.progress > 100
      ) {
        notify('Could not add workstream item: check required fields and progress (0–100).');
        return;
      }
      setWorkspace((prev) => {
        if (!prev.cases.some((c) => c.id === item.caseId)) {
          return prev;
        }
        const nextExecNum = prev.counters.nextExecNum;
        const created: ExecutionItem = {
          ...item,
          title: cleanTitle,
          owner: cleanOwner,
          workstream: item.workstream.trim() || 'Operations',
          dependency: item.dependency.trim(),
          expectedOutcome: item.expectedOutcome.trim(),
          progress: item.progress === 0 ? 0 : Math.round(item.progress),
          id: `ex-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          code: `EX-${nextExecNum}`,
        };
        return {
          ...prev,
          executionItems: [created, ...prev.executionItems],
          counters: {
            ...prev.counters,
            nextExecNum: nextExecNum + 1,
          },
        };
      });
      notify('Added new workstream item and saved in this browser.');
    },
    [notify]
  );

  const handleDeleteExecutionItem = useCallback(
    (id: string) => {
      setWorkspace((prev) => ({
        ...prev,
        executionItems: prev.executionItems.filter((item) => item.id !== id),
      }));
      notify('Removed workstream item and updated saved browser data.');
    },
    [notify]
  );

  const handleUpdateRisk = useCallback(
    (id: string, patch: Partial<RiskItem>) => {
      const today = new Date().toISOString().slice(0, 10);
      setWorkspace((prev) => ({
        ...prev,
        risks: prev.risks.map((r) => {
          if (r.id !== id) return r;
          const nextLikelihood =
            patch.likelihood !== undefined &&
            Number.isInteger(patch.likelihood) &&
            patch.likelihood >= 1 &&
            patch.likelihood <= 5
              ? patch.likelihood
              : r.likelihood;
          const nextImpact =
            patch.impact !== undefined &&
            Number.isInteger(patch.impact) &&
            patch.impact >= 1 &&
            patch.impact <= 5
              ? patch.impact
              : r.impact;
          const nextExposureStatus =
            patch.exposureEstimateStatus === 'unestimated' ||
            patch.exposureEstimateStatus === 'provided'
              ? patch.exposureEstimateStatus
              : patch.exposureEstimateUsd !== undefined &&
                  typeof patch.exposureEstimateUsd === 'number' &&
                  Number.isFinite(patch.exposureEstimateUsd) &&
                  patch.exposureEstimateUsd >= 0
                ? 'provided'
                : r.exposureEstimateStatus;
          const nextExposure =
            nextExposureStatus === 'unestimated'
              ? 0
              : patch.exposureEstimateUsd !== undefined &&
                  typeof patch.exposureEstimateUsd === 'number' &&
                  Number.isFinite(patch.exposureEstimateUsd) &&
                  patch.exposureEstimateUsd >= 0
                ? patch.exposureEstimateUsd === 0
                  ? 0
                  : patch.exposureEstimateUsd
                : r.exposureEstimateUsd;
          const updated: RiskItem = {
            ...r,
            ...patch,
            likelihood: nextLikelihood,
            impact: nextImpact,
            exposureEstimateUsd: nextExposure,
            ...(nextExposureStatus !== undefined ? { exposureEstimateStatus: nextExposureStatus } : {}),
            lastReviewed: today,
          };
          return {
            ...updated,
            severity: computeSeverity(updated.likelihood, updated.impact),
          };
        }),
      }));
      notify('Risk status updated and saved in this browser.');
    },
    [notify]
  );

  const handleAddRisk = useCallback(
    (risk: Omit<RiskItem, 'id' | 'code' | 'severity' | 'lastReviewed'>) => {
      const cleanTitle = risk.title.trim();
      const cleanOwner = risk.owner.trim();
      if (
        !cleanTitle ||
        !cleanOwner ||
        !Number.isInteger(risk.likelihood) ||
        risk.likelihood < 1 ||
        risk.likelihood > 5 ||
        !Number.isInteger(risk.impact) ||
        risk.impact < 1 ||
        risk.impact > 5 ||
        typeof risk.exposureEstimateUsd !== 'number' ||
        !Number.isFinite(risk.exposureEstimateUsd) ||
        risk.exposureEstimateUsd < 0 ||
        (risk.exposureEstimateStatus !== undefined &&
          risk.exposureEstimateStatus !== 'unestimated' &&
          risk.exposureEstimateStatus !== 'provided')
      ) {
        notify('Could not add risk item: check required fields, scores (1–5), and exposure.');
        return;
      }
      const today = new Date().toISOString().slice(0, 10);
      setWorkspace((prev) => {
        if (!prev.cases.some((c) => c.id === risk.caseId)) {
          return prev;
        }
        const nextRiskNum = prev.counters.nextRiskNum;
        const normalizedExposure =
          risk.exposureEstimateStatus === 'unestimated' || risk.exposureEstimateUsd === 0
            ? 0
            : risk.exposureEstimateUsd;
        const created: RiskItem = {
          ...risk,
          title: cleanTitle,
          owner: cleanOwner,
          exposureEstimateUsd: normalizedExposure,
          ...(risk.exposureEstimateStatus !== undefined
            ? { exposureEstimateStatus: risk.exposureEstimateStatus }
            : {}),
          description: risk.description.trim(),
          mitigationPlan: risk.mitigationPlan.trim(),
          id: `rk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          code: `RK-${nextRiskNum}`,
          severity: computeSeverity(risk.likelihood, risk.impact),
          lastReviewed: today,
        };
        return {
          ...prev,
          risks: [created, ...prev.risks],
          counters: {
            ...prev.counters,
            nextRiskNum: nextRiskNum + 1,
          },
        };
      });
      notify('Logged new risk item and saved in this browser.');
    },
    [notify]
  );

  const handleResetDemoData = useCallback(() => {
    clearWorkspaceState();
    const seed = createSeedWorkspaceState();
    setWorkspace({
      cases: seed.cases,
      optionsByCase: seed.optionsByCase,
      executionItems: seed.executionItems,
      risks: seed.risks,
      activeCaseId: seed.activeCaseId,
      counters: seed.counters,
    });
    setActivePage('home');
    notify('Restored original demonstration sample data and reset saved browser storage.');
  }, [notify]);

  return (
    <Layout
      activePage={activePage}
      onNavigate={handleNavigate}
      activeCase={activeCase}
      cases={cases}
      onSelectCase={handleSelectCase}
      onResetDemoData={handleResetDemoData}
      toastMessage={toastMessage}
      onDismissToast={() => setToastMessage(null)}
    >
      {activePage === 'home' && (
        <HomeDashboard
          cases={cases}
          executionItems={executionItems}
          risks={risks}
          activeCaseId={activeCase.id}
          onSelectCase={handleSelectCase}
          onNavigate={handleNavigate}
        />
      )}

      {activePage === 'problem-input' && (
        <ProblemInputPage
          onCreateCase={handleCreateCase}
          onCancel={() => handleNavigate('home')}
        />
      )}

      {activePage === 'problem-summary' && (
        <ProblemSummaryPage
          activeCase={activeCase}
          cases={cases}
          onSelectCase={handleSelectCase}
          onUpdateCase={handleUpdateCase}
          onNavigate={handleNavigate}
        />
      )}

      {activePage === 'decision-intelligence' && (
        <DecisionIntelligencePage
          activeCase={activeCase}
          options={activeCaseOptions}
          onConfirmDecision={handleConfirmDecision}
          onNavigate={handleNavigate}
        />
      )}

      {activePage === 'execution' && (
        <ExecutionDashboardPage
          activeCase={activeCase}
          executionItems={executionItems}
          options={activeCaseOptions}
          risks={risks}
          onUpdateItem={handleUpdateExecutionItem}
          onAddItem={handleAddExecutionItem}
          onDeleteItem={handleDeleteExecutionItem}
          onNavigate={handleNavigate}
        />
      )}

      {activePage === 'risk-radar' && (
        <RiskRadarPage
          activeCase={activeCase}
          risks={risks}
          options={activeCaseOptions}
          executionItems={executionItems}
          onUpdateRisk={handleUpdateRisk}
          onAddRisk={handleAddRisk}
        />
      )}
    </Layout>
  );
}

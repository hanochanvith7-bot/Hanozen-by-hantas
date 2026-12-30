import type { BusinessCase, DecisionOption, ExecutionItem } from '../types/hanozen';

export interface DecisionConfirmationWorkspace {
  cases: BusinessCase[];
  optionsByCase: Record<string, DecisionOption[]>;
  executionItems: ExecutionItem[];
  counters: {
    nextCaseNum: number;
    nextExecNum: number;
    nextRiskNum: number;
  };
}

export type DecisionConfirmationResult =
  | {
      ok: true;
      nextWorkspace: DecisionConfirmationWorkspace;
      addedExecutionCount: number;
    }
  | {
      ok: false;
      reason: 'CASE_NOT_FOUND' | 'OPTION_NOT_FOUND';
    };

function normalizeActionTitle(title: string): string {
  return title.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Pure manual decision confirmation transition.
 * Rejects unknown case IDs or invalid option IDs, preserves existing unrelated data,
 * avoids duplicate starter workstreams (case- and whitespace-insensitively),
 * and skips blank action titles. Never triggered by AI evaluation.
 */
export function applyDecisionConfirmation<T extends DecisionConfirmationWorkspace>(
  workspace: T,
  params: {
    caseId: string;
    optionId: string;
    rationale: string;
    seedFirstActions: boolean;
    confirmedDate: string;
    idFactory?: (index: number) => string;
  }
): DecisionConfirmationResult & { nextState?: T } {
  const { caseId, optionId, rationale, seedFirstActions, confirmedDate } = params;
  const targetCase = workspace.cases.find((c) => c.id === caseId);
  if (!targetCase) {
    return { ok: false, reason: 'CASE_NOT_FOUND' };
  }

  const targetOptions = workspace.optionsByCase[caseId] || [];
  const chosenOption = targetOptions.find((o) => o.id === optionId);
  if (!chosenOption) {
    return { ok: false, reason: 'OPTION_NOT_FOUND' };
  }

  const trimmedRationale = rationale.trim();
  const nextRationale =
    trimmedRationale ||
    `Selected ${chosenOption.label} based on comparative cost, timeline, and risk trade-offs.`;

  let nextExecutionItems = workspace.executionItems;
  let nextExecNum = workspace.counters.nextExecNum;
  let addedExecutionCount = 0;

  if (seedFirstActions) {
    const existingKeys = new Set(
      workspace.executionItems
        .filter((item) => item.caseId === caseId)
        .map((item) => normalizeActionTitle(item.title))
    );
    const ownerLabel = targetCase.owner.split(' (')[0].trim() || 'Executive Sponsor';
    const toAdd: ExecutionItem[] = [];

    chosenOption.firstActions.forEach((rawActionTitle, idx) => {
      const cleanedTitle = rawActionTitle.trim().replace(/\s+/g, ' ');
      if (!cleanedTitle) return;
      const key = cleanedTitle.toLowerCase();
      if (existingKeys.has(key)) return;
      existingKeys.add(key);

      toAdd.push({
        id: params.idFactory
          ? params.idFactory(idx)
          : `ex-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        caseId,
        code: `EX-${nextExecNum}`,
        workstream: 'Launch',
        title: cleanedTitle,
        owner: ownerLabel,
        dueDate: '2027-02-15',
        progress: 0,
        status: 'On Track',
        dependency: 'Decision sign-off complete',
        expectedOutcome: 'Initial execution step verified',
      });
      nextExecNum += 1;
    });

    if (toAdd.length > 0) {
      nextExecutionItems = [...toAdd, ...workspace.executionItems];
      addedExecutionCount = toAdd.length;
    }
  }

  const nextState: T = {
    ...workspace,
    cases: workspace.cases.map((c) =>
      c.id === caseId
        ? {
            ...c,
            selectedOptionId: chosenOption.id,
            decisionConfirmedAt: confirmedDate,
            decisionRationale: nextRationale,
            currentStage: 'Execution',
          }
        : c
    ),
    executionItems: nextExecutionItems,
    counters: {
      ...workspace.counters,
      nextExecNum,
    },
  };

  return {
    ok: true,
    nextWorkspace: nextState,
    nextState,
    addedExecutionCount,
  };
}

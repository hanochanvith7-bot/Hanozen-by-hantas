import { ArrowRight } from 'lucide-react';
import { WORKFLOW_STAGES } from '../data/sampleData';
import { PageId, WorkflowStage } from '../types/hanozen';

interface WorkflowRibbonProps {
  activePage: PageId;
  currentCaseStage: WorkflowStage;
  onNavigate: (page: PageId) => void;
}

export function WorkflowRibbon({
  activePage,
  currentCaseStage,
  onNavigate,
}: WorkflowRibbonProps) {
  const stageIndex = WORKFLOW_STAGES.findIndex((s) => s.id === currentCaseStage);

  return (
    <nav
      aria-label="Core decision workflow"
      className="bg-[#1E293B]/60 border-b border-slate-700/60"
    >
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-3 overflow-x-auto">
        <div className="flex items-center justify-between gap-2 min-w-[680px]">
          {WORKFLOW_STAGES.map((stage, idx) => {
            const isViewing = activePage === stage.page;
            const isCurrentCaseStage = stage.id === currentCaseStage;
            const isCompleted = idx < stageIndex;

            return (
              <div key={stage.id} className="flex items-center flex-1 gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => onNavigate(stage.page)}
                  className={`group flex-1 text-left px-3 py-2 rounded-md transition-colors cursor-pointer whitespace-nowrap min-h-[40px] ${
                    isViewing
                      ? 'bg-[#B91C1C]/15 text-[#F8FAFC] ring-1 ring-inset ring-[#B91C1C]/70'
                      : 'hover:bg-slate-800/80 text-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-mono tabular-nums text-[11px] font-medium ${
                        isViewing
                          ? 'text-[#F8FAFC]'
                          : isCurrentCaseStage
                            ? 'text-[#EF4444]'
                            : isCompleted
                              ? 'text-emerald-400'
                              : 'text-slate-500'
                      }`}
                    >
                      0{idx + 1}
                    </span>
                    <span className="text-xs font-semibold tracking-wide truncate">
                      {stage.label}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400 truncate">
                    {isCurrentCaseStage
                      ? 'Active Stage'
                      : isCompleted
                        ? 'Reviewed'
                        : stage.description.split(',')[0]}
                  </div>
                </button>
                {idx < WORKFLOW_STAGES.length - 1 && (
                  <ArrowRight
                    className="w-3.5 h-3.5 text-slate-600 shrink-0"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </nav>
  );
}

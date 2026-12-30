import { useState, ReactNode } from 'react';
import {
  LayoutDashboard,
  FilePlus2,
  FileText,
  GitBranch,
  PlaySquare,
  ShieldAlert,
  Menu,
  X,
  RotateCcw,
  Plus,
} from 'lucide-react';
import { BusinessCase, PageId } from '../types/hanozen';
import { HanozenLogo, HantasLogo } from './HanozenLogo';
import { WorkflowRibbon } from './WorkflowRibbon';

interface LayoutProps {
  activePage: PageId;
  onNavigate: (page: PageId) => void;
  activeCase: BusinessCase;
  cases: BusinessCase[];
  onSelectCase: (caseId: string) => void;
  onResetDemoData: () => void;
  toastMessage: string | null;
  onDismissToast: () => void;
  children: ReactNode;
}

const NAV_ITEMS: {
  id: PageId;
  label: string;
  icon: typeof LayoutDashboard;
  group: string;
}[] = [
  { id: 'home', label: 'Home Dashboard', icon: LayoutDashboard, group: 'Overview' },
  { id: 'problem-input', label: 'Business Problem Input', icon: FilePlus2, group: 'Workflow' },
  { id: 'problem-summary', label: 'Problem Summary', icon: FileText, group: 'Workflow' },
  { id: 'decision-intelligence', label: 'Decision Intelligence', icon: GitBranch, group: 'Workflow' },
  { id: 'execution', label: 'Execution Dashboard', icon: PlaySquare, group: 'Workflow' },
  { id: 'risk-radar', label: 'Risk Radar', icon: ShieldAlert, group: 'Workflow' },
];

const PAGE_TITLES: Record<PageId, string> = {
  home: 'Home Dashboard',
  'problem-input': 'Business Problem Input',
  'problem-summary': 'Problem Summary',
  'decision-intelligence': 'Decision Intelligence',
  execution: 'Execution Dashboard',
  'risk-radar': 'Risk Radar',
};

export function Layout({
  activePage,
  onNavigate,
  activeCase,
  cases,
  onSelectCase,
  onResetDemoData,
  toastMessage,
  onDismissToast,
  children,
}: LayoutProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleNavClick = (page: PageId) => {
    onNavigate(page);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#101827] text-[#F8FAFC] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 lg:left-0 bg-[#0B111D] border-r border-slate-800/90 z-30">
        <div className="px-4 py-4 border-b border-slate-800/80 space-y-2.5">
          <div className="flex items-center gap-2.5">
            <HanozenLogo size="sm" showLabel={false} />
            <button
              type="button"
              onClick={() => handleNavClick('home')}
              className="text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B91C1C] rounded min-w-0"
            >
              <div className="font-display text-sm font-bold tracking-wider text-[#F8FAFC] leading-none">
                HANOZEN
              </div>
              <div className="text-[11px] text-slate-400 mt-1 leading-none">
                Product · Red <span className="font-mono text-[#FCA5A5]">#B91C1C</span>
              </div>
            </button>
          </div>
          <div className="flex items-center gap-2.5 pt-2 border-t border-slate-800/70">
            <HantasLogo size="sm" showLabel={false} />
            <div className="min-w-0">
              <div className="font-display text-xs font-semibold tracking-wider text-[#F8FAFC] leading-none">
                by HANTAS
              </div>
              <div className="text-[10px] text-slate-400 mt-1 leading-none">
                Company · Blue <span className="font-mono text-[#93C5FD]">#2563EB</span>
              </div>
            </div>
          </div>
          <p className="text-[10px] leading-snug text-slate-400">
            Official HANOZEN &amp; HANTAS logos
          </p>
        </div>

        <nav className="flex-1 px-3 py-5 overflow-y-auto space-y-6" aria-label="Main navigation">
          <div>
            <div className="px-3 mb-2 text-[11px] font-medium text-slate-500">
              Platform
            </div>
            <ul className="space-y-1">
              {NAV_ITEMS.filter((item) => item.group === 'Overview').map((item) => {
                const Icon = item.icon;
                const active = activePage === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => handleNavClick(item.id)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#1E293B] text-[#F8FAFC]'
                          : 'text-slate-400 hover:text-[#F8FAFC] hover:bg-[#1E293B]/50'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${active ? 'text-[#EF4444]' : 'text-slate-500'}`}
                        strokeWidth={1.75}
                      />
                      <span className="truncate">{item.label}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div>
            <div className="px-3 mb-2 text-[11px] font-medium text-slate-500">
              Decision Workflow
            </div>
            <ul className="space-y-1">
              {NAV_ITEMS.filter((item) => item.group === 'Workflow').map((item) => {
                const Icon = item.icon;
                const active = activePage === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => handleNavClick(item.id)}
                      className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#1E293B] text-[#F8FAFC]'
                          : 'text-slate-400 hover:text-[#F8FAFC] hover:bg-[#1E293B]/50'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${active ? 'text-[#EF4444]' : 'text-slate-500'}`}
                        strokeWidth={1.75}
                      />
                      <span className="truncate">{item.label}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="pt-4 border-t border-slate-800/80 px-3">
            <label
              htmlFor="sidebar-case-select"
              className="block text-[11px] font-medium text-slate-500 mb-2"
            >
              Active Case
            </label>
            <select
              id="sidebar-case-select"
              value={activeCase.id}
              onChange={(e) => onSelectCase(e.target.value)}
              className="w-full bg-[#1E293B] border border-slate-700/80 rounded-md px-2.5 py-2 text-xs text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#B91C1C] cursor-pointer"
            >
              {cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.title.length > 26 ? `${c.title.slice(0, 26)}…` : c.title}
                </option>
              ))}
            </select>
          </div>
        </nav>

        <div className="p-4 border-t border-slate-800/80 space-y-3">
          <div className="text-[11px] leading-relaxed text-slate-400">
            Sample Data · Demo Prototype
            <br />
            Saved in this browser (localStorage). Optional AI analysis drafts are not auto-saved; no cloud sync or sign-in.
          </div>
          <button
            type="button"
            onClick={onResetDemoData}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-300 bg-[#1E293B] hover:bg-slate-700/80 border border-slate-700/70 rounded-md transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.75} />
            Reset Sample Data
          </button>
        </div>
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[85vw] bg-[#0B111D] border-r border-slate-800 flex flex-col z-10">
            <div className="px-4 py-3.5 flex items-start justify-between gap-2 border-b border-slate-800">
              <div className="space-y-2 min-w-0">
                <div className="flex items-center gap-2">
                  <HanozenLogo size="sm" showLabel={false} />
                  <div>
                    <div className="font-display text-sm font-bold tracking-wider text-[#F8FAFC] leading-none">
                      HANOZEN
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 leading-none">
                      by <span className="text-[#93C5FD] font-medium">HANTAS</span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <HantasLogo size="sm" showLabel={false} />
                  <span className="text-[10px] text-slate-400 leading-tight">
                    Company · Blue <span className="font-mono text-[#93C5FD]">#2563EB</span>
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 text-slate-400 hover:text-[#F8FAFC] min-w-[44px] min-h-[44px] flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="flex-1 px-3 py-4 overflow-y-auto space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activePage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    className={`w-full flex items-center gap-3 px-3 py-3 rounded-md text-sm font-medium transition-colors cursor-pointer min-h-[44px] ${
                      active
                        ? 'bg-[#1E293B] text-[#F8FAFC]'
                        : 'text-slate-400 hover:text-[#F8FAFC] hover:bg-[#1E293B]/60'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${active ? 'text-[#EF4444]' : 'text-slate-500'}`}
                      strokeWidth={1.75}
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}

              <div className="pt-4 mt-4 border-t border-slate-800 px-2">
                <label
                  htmlFor="mobile-case-select"
                  className="block text-[11px] font-medium text-slate-500 mb-2"
                >
                  Active Case
                </label>
                <select
                  id="mobile-case-select"
                  value={activeCase.id}
                  onChange={(e) => {
                    onSelectCase(e.target.value);
                    setMobileMenuOpen(false);
                  }}
                  className="w-full bg-[#1E293B] border border-slate-700 rounded-md px-3 py-2.5 text-xs text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-[#B91C1C]"
                >
                  {cases.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} · {c.title}
                    </option>
                  ))}
                </select>
              </div>
            </nav>

            <div className="p-4 border-t border-slate-800 space-y-3">
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Sample Data · Demo Prototype. Changes are saved in this browser only (no cloud sync).
              </p>
              <button
                type="button"
                onClick={() => {
                  onResetDemoData();
                  setMobileMenuOpen(false);
                }}
                className="w-full flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-medium text-slate-200 bg-[#1E293B] border border-slate-700 rounded-md min-h-[44px]"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Sample Data
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar Contract */}
        <header className="sticky top-0 z-20 h-16 bg-[#101827]/95 backdrop-blur-sm border-b border-slate-800/90 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-slate-300 hover:text-[#F8FAFC] min-w-[44px] min-h-[44px] flex items-center justify-center cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
                <span className="font-display font-bold tracking-wide text-[#F8FAFC]">
                  HANOZEN
                </span>
                <span className="text-xs text-slate-400">
                  by <span className="font-semibold text-[#93C5FD]">HANTAS</span>
                </span>
              </span>
              <span className="hidden sm:inline text-slate-600" aria-hidden="true">
                /
              </span>
              <span className="font-display font-semibold text-[#F8FAFC] truncate">
                {PAGE_TITLES[activePage]}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('problem-input')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs sm:text-sm font-medium bg-[#B91C1C] hover:bg-[#991B1B] text-[#F8FAFC] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[40px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[#101827] focus-visible:ring-[#EF4444]"
          >
            <Plus className="w-4 h-4 shrink-0" strokeWidth={2} />
            New Problem
          </button>
        </header>

        {/* Core 5-Stage Workflow Ribbon */}
        <WorkflowRibbon
          activePage={activePage}
          currentCaseStage={activeCase.currentStage}
          onNavigate={onNavigate}
        />

        {/* Inline Toast Banner */}
        {toastMessage && (
          <div className="max-w-[1280px] w-full mx-auto px-4 sm:px-6 lg:px-8 pt-4">
            <div
              role="status"
              className="flex items-center justify-between gap-4 bg-[#1E293B] border border-slate-700 rounded-md px-4 py-3 text-sm text-[#F8FAFC]"
            >
              <span>{toastMessage}</span>
              <button
                type="button"
                onClick={onDismissToast}
                className="text-xs font-medium text-slate-300 hover:text-[#F8FAFC] cursor-pointer whitespace-nowrap shrink-0"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Viewport Content */}
        <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          {children}
        </main>

        {/* Quiet, Honest Footer */}
        <footer className="border-t border-slate-800/80 mt-auto">
          <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col md:flex-row md:items-center justify-between gap-4 text-xs text-slate-400">
            <div className="flex flex-wrap items-center gap-3">
              <HanozenLogo size="sm" />
              <span className="text-slate-600" aria-hidden="true">
                ·
              </span>
              <HantasLogo size="sm" />
              <span className="hidden sm:inline text-slate-600" aria-hidden="true">
                ·
              </span>
              <span className="font-display font-semibold text-slate-200">
                HANOZEN by HANTAS
              </span>
              <span aria-hidden="true">·</span>
              <span>Where Intelligence Becomes Action.</span>
            </div>
            <div className="space-y-0.5 text-left md:text-right">
              <div className="font-medium text-slate-200">Founder &amp; Creator</div>
              <div className="font-semibold text-[#F8FAFC]">Erragudla Hanoch Anvith</div>
              <div className="text-[11px] text-slate-400">Founder of HANTAS · Creator of HANOZEN</div>
              <div className="text-[10px] text-slate-500 mt-1">Demonstration sample data only</div>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}

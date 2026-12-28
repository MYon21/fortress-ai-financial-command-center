import { Component, lazy, Suspense, type ErrorInfo, type ReactNode } from "react";
import { AppShell } from "./components/AppShell";
import { FinanceProvider, useFinance } from "./context/FinanceContext";
import { VoiceProvider } from "./context/VoiceContext";
import { CommandCenterWorkspace } from "./workspaces/CommandCenterWorkspace";

// Lazy-load secondary workspaces so initial Command Center startup stays lean and responsive
const TransactionsWorkspace = lazy(() =>
  import("./workspaces/CoreFinanceWorkspaces").then((m) => ({ default: m.TransactionsWorkspace }))
);
const StatementAnalysisWorkspace = lazy(() =>
  import("./workspaces/StatementWorkspaces").then((m) => ({ default: m.StatementAnalysisWorkspace }))
);
const ImportHistoryWorkspace = lazy(() =>
  import("./workspaces/StatementWorkspaces").then((m) => ({ default: m.ImportHistoryWorkspace }))
);
const BudgetWorkspace = lazy(() =>
  import("./workspaces/CoreFinanceWorkspaces").then((m) => ({ default: m.BudgetWorkspace }))
);
const BillsCalendarWorkspace = lazy(() =>
  import("./workspaces/CoreFinanceWorkspaces").then((m) => ({ default: m.BillsCalendarWorkspace }))
);
const DebtWorkspace = lazy(() =>
  import("./workspaces/PlanningWorkspaces").then((m) => ({ default: m.DebtWorkspace }))
);
const SavingsGoalsWorkspace = lazy(() =>
  import("./workspaces/PlanningWorkspaces").then((m) => ({ default: m.SavingsGoalsWorkspace }))
);
const CreditWorkspace = lazy(() =>
  import("./workspaces/PlanningWorkspaces").then((m) => ({ default: m.CreditWorkspace }))
);
const PaycheckWorkspace = lazy(() =>
  import("./workspaces/PlanningWorkspaces").then((m) => ({ default: m.PaycheckWorkspace }))
);
const EarlyWarningWorkspace = lazy(() =>
  import("./workspaces/PlanningWorkspaces").then((m) => ({ default: m.EarlyWarningWorkspace }))
);
const DigitalTwinWorkspace = lazy(() =>
  import("./workspaces/WealthWorkspaces").then((m) => ({ default: m.DigitalTwinWorkspace }))
);
const PurchaseAdvisorWorkspace = lazy(() =>
  import("./workspaces/WealthWorkspaces").then((m) => ({ default: m.PurchaseAdvisorWorkspace }))
);
const WealthBuilderWorkspace = lazy(() =>
  import("./workspaces/WealthWorkspaces").then((m) => ({ default: m.WealthBuilderWorkspace }))
);
const RetirementWorkspace = lazy(() =>
  import("./workspaces/WealthWorkspaces").then((m) => ({ default: m.RetirementWorkspace }))
);
const NetWorthWorkspace = lazy(() =>
  import("./workspaces/WealthWorkspaces").then((m) => ({ default: m.NetWorthWorkspace }))
);
const KanbanWorkspace = lazy(() =>
  import("./workspaces/KanbanWorkspace").then((m) => ({ default: m.KanbanWorkspace }))
);
const MentorWorkspace = lazy(() =>
  import("./workspaces/MentorWorkspace").then((m) => ({ default: m.MentorWorkspace }))
);
const AcademyWorkspace = lazy(() =>
  import("./workspaces/OperationsWorkspaces").then((m) => ({ default: m.AcademyWorkspace }))
);
const HermesOpsWorkspace = lazy(() =>
  import("./workspaces/OperationsWorkspaces").then((m) => ({ default: m.HermesOpsWorkspace }))
);
const ApprovalsWorkspace = lazy(() =>
  import("./workspaces/OperationsWorkspaces").then((m) => ({ default: m.ApprovalsWorkspace }))
);
const SettingsWorkspace = lazy(() =>
  import("./workspaces/OperationsWorkspaces").then((m) => ({ default: m.SettingsWorkspace }))
);

function WorkspaceFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="fortress-panel rounded-lg p-8 flex flex-col items-center justify-center gap-3 min-h-[260px]"
    >
      <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#00D9FF]/30 border-t-[#00D9FF]" />
      <p className="font-mono-num text-xs uppercase tracking-[0.16em] text-[#8194AA]">
        Loading Workspace…
      </p>
    </div>
  );
}

function WorkspaceRouter() {
  const { activeWorkspace } = useFinance();

  switch (activeWorkspace) {
    case "command-center":
      return <CommandCenterWorkspace />;
    case "transactions":
      return <TransactionsWorkspace />;
    case "statement-analysis":
      return <StatementAnalysisWorkspace />;
    case "import-history":
      return <ImportHistoryWorkspace />;
    case "budget":
      return <BudgetWorkspace />;
    case "bills-calendar":
      return <BillsCalendarWorkspace />;
    case "debt":
      return <DebtWorkspace />;
    case "savings-goals":
      return <SavingsGoalsWorkspace />;
    case "credit":
      return <CreditWorkspace />;
    case "paycheck":
      return <PaycheckWorkspace />;
    case "early-warning":
      return <EarlyWarningWorkspace />;
    case "digital-twin":
      return <DigitalTwinWorkspace />;
    case "purchase-advisor":
      return <PurchaseAdvisorWorkspace />;
    case "kanban":
      return <KanbanWorkspace />;
    case "mentor":
      return <MentorWorkspace />;
    case "academy":
      return <AcademyWorkspace />;
    case "wealth-builder":
      return <WealthBuilderWorkspace />;
    case "retirement":
      return <RetirementWorkspace />;
    case "net-worth":
      return <NetWorthWorkspace />;
    case "hermes-ops":
      return <HermesOpsWorkspace />;
    case "approvals":
      return <ApprovalsWorkspace />;
    case "settings":
      return <SettingsWorkspace />;
    default:
      return <CommandCenterWorkspace />;
  }
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || "Unexpected rendering error.",
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("FORTRESS FINANCIAL UI error:", error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="fortress-grid-bg min-h-[100dvh] flex items-center justify-center p-5 text-[#EAF6FF]">
          <div className="fortress-panel-bright corner-bracket w-full max-w-md rounded-lg p-6 text-center space-y-4">
            <h1 className="font-display text-base font-bold tracking-[0.12em] uppercase text-[#FFD166]">
              Display Recovery Needed
            </h1>
            <p className="text-xs leading-relaxed text-[#EAF6FF]/85">
              Something interrupted rendering on this device. Your saved browser data has not been erased.
            </p>
            <p className="font-mono-num text-[11px] text-[#8194AA] break-words">
              {this.state.message}
            </p>
            <div className="flex flex-wrap justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded bg-[#00D9FF] px-4 py-2 text-xs font-semibold text-[#050A12] cursor-pointer"
              >
                Reload App
              </button>
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: "" })}
                className="rounded border border-[#00D9FF]/45 px-4 py-2 text-xs text-[#00D9FF] cursor-pointer"
              >
                Try Again
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <FinanceProvider>
        <VoiceProvider>
          <AppShell>
            <Suspense fallback={<WorkspaceFallback />}>
              <WorkspaceRouter />
            </Suspense>
          </AppShell>
        </VoiceProvider>
      </FinanceProvider>
    </AppErrorBoundary>
  );
}

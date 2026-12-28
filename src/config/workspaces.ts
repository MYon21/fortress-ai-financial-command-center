import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  Bot,
  Calculator,
  Calendar,
  CheckSquare,
  Compass,
  CreditCard,
  FileSearch,
  GraduationCap,
  History,
  KanbanSquare,
  LayoutDashboard,
  PiggyBank,
  Scale,
  Settings,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Umbrella,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { WorkspaceId } from "../types/finance";

export interface WorkspaceDefinition {
  id: WorkspaceId;
  label: string;
  shortLabel: string;
  group: "Core" | "Planning" | "Wealth" | "Intelligence";
  icon: LucideIcon;
  description: string;
}

export const WORKSPACES: WorkspaceDefinition[] = [
  { id: "command-center", label: "Command Center", shortLabel: "Command", group: "Core", icon: LayoutDashboard, description: "Unified household financial operating console" },
  { id: "transactions", label: "Transactions", shortLabel: "Transactions", group: "Core", icon: ArrowLeftRight, description: "Searchable cash ledger, statement import, and CSV export" },
  { id: "statement-analysis", label: "Statement Analysis", shortLabel: "Statements", group: "Core", icon: FileSearch, description: "Bank statement preview, reconciliation, review queue, and financial evaluation" },
  { id: "import-history", label: "Import History", shortLabel: "Imports", group: "Core", icon: History, description: "Audit history, original files, and confirmed batch rollbacks" },
  { id: "budget", label: "Budget Management", shortLabel: "Budget", group: "Core", icon: Wallet, description: "Monthly spending envelopes and variance" },
  { id: "bills-calendar", label: "Bills and Calendar", shortLabel: "Calendar", group: "Core", icon: Calendar, description: "Upcoming bills, income dates, and reviews" },
  { id: "debt", label: "Debt Management", shortLabel: "Debt", group: "Planning", icon: Scale, description: "Avalanche vs snowball payoff simulator" },
  { id: "savings-goals", label: "Savings Goals", shortLabel: "Savings", group: "Planning", icon: PiggyBank, description: "Emergency reserves and sinking funds" },
  { id: "credit", label: "Credit Management", shortLabel: "Credit", group: "Planning", icon: CreditCard, description: "Utilization factors and score checklist" },
  { id: "paycheck", label: "Paycheck Allocation", shortLabel: "Paycheck", group: "Planning", icon: Calculator, description: "Automated payday routing percentages" },
  { id: "early-warning", label: "Financial Early Warning", shortLabel: "Alerts", group: "Planning", icon: AlertTriangle, description: "Risk signals and liquid runway monitor" },
  { id: "digital-twin", label: "Financial Digital Twin", shortLabel: "Digital Twin", group: "Wealth", icon: Activity, description: "10-year household net worth simulation" },
  { id: "purchase-advisor", label: "Smart Purchase Advisor", shortLabel: "Purchase", group: "Wealth", icon: Compass, description: "Affordability stress-test before buying" },
  { id: "wealth-builder", label: "Wealth Builder", shortLabel: "Wealth", group: "Wealth", icon: TrendingUp, description: "Portfolio allocation and yield tracker" },
  { id: "retirement", label: "Retirement Planning", shortLabel: "Retirement", group: "Wealth", icon: Umbrella, description: "Compounding target and 4% rule math" },
  { id: "net-worth", label: "Net Worth", shortLabel: "Net Worth", group: "Wealth", icon: ShieldAlert, description: "Assets vs liabilities trend breakdown" },
  { id: "kanban", label: "Financial Action Center", shortLabel: "Kanban", group: "Intelligence", icon: KanbanSquare, description: "7-column household task workflow" },
  { id: "mentor", label: "AI Financial Mentor", shortLabel: "AI Mentor", group: "Intelligence", icon: Sparkles, description: "Live voice & text coaching cockpit" },
  { id: "academy", label: "Financial Learning Academy", shortLabel: "Academy", group: "Intelligence", icon: GraduationCap, description: "Short lessons and knowledge checks" },
  { id: "hermes-ops", label: "Hermes Agent Operations", shortLabel: "Hermes Ops", group: "Intelligence", icon: Bot, description: "Local agent queue and backend status" },
  { id: "approvals", label: "Approvals", shortLabel: "Approvals", group: "Intelligence", icon: CheckSquare, description: "Human-in-the-loop financial decisions" },
  { id: "settings", label: "Security, Imports, Exports and Settings", shortLabel: "Settings", group: "Core", icon: Settings, description: "Local storage, privacy, voice, and exports" },
];

export const PRIMARY_HEADER_TABS: WorkspaceId[] = [
  "command-center",
  "mentor",
  "kanban",
  "wealth-builder",
  "settings",
];

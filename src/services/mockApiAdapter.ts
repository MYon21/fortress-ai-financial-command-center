import type {
  ApprovalItem,
  BillCalendarEvent,
  FinancialState,
  KanbanColumnId,
  KanbanTask,
  SavingsGoal,
  ServerStatus,
  Transaction,
} from "../types/finance";
import type { FortressApiAdapter } from "./apiAdapter";
import { API_BASE_URL } from "../config/appMode";
import { INITIAL_FINANCIAL_STATE } from "./mockData";

const STORAGE_KEY = "fortress_financial_state_v1";

function cloneInitial(): FinancialState {
  return JSON.parse(JSON.stringify(INITIAL_FINANCIAL_STATE)) as FinancialState;
}

function readLocal(): FinancialState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return cloneInitial();
    const parsed = JSON.parse(raw) as FinancialState;
    if (!parsed || !Array.isArray(parsed.accounts) || !Array.isArray(parsed.kanbanTasks)) {
      return cloneInitial();
    }
    return parsed;
  } catch {
    return cloneInitial();
  }
}

function writeLocal(state: FinancialState): FinancialState {
  const stamped: FinancialState = { ...state, lastUpdated: new Date().toISOString() };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(stamped));
  } catch {
    // ignore storage quota errors
  }
  return stamped;
}

export class MockApiAdapter implements FortressApiAdapter {
  readonly mode = "mock-local" as const;

  async loadState(): Promise<FinancialState> {
    return readLocal();
  }

  async saveState(state: FinancialState): Promise<void> {
    writeLocal(state);
  }

  async resetFixtures(): Promise<FinancialState> {
    return writeLocal(cloneInitial());
  }

  async addTransaction(tx: Omit<Transaction, "id">): Promise<FinancialState> {
    const state = readLocal();
    const created: Transaction = { ...tx, id: `tx-${Date.now()}` };
    const updatedAccounts = state.accounts.map((acc) =>
      acc.id === tx.accountId ? { ...acc, balance: Number((acc.balance + tx.amount).toFixed(2)) } : acc
    );
    const updatedBudgets =
      tx.amount < 0
        ? state.budgets.map((b) =>
            b.name.toLowerCase().includes(tx.category.toLowerCase()) ||
            tx.category.toLowerCase().includes(b.name.split(" ")[0].toLowerCase())
              ? { ...b, spent: Number((b.spent + Math.abs(tx.amount)).toFixed(2)) }
              : b
          )
        : state.budgets;

    const next: FinancialState = {
      ...state,
      transactions: [created, ...state.transactions],
      accounts: updatedAccounts,
      budgets: updatedBudgets,
      monthlyIncome: tx.amount > 0 ? state.monthlyIncome + tx.amount : state.monthlyIncome,
      monthlyExpenses: tx.amount < 0 ? state.monthlyExpenses + Math.abs(tx.amount) : state.monthlyExpenses,
    };
    return writeLocal(next);
  }

  async updateBudgetLimit(id: string, newLimit: number): Promise<FinancialState> {
    const state = readLocal();
    const next: FinancialState = {
      ...state,
      budgets: state.budgets.map((b) => (b.id === id ? { ...b, budgeted: Math.max(0, newLimit) } : b)),
    };
    return writeLocal(next);
  }

  async toggleBillPaid(id: string): Promise<FinancialState> {
    const state = readLocal();
    const next: FinancialState = {
      ...state,
      calendarEvents: state.calendarEvents.map((e) => (e.id === id ? { ...e, paid: !e.paid } : e)),
    };
    return writeLocal(next);
  }

  async addBillEvent(event: Omit<BillCalendarEvent, "id">): Promise<FinancialState> {
    const state = readLocal();
    const created: BillCalendarEvent = { ...event, id: `cal-${Date.now()}` };
    return writeLocal({ ...state, calendarEvents: [...state.calendarEvents, created] });
  }

  async contributeToGoal(id: string, amount: number): Promise<FinancialState> {
    const state = readLocal();
    const next: FinancialState = {
      ...state,
      savingsGoals: state.savingsGoals.map((g) =>
        g.id === id ? { ...g, currentAmount: Math.max(0, g.currentAmount + amount) } : g
      ),
    };
    return writeLocal(next);
  }

  async addSavingsGoal(goal: Omit<SavingsGoal, "id">): Promise<FinancialState> {
    const state = readLocal();
    const created: SavingsGoal = { ...goal, id: `goal-${Date.now()}` };
    return writeLocal({ ...state, savingsGoals: [...state.savingsGoals, created] });
  }

  async addKanbanTask(task: Omit<KanbanTask, "id" | "comments">): Promise<FinancialState> {
    const state = readLocal();
    const created: KanbanTask = { ...task, id: `kt-${Date.now()}`, comments: [] };
    return writeLocal({ ...state, kanbanTasks: [created, ...state.kanbanTasks] });
  }

  async moveKanbanTask(id: string, column: KanbanColumnId): Promise<FinancialState> {
    const state = readLocal();
    const nextProgress = column === "completed" ? 100 : column === "verification" ? 90 : undefined;
    const next: FinancialState = {
      ...state,
      kanbanTasks: state.kanbanTasks.map((t) =>
        t.id === id ? { ...t, column, progress: nextProgress ?? t.progress } : t
      ),
    };
    return writeLocal(next);
  }

  async updateKanbanTask(
    id: string,
    patch: Partial<Pick<KanbanTask, "title" | "description" | "priority" | "assignee" | "dueDate" | "progress" | "category">>
  ): Promise<FinancialState> {
    const state = readLocal();
    const next: FinancialState = {
      ...state,
      kanbanTasks: state.kanbanTasks.map((t) => (t.id === id ? { ...t, ...patch } : t)),
    };
    return writeLocal(next);
  }

  async addKanbanComment(taskId: string, author: string, text: string): Promise<FinancialState> {
    const state = readLocal();
    const timestamp = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const next: FinancialState = {
      ...state,
      kanbanTasks: state.kanbanTasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              comments: [
                ...t.comments,
                { id: `c-${Date.now()}`, author, text, timestamp },
              ],
            }
          : t
      ),
    };
    return writeLocal(next);
  }

  async resolveApproval(id: string, status: ApprovalItem["status"]): Promise<FinancialState> {
    const state = readLocal();
    const next: FinancialState = {
      ...state,
      approvals: state.approvals.map((a) => (a.id === id ? { ...a, status } : a)),
    };
    return writeLocal(next);
  }

  async resolveRiskAlert(id: string): Promise<FinancialState> {
    const state = readLocal();
    const next: FinancialState = {
      ...state,
      riskAlerts: state.riskAlerts.map((a) => (a.id === id ? { ...a, resolved: true } : a)),
    };
    return writeLocal(next);
  }

  async toggleLessonComplete(moduleId: string, lessonId: string): Promise<FinancialState> {
    const state = readLocal();
    const next: FinancialState = {
      ...state,
      academyModules: state.academyModules.map((m) =>
        m.id === moduleId
          ? {
              ...m,
              lessons: m.lessons.map((l) => (l.id === lessonId ? { ...l, completed: !l.completed } : l)),
            }
          : m
      ),
    };
    return writeLocal(next);
  }

  async toggleCommitment(id: string): Promise<FinancialState> {
    const state = readLocal();
    const next: FinancialState = {
      ...state,
      commitments: state.commitments.map((c) => (c.id === id ? { ...c, done: !c.done } : c)),
    };
    return writeLocal(next);
  }

  async addCommitment(text: string, dueDate: string): Promise<FinancialState> {
    const state = readLocal();
    const next: FinancialState = {
      ...state,
      commitments: [
        { id: `com-${Date.now()}`, text, dueDate, done: false },
        ...state.commitments,
      ],
    };
    return writeLocal(next);
  }

  async setEmergencyStop(active: boolean): Promise<FinancialState> {
    const state = readLocal();
    return writeLocal({
      ...state,
      emergencyStopActive: active,
      manualControlActive: active ? true : state.manualControlActive,
    });
  }

  async setManualControl(active: boolean): Promise<FinancialState> {
    const state = readLocal();
    return writeLocal({ ...state, manualControlActive: active });
  }

  async fetchServerStatus(): Promise<ServerStatus | null> {
    try {
      const res = await fetch(`${API_BASE_URL}/api/status`);
      if (!res.ok) return null;
      return (await res.json()) as ServerStatus;
    } catch {
      return null;
    }
  }
}

export const apiAdapter: FortressApiAdapter = new MockApiAdapter();

import type {
  ApprovalItem,
  BillCalendarEvent,
  BudgetCategory,
  FinancialState,
  KanbanColumnId,
  KanbanTask,
  SavingsGoal,
  ServerStatus,
  Transaction,
} from "../types/finance";

/**
 * Replaceable API adapter contract for FORTRESS FINANCIAL.
 * Phase 1 uses MockApiAdapter backed by localStorage fixtures.
 * Phase 2 can swap in a Python/SQLite/Hermes/Ollama HTTP adapter implementing this exact interface.
 */
export interface FortressApiAdapter {
  readonly mode: "mock-local" | "python-sqlite";
  loadState(): Promise<FinancialState>;
  saveState(state: FinancialState): Promise<void>;
  resetFixtures(): Promise<FinancialState>;
  addTransaction(tx: Omit<Transaction, "id">): Promise<FinancialState>;
  updateBudgetLimit(id: string, newLimit: number): Promise<FinancialState>;
  toggleBillPaid(id: string): Promise<FinancialState>;
  addBillEvent(event: Omit<BillCalendarEvent, "id">): Promise<FinancialState>;
  contributeToGoal(id: string, amount: number): Promise<FinancialState>;
  addSavingsGoal(goal: Omit<SavingsGoal, "id">): Promise<FinancialState>;
  addKanbanTask(task: Omit<KanbanTask, "id" | "comments">): Promise<FinancialState>;
  moveKanbanTask(id: string, column: KanbanColumnId): Promise<FinancialState>;
  updateKanbanTask(
    id: string,
    patch: Partial<Pick<KanbanTask, "title" | "description" | "priority" | "assignee" | "dueDate" | "progress" | "category">>
  ): Promise<FinancialState>;
  addKanbanComment(taskId: string, author: string, text: string): Promise<FinancialState>;
  resolveApproval(id: string, status: ApprovalItem["status"]): Promise<FinancialState>;
  resolveRiskAlert(id: string): Promise<FinancialState>;
  toggleLessonComplete(moduleId: string, lessonId: string): Promise<FinancialState>;
  toggleCommitment(id: string): Promise<FinancialState>;
  addCommitment(text: string, dueDate: string): Promise<FinancialState>;
  setEmergencyStop(active: boolean): Promise<FinancialState>;
  setManualControl(active: boolean): Promise<FinancialState>;
  fetchServerStatus(): Promise<ServerStatus | null>;
}

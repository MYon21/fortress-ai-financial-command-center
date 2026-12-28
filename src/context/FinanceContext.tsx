import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type {
  ApprovalItem,
  BillCalendarEvent,
  FinancialState,
  KanbanColumnId,
  KanbanTask,
  MerchantRuleItem,
  SavingsGoal,
  ServerStatus,
  StatementBatchDetail,
  Transaction,
  WorkspaceId,
} from "../types/finance";
import { apiAdapter } from "../services/mockApiAdapter";
import { backendApi, BackendApiError, type AuthMember, type ImportBatchSummary } from "../services/backendApiAdapter";
import { parseStatementFileLocal, recomputeLocalBatch } from "../services/statementEngineLocal";
import { INITIAL_FINANCIAL_STATE } from "../services/mockData";
import { computeFinancialTotals } from "../utils/formatters";

interface FinanceContextValue {
  state: FinancialState;
  totals: ReturnType<typeof computeFinancialTotals>;
  serverStatus: ServerStatus | null;
  dataMode: "mock-local" | "python-sqlite";
  authMember: AuthMember | null;
  loginToBackend: (email: string, password: string) => Promise<void>;
  registerToBackend: (payload: {
    household_name: string;
    display_name: string;
    email: string;
    password: string;
  }) => Promise<void>;
  logoutFromBackend: () => Promise<void>;
  refreshFromBackend: () => Promise<void>;
  runBackendRiskScan: () => Promise<void>;
  autoGenerateKanbanTasks: () => Promise<void>;
  activeWorkspace: WorkspaceId;
  setActiveWorkspace: (ws: WorkspaceId) => void;
  voiceSettingsOpen: boolean;
  setVoiceSettingsOpen: (open: boolean) => void;
  loading: boolean;
  addTransaction: (tx: Omit<Transaction, "id">) => Promise<void>;
  updateBudgetLimit: (id: string, limit: number) => Promise<void>;
  toggleBillPaid: (id: string) => Promise<void>;
  addBillEvent: (event: Omit<BillCalendarEvent, "id">) => Promise<void>;
  contributeToGoal: (id: string, amount: number) => Promise<void>;
  addSavingsGoal: (goal: Omit<SavingsGoal, "id">) => Promise<void>;
  addKanbanTask: (task: Omit<KanbanTask, "id" | "comments">) => Promise<void>;
  moveKanbanTask: (id: string, column: KanbanColumnId) => Promise<void>;
  updateKanbanTask: (
    id: string,
    patch: Partial<Pick<KanbanTask, "title" | "description" | "priority" | "assignee" | "dueDate" | "progress" | "category">>
  ) => Promise<void>;
  addKanbanComment: (taskId: string, author: string, text: string) => Promise<void>;
  resolveApproval: (id: string, status: ApprovalItem["status"]) => Promise<void>;
  resolveRiskAlert: (id: string) => Promise<void>;
  toggleLessonComplete: (moduleId: string, lessonId: string) => Promise<void>;
  toggleCommitment: (id: string) => Promise<void>;
  addCommitment: (text: string, dueDate: string) => Promise<void>;
  setEmergencyStop: (active: boolean, confirmed?: boolean) => Promise<void>;
  setManualControl: (active: boolean) => Promise<void>;
  importState: (next: FinancialState) => Promise<void>;
  resetFixtures: () => Promise<void>;
  refreshServerStatus: () => Promise<void>;
  statementBatches: ImportBatchSummary[];
  localStatementMap: Record<string, StatementBatchDetail>;
  activeStatement: StatementBatchDetail | null;
  merchantRules: MerchantRuleItem[];
  uploadStatements: (
    files: File[],
    accountId: string,
    opts?: { openingBalanceCents?: number | null; closingBalanceCents?: number | null }
  ) => Promise<StatementBatchDetail[]>;
  loadStatementDetail: (batchId: string) => Promise<StatementBatchDetail | null>;
  updateStatementRow: (
    batchId: string,
    rowNumber: number,
    patch: { category?: string; skip_commit?: boolean; save_rule?: boolean; notes?: string }
  ) => Promise<void>;
  resolveDuplicate: (batchId: string, candidateId: string, resolution: "keep" | "skip") => Promise<void>;
  updateStatementAccount: (
    batchId: string,
    patch: { account_id?: string; opening_balance_cents?: number | null; closing_balance_cents?: number | null }
  ) => Promise<void>;
  approveStatement: (batchId: string) => Promise<void>;
  cancelStatement: (batchId: string) => Promise<void>;
  rollbackStatement: (batchId: string, reason: string) => Promise<void>;
  saveMerchantRule: (pattern: string, category: string, isSubscription?: boolean) => Promise<void>;
  deleteMerchantRule: (ruleId: string) => Promise<void>;
  refreshStatementBatches: () => Promise<void>;
  createKanbanFromStatement: (batch: StatementBatchDetail) => Promise<void>;
  notice: string | null;
  showNotice: (msg: string) => void;
}

const FinanceContext = createContext<FinanceContextValue | null>(null);

export function FinanceProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<FinancialState>(INITIAL_FINANCIAL_STATE);
  const [serverStatus, setServerStatus] = useState<ServerStatus | null>(null);
  const [dataMode, setDataMode] = useState<"mock-local" | "python-sqlite">("mock-local");
  const [authMember, setAuthMember] = useState<AuthMember | null>(null);
  const [activeWorkspace, setActiveWorkspace] = useState<WorkspaceId>("command-center");
  const [voiceSettingsOpen, setVoiceSettingsOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [statementBatches, setStatementBatches] = useState<ImportBatchSummary[]>([]);
  const [localStatementMap, setLocalStatementMap] = useState<Record<string, StatementBatchDetail>>({});
  const [activeStatement, setActiveStatement] = useState<StatementBatchDetail | null>(null);
  const [merchantRules, setMerchantRules] = useState<MerchantRuleItem[]>([]);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 4200);
  }, []);

  const handleApiError = useCallback(
    (err: unknown, fallback: string) => {
      if (err instanceof BackendApiError) {
        showNotice(`Backend (${err.status}): ${err.detail}`);
        return;
      }
      showNotice(err instanceof Error ? err.message : fallback);
    },
    [showNotice]
  );

  const refreshServerStatus = useCallback(async () => {
    const s = await apiAdapter.fetchServerStatus();
    setServerStatus(s);
  }, []);

  const refreshFromBackend = useCallback(async () => {
    const next = await backendApi.loadDashboard(INITIAL_FINANCIAL_STATE);
    setState(next);
  }, []);

  const refreshStatementBatches = useCallback(async () => {
    if (dataMode === "python-sqlite") {
      try {
        const [batches, rules] = await Promise.all([
          backendApi.listImports(),
          backendApi.listMerchantRules(),
        ]);
        setStatementBatches(batches);
        setMerchantRules(rules);
      } catch (err) {
        handleApiError(err, "Failed to refresh import history.");
      }
      return;
    }
    const localList: ImportBatchSummary[] = Object.values(localStatementMap)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
      .map((b) => ({
        id: b.id,
        filename: b.filename,
        format: b.format,
        account_id: b.account_id,
        account_name: b.account_name,
        statement_start_date: b.statement_start_date,
        statement_end_date: b.statement_end_date,
        status: b.status,
        data_status: b.data_status,
        reconciliation_status: b.reconciliation_status,
        row_count: b.row_count,
        duplicate_count: b.duplicate_count,
        committed_count: b.committed_count,
        uploaded_by: b.uploaded_by,
        approved_by: b.approved_by,
        rollback_reason: b.rollback_reason,
        sha256: b.file_sha256,
        created_at: b.created_at,
      }));
    setStatementBatches(localList);
  }, [dataMode, handleApiError, localStatementMap]);

  useEffect(() => {
    if (dataMode === "mock-local") {
      void refreshStatementBatches();
    }
  }, [dataMode, localStatementMap, refreshStatementBatches]);

  const loginToBackend = useCallback(
    async (email: string, password: string) => {
      const res = await backendApi.login(email, password);
      setAuthMember(res.member);
      const next = await backendApi.loadDashboard(INITIAL_FINANCIAL_STATE);
      setState(next);
      setDataMode("python-sqlite");
      await refreshServerStatus();
      try {
        const [batches, rules] = await Promise.all([
          backendApi.listImports(),
          backendApi.listMerchantRules(),
        ]);
        setStatementBatches(batches);
        setMerchantRules(rules);
      } catch {
        // Non-blocking on initial sign-in
      }
      showNotice(`Connected to Live SQLite backend as ${res.member.display_name} (${res.member.role}).`);
    },
    [refreshServerStatus, showNotice]
  );

  const registerToBackend = useCallback(
    async (payload: { household_name: string; display_name: string; email: string; password: string }) => {
      const res = await backendApi.register(payload);
      setAuthMember(res.member);
      const next = await backendApi.loadDashboard(INITIAL_FINANCIAL_STATE);
      setState(next);
      setDataMode("python-sqlite");
      setStatementBatches([]);
      setMerchantRules([]);
      await refreshServerStatus();
      showNotice(`Created household "${payload.household_name}" on Live SQLite backend.`);
    },
    [refreshServerStatus, showNotice]
  );

  const logoutFromBackend = useCallback(async () => {
    try {
      await backendApi.logout();
    } catch {
      // Clear local session even if backend already stopped
    }
    setAuthMember(null);
    setDataMode("mock-local");
    setActiveStatement(null);
    setStatementBatches([]);
    setMerchantRules([]);
    const demo = await apiAdapter.loadState();
    setState(demo);
    await refreshServerStatus();
    showNotice("Signed out of Live SQLite backend. Returned to Demo Fixture Mode.");
  }, [refreshServerStatus, showNotice]);

  useEffect(() => {
    let active = true;
    (async () => {
      const loaded = await apiAdapter.loadState();
      if (active) {
        setState(loaded);
        setLoading(false);
      }
      await refreshServerStatus();
    })();
    return () => {
      active = false;
    };
  }, [refreshServerStatus]);

  const totals = useMemo(() => computeFinancialTotals(state), [state]);

  const addTransaction = useCallback(
    async (tx: Omit<Transaction, "id">) => {
      if (dataMode === "python-sqlite") {
        try {
          await backendApi.addTransaction(tx);
          await refreshFromBackend();
          showNotice("Transaction persisted in SQLite ledger.");
        } catch (err) {
          handleApiError(err, "Failed to save transaction to backend.");
        }
        return;
      }
      const next = await apiAdapter.addTransaction(tx);
      setState(next);
      showNotice("Transaction recorded in local fixture ledger.");
    },
    [dataMode, handleApiError, refreshFromBackend, showNotice]
  );

  const updateBudgetLimit = useCallback(
    async (id: string, limit: number) => {
      if (dataMode === "python-sqlite") {
        try {
          await backendApi.updateBudgetLimit(id, limit);
          await refreshFromBackend();
        } catch (err) {
          handleApiError(err, "Failed to update budget limit.");
        }
        return;
      }
      const next = await apiAdapter.updateBudgetLimit(id, limit);
      setState(next);
    },
    [dataMode, handleApiError, refreshFromBackend]
  );

  const toggleBillPaid = useCallback(
    async (id: string) => {
      if (dataMode === "python-sqlite") {
        try {
          await backendApi.toggleBillPaid(id);
          await refreshFromBackend();
        } catch (err) {
          handleApiError(err, "Failed to toggle bill status.");
        }
        return;
      }
      const next = await apiAdapter.toggleBillPaid(id);
      setState(next);
    },
    [dataMode, handleApiError, refreshFromBackend]
  );

  const addBillEvent = useCallback(
    async (event: Omit<BillCalendarEvent, "id">) => {
      if (dataMode === "python-sqlite") {
        try {
          await backendApi.addBillEvent(event);
          await refreshFromBackend();
          showNotice("Bill event persisted in SQLite.");
        } catch (err) {
          handleApiError(err, "Failed to add bill event.");
        }
        return;
      }
      const next = await apiAdapter.addBillEvent(event);
      setState(next);
      showNotice("Calendar event added.");
    },
    [dataMode, handleApiError, refreshFromBackend, showNotice]
  );

  const contributeToGoal = useCallback(
    async (id: string, amount: number) => {
      if (dataMode === "python-sqlite") {
        try {
          await backendApi.contributeToGoal(id, amount);
          await refreshFromBackend();
          showNotice(`Allocated $${amount.toLocaleString()} to goal in SQLite.`);
        } catch (err) {
          handleApiError(err, "Failed to contribute to goal.");
        }
        return;
      }
      const next = await apiAdapter.contributeToGoal(id, amount);
      setState(next);
      showNotice(`Allocated $${amount.toLocaleString()} to goal fixture.`);
    },
    [dataMode, handleApiError, refreshFromBackend, showNotice]
  );

  const addSavingsGoal = useCallback(
    async (goal: Omit<SavingsGoal, "id">) => {
      if (dataMode === "python-sqlite") {
        try {
          await backendApi.addSavingsGoal(goal);
          await refreshFromBackend();
          showNotice("New savings goal persisted in SQLite.");
        } catch (err) {
          handleApiError(err, "Failed to create savings goal.");
        }
        return;
      }
      const next = await apiAdapter.addSavingsGoal(goal);
      setState(next);
      showNotice("New savings goal created.");
    },
    [dataMode, handleApiError, refreshFromBackend, showNotice]
  );

  const addKanbanTask = useCallback(
    async (task: Omit<KanbanTask, "id" | "comments">) => {
      if (dataMode === "python-sqlite") {
        try {
          await backendApi.addKanbanTask(task);
          await refreshFromBackend();
          showNotice("Kanban task persisted in SQLite.");
        } catch (err) {
          handleApiError(err, "Failed to create Kanban task.");
        }
        return;
      }
      const next = await apiAdapter.addKanbanTask(task);
      setState(next);
      showNotice("Kanban task added.");
    },
    [dataMode, handleApiError, refreshFromBackend, showNotice]
  );

  const moveKanbanTask = useCallback(
    async (id: string, column: KanbanColumnId) => {
      if (dataMode === "python-sqlite") {
        try {
          await backendApi.moveKanbanTask(id, column);
          await refreshFromBackend();
          showNotice(`Task moved to ${column}. (No external transaction authorized.)`);
        } catch (err) {
          handleApiError(err, "Kanban transition rejected by workflow guard.");
        }
        return;
      }
      const next = await apiAdapter.moveKanbanTask(id, column);
      setState(next);
    },
    [dataMode, handleApiError, refreshFromBackend, showNotice]
  );

  const updateKanbanTask = useCallback(
    async (
      id: string,
      patch: Partial<Pick<KanbanTask, "title" | "description" | "priority" | "assignee" | "dueDate" | "progress" | "category">>
    ) => {
      if (dataMode === "python-sqlite") {
        showNotice("Column moves and comments sync to SQLite. Inline field edits are available in Demo Fixture mode.");
        return;
      }
      const next = await apiAdapter.updateKanbanTask(id, patch);
      setState(next);
      showNotice("Task details updated.");
    },
    [dataMode, showNotice]
  );

  const addKanbanComment = useCallback(
    async (taskId: string, author: string, text: string) => {
      if (dataMode === "python-sqlite") {
        try {
          await backendApi.addKanbanComment(taskId, text);
          await refreshFromBackend();
        } catch (err) {
          handleApiError(err, "Failed to post comment.");
        }
        return;
      }
      const next = await apiAdapter.addKanbanComment(taskId, author, text);
      setState(next);
    },
    [dataMode, handleApiError, refreshFromBackend]
  );

  const autoGenerateKanbanTasks = useCallback(async () => {
    if (dataMode !== "python-sqlite") {
      showNotice("Connect to the Live SQLite backend in Settings to run automated Kanban task generation.");
      return;
    }
    try {
      const res = await backendApi.generateKanbanTasks();
      await refreshFromBackend();
      showNotice(
        res.created_count > 0
          ? `Generated ${res.created_count} new workflow task(s) from active risks and bills.`
          : "No new duplicate tasks created — active risks and bills are already tracked."
      );
    } catch (err) {
      handleApiError(err, "Failed to auto-generate Kanban tasks.");
    }
  }, [dataMode, handleApiError, refreshFromBackend, showNotice]);

  const resolveApproval = useCallback(
    async (id: string, status: ApprovalItem["status"]) => {
      if (dataMode === "python-sqlite") {
        try {
          await backendApi.resolveApproval(id, status);
          await refreshFromBackend();
          showNotice(`Approval recorded as ${status.replace("-", " ")} in SQLite audit log.`);
        } catch (err) {
          handleApiError(err, "Failed to resolve approval.");
        }
        return;
      }
      const next = await apiAdapter.resolveApproval(id, status);
      setState(next);
      showNotice(`Approval marked as ${status.replace("-", " ")}.`);
    },
    [dataMode, handleApiError, refreshFromBackend, showNotice]
  );

  const resolveRiskAlert = useCallback(
    async (id: string) => {
      if (dataMode === "python-sqlite") {
        try {
          await backendApi.resolveRiskAlert(id);
          await refreshFromBackend();
          showNotice("Risk warning marked resolved in SQLite.");
        } catch (err) {
          handleApiError(err, "Failed to resolve risk warning.");
        }
        return;
      }
      const next = await apiAdapter.resolveRiskAlert(id);
      setState(next);
      showNotice("Alert marked acknowledged.");
    },
    [dataMode, handleApiError, refreshFromBackend, showNotice]
  );

  const runBackendRiskScan = useCallback(async () => {
    if (dataMode !== "python-sqlite") {
      showNotice("Connect to the Live SQLite backend in Settings to run the 8-monitor early warning scan.");
      return;
    }
    try {
      const res = await backendApi.scanRisks();
      await refreshFromBackend();
      showNotice(
        res.new_warnings_count > 0
          ? `Early warning scan detected ${res.new_warnings_count} new alert(s).`
          : "Early warning scan complete — no new duplicate alerts found."
      );
    } catch (err) {
      handleApiError(err, "Risk scan failed.");
    }
  }, [dataMode, handleApiError, refreshFromBackend, showNotice]);

  const toggleLessonComplete = useCallback(async (moduleId: string, lessonId: string) => {
    const next = await apiAdapter.toggleLessonComplete(moduleId, lessonId);
    setState((prev) => ({ ...prev, academyModules: next.academyModules }));
  }, []);

  const toggleCommitment = useCallback(async (id: string) => {
    const next = await apiAdapter.toggleCommitment(id);
    setState((prev) => ({ ...prev, commitments: next.commitments }));
  }, []);

  const addCommitment = useCallback(
    async (text: string, dueDate: string) => {
      const next = await apiAdapter.addCommitment(text, dueDate);
      setState((prev) => ({ ...prev, commitments: next.commitments }));
      showNotice("Accountability commitment saved.");
    },
    [showNotice]
  );

  const setEmergencyStop = useCallback(
    async (active: boolean, confirmed = false) => {
      if (dataMode === "python-sqlite") {
        try {
          const res = await backendApi.setEmergencyStop(active, confirmed);
          await refreshFromBackend();
          if (active) {
            const cancelled = res.cancelled_workflows?.length ?? 0;
            const nonCancel = res.non_cancellable_jobs?.length ?? 0;
            showNotice(
              `Emergency stop engaged (${cancelled} workflow(s) cancelled, ${nonCancel} non-cancellable). Read-only access stays open.`
            );
          } else {
            showNotice("Emergency stop cleared after explicit admin confirmation.");
          }
        } catch (err) {
          handleApiError(err, "Failed to update emergency stop.");
        }
        return;
      }
      const next = await apiAdapter.setEmergencyStop(active);
      setState(next);
      showNotice(
        active
          ? "Emergency stop engaged. Automated dispatch halted; manual read-only access remains open."
          : "Emergency stop cleared after confirmation."
      );
    },
    [dataMode, handleApiError, refreshFromBackend, showNotice]
  );

  const setManualControl = useCallback(
    async (active: boolean) => {
      const next = await apiAdapter.setManualControl(active);
      setState((prev) => ({ ...prev, manualControlActive: next.manualControlActive }));
      showNotice(active ? "Manual household control enabled." : "Manual override released.");
    },
    [showNotice]
  );

  const importState = useCallback(
    async (next: FinancialState) => {
      await apiAdapter.saveState(next);
      setDataMode("mock-local");
      setState(next);
      showNotice("Financial fixture JSON imported locally (Demo Mode).");
    },
    [showNotice]
  );

  const resetFixtures = useCallback(async () => {
    const next = await apiAdapter.resetFixtures();
    setDataMode("mock-local");
    setState(next);
    showNotice("Local demo fixtures restored to defaults.");
  }, [showNotice]);

  const uploadStatements = useCallback(
    async (
      files: File[],
      accountId: string,
      opts?: { openingBalanceCents?: number | null; closingBalanceCents?: number | null }
    ): Promise<StatementBatchDetail[]> => {
      const created: StatementBatchDetail[] = [];
      for (const file of files) {
        try {
          if (dataMode === "python-sqlite") {
            const detail = await backendApi.previewStatement({
              file,
              accountId,
              openingBalanceCents: opts?.openingBalanceCents,
              closingBalanceCents: opts?.closingBalanceCents,
            });
            created.push(detail);
          } else {
            const detail = await parseStatementFileLocal(file, accountId, state, merchantRules, opts);
            setLocalStatementMap((prev) => ({ ...prev, [detail.id]: detail }));
            created.push(detail);
          }
        } catch (err) {
          handleApiError(err, `Failed to process "${file.name}".`);
        }
      }
      if (created.length > 0) {
        setActiveStatement(created[created.length - 1]);
        if (dataMode === "python-sqlite") {
          await refreshStatementBatches();
        }
        showNotice(`Prepared ${created.length} statement preview(s). Review before approving import.`);
      }
      return created;
    },
    [dataMode, handleApiError, merchantRules, refreshStatementBatches, showNotice, state]
  );

  const loadStatementDetail = useCallback(
    async (batchId: string): Promise<StatementBatchDetail | null> => {
      if (dataMode === "python-sqlite") {
        try {
          const detail = await backendApi.getStatementDetail(batchId);
          setActiveStatement(detail);
          return detail;
        } catch (err) {
          handleApiError(err, "Failed to load statement detail.");
          return null;
        }
      }
      const found = localStatementMap[batchId] || null;
      if (found) setActiveStatement(found);
      return found;
    },
    [dataMode, handleApiError, localStatementMap]
  );

  const updateStatementRow = useCallback(
    async (
      batchId: string,
      rowNumber: number,
      patch: { category?: string; skip_commit?: boolean; save_rule?: boolean; notes?: string }
    ) => {
      if (dataMode === "python-sqlite") {
        try {
          const updated = await backendApi.updateStatementRow(batchId, rowNumber, patch);
          setActiveStatement(updated);
          if (patch.save_rule) {
            await refreshStatementBatches();
            showNotice("Row updated and reusable merchant rule saved.");
          }
        } catch (err) {
          handleApiError(err, "Failed to update statement row.");
        }
        return;
      }
      const existing = localStatementMap[batchId];
      if (!existing) return;
      const targetRow = existing.preview_rows.find((r) => r.row_number === rowNumber);
      if (patch.save_rule && patch.category && targetRow) {
        const pattern = targetRow.merchant.slice(0, 32);
        setMerchantRules((prev) => [
          {
            id: `rule-${Date.now()}`,
            merchant_pattern: pattern,
            category: patch.category!,
            is_subscription: patch.category === "Subscriptions",
            created_at: new Date().toISOString(),
          },
          ...prev.filter((r) => r.merchant_pattern.toLowerCase() !== pattern.toLowerCase()),
        ]);
      }
      const nextRows = existing.preview_rows.map((r) => {
        if (r.row_number !== rowNumber) return r;
        const nextCat = patch.category ?? r.category;
        return {
          ...r,
          category: nextCat,
          skip_commit: patch.skip_commit ?? r.skip_commit,
          notes: patch.notes ?? r.notes,
          needs_review: patch.category ? nextCat === "Uncategorized" : r.needs_review,
          is_transfer: nextCat === "Savings Transfers",
          is_card_payment: nextCat === "Credit Card Payments",
          is_refund: nextCat === "Refunds",
          is_subscription: nextCat === "Subscriptions" ? true : r.is_subscription,
          confidence_bps: patch.category ? 10000 : r.confidence_bps,
        };
      });
      const updated = recomputeLocalBatch({ ...existing, preview_rows: nextRows }, state);
      setLocalStatementMap((prev) => ({ ...prev, [batchId]: updated }));
      setActiveStatement(updated);
      if (patch.save_rule) showNotice("Category updated and local merchant rule saved.");
    },
    [dataMode, handleApiError, localStatementMap, refreshStatementBatches, showNotice, state]
  );

  const resolveDuplicate = useCallback(
    async (batchId: string, candidateId: string, resolution: "keep" | "skip") => {
      if (dataMode === "python-sqlite") {
        try {
          const updated = await backendApi.resolveStatementDuplicate(batchId, candidateId, resolution);
          setActiveStatement(updated);
          showNotice(`Duplicate candidate marked as ${resolution}.`);
        } catch (err) {
          handleApiError(err, "Failed to resolve duplicate candidate.");
        }
        return;
      }
      const existing = localStatementMap[batchId];
      if (!existing) return;
      const cand = existing.duplicate_candidates.find((c) => c.id === candidateId);
      const nextCands = existing.duplicate_candidates.map((c) =>
        c.id === candidateId ? { ...c, resolution } : c
      );
      const nextRows = existing.preview_rows.map((r) =>
        cand && r.row_number === cand.row_number
          ? { ...r, duplicate_resolution: resolution, skip_commit: resolution === "skip", needs_review: false }
          : r
      );
      const updated = recomputeLocalBatch(
        { ...existing, duplicate_candidates: nextCands, preview_rows: nextRows },
        state
      );
      setLocalStatementMap((prev) => ({ ...prev, [batchId]: updated }));
      setActiveStatement(updated);
      showNotice(`Duplicate candidate marked as ${resolution}.`);
    },
    [dataMode, handleApiError, localStatementMap, showNotice, state]
  );

  const updateStatementAccount = useCallback(
    async (
      batchId: string,
      patch: { account_id?: string; opening_balance_cents?: number | null; closing_balance_cents?: number | null }
    ) => {
      if (dataMode === "python-sqlite") {
        try {
          const updated = await backendApi.updateStatementAccount(batchId, patch);
          setActiveStatement(updated);
          await refreshStatementBatches();
          showNotice("Statement account mapping and reconciliation recalculated.");
        } catch (err) {
          handleApiError(err, "Failed to update statement account mapping.");
        }
        return;
      }
      const existing = localStatementMap[batchId];
      if (!existing) return;
      const updated = recomputeLocalBatch(
        { ...existing, account_id: patch.account_id || existing.account_id },
        state,
        patch.opening_balance_cents,
        patch.closing_balance_cents
      );
      setLocalStatementMap((prev) => ({ ...prev, [batchId]: updated }));
      setActiveStatement(updated);
      showNotice("Account mapping and reconciliation recalculated.");
    },
    [dataMode, handleApiError, localStatementMap, refreshStatementBatches, showNotice, state]
  );

  const approveStatement = useCallback(
    async (batchId: string) => {
      if (dataMode === "python-sqlite") {
        try {
          const res = await backendApi.commitImport(batchId);
          await refreshFromBackend();
          await refreshStatementBatches();
          const detail = await backendApi.getStatementDetail(batchId);
          setActiveStatement(detail);
          showNotice(
            `Approved import (${res.committed_count} transaction(s) committed). Dashboard, budgets, alerts, and Kanban refreshed.`
          );
        } catch (err) {
          handleApiError(err, "Failed to approve and commit statement import.");
        }
        return;
      }
      const existing = localStatementMap[batchId];
      if (!existing || existing.status !== "preview") return;
      const toCommit = existing.preview_rows.filter((r) => !r.skip_commit);
      const newTxs: Transaction[] = toCommit.map((r) => ({
        id: `tx-${batchId}-${r.row_number}`,
        date: r.tx_date,
        postingDate: r.posting_date || undefined,
        merchant: r.merchant,
        rawDescription: r.raw_description,
        txReference: r.tx_reference || undefined,
        category: r.category,
        accountId: existing.account_id,
        amount: r.amount_cents / 100,
        direction: r.direction,
        status: r.status === "pending" ? "pending" : "cleared",
        confidenceBps: r.confidence_bps,
        needsReview: r.needs_review,
        isTransfer: r.is_transfer,
        isRefund: r.is_refund,
        isSubscription: r.is_subscription,
        isCardPayment: r.is_card_payment,
        isCashWithdrawal: r.is_cash_withdrawal,
        importBatchId: batchId,
        dataStatus: existing.reconciliation_status === "verified" ? "verified" : "provisional",
      }));

      // Recalculate local account balance delta & budget actuals (do NOT overwrite budget limits!)
      const deltaDollars = toCommit.reduce((s, r) => s + r.amount_cents, 0) / 100;
      const spentByCat = new Map<string, number>();
      for (const r of toCommit) {
        if (r.amount_cents < 0 && !r.is_transfer && !r.is_card_payment && !r.is_refund) {
          spentByCat.set(r.category, (spentByCat.get(r.category) || 0) + Math.abs(r.amount_cents) / 100);
        }
      }
      const nextState: FinancialState = {
        ...state,
        accounts: state.accounts.map((a) =>
          a.id === existing.account_id
            ? {
                ...a,
                balance: Math.round((a.balance + deltaDollars) * 100) / 100,
                lastUpdated: "Statement Import",
              }
            : a
        ),
        transactions: [...newTxs, ...state.transactions],
        budgets: state.budgets.map((b) =>
          spentByCat.has(b.name)
            ? { ...b, spent: Math.round((b.spent + (spentByCat.get(b.name) || 0)) * 100) / 100 }
            : b
        ),
        lastUpdated: new Date().toISOString(),
      };
      await apiAdapter.saveState(nextState);
      setState(nextState);

      const committedBatch: StatementBatchDetail = {
        ...existing,
        status: "committed",
        data_status: existing.reconciliation_status === "verified" ? "verified" : "provisional",
        committed_count: newTxs.length,
        committed_at: new Date().toISOString(),
        approved_by: "Local User",
      };
      setLocalStatementMap((prev) => ({ ...prev, [batchId]: committedBatch }));
      setActiveStatement(committedBatch);
      showNotice(`Approved ${newTxs.length} transaction(s) in local ledger. All modules refreshed.`);
    },
    [dataMode, handleApiError, localStatementMap, refreshFromBackend, refreshStatementBatches, showNotice, state]
  );

  const cancelStatement = useCallback(
    async (batchId: string) => {
      if (dataMode === "python-sqlite") {
        try {
          await backendApi.cancelStatement(batchId);
          await refreshStatementBatches();
          const detail = await backendApi.getStatementDetail(batchId);
          setActiveStatement(detail);
          showNotice("Statement preview cancelled — no ledger changes applied.");
        } catch (err) {
          handleApiError(err, "Failed to cancel statement preview.");
        }
        return;
      }
      const existing = localStatementMap[batchId];
      if (!existing) return;
      const cancelled: StatementBatchDetail = { ...existing, status: "cancelled" };
      setLocalStatementMap((prev) => ({ ...prev, [batchId]: cancelled }));
      setActiveStatement(cancelled);
      showNotice("Statement preview cancelled — no ledger changes applied.");
    },
    [dataMode, handleApiError, localStatementMap, refreshStatementBatches, showNotice]
  );

  const rollbackStatement = useCallback(
    async (batchId: string, reason: string) => {
      if (dataMode === "python-sqlite") {
        try {
          await backendApi.rollbackImport(batchId, reason);
          await refreshFromBackend();
          await refreshStatementBatches();
          const detail = await backendApi.getStatementDetail(batchId);
          setActiveStatement(detail);
          showNotice("Import rolled back and account balance restored in SQLite.");
        } catch (err) {
          handleApiError(err, "Failed to roll back import.");
        }
        return;
      }
      const existing = localStatementMap[batchId];
      if (!existing || existing.status !== "committed") return;
      const removedTxs = state.transactions.filter((t) => t.importBatchId === batchId);
      const deltaDollars = removedTxs.reduce((s, t) => s + t.amount, 0);
      const spentByCat = new Map<string, number>();
      for (const t of removedTxs) {
        if (t.amount < 0 && !t.isTransfer && !t.isCardPayment && !t.isRefund) {
          spentByCat.set(t.category, (spentByCat.get(t.category) || 0) + Math.abs(t.amount));
        }
      }
      const nextState: FinancialState = {
        ...state,
        accounts: state.accounts.map((a) =>
          a.id === existing.account_id
            ? { ...a, balance: Math.round((a.balance - deltaDollars) * 100) / 100 }
            : a
        ),
        transactions: state.transactions.filter((t) => t.importBatchId !== batchId),
        budgets: state.budgets.map((b) =>
          spentByCat.has(b.name)
            ? { ...b, spent: Math.max(0, Math.round((b.spent - (spentByCat.get(b.name) || 0)) * 100) / 100) }
            : b
        ),
        lastUpdated: new Date().toISOString(),
      };
      await apiAdapter.saveState(nextState);
      setState(nextState);

      const rolledBack: StatementBatchDetail = {
        ...existing,
        status: "rolled_back",
        rollback_reason: reason,
        rolled_back_at: new Date().toISOString(),
      };
      setLocalStatementMap((prev) => ({ ...prev, [batchId]: rolledBack }));
      setActiveStatement(rolledBack);
      showNotice(`Rolled back ${removedTxs.length} transaction(s) and restored local balances.`);
    },
    [dataMode, handleApiError, localStatementMap, refreshFromBackend, refreshStatementBatches, showNotice, state]
  );

  const saveMerchantRule = useCallback(
    async (pattern: string, category: string, isSubscription = false) => {
      if (dataMode === "python-sqlite") {
        try {
          await backendApi.saveMerchantRule({ merchant_pattern: pattern, category, is_subscription: isSubscription });
          await refreshStatementBatches();
          showNotice(`Saved reusable rule for "${pattern}" → ${category}.`);
        } catch (err) {
          handleApiError(err, "Failed to save merchant rule.");
        }
        return;
      }
      setMerchantRules((prev) => [
        {
          id: `rule-${Date.now()}`,
          merchant_pattern: pattern,
          category,
          is_subscription: isSubscription,
          created_at: new Date().toISOString(),
        },
        ...prev.filter((r) => r.merchant_pattern.toLowerCase() !== pattern.toLowerCase()),
      ]);
      showNotice(`Saved local merchant rule for "${pattern}" → ${category}.`);
    },
    [dataMode, handleApiError, refreshStatementBatches, showNotice]
  );

  const deleteMerchantRule = useCallback(
    async (ruleId: string) => {
      if (dataMode === "python-sqlite") {
        try {
          await backendApi.deleteMerchantRule(ruleId);
          await refreshStatementBatches();
        } catch (err) {
          handleApiError(err, "Failed to delete merchant rule.");
        }
        return;
      }
      setMerchantRules((prev) => prev.filter((r) => r.id !== ruleId));
    },
    [dataMode, handleApiError, refreshStatementBatches]
  );

  const createKanbanFromStatement = useCallback(
    async (batch: StatementBatchDetail) => {
      const proposals = batch.analysis.kanban_proposals || [];
      if (proposals.length === 0) {
        showNotice("No actionable statement issues require new Kanban tasks.");
        return;
      }
      let created = 0;
      const existingTitles = new Set(state.kanbanTasks.map((t) => t.title.toLowerCase()));
      for (const p of proposals) {
        if (existingTitles.has(p.title.toLowerCase())) continue;
        await addKanbanTask({
          title: p.title,
          description: `${p.reason} (Source statement: ${batch.filename})`,
          column: p.severity === "critical" ? "verification" : "todo",
          priority: p.severity === "critical" ? "critical" : p.severity === "high" ? "high" : "medium",
          assignee: p.assignee,
          dueDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
          progress: 0,
          category: "Statement Audit",
        });
        created += 1;
      }
      showNotice(
        created > 0
          ? `Created ${created} deduplicated Kanban task(s) from ${batch.filename}.`
          : "All proposed statement tasks are already tracked on your Kanban board."
      );
    },
    [addKanbanTask, showNotice, state.kanbanTasks]
  );

  const value = useMemo<FinanceContextValue>(
    () => ({
      state,
      totals,
      serverStatus,
      dataMode,
      authMember,
      loginToBackend,
      registerToBackend,
      logoutFromBackend,
      refreshFromBackend,
      runBackendRiskScan,
      autoGenerateKanbanTasks,
      activeWorkspace,
      setActiveWorkspace,
      voiceSettingsOpen,
      setVoiceSettingsOpen,
      loading,
      addTransaction,
      updateBudgetLimit,
      toggleBillPaid,
      addBillEvent,
      contributeToGoal,
      addSavingsGoal,
      addKanbanTask,
      moveKanbanTask,
      updateKanbanTask,
      addKanbanComment,
      resolveApproval,
      resolveRiskAlert,
      toggleLessonComplete,
      toggleCommitment,
      addCommitment,
      setEmergencyStop,
      setManualControl,
      importState,
      resetFixtures,
      refreshServerStatus,
      statementBatches,
      localStatementMap,
      activeStatement,
      merchantRules,
      uploadStatements,
      loadStatementDetail,
      updateStatementRow,
      resolveDuplicate,
      updateStatementAccount,
      approveStatement,
      cancelStatement,
      rollbackStatement,
      saveMerchantRule,
      deleteMerchantRule,
      refreshStatementBatches,
      createKanbanFromStatement,
      notice,
      showNotice,
    }),
    [
      state,
      totals,
      serverStatus,
      dataMode,
      authMember,
      loginToBackend,
      registerToBackend,
      logoutFromBackend,
      refreshFromBackend,
      runBackendRiskScan,
      autoGenerateKanbanTasks,
      activeWorkspace,
      voiceSettingsOpen,
      loading,
      addTransaction,
      updateBudgetLimit,
      toggleBillPaid,
      addBillEvent,
      contributeToGoal,
      addSavingsGoal,
      addKanbanTask,
      moveKanbanTask,
      updateKanbanTask,
      addKanbanComment,
      resolveApproval,
      resolveRiskAlert,
      toggleLessonComplete,
      toggleCommitment,
      addCommitment,
      setEmergencyStop,
      setManualControl,
      importState,
      resetFixtures,
      refreshServerStatus,
      statementBatches,
      localStatementMap,
      activeStatement,
      merchantRules,
      uploadStatements,
      loadStatementDetail,
      updateStatementRow,
      resolveDuplicate,
      updateStatementAccount,
      approveStatement,
      cancelStatement,
      rollbackStatement,
      saveMerchantRule,
      deleteMerchantRule,
      refreshStatementBatches,
      createKanbanFromStatement,
      notice,
      showNotice,
    ]
  );

  return <FinanceContext.Provider value={value}>{children}</FinanceContext.Provider>;
}

export function useFinance() {
  const ctx = useContext(FinanceContext);
  if (!ctx) throw new Error("useFinance must be used inside FinanceProvider");
  return ctx;
}

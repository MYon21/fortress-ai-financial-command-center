import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Lock,
  Printer,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { useFinance } from "../context/FinanceContext";
import { useVoice } from "../context/VoiceContext";
import {
  buildMultiBureauComparison,
  calculateDisputeDeadline,
  computeCreditProfileMetrics,
  createDemoCreditVault,
  DISPUTE_LETTER_TYPES,
  DISPUTE_STATUS_LABEL,
  encryptVaultPayload,
  generateDisputeLetter,
  parseCreditReportFile,
  runCreditAudit,
  type CreditAuditFinding,
  type CreditBureau,
  type CreditVaultState,
  type DisputeCase,
  type DisputeLetterType,
  type DisputeStatus,
} from "../services/creditIntelligenceEngine";
import {
  exportCreditAccountsCsv,
  exportCreditAuditSummaryHtml,
  exportDisputeCasesJson,
  exportDisputePacket,
  exportEvidenceIndexCsv,
  exportLetterText,
  exportMultiBureauComparisonXlsx,
} from "../services/creditExport";
import {
  FCRA_LEGAL_REFERENCES,
  LEGAL_DISCLAIMER,
  LEGAL_LIBRARY_VERSION,
} from "../services/fcraLegalLibrary";
import { formatCurrency } from "../utils/formatters";

const VAULT_STORAGE_KEY = "fortress_financial_credit_vault_v1";

type CreditTab =
  | "overview"
  | "import-audit"
  | "multi-bureau"
  | "metro2"
  | "legal"
  | "disputes"
  | "letters"
  | "exports";

function loadCreditVault(): CreditVaultState {
  try {
    const raw = localStorage.getItem(VAULT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as CreditVaultState;
      if (parsed && Array.isArray(parsed.reports) && Array.isArray(parsed.tradelines)) {
        return parsed;
      }
    }
  } catch {
    // ignore storage errors
  }
  return createDemoCreditVault();
}

export function CreditIntelligenceCenter() {
  const { state, addKanbanTask, setActiveWorkspace, showNotice } = useFinance();
  const voice = useVoice();
  const privacy = voice.settings.privacyMode;

  const [vault, setVault] = useState<CreditVaultState>(() => loadCreditVault());
  const [activeTab, setActiveTab] = useState<CreditTab>("overview");
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [importBureauHint, setImportBureauHint] = useState<CreditBureau>("Equifax");
  const [importConsentChecked, setImportConsentChecked] = useState(false);

  // Letter Generator State
  const [letterType, setLetterType] = useState<DisputeLetterType>("payment_history");
  const [letterBureau, setLetterBureau] = useState<"Equifax" | "Experian" | "TransUnion">("Experian");
  const [letterConsumerName, setLetterConsumerName] = useState("");
  const [letterConsumerAddress, setLetterConsumerAddress] = useState("");
  const [letterReportDate, setLetterReportDate] = useState("2026-12-12");
  const [letterCreditor, setLetterCreditor] = useState("Cascade Auto Finance");
  const [letterMaskedRef, setLetterMaskedRef] = useState("••••9044");
  const [letterReportedItem, setLetterReportedItem] = useState("A 30-day late payment for September 2026.");
  const [letterReason, setLetterReason] = useState(
    "My payment confirmation and account statement indicate that the required payment was received on or before the applicable due date."
  );
  const [letterAttachments, setLetterAttachments] = useState(
    "Relevant credit report page\nAccount statement\nPayment confirmation\nRedacted ID copy (if required)"
  );
  const [letterPreviewOverride, setLetterPreviewOverride] = useState<string | null>(null);
  const [letterApproved, setLetterApproved] = useState(false);

  // Export Approval State
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportRedact, setExportRedact] = useState(true);
  const [exportApprovalChecked, setExportApprovalChecked] = useState(false);
  const [pendingExportAction, setPendingExportAction] = useState<string>("audit_html");
  const [vaultPassphrase, setVaultPassphrase] = useState("");
  const [metro2Ack, setMetro2Ack] = useState(false);

  const persistVault = (next: CreditVaultState) => {
    setVault(next);
    try {
      localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota issues
    }
  };

  const appendLog = (prev: CreditVaultState, action: string, detail: string): CreditVaultState["auditLog"] => [
    {
      id: `log-${Date.now()}`,
      timestamp: new Date().toISOString(),
      actor: prev.activeMember,
      action,
      detail,
    },
    ...prev.auditLog.slice(0, 49),
  ];

  const metrics = useMemo(() => computeCreditProfileMetrics(vault), [vault]);
  const multiBureau = useMemo(() => buildMultiBureauComparison(vault.tradelines), [vault.tradelines]);
  const activeFindings = useMemo(() => vault.findings.filter((f) => !f.dismissed), [vault.findings]);
  const selectedCase = useMemo(
    () => vault.disputes.find((d) => d.id === selectedCaseId) ?? null,
    [vault.disputes, selectedCaseId]
  );

  const bureauSummaries = useMemo(
    () =>
      (["Equifax", "Experian", "TransUnion"] as const).map((b) => {
        const latest = vault.reports.filter((r) => r.bureau === b).sort((a, c) => c.reportDate.localeCompare(a.reportDate))[0];
        const issues = activeFindings.filter((f) => f.bureau === b && f.classification !== "Accurate Negative Information").length;
        return { bureau: b, report: latest ?? null, issues };
      }),
    [activeFindings, vault.reports]
  );

  const auditCounts = useMemo(() => {
    const countCat = (cats: CreditAuditFinding["category"][]) =>
      activeFindings.filter((f) => cats.includes(f.category)).length;
    return {
      personal: countCat(["personal_info"]),
      payment: countCat(["payment_history", "delinquency_date", "obsolescence"]),
      balances: countCat(["balance", "credit_limit", "collection"]),
      dates: countCat(["reporting_date", "account_status"]),
      inquiries: countCat(["inquiry"]),
      evidenceReq: activeFindings.filter((f) => f.classification === "Evidence Required").length,
      lettersReady: vault.disputes.filter((d) => d.status === "letter_drafted" || d.status === "ready_to_send").length,
      upcomingDeadlines: vault.disputes.filter((d) => {
        const dl = calculateDisputeDeadline(d);
        return dl.daysRemaining !== null && dl.daysRemaining <= 25 && !["resolved", "closed"].includes(d.status);
      }).length,
    };
  }, [activeFindings, vault.disputes]);

  const draftOutput = useMemo(
    () =>
      generateDisputeLetter({
        letterType,
        consumerName: letterConsumerName,
        consumerAddress: letterConsumerAddress,
        bureau: letterBureau,
        reportDate: letterReportDate,
        creditorName: letterCreditor,
        maskedAccountRef: letterMaskedRef,
        reportedItem: letterReportedItem,
        factualReason: letterReason,
        attachments: letterAttachments
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
      }),
    [
      letterAttachments,
      letterBureau,
      letterConsumerAddress,
      letterConsumerName,
      letterCreditor,
      letterMaskedRef,
      letterReason,
      letterReportDate,
      letterReportedItem,
      letterType,
    ]
  );

  const handleRunAudit = () => {
    const findings = runCreditAudit(vault);
    const next: CreditVaultState = {
      ...vault,
      findings,
      lastAuditAt: new Date().toISOString(),
      auditLog: appendLog(vault, "audit_executed", `Evaluated ${vault.tradelines.length} tradelines and ${vault.personalInfo.length} personal records (${findings.filter((f) => !f.dismissed).length} active findings).`),
    };
    persistVault(next);
    showNotice("Credit Intelligence audit refreshed.");
  };

  const handleImportReport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!importConsentChecked) {
      showNotice("Confirm household member authorization before importing a credit report.");
      return;
    }
    const parsed = await parseCreditReportFile(file, vault.activeMember, importBureauHint);
    const dup = vault.reports.some((r) => r.sha256 === parsed.report.sha256);
    if (dup) {
      showNotice("Duplicate credit report blocked (matching SHA-256 fingerprint).");
      return;
    }
    const next: CreditVaultState = {
      ...vault,
      reports: [parsed.report, ...vault.reports],
      tradelines: [...parsed.tradelines, ...vault.tradelines],
      personalInfo: [...parsed.personalInfo, ...vault.personalInfo],
      inquiries: [...parsed.inquiries, ...vault.inquiries],
      auditLog: appendLog(vault, "report_imported", `Imported ${parsed.report.filename} (${parsed.report.bureau}) awaiting approval.`),
    };
    next.findings = runCreditAudit(next);
    persistVault(next);
    showNotice(`Imported ${parsed.report.filename} in preview state (${parsed.tradelines.length} tradelines).`);
  };

  const handleApproveReport = (reportId: string) => {
    const next: CreditVaultState = {
      ...vault,
      reports: vault.reports.map((r) => (r.id === reportId ? { ...r, approved: true } : r)),
      auditLog: appendLog(vault, "report_approved", `Consumer approved report ${reportId}.`),
    };
    persistVault(next);
    showNotice("Report approved for active comparisons.");
  };

  const handleDeleteReport = (reportId: string) => {
    const next: CreditVaultState = {
      ...vault,
      reports: vault.reports.filter((r) => r.id !== reportId),
      tradelines: vault.tradelines.filter((t) => t.reportId !== reportId),
      personalInfo: vault.personalInfo.filter((p) => p.reportId !== reportId),
      inquiries: vault.inquiries.filter((i) => i.reportId !== reportId),
      findings: vault.findings.filter((f) => f.reportId !== reportId),
      auditLog: appendLog(vault, "report_deleted", `Deleted report ${reportId} and derived records.`),
    };
    persistVault(next);
    showNotice("Report and extracted records deleted locally.");
  };

  const handlePersonalInfoStatus = (id: string, consumerStatus: "confirmed_valid" | "confirmed_inaccurate") => {
    const next: CreditVaultState = {
      ...vault,
      personalInfo: vault.personalInfo.map((p) => (p.id === id ? { ...p, consumerStatus } : p)),
      auditLog: appendLog(vault, "personal_info_confirmed", `Marked personal record ${id} as ${consumerStatus}.`),
    };
    next.findings = runCreditAudit(next);
    persistVault(next);
  };

  const handleDismissFinding = (id: string) => {
    const next: CreditVaultState = {
      ...vault,
      findings: vault.findings.map((f) => (f.id === id ? { ...f, dismissed: true } : f)),
      auditLog: appendLog(vault, "finding_dismissed", `Dismissed finding ${id}.`),
    };
    persistVault(next);
  };

  const handleCreateCaseFromFinding = async (f: CreditAuditFinding) => {
    if (vault.disputes.some((d) => d.findingId === f.id)) {
      showNotice("A dispute case already exists for this finding.");
      setActiveTab("disputes");
      return;
    }
    const newCase: DisputeCase = {
      id: `DSP-${1000 + vault.disputes.length + 1}`,
      householdMember: vault.activeMember,
      bureau: f.bureau,
      creditor: f.title,
      maskedAccountRef: "••••",
      findingId: f.id,
      reportId: f.reportId,
      status: f.missingInformation ? "evidence_required" : "identified",
      disputedFields: [f.category.replace("_", " ")],
      legalBasis: f.legalBasisCitations,
      letterType:
        f.category === "personal_info"
          ? "personal_info"
          : f.category === "obsolescence"
          ? "obsolete_reporting"
          : f.category === "payment_history"
          ? "payment_history"
          : f.category === "inquiry"
          ? "unauthorized_inquiry"
          : "inaccurate_balance",
      supportingEvidence: f.missingInformation ? [`Needed: ${f.missingInformation}`] : [],
      letterVersions: [],
      submissionMethod: "Not Yet Sent",
      deliveryConfirmation: null,
      sentDate: null,
      receiptDate: null,
      extensionApplied: false,
      isFreeAnnualReport: false,
      responseReceivedDate: null,
      responseSummary: null,
      outcome: "pending",
      correctionVerified: false,
      verifiedAgainstReportDate: null,
      updatedAt: new Date().toISOString(),
      notes: f.evidence,
    };
    const next: CreditVaultState = {
      ...vault,
      disputes: [newCase, ...vault.disputes],
      auditLog: appendLog(vault, "dispute_case_created", `Opened ${newCase.id} for ${f.bureau}.`),
    };
    persistVault(next);
    setSelectedCaseId(newCase.id);
    setActiveTab("disputes");
    showNotice(`Created dispute case ${newCase.id}.`);
  };

  const handleCreateKanbanFromDispute = async (c: DisputeCase) => {
    const title = `[Credit] ${c.id}: ${c.creditor} (${c.bureau})`;
    if (state.kanbanTasks.some((t) => t.title.toLowerCase() === title.toLowerCase())) {
      showNotice("Kanban task already exists for this dispute case.");
      return;
    }
    await addKanbanTask({
      title,
      description: `Status: ${DISPUTE_STATUS_LABEL[c.status]}. Legal basis: ${c.legalBasis.join(", ")}. ${c.notes}`,
      column: c.status === "evidence_required" ? "todo" : c.status === "resolved" ? "completed" : "in-progress",
      priority: c.status === "evidence_required" ? "high" : "medium",
      assignee: "Credit Specialist",
      dueDate: calculateDisputeDeadline(c).dueDate || new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
      progress: c.correctionVerified ? 100 : c.status === "investigation_pending" ? 65 : 25,
      category: "Credit Dispute",
    });
    showNotice(`Added ${c.id} to Financial Action Center Kanban.`);
  };

  const handleUpdateCase = (caseId: string, patch: Partial<DisputeCase>) => {
    // Hard invariant: never mark resolved solely because response arrived
    if (patch.status === "resolved") {
      const target = vault.disputes.find((d) => d.id === caseId);
      const verified = patch.correctionVerified ?? target?.correctionVerified ?? false;
      if (!verified) {
        showNotice("Verify the correction against an updated credit report before marking Resolved.");
        return;
      }
    }
    const next: CreditVaultState = {
      ...vault,
      disputes: vault.disputes.map((d) =>
        d.id === caseId ? { ...d, ...patch, updatedAt: new Date().toISOString() } : d
      ),
      auditLog: appendLog(vault, "dispute_updated", `Updated ${caseId}: ${Object.keys(patch).join(", ")}.`),
    };
    persistVault(next);
  };

  const handleSaveLetterToCase = () => {
    if (!letterApproved) {
      showNotice("Please review and check the consumer approval box before saving the final draft.");
      return;
    }
    const finalText = letterPreviewOverride ?? draftOutput.bodyText;
    const versionObj = {
      version: 1,
      createdAt: new Date().toISOString(),
      letterType,
      recipientName: draftOutput.recipientName,
      recipientAddress: draftOutput.recipientAddress,
      citations: draftOutput.citations,
      bodyText: finalText,
      attachments: letterAttachments.split("\n").map((s) => s.trim()).filter(Boolean),
      approvedByUser: true,
    };
    const existing = selectedCaseId ? vault.disputes.find((d) => d.id === selectedCaseId) : null;
    if (existing) {
      const next: CreditVaultState = {
        ...vault,
        disputes: vault.disputes.map((d) =>
          d.id === existing.id
            ? {
                ...d,
                status: "ready_to_send",
                letterVersions: [...d.letterVersions, { ...versionObj, version: d.letterVersions.length + 1 }],
                updatedAt: new Date().toISOString(),
              }
            : d
        ),
        auditLog: appendLog(vault, "letter_approved", `Saved approved letter draft to ${existing.id}. No automatic mailing performed.`),
      };
      persistVault(next);
      showNotice(`Approved letter saved to ${existing.id}. Print & mail manually when ready.`);
    } else {
      exportLetterText(finalText, `fortress_dispute_${letterBureau.toLowerCase()}`, "txt");
      showNotice("Approved letter downloaded locally. No automatic mailing performed.");
    }
  };

  const handleExecuteExport = async () => {
    if (!exportRedact && !exportApprovalChecked) {
      showNotice("Explicit approval is required before exporting unredacted credit data.");
      return;
    }
    switch (pendingExportAction) {
      case "audit_html":
        exportCreditAuditSummaryHtml(vault, exportRedact);
        break;
      case "accounts_csv":
        exportCreditAccountsCsv(vault, exportRedact);
        break;
      case "multibureau_xlsx":
        exportMultiBureauComparisonXlsx(vault, exportRedact);
        break;
      case "disputes_json":
        exportDisputeCasesJson(vault, exportRedact);
        break;
      case "evidence_csv":
        exportEvidenceIndexCsv(vault, exportRedact);
        break;
      case "encrypted_vault": {
        if (vaultPassphrase.length < 8) {
          showNotice("Enter a passphrase of at least 8 characters to encrypt your backup.");
          return;
        }
        const enc = await encryptVaultPayload(JSON.stringify(vault), vaultPassphrase);
        const blob = new Blob([JSON.stringify(enc, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "fortress_credit_vault_encrypted.json";
        a.click();
        URL.revokeObjectURL(url);
        setVaultPassphrase("");
        break;
      }
      default:
        break;
    }
    persistVault({
      ...vault,
      auditLog: appendLog(vault, "export_executed", `Exported ${pendingExportAction} (redacted=${exportRedact}).`),
    });
    setExportModalOpen(false);
    setExportApprovalChecked(false);
    showNotice("Export completed locally.");
  };

  const handleDiscussWithJarvis = async () => {
    // Privacy invariant: NEVER send credit report identifiers or account numbers to Fish Audio without consent
    const msg = privacy
      ? `Sir, in Private Mode I can share general guidance without identifiers. You have ${activeFindings.length} items flagged across your three credit reports, ${auditCounts.evidenceReq} requiring supporting evidence, and ${metrics.openDisputesCount} open disputes. Shall we review your rights under the Fair Credit Reporting Act?`
      : `Sir, your revolving utilization across known limits is ${metrics.revolvingUtilizationPct ?? "unavailable"} percent. There are ${activeFindings.length} review items, ${auditCounts.evidenceReq} requiring documentation, ${auditCounts.lettersReady} dispute letters ready, and ${auditCounts.upcomingDeadlines} active deadline window to monitor. Remember, reporting differences do not automatically establish errors—shall we examine the findings together?`;
    setActiveWorkspace("mentor");
    await voice.speakText(msg);
  };

  const tabs: Array<{ id: CreditTab; label: string }> = [
    { id: "overview", label: "Overview" },
    { id: "import-audit", label: "Import & Audit" },
    { id: "multi-bureau", label: "Multi-Bureau" },
    { id: "metro2", label: "Metro 2" },
    { id: "legal", label: "FCRA Library" },
    { id: "disputes", label: "Disputes" },
    { id: "letters", label: "Letter Generator" },
    { id: "exports", label: "Evidence & Exports" },
  ];

  const badgeClass = (cls: CreditAuditFinding["classification"]) => {
    if (cls === "Documented Inaccuracy" || cls === "Suspected Identity Theft") return "border-[#FF355E]/60 text-[#FF355E] bg-[#FF355E]/10";
    if (cls === "Potential Inconsistency" || cls === "Potentially Obsolete") return "border-[#FFD166]/60 text-[#FFD166] bg-[#FFD166]/10";
    if (cls === "Evidence Required") return "border-[#00D9FF]/55 text-[#00D9FF] bg-[#00D9FF]/10";
    return "border-[#8194AA]/40 text-[#8194AA] bg-[#050A12]";
  };

  return (
    <div className="space-y-4">
      {/* Header matching wireframe */}
      <div className="fortress-panel-bright corner-bracket rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-mono-num text-[10px] uppercase tracking-[0.16em] text-[#00D9FF]">
              FORTRESS FINANCIAL | CREDIT INTELLIGENCE CENTER
            </div>
            <h1 className="font-display text-lg font-bold tracking-[0.1em] uppercase text-[#EAF6FF] mt-0.5">
              Credit Audit, Metro 2 Consistency &amp; Dispute Command
            </h1>
            <p className="text-[11px] text-[#8194AA] mt-0.5">
              Local-first · Never asks for bureau passwords · Educational self-help only (not legal representation or official FICO®/VantageScore®)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Isolated household member profile"
              value={vault.activeMember}
              onChange={(e) => persistVault({ ...vault, activeMember: e.target.value })}
              className="rounded border border-[#00D9FF]/35 bg-[#050A12] px-2.5 py-1.5 text-xs text-[#EAF6FF]"
            >
              {vault.members.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setActiveTab("import-audit")}
              className="rounded border border-[#00D9FF]/55 px-3 py-1.5 text-xs font-semibold text-[#00D9FF] hover:bg-[#00D9FF]/15 cursor-pointer"
            >
              IMPORT REPORT
            </button>
            <button
              type="button"
              onClick={handleRunAudit}
              className="flex items-center gap-1 rounded border border-[#B6FF00]/55 px-3 py-1.5 text-xs font-semibold text-[#B6FF00] hover:bg-[#B6FF00]/15 cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              RUN AUDIT
            </button>
            <button
              type="button"
              onClick={() => setExportModalOpen(true)}
              className="rounded border border-[#FFD166]/55 px-3 py-1.5 text-xs font-semibold text-[#FFD166] hover:bg-[#FFD166]/10 cursor-pointer"
            >
              EXPORT
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("disputes")}
              className="rounded bg-[#00D9FF] px-3 py-1.5 text-xs font-bold text-[#050A12] cursor-pointer"
            >
              DISPUTES
            </button>
          </div>
        </div>

        {/* Sub-navigation tabs */}
        <div className="flex flex-nowrap overflow-x-auto sm:flex-wrap gap-1.5 border-t border-[#00D9FF]/20 pt-2.5 pb-0.5">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`rounded px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === t.id
                  ? "bg-[#00D9FF]/20 text-[#00D9FF] border border-[#00D9FF]/60"
                  : "border border-transparent text-[#8194AA] hover:text-[#EAF6FF] hover:border-[#00D9FF]/25"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* OVERVIEW TAB (Exact Wireframe Structure) */}
      {activeTab === "overview" && (
        <div className="space-y-4">
          {/* 3 Bureau Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {bureauSummaries.map((b) => (
              <div key={b.bureau} className="fortress-panel rounded-lg p-4 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-display text-xs font-bold tracking-[0.14em] uppercase text-[#00D9FF]">
                    {b.bureau}
                  </span>
                  <span className="font-mono-num text-[10px] text-[#8194AA]">
                    {b.report ? b.report.reportDate : "No report"}
                  </span>
                </div>
                <div className="font-mono-num text-3xl font-bold text-[#B6FF00]">
                  Score: {privacy ? "•••" : b.report?.score ?? "—"}
                </div>
                <div className="text-[11px] text-[#FFD166] font-mono-num">
                  Potential issues: {b.issues}
                </div>
                <div className="text-[10px] text-[#8194AA] truncate">
                  {b.report?.scoringModel || "Import a report containing score metadata"}
                </div>
              </div>
            ))}
          </div>

          {/* Credit Profile Metrics */}
          <div className="fortress-panel rounded-lg p-4">
            <h2 className="font-display text-xs font-bold tracking-[0.14em] uppercase text-[#00D9FF] mb-3">
              Credit Profile (Reconciled — No Triple-Counting Across Bureaus)
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 font-mono-num">
              <div className="rounded border border-[#00D9FF]/20 bg-[#050A12]/70 p-3">
                <div className="text-[10px] text-[#8194AA]">Total Accounts</div>
                <div className="text-xl font-bold text-[#EAF6FF] mt-0.5">{metrics.totalUniqueAccounts}</div>
              </div>
              <div className="rounded border border-[#00D9FF]/20 bg-[#050A12]/70 p-3">
                <div className="text-[10px] text-[#8194AA]">Revolving Limit</div>
                <div className="text-xl font-bold text-[#00D9FF] mt-0.5">{formatCurrency(metrics.revolvingCreditLimit, privacy)}</div>
              </div>
              <div className="rounded border border-[#00D9FF]/20 bg-[#050A12]/70 p-3">
                <div className="text-[10px] text-[#8194AA]">Revolving Balance</div>
                <div className="text-xl font-bold text-[#FFD166] mt-0.5">{formatCurrency(metrics.reportedRevolvingBalance, privacy)}</div>
              </div>
              <div className="rounded border border-[#00D9FF]/20 bg-[#050A12]/70 p-3">
                <div className="text-[10px] text-[#8194AA]">Credit Utilization</div>
                <div className={`text-xl font-bold mt-0.5 ${(metrics.revolvingUtilizationPct ?? 0) > 30 ? "text-[#FFD166]" : "text-[#B6FF00]"}`}>
                  {metrics.revolvingUtilizationPct !== null ? `${metrics.revolvingUtilizationPct}%` : "N/A"}
                </div>
              </div>
              <div className="rounded border border-[#00D9FF]/20 bg-[#050A12]/70 p-3">
                <div className="text-[10px] text-[#8194AA]">Open Disputes</div>
                <div className="text-xl font-bold text-[#00D9FF] mt-0.5">{metrics.openDisputesCount}</div>
              </div>
              <div className="rounded border border-[#00D9FF]/20 bg-[#050A12]/70 p-3">
                <div className="text-[10px] text-[#8194AA]">Confirmed Corrections</div>
                <div className="text-xl font-bold text-[#B6FF00] mt-0.5">{metrics.confirmedCorrectionsCount}</div>
              </div>
            </div>
          </div>

          {/* Audit Status + J.A.R.V.I.S. Intelligence */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 fortress-panel rounded-lg p-4 space-y-2.5">
              <h2 className="font-display text-xs font-bold tracking-[0.14em] uppercase text-[#00D9FF]">
                Credit Report Audit
              </h2>
              {([
                ["Personal Information", auditCounts.personal > 0 ? "REVIEW" : "PASS"],
                ["Payment History", auditCounts.payment > 0 ? "REVIEW" : "PASS"],
                ["Account Balances", auditCounts.balances > 0 ? "REVIEW" : "PASS"],
                ["Reporting Dates", auditCounts.dates > 0 ? "REVIEW" : "PASS"],
                ["Credit Inquiries", auditCounts.inquiries > 0 ? "REVIEW" : "PASS"],
              ] as const).map(([label, st]) => (
                <div key={label} className="flex items-center justify-between border-b border-[#00D9FF]/12 py-2 text-xs">
                  <span className="text-[#EAF6FF]">{label}</span>
                  <span className={`font-mono-num font-bold ${st === "PASS" ? "text-[#B6FF00]" : "text-[#FFD166]"}`}>
                    {st}
                  </span>
                </div>
              ))}
              <div className="flex flex-wrap gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveTab("import-audit")}
                  className="rounded border border-[#00D9FF]/50 px-3 py-1.5 text-xs text-[#00D9FF] hover:bg-[#00D9FF]/15 cursor-pointer"
                >
                  REVIEW FINDINGS
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("letters")}
                  className="rounded border border-[#B6FF00]/55 px-3 py-1.5 text-xs text-[#B6FF00] hover:bg-[#B6FF00]/15 cursor-pointer"
                >
                  GENERATE LETTER
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("disputes")}
                  className="rounded border border-[#FFD166]/55 px-3 py-1.5 text-xs text-[#FFD166] hover:bg-[#FFD166]/10 cursor-pointer"
                >
                  TRACK DISPUTES
                </button>
              </div>
            </div>

            <div className="lg:col-span-5 fortress-panel rounded-lg p-4 flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <h2 className="font-display text-xs font-bold tracking-[0.14em] uppercase text-[#C4B5FD]">
                  J.A.R.V.I.S. Intelligence
                </h2>
                <div className="space-y-1.5 text-xs font-mono-num">
                  <div className="flex justify-between"><span className="font-sans text-[#8194AA]">Potential discrepancies</span><span className="text-[#FFD166]">{activeFindings.length}</span></div>
                  <div className="flex justify-between"><span className="font-sans text-[#8194AA]">Evidence required</span><span className="text-[#00D9FF]">{auditCounts.evidenceReq}</span></div>
                  <div className="flex justify-between"><span className="font-sans text-[#8194AA]">Letters ready</span><span className="text-[#B6FF00]">{auditCounts.lettersReady}</span></div>
                  <div className="flex justify-between"><span className="font-sans text-[#8194AA]">Upcoming deadlines</span><span className="text-[#FF355E]">{auditCounts.upcomingDeadlines}</span></div>
                  <div className="flex justify-between"><span className="font-sans text-[#8194AA]">Avg. account age</span><span className="text-[#EAF6FF]">{metrics.averageAccountAgeYears ?? "—"} yrs</span></div>
                  <div className="flex justify-between"><span className="font-sans text-[#8194AA]">Hard inquiries</span><span className="text-[#EAF6FF]">{metrics.hardInquiryCount}</span></div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleDiscussWithJarvis()}
                className="flex w-full items-center justify-center gap-2 rounded bg-[#8B5CF6]/25 border border-[#8B5CF6]/60 px-3 py-2 text-xs font-semibold text-[#EAF6FF] hover:bg-[#8B5CF6]/40 cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#C4B5FD]" />
                DISCUSS WITH J.A.R.V.I.S.
              </button>
            </div>
          </div>

          {/* Individual Card Utilization */}
          <div className="fortress-panel rounded-lg p-4 space-y-2.5">
            <h3 className="font-display text-xs uppercase tracking-wider text-[#00D9FF]">
              Individual Revolving Utilization (Missing Limits Handled Explicitly)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {metrics.individualRevolving.map((card) => (
                <div key={card.creditor} className="rounded border border-[#00D9FF]/18 bg-[#050A12]/65 p-3 space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-[#EAF6FF] font-medium">{card.creditor}</span>
                    <span className="font-mono-num text-[#FFD166]">
                      {card.utilizationPct !== null ? `${card.utilizationPct}%` : "Limit missing"}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#081525] overflow-hidden">
                    <div
                      className="h-full"
                      style={{
                        width: `${Math.min(100, card.utilizationPct ?? 0)}%`,
                        backgroundColor: (card.utilizationPct ?? 0) > 30 ? "#FFD166" : "#B6FF00",
                      }}
                    />
                  </div>
                  <div className="text-[10px] font-mono-num text-[#8194AA]">
                    {formatCurrency(card.balance, privacy)} / {card.limit !== null ? formatCurrency(card.limit, privacy) : "Unavailable"}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* IMPORT & AUDIT TAB */}
      {activeTab === "import-audit" && (
        <div className="space-y-4">
          <div className="fortress-panel rounded-lg p-4 space-y-3">
            <h2 className="font-display text-xs font-bold uppercase tracking-wider text-[#00D9FF]">
              Import Credit Report (PDF, CSV, XLSX, Scanned PDF, JPG/PNG)
            </h2>
            <p className="text-[11px] text-[#8194AA]">
              Reports are hashed locally (SHA-256) to prevent duplicates, preserved for preview/approval, and never sent to external OCR or AI services automatically.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={importBureauHint}
                onChange={(e) => setImportBureauHint(e.target.value as CreditBureau)}
                className="rounded border border-[#00D9FF]/35 bg-[#050A12] px-2.5 py-1.5 text-xs text-[#EAF6FF]"
              >
                <option value="Equifax">Equifax</option>
                <option value="Experian">Experian</option>
                <option value="TransUnion">TransUnion</option>
                <option value="Other">Other Authorized Source</option>
              </select>
              <label className="flex items-center gap-1.5 text-xs text-[#EAF6FF]">
                <input
                  type="checkbox"
                  checked={importConsentChecked}
                  onChange={(e) => setImportConsentChecked(e.target.checked)}
                />
                I confirm I am the report owner or have this household member&apos;s explicit consent.
              </label>
              <label className="flex items-center gap-1.5 rounded bg-[#00D9FF] px-3.5 py-1.5 text-xs font-bold text-[#050A12] cursor-pointer">
                <Upload className="h-3.5 w-3.5" />
                Select File
                <input
                  type="file"
                  accept=".pdf,.csv,.xlsx,.json,.jpg,.jpeg,.png"
                  onChange={(e) => void handleImportReport(e)}
                  className="hidden"
                />
              </label>
            </div>

            <div className="space-y-2 pt-2">
              {vault.reports.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#00D9FF]/20 bg-[#050A12]/70 p-2.5 text-xs">
                  <div>
                    <div className="font-semibold text-[#EAF6FF]">
                      {r.filename} <span className="font-mono-num text-[#00D9FF]">({r.bureau} · {r.reportDate})</span>
                    </div>
                    <div className="text-[10px] text-[#8194AA]">
                      {r.reportIdentifier} · {r.coverageSummary} · OCR: {r.ocrStatus} · {r.approved ? "Approved" : "Preview (Approval Required)"}
                    </div>
                    {r.warnings.map((w) => (
                      <div key={w} className="text-[10px] text-[#FFD166] mt-0.5">• {w}</div>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    {!r.approved && (
                      <button
                        type="button"
                        onClick={() => handleApproveReport(r.id)}
                        className="rounded border border-[#B6FF00]/60 px-2.5 py-1 text-[11px] text-[#B6FF00] cursor-pointer"
                      >
                        Approve
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteReport(r.id)}
                      className="text-[#FF355E] hover:opacity-80 cursor-pointer"
                      aria-label={`Delete ${r.filename}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Personal Info Audit */}
          <div className="fortress-panel rounded-lg p-4 space-y-2">
            <h2 className="font-display text-xs font-bold uppercase tracking-wider text-[#00D9FF]">
              Personal Information Audit (Consumer Confirmation Required)
            </h2>
            {vault.personalInfo.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#00D9FF]/15 bg-[#050A12]/65 p-3 text-xs">
                <div>
                  <span className="font-mono-num text-[#00D9FF] uppercase mr-2">{p.bureau} · {p.field}</span>
                  <span className="text-[#EAF6FF]">{privacy ? "••••••••" : p.value}</span>
                  {p.historical && <span className="ml-2 text-[10px] text-[#8194AA]">(Historical)</span>}
                  {p.suspicionNote && <div className="text-[10px] text-[#FFD166] mt-0.5">{p.suspicionNote}</div>}
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => handlePersonalInfoStatus(p.id, "confirmed_valid")}
                    className={`rounded border px-2 py-1 text-[10px] cursor-pointer ${
                      p.consumerStatus === "confirmed_valid" ? "border-[#B6FF00] bg-[#B6FF00]/15 text-[#B6FF00]" : "border-[#8194AA]/40 text-[#8194AA]"
                    }`}
                  >
                    Accurate
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePersonalInfoStatus(p.id, "confirmed_inaccurate")}
                    className={`rounded border px-2 py-1 text-[10px] cursor-pointer ${
                      p.consumerStatus === "confirmed_inaccurate" ? "border-[#FF355E] bg-[#FF355E]/15 text-[#FF355E]" : "border-[#8194AA]/40 text-[#8194AA]"
                    }`}
                  >
                    Inaccurate
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* Audit Findings */}
          <div className="fortress-panel rounded-lg p-4 space-y-2.5">
            <h2 className="font-display text-xs font-bold uppercase tracking-wider text-[#00D9FF]">
              Classified Audit Findings ({activeFindings.length})
            </h2>
            {activeFindings.map((f) => (
              <div key={f.id} className="rounded border border-[#00D9FF]/20 bg-[#050A12]/70 p-3 space-y-1.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-[#EAF6FF]">{f.title}</div>
                  <span className={`rounded border px-2 py-0.5 font-mono-num text-[10px] ${badgeClass(f.classification)}`}>
                    {f.classification}
                  </span>
                </div>
                <div className="text-[11px] text-[#8194AA]">
                  <strong className="text-[#EAF6FF]">Reported:</strong> {f.reportedValue}
                  {f.expectedValue ? ` · Expected: ${f.expectedValue}` : ""}
                </div>
                <div className="text-[11px] text-[#EAF6FF]/85">{f.evidence}</div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[10px] text-[#8194AA]">
                  <span>{f.metro2Mode} · Confidence {f.confidence}% · Source: {f.sourceDoc}</span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCreateCaseFromFinding(f)}
                      className="rounded border border-[#00D9FF]/50 px-2 py-1 text-[#00D9FF] hover:bg-[#00D9FF]/15 cursor-pointer"
                    >
                      Open Dispute Case
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDismissFinding(f.id)}
                      className="rounded border border-[#8194AA]/40 px-2 py-1 text-[#8194AA] hover:text-[#EAF6FF] cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MULTI-BUREAU TAB */}
      {activeTab === "multi-bureau" && (
        <div className="fortress-panel rounded-lg p-4 space-y-3 overflow-x-auto">
          <div>
            <h2 className="font-display text-xs font-bold uppercase tracking-wider text-[#00D9FF]">
              Multi-Bureau Tradeline Comparison
            </h2>
            <p className="text-[11px] text-[#8194AA] mt-0.5">
              Reconciled debt avoids triple-counting the same account across bureaus. Different reporting dates do NOT automatically mean an error.
            </p>
          </div>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-[#00D9FF]/25 font-mono-num text-[10px] uppercase text-[#8194AA]">
                <th className="py-2 text-left">Creditor / Ref</th>
                <th className="py-2 text-right">Equifax</th>
                <th className="py-2 text-right">Experian</th>
                <th className="py-2 text-right">TransUnion</th>
                <th className="py-2 text-right">Reconciled</th>
                <th className="py-2 text-left pl-3">Status / Drift Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#00D9FF]/10 font-mono-num">
              {multiBureau.map((r) => (
                <tr key={r.groupKey}>
                  <td className="py-2 font-sans">
                    <div className="font-medium text-[#EAF6FF]">{r.creditorName}</div>
                    <div className="text-[10px] text-[#8194AA]">{r.accountType} · {r.maskedAccountRef}</div>
                  </td>
                  <td className="py-2 text-right text-[#EAF6FF]">
                    {r.equifax?.currentBalance != null ? formatCurrency(r.equifax.currentBalance, privacy) : "—"}
                    <div className="text-[9px] text-[#8194AA]">{r.equifax?.reportingDate || ""}</div>
                  </td>
                  <td className="py-2 text-right text-[#EAF6FF]">
                    {r.experian?.currentBalance != null ? formatCurrency(r.experian.currentBalance, privacy) : "—"}
                    <div className="text-[9px] text-[#8194AA]">{r.experian?.reportingDate || ""}</div>
                  </td>
                  <td className="py-2 text-right text-[#EAF6FF]">
                    {r.transunion?.currentBalance != null ? formatCurrency(r.transunion.currentBalance, privacy) : "—"}
                    <div className="text-[9px] text-[#8194AA]">{r.transunion?.reportingDate || ""}</div>
                  </td>
                  <td className="py-2 text-right font-bold text-[#B6FF00]">
                    {r.reconciledBalance != null ? formatCurrency(r.reconciledBalance, privacy) : "—"}
                  </td>
                  <td className="py-2 pl-3 font-sans text-[11px] text-[#8194AA]">
                    {r.driftReason ? <span className={r.potentialInaccuracy ? "text-[#FFD166]" : "text-[#8194AA]"}>{r.driftReason}</span> : "Aligned"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* METRO 2 TAB */}
      {activeTab === "metro2" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="fortress-panel rounded-lg p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xs font-bold uppercase tracking-wider text-[#B6FF00]">
                Mode A — Consumer Report Consistency Analysis
              </h2>
              <span className="font-mono-num text-[10px] text-[#B6FF00]">ACTIVE</span>
            </div>
            <p className="text-xs text-[#8194AA]">
              Evaluates visible consumer report values against supporting household records and public logic checks (status vs past due, balance vs statement, revolving limit completeness, DOFD age limits). Never declares a potential inconsistency to be a proven FCRA violation.
            </p>
            <div className="space-y-1.5 text-xs">
              {activeFindings.filter((f) => f.metro2Mode.startsWith("Mode A") || f.metro2Mode.startsWith("Mode B")).map((f) => (
                <div key={f.id} className="rounded border border-[#00D9FF]/20 bg-[#050A12]/65 p-2.5">
                  <div className="font-semibold text-[#EAF6FF]">{f.title}</div>
                  <div className="text-[11px] text-[#8194AA]">{f.ruleAndVersion} · {f.classification}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="fortress-panel rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xs font-bold uppercase tracking-wider text-[#FFD166]">
                Mode B — Authorized Metro 2 Technical Validation
              </h2>
              <span className="font-mono-num text-[10px] text-[#FFD166]">
                {vault.authorizedMetro2SpecLoaded ? "LICENSED SPEC" : "GATED"}
              </span>
            </div>
            <p className="text-xs text-[#8194AA]">
              FORTRESS FINANCIAL respects CDIA intellectual property restrictions. Proprietary Metro 2® field definitions, compliance condition codes, and special comment tables are NOT invented or embedded. Enable Mode B only if you possess lawfully obtained current specifications and underlying furnisher data.
            </p>
            <label className="flex items-start gap-2 text-xs text-[#EAF6FF]">
              <input type="checkbox" checked={metro2Ack} onChange={(e) => setMetro2Ack(e.target.checked)} className="mt-0.5" />
              <span>I attest I hold lawfully obtained Metro 2® documentation for personal review.</span>
            </label>
            <button
              type="button"
              disabled={!metro2Ack}
              onClick={() => {
                persistVault({
                  ...vault,
                  authorizedMetro2SpecLoaded: !vault.authorizedMetro2SpecLoaded,
                  authorizedMetro2SpecLabel: !vault.authorizedMetro2SpecLoaded ? "User-attested licensed reference" : null,
                });
                showNotice("Updated Metro 2 Mode B declaration.");
              }}
              className="rounded border border-[#FFD166]/60 px-3 py-1.5 text-xs font-semibold text-[#FFD166] disabled:opacity-40 cursor-pointer"
            >
              {vault.authorizedMetro2SpecLoaded ? "Disable Mode B" : "Enable Mode B Declaration"}
            </button>
          </div>
        </div>
      )}

      {/* FCRA LEGAL LIBRARY TAB */}
      {activeTab === "legal" && (
        <div className="space-y-3">
          <div className="rounded-lg border border-[#FFD166]/45 bg-[#FFD166]/10 p-3 text-xs text-[#FFE8B0] flex items-start gap-2">
            <Scale className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              <strong>Version {LEGAL_LIBRARY_VERSION}:</strong> {LEGAL_DISCLAIMER}
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {FCRA_LEGAL_REFERENCES.map((ref) => (
              <div key={ref.id} className="fortress-panel rounded-lg p-4 space-y-2 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono-num text-[#00D9FF] font-bold">{ref.citation}</div>
                    <div className="font-semibold text-[#EAF6FF]">{ref.title}</div>
                  </div>
                  <span className="rounded border border-[#00D9FF]/30 px-2 py-0.5 text-[10px] font-mono-num text-[#FFD166] shrink-0">
                    {ref.appliesTo}
                  </span>
                </div>
                <p className="text-[#EAF6FF]/85 leading-relaxed">{ref.statutorySummary}</p>
                {ref.deadlineNote && (
                  <div className="text-[11px] text-[#B6FF00]">Deadline: {ref.deadlineNote}</div>
                )}
                <div className="text-[10px] text-[#8194AA]">
                  Verified: {ref.lastVerifiedDate} · Exceptions: {ref.exceptions.join(" ")}
                </div>
                <a
                  href={ref.officialUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] text-[#00D9FF] hover:underline"
                >
                  Official U.S. Gov Source <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* DISPUTE CENTER TAB (Kanban + Case Detail) */}
      {activeTab === "disputes" && (
        <div className="space-y-4">
          <div className="overflow-x-auto pb-2">
            <div className="grid grid-cols-4 min-w-[780px] gap-3">
              {([
                { title: "IDENTIFIED", statuses: ["identified"] as DisputeStatus[] },
                { title: "EVIDENCE REQUIRED", statuses: ["evidence_required"] as DisputeStatus[] },
                { title: "LETTER DRAFTED", statuses: ["letter_drafted", "awaiting_approval"] as DisputeStatus[] },
                { title: "READY TO SEND", statuses: ["ready_to_send"] as DisputeStatus[] },
                { title: "SENT / DELIVERED", statuses: ["sent", "delivered"] as DisputeStatus[] },
                { title: "INVESTIGATION PENDING", statuses: ["investigation_pending"] as DisputeStatus[] },
                { title: "RESPONSE / FOLLOW-UP", statuses: ["response_received", "follow_up_required", "unresolved"] as DisputeStatus[] },
                { title: "RESOLVED / CLOSED", statuses: ["resolved", "closed"] as DisputeStatus[] },
              ]).map((col) => {
                const items = vault.disputes.filter((d) => col.statuses.includes(d.status));
                return (
                  <div key={col.title} className="fortress-panel rounded-lg p-3 space-y-2 min-h-[160px]">
                    <div className="font-display text-[10px] font-bold tracking-wider uppercase text-[#00D9FF] border-b border-[#00D9FF]/20 pb-1.5">
                      {col.title} ({items.length})
                    </div>
                    {items.map((c) => {
                      const dl = calculateDisputeDeadline(c);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setSelectedCaseId(c.id)}
                          className={`w-full text-left rounded border p-2.5 text-xs transition-colors cursor-pointer ${
                            selectedCaseId === c.id
                              ? "border-[#00D9FF] bg-[#00D9FF]/15"
                              : "border-[#00D9FF]/20 bg-[#050A12]/70 hover:border-[#00D9FF]/50"
                          }`}
                        >
                          <div className="font-semibold text-[#EAF6FF] truncate">{c.creditor}</div>
                          <div className="text-[10px] text-[#8194AA] font-mono-num">{c.id} · {c.bureau}</div>
                          {dl.dueDate && (
                            <div className={`text-[10px] font-mono-num mt-1 ${dl.isOverdue ? "text-[#FF355E]" : "text-[#FFD166]"}`}>
                              Due {dl.dueDate} ({dl.daysRemaining}d)
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>

          {selectedCase && (
            <div className="fortress-panel-bright rounded-lg p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-mono-num text-[10px] text-[#00D9FF]">{selectedCase.id} · {selectedCase.bureau}</div>
                  <h3 className="font-display text-sm font-bold text-[#EAF6FF]">{selectedCase.creditor}</h3>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCreateKanbanFromDispute(selectedCase)}
                    className="rounded border border-[#00D9FF]/50 px-2.5 py-1 text-[11px] text-[#00D9FF] cursor-pointer"
                  >
                    Send to Kanban
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLetterBureau(selectedCase.bureau === "Other" ? "Experian" : selectedCase.bureau);
                      setLetterType(selectedCase.letterType);
                      setLetterCreditor(selectedCase.creditor);
                      setLetterMaskedRef(selectedCase.maskedAccountRef);
                      setActiveTab("letters");
                    }}
                    className="rounded border border-[#B6FF00]/55 px-2.5 py-1 text-[11px] text-[#B6FF00] cursor-pointer"
                  >
                    Draft Letter
                  </button>
                  <button
                    type="button"
                    onClick={() => exportDisputePacket(selectedCase, true)}
                    className="rounded border border-[#FFD166]/55 px-2.5 py-1 text-[11px] text-[#FFD166] cursor-pointer"
                  >
                    Export Redacted Packet
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[10px] text-[#8194AA] mb-1">Case Status</label>
                  <select
                    value={selectedCase.status}
                    onChange={(e) => handleUpdateCase(selectedCase.id, { status: e.target.value as DisputeStatus })}
                    className="w-full rounded border border-[#00D9FF]/35 bg-[#050A12] px-2 py-1.5 text-xs text-[#EAF6FF]"
                  >
                    {(Object.keys(DISPUTE_STATUS_LABEL) as DisputeStatus[]).map((s) => (
                      <option key={s} value={s}>{DISPUTE_STATUS_LABEL[s]}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] text-[#8194AA] mb-1">Verified Receipt Date (Clock Trigger)</label>
                  <input
                    type="date"
                    value={selectedCase.receiptDate || ""}
                    onChange={(e) => handleUpdateCase(selectedCase.id, { receiptDate: e.target.value || null })}
                    className="w-full rounded border border-[#00D9FF]/35 bg-[#050A12] px-2 py-1.5 text-xs text-[#EAF6FF] font-mono-num"
                  />
                </div>
                <div className="flex flex-col justify-end gap-1.5">
                  <label className="flex items-center gap-1.5 text-[11px]">
                    <input
                      type="checkbox"
                      checked={selectedCase.extensionApplied}
                      onChange={(e) => handleUpdateCase(selectedCase.id, { extensionApplied: e.target.checked })}
                    />
                    15-day extension (§ 1681i)
                  </label>
                  <label className="flex items-center gap-1.5 text-[11px]">
                    <input
                      type="checkbox"
                      checked={selectedCase.correctionVerified}
                      onChange={(e) =>
                        handleUpdateCase(selectedCase.id, {
                          correctionVerified: e.target.checked,
                          verifiedAgainstReportDate: e.target.checked ? new Date().toISOString().slice(0, 10) : null,
                        })
                      }
                    />
                    Verified against updated report
                  </label>
                </div>
                <div className="rounded border border-[#00D9FF]/20 bg-[#050A12]/70 p-2">
                  <div className="text-[10px] text-[#8194AA]">Statutory Deadline</div>
                  <div className="font-mono-num text-xs font-bold text-[#FFD166]">
                    {calculateDisputeDeadline(selectedCase).dueDate || "Not started"}
                  </div>
                  <div className="text-[10px] text-[#8194AA] mt-0.5">
                    {calculateDisputeDeadline(selectedCase).explanation}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* LETTER GENERATOR TAB */}
      {activeTab === "letters" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-5 fortress-panel rounded-lg p-4 space-y-2.5 text-xs">
            <h2 className="font-display text-xs font-bold uppercase tracking-wider text-[#00D9FF]">
              Individualized Dispute Letter Builder
            </h2>
            <select
              value={letterType}
              onChange={(e) => {
                setLetterType(e.target.value as DisputeLetterType);
                setLetterPreviewOverride(null);
              }}
              className="w-full rounded border border-[#00D9FF]/35 bg-[#050A12] px-2.5 py-1.5 text-xs text-[#EAF6FF]"
            >
              {DISPUTE_LETTER_TYPES.map((t) => (
                <option key={t.id} value={t.id}>{t.label} ({t.target})</option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={letterBureau}
                onChange={(e) => {
                  setLetterBureau(e.target.value as "Equifax" | "Experian" | "TransUnion");
                  setLetterPreviewOverride(null);
                }}
                className="rounded border border-[#00D9FF]/35 bg-[#050A12] px-2 py-1.5 text-xs text-[#EAF6FF]"
              >
                <option value="Equifax">Equifax</option>
                <option value="Experian">Experian</option>
                <option value="TransUnion">TransUnion</option>
              </select>
              <input type="date" value={letterReportDate} onChange={(e) => setLetterReportDate(e.target.value)} className="rounded border border-[#00D9FF]/35 bg-[#050A12] px-2 py-1.5 text-xs font-mono-num text-[#EAF6FF]" />
            </div>
            <input placeholder="Consumer Full Name" value={letterConsumerName} onChange={(e) => { setLetterConsumerName(e.target.value); setLetterPreviewOverride(null); }} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 text-xs text-[#EAF6FF]" />
            <input placeholder="Consumer Mailing Address" value={letterConsumerAddress} onChange={(e) => { setLetterConsumerAddress(e.target.value); setLetterPreviewOverride(null); }} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 text-xs text-[#EAF6FF]" />
            <div className="grid grid-cols-2 gap-2">
              <input placeholder="Creditor Name" value={letterCreditor} onChange={(e) => { setLetterCreditor(e.target.value); setLetterPreviewOverride(null); }} className="rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 text-xs text-[#EAF6FF]" />
              <input placeholder="Masked Account Ref" value={letterMaskedRef} onChange={(e) => { setLetterMaskedRef(e.target.value); setLetterPreviewOverride(null); }} className="rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 text-xs font-mono-num text-[#EAF6FF]" />
            </div>
            <textarea rows={2} placeholder="Specific reported item" value={letterReportedItem} onChange={(e) => { setLetterReportedItem(e.target.value); setLetterPreviewOverride(null); }} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 text-xs text-[#EAF6FF]" />
            <textarea rows={3} placeholder="Verified factual reason for dispute" value={letterReason} onChange={(e) => { setLetterReason(e.target.value); setLetterPreviewOverride(null); }} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 text-xs text-[#EAF6FF]" />
            <textarea rows={3} placeholder="Enclosures (one per line)" value={letterAttachments} onChange={(e) => { setLetterAttachments(e.target.value); setLetterPreviewOverride(null); }} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 text-xs text-[#EAF6FF]" />
            {draftOutput.missingPlaceholders.length > 0 && (
              <div className="text-[10px] text-[#FFD166]">
                Placeholders remaining: {draftOutput.missingPlaceholders.join(", ")}
              </div>
            )}
            <label className="flex items-start gap-2 text-[11px] text-[#EAF6FF] pt-1">
              <input type="checkbox" checked={letterApproved} onChange={(e) => setLetterApproved(e.target.checked)} className="mt-0.5" />
              <span>I have reviewed every factual statement and approve this draft. I understand FORTRESS FINANCIAL never auto-mails letters or provides legal representation.</span>
            </label>
          </div>

          <div className="lg:col-span-7 fortress-panel-bright rounded-lg p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-display text-xs font-bold uppercase tracking-wider text-[#B6FF00]">
                Editable Letter Preview
              </span>
              <div className="flex flex-wrap gap-2 print:hidden">
                <button
                  type="button"
                  onClick={() => exportLetterText(letterPreviewOverride ?? draftOutput.bodyText, `dispute_${letterBureau.toLowerCase()}`, "txt")}
                  className="rounded border border-[#00D9FF]/45 px-2.5 py-1 text-[11px] text-[#00D9FF] cursor-pointer"
                >
                  .TXT
                </button>
                <button
                  type="button"
                  onClick={() => exportLetterText(letterPreviewOverride ?? draftOutput.bodyText, `dispute_${letterBureau.toLowerCase()}`, "doc")}
                  className="rounded border border-[#00D9FF]/45 px-2.5 py-1 text-[11px] text-[#00D9FF] cursor-pointer"
                >
                  .DOC / Word
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex items-center gap-1 rounded border border-[#FFD166]/45 px-2.5 py-1 text-[11px] text-[#FFD166] cursor-pointer"
                >
                  <Printer className="h-3 w-3" /> Print / PDF
                </button>
                <button
                  type="button"
                  onClick={handleSaveLetterToCase}
                  className="rounded bg-[#B6FF00] px-3 py-1 text-[11px] font-bold text-[#050A12] cursor-pointer"
                >
                  Approve &amp; Save
                </button>
              </div>
            </div>
            <textarea
              rows={24}
              value={letterPreviewOverride ?? draftOutput.bodyText}
              onChange={(e) => setLetterPreviewOverride(e.target.value)}
              className="w-full rounded border border-[#00D9FF]/25 bg-[#050A12] p-3 font-mono-num text-[11px] leading-relaxed text-[#EAF6FF]"
            />
          </div>
        </div>
      )}

      {/* EVIDENCE & EXPORTS TAB */}
      {activeTab === "exports" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="fortress-panel rounded-lg p-4 space-y-2.5">
            <h2 className="font-display text-xs font-bold uppercase tracking-wider text-[#00D9FF] flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5" /> Evidence Vault &amp; Retention
            </h2>
            <div className="text-[11px] text-[#8194AA]">
              Retention window: <strong className="text-[#EAF6FF]">{vault.retentionDays} days</strong> · All records stay local with SHA-256 integrity hashes.
            </div>
            {vault.evidence.map((ev) => (
              <div key={ev.id} className="rounded border border-[#00D9FF]/20 bg-[#050A12]/70 p-2.5 text-xs flex justify-between items-center gap-2">
                <div>
                  <div className="font-medium text-[#EAF6FF]">{ev.label}</div>
                  <div className="text-[10px] font-mono-num text-[#8194AA]">
                    {ev.caseId || "Unassigned"} · {ev.filename} · SHA {ev.sha256.slice(0, 10)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => persistVault({ ...vault, evidence: vault.evidence.filter((x) => x.id !== ev.id) })}
                  className="text-[#FF355E] cursor-pointer"
                  aria-label={`Delete evidence ${ev.label}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="fortress-panel rounded-lg p-4 space-y-3">
            <h2 className="font-display text-xs font-bold uppercase tracking-wider text-[#FFD166] flex items-center gap-1.5">
              <Download className="h-3.5 w-3.5" /> Safe Exports (Formula-Injection Protected)
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                { id: "audit_html", label: "Credit Audit Report (HTML/PDF)" },
                { id: "accounts_csv", label: "Credit Accounts (CSV)" },
                { id: "multibureau_xlsx", label: "Multi-Bureau Comparison (.xls)" },
                { id: "disputes_json", label: "Dispute Cases (JSON)" },
                { id: "evidence_csv", label: "Evidence Index (CSV)" },
                { id: "encrypted_vault", label: "AES-GCM Encrypted Backup" },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setPendingExportAction(opt.id);
                    setExportModalOpen(true);
                  }}
                  className="rounded border border-[#00D9FF]/35 bg-[#050A12] px-3 py-2 text-left text-xs text-[#EAF6FF] hover:border-[#00D9FF] cursor-pointer"
                >
                  <FileText className="h-3.5 w-3.5 text-[#00D9FF] inline mr-1.5" />
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="text-[10px] text-[#8194AA] border-t border-[#00D9FF]/15 pt-2">
              Recent Audit Log ({vault.auditLog.length}): {vault.auditLog[0]?.action} — {vault.auditLog[0]?.detail}
            </div>
          </div>
        </div>
      )}

      {/* Export Approval Modal */}
      {exportModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" role="dialog" aria-modal="true" aria-label="Approve Credit Data Export">
          <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-lg border border-[#00D9FF]/60 bg-[#081525] p-5 space-y-3 shadow-2xl">
            <div className="flex items-center gap-2 text-[#FFD166]">
              <ShieldAlert className="h-5 w-5" />
              <h3 className="font-display text-sm font-bold uppercase tracking-wider">Export Privacy Approval</h3>
            </div>
            <label className="flex items-center gap-2 text-xs text-[#EAF6FF]">
              <input type="checkbox" checked={exportRedact} onChange={(e) => setExportRedact(e.target.checked)} />
              Redact sensitive identifiers (recommended)
            </label>
            {pendingExportAction === "encrypted_vault" && (
              <input
                type="password"
                placeholder="Encryption passphrase (min 8 chars)"
                value={vaultPassphrase}
                onChange={(e) => setVaultPassphrase(e.target.value)}
                className="w-full rounded border border-[#00D9FF]/40 bg-[#050A12] px-3 py-1.5 text-xs text-[#EAF6FF]"
              />
            )}
            {!exportRedact && (
              <label className="flex items-start gap-2 text-xs text-[#FF355E]">
                <input type="checkbox" checked={exportApprovalChecked} onChange={(e) => setExportApprovalChecked(e.target.checked)} className="mt-0.5" />
                <span>I explicitly authorize exporting unredacted personal credit information to my local device.</span>
              </label>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setExportModalOpen(false)}
                className="rounded border border-[#00D9FF]/35 px-3 py-1.5 text-xs text-[#8194AA] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleExecuteExport()}
                className="rounded bg-[#00D9FF] px-4 py-1.5 text-xs font-bold text-[#050A12] cursor-pointer"
              >
                <ShieldCheck className="h-3.5 w-3.5 inline mr-1" />
                Export Now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Non-dismissable compact security footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#00D9FF]/15 bg-[#050A12]/60 px-3 py-2 text-[10px] text-[#8194AA]">
        <span>
          <CheckCircle2 className="h-3 w-3 inline text-[#B6FF00] mr-1" />
          Independent analysis — NOT an official Equifax, Experian, or TransUnion report.
        </span>
        <span>
          <AlertTriangle className="h-3 w-3 inline text-[#FFD166] mr-1" />
          Never enter credit bureau passwords or bank credentials here.
        </span>
      </div>
    </div>
  );
}

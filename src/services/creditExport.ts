/**
 * FORTRESS FINANCIAL — Credit Intelligence Safe Export Helpers
 *
 * - Neutralizes spreadsheet formula injection (leading =, +, -, @, tab, CR).
 * - Supports redacted vs full exports (explicit user approval required before full export).
 * - Clearly labels generated reports as independent analysis, NOT official credit bureau reports.
 */

import {
  buildMultiBureauComparison,
  calculateDisputeDeadline,
  computeCreditProfileMetrics,
  csvSafe,
  maskSensitiveText,
  type CreditVaultState,
  type DisputeCase,
} from "./creditIntelligenceEngine";
import { LEGAL_DISCLAIMER, LEGAL_LIBRARY_VERSION } from "./fcraLegalLibrary";

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const REPORT_BANNER =
  "INDEPENDENT ANALYSIS — Generated locally by FORTRESS FINANCIAL. NOT an official Equifax, Experian, or TransUnion credit report.";

export function exportCreditAccountsCsv(vault: CreditVaultState, redact: boolean) {
  const header = [
    "Bureau",
    "Creditor",
    "MaskedRef",
    "Type",
    "Responsibility",
    "Opened",
    "Closed",
    "ReportingDate",
    "Balance",
    "CreditLimit",
    "PastDue",
    "Status",
    "DOFD",
    "SourceDoc",
  ].join(",");

  const rows = vault.tradelines.map((t) => {
    const clean = (s: string | null) => (redact && s ? maskSensitiveText(s) : s || "");
    return [
      csvSafe(t.bureau),
      csvSafe(t.creditorName),
      csvSafe(redact ? maskSensitiveText(t.maskedAccountRef) : t.maskedAccountRef),
      csvSafe(t.accountType),
      csvSafe(t.responsibility),
      csvSafe(clean(t.dateOpened)),
      csvSafe(clean(t.dateClosed)),
      csvSafe(t.reportingDate || ""),
      csvSafe(t.currentBalance ?? ""),
      csvSafe(t.creditLimit ?? ""),
      csvSafe(t.amountPastDue ?? ""),
      csvSafe(t.accountStatus),
      csvSafe(t.dateOfFirstDelinquency || ""),
      csvSafe(t.provenance.sourceDoc),
    ].join(",");
  });

  const body = `# ${REPORT_BANNER}\n# Redacted: ${redact ? "YES" : "NO"}\n${header}\n${rows.join("\n")}`;
  triggerDownload(`fortress_credit_accounts_${redact ? "redacted" : "full"}.csv`, body, "text/csv;charset=utf-8");
}

/** Excel-compatible SpreadsheetML (.xls) multi-bureau comparison with formula-injection protection */
export function exportMultiBureauComparisonXlsx(vault: CreditVaultState, redact: boolean) {
  const rows = buildMultiBureauComparison(vault.tradelines);
  const esc = (v: unknown) => {
    let s = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    if (redact) s = maskSensitiveText(s);
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  };

  const trs = rows
    .map(
      (r) => `<tr>
        <td>${esc(r.creditorName)}</td>
        <td>${esc(r.maskedAccountRef)}</td>
        <td>${esc(r.accountType)}</td>
        <td>${esc(r.equifax?.currentBalance ?? "—")}</td>
        <td>${esc(r.experian?.currentBalance ?? "—")}</td>
        <td>${esc(r.transunion?.currentBalance ?? "—")}</td>
        <td>${esc(r.reconciledBalance ?? "—")}</td>
        <td>${esc(r.reconciledCreditLimit ?? "—")}</td>
        <td>${esc(r.driftReason || "Aligned")}</td>
      </tr>`
    )
    .join("");

  const html = `<html><head><meta charset="utf-8" /></head><body>
    <h3>${esc(REPORT_BANNER)}</h3>
    <p>Redacted: ${redact ? "YES" : "NO"} | Household Debt Reconciled (No triple-counting across bureaus)</p>
    <table border="1">
      <thead><tr><th>Creditor</th><th>Ref</th><th>Type</th><th>Equifax ($)</th><th>Experian ($)</th><th>TransUnion ($)</th><th>Reconciled ($)</th><th>Limit ($)</th><th>Notes</th></tr></thead>
      <tbody>${trs}</tbody>
    </table>
  </body></html>`;
  triggerDownload(
    `fortress_multibureau_comparison_${redact ? "redacted" : "full"}.xls`,
    html,
    "application/vnd.ms-excel;charset=utf-8"
  );
}

export function exportDisputeCasesJson(vault: CreditVaultState, redact: boolean) {
  const payload = {
    notice: REPORT_BANNER,
    disclaimer: LEGAL_DISCLAIMER,
    legalLibraryVersion: LEGAL_LIBRARY_VERSION,
    exportedAt: new Date().toISOString(),
    redacted: redact,
    cases: vault.disputes.map((c) => ({
      ...c,
      householdMember: redact ? "REDACTED" : c.householdMember,
      maskedAccountRef: redact ? maskSensitiveText(c.maskedAccountRef) : c.maskedAccountRef,
      deliveryConfirmation: redact ? (c.deliveryConfirmation ? "••••" : null) : c.deliveryConfirmation,
      deadline: calculateDisputeDeadline(c),
    })),
  };
  triggerDownload(
    `fortress_dispute_cases_${redact ? "redacted" : "full"}.json`,
    JSON.stringify(payload, null, 2),
    "application/json;charset=utf-8"
  );
}

export function exportEvidenceIndexCsv(vault: CreditVaultState, redact: boolean) {
  const header = "EvidenceId,CaseId,Kind,Label,Filename,SHA256,AddedAt,RetentionDays,RedactedCopyAvailable";
  const rows = vault.evidence.map((e) =>
    [
      csvSafe(e.id),
      csvSafe(e.caseId || "Unassigned"),
      csvSafe(e.kind),
      csvSafe(redact ? maskSensitiveText(e.label) : e.label),
      csvSafe(e.filename),
      csvSafe(e.sha256),
      csvSafe(e.addedAt),
      csvSafe(e.retentionDays),
      csvSafe(e.redactedCopyAvailable ? "Yes" : "No"),
    ].join(",")
  );
  triggerDownload(
    `fortress_evidence_index_${redact ? "redacted" : "full"}.csv`,
    `# ${REPORT_BANNER}\n${header}\n${rows.join("\n")}`,
    "text/csv;charset=utf-8"
  );
}

export function exportLetterText(letterBody: string, filenameBase = "dispute_letter", format: "txt" | "doc" = "txt") {
  if (format === "doc") {
    const safeHtml = `<html><head><meta charset="utf-8" /></head><body style="font-family:Georgia,serif;white-space:pre-wrap;line-height:1.5;max-width:720px;margin:24px auto;">${letterBody
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")}</body></html>`;
    triggerDownload(`${filenameBase}.doc`, safeHtml, "application/msword;charset=utf-8");
    return;
  }
  triggerDownload(`${filenameBase}.txt`, letterBody, "text/plain;charset=utf-8");
}

export function exportCreditAuditSummaryHtml(vault: CreditVaultState, redact: boolean) {
  const metrics = computeCreditProfileMetrics(vault);
  const escape = (s: string) =>
    (redact ? maskSensitiveText(s) : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  const findingRows = vault.findings
    .filter((f) => !f.dismissed)
    .map(
      (f) =>
        `<tr><td>${escape(f.bureau)}</td><td>${escape(f.classification)}</td><td>${escape(f.severity)}</td><td>${escape(f.title)}</td><td>${escape(f.reportedValue)}</td><td>${escape(f.recommendedAction)}</td></tr>`
    )
    .join("");

  const html = `<!doctype html><html><head><meta charset="utf-8"><title>FORTRESS FINANCIAL Credit Audit Summary</title>
  <style>body{font-family:system-ui,sans-serif;color:#111;max-width:960px;margin:24px auto;padding:0 16px;}
  .banner{background:#fff8db;border:1px solid #d4a100;padding:10px 14px;border-radius:6px;font-size:12px;margin-bottom:18px;}
  table{width:100%;border-collapse:collapse;font-size:12px;}th,td{border:1px solid #ccc;padding:6px 8px;text-align:left;}th{background:#f2f5f9;}</style>
  </head><body>
  <h1>FORTRESS FINANCIAL — Credit Audit Summary</h1>
  <div class="banner"><strong>${REPORT_BANNER}</strong><br/>${LEGAL_DISCLAIMER}<br/>Redacted: ${redact ? "YES" : "NO"} | Generated: ${new Date().toISOString()}</div>
  <ul>
    <li>Unique Household Accounts: ${metrics.totalUniqueAccounts}</li>
    <li>Known Revolving Credit Limit: $${metrics.revolvingCreditLimit.toLocaleString()}</li>
    <li>Reported Revolving Balance: $${metrics.reportedRevolvingBalance.toLocaleString()}</li>
    <li>Revolving Utilization: ${metrics.revolvingUtilizationPct !== null ? `${metrics.revolvingUtilizationPct}%` : "Unable to calculate"}</li>
    <li>Open Disputes: ${metrics.openDisputesCount} | Verified Corrections: ${metrics.confirmedCorrectionsCount}</li>
  </ul>
  <h2>Audit Findings</h2>
  <table><thead><tr><th>Bureau</th><th>Classification</th><th>Severity</th><th>Finding</th><th>Reported Value</th><th>Recommended Action</th></tr></thead><tbody>${findingRows}</tbody></table>
  </body></html>`;
  triggerDownload(`fortress_credit_audit_${redact ? "redacted" : "full"}.html`, html, "text/html;charset=utf-8");
}

export function exportDisputePacket(c: DisputeCase, redact: boolean) {
  const latestLetter = c.letterVersions[c.letterVersions.length - 1];
  const dl = calculateDisputeDeadline(c);
  const content = [
    REPORT_BANNER,
    `Case ID: ${c.id} | Status: ${c.status}`,
    `Bureau: ${c.bureau} | Creditor: ${c.creditor}`,
    `Account Ref: ${redact ? maskSensitiveText(c.maskedAccountRef) : c.maskedAccountRef}`,
    `Legal Basis: ${c.legalBasis.join(", ")}`,
    `Deadline Status: ${dl.dueDate ? `${dl.dueDate} (${dl.explanation})` : dl.explanation}`,
    "",
    "Supporting Evidence Checklist:",
    ...c.supportingEvidence.map((s) => `- ${s}`),
    "",
    "=== DISPUTE LETTER ===",
    latestLetter ? (redact ? maskSensitiveText(latestLetter.bodyText) : latestLetter.bodyText) : "(No letter drafted yet)",
    "",
    LEGAL_DISCLAIMER,
  ].join("\n");
  triggerDownload(`fortress_dispute_packet_${c.id}_${redact ? "redacted" : "full"}.txt`, content, "text/plain;charset=utf-8");
}

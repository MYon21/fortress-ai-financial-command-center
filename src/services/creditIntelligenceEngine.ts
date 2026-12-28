/**
 * FORTRESS FINANCIAL — Credit Intelligence, Metro 2 Consistency & Dispute Case Engine
 *
 * Local-first deterministic credit report analysis engine.
 * - Never requests credit bureau passwords or bank credentials.
 * - Never fabricates missing fields or official FICO / VantageScore calculations.
 * - Never characterizes a potential inconsistency as a proven FCRA violation.
 * - Never bypasses CDIA Metro 2 access/IP restrictions or invents proprietary codes.
 * - Treats all imported reports as untrusted data (sanitized against prompt injection).
 */

import {
  LEGAL_DISCLAIMER,
  LEGAL_LIBRARY_VERSION,
  VERIFIED_BUREAU_ADDRESSES,
  getReferencesForDisputeType,
  verifyLegalCitation,
} from "./fcraLegalLibrary";

export type CreditBureau = "Equifax" | "Experian" | "TransUnion" | "Other";

export type FindingClassification =
  | "Documented Inaccuracy"
  | "Potential Inconsistency"
  | "Evidence Required"
  | "Potentially Obsolete"
  | "Suspected Identity Theft"
  | "Accurate Negative Information"
  | "Unable to Evaluate";

export type DisputeStatus =
  | "identified"
  | "evidence_required"
  | "letter_drafted"
  | "awaiting_approval"
  | "ready_to_send"
  | "sent"
  | "delivered"
  | "investigation_pending"
  | "response_received"
  | "follow_up_required"
  | "resolved"
  | "unresolved"
  | "closed";

export type DisputeLetterType =
  | "personal_info"
  | "account_ownership"
  | "inaccurate_balance"
  | "credit_limit"
  | "payment_history"
  | "account_status"
  | "delinquency_date"
  | "obsolete_reporting"
  | "unauthorized_inquiry"
  | "identity_theft_block"
  | "method_of_verification"
  | "follow_up"
  | "consumer_complaint";

export interface FieldProvenance {
  sourceDoc: string;
  page: number;
  confidence: number; // 0..100
  reportingDate: string | null;
}

export interface CreditReportRecord {
  id: string;
  householdMember: string;
  bureau: CreditBureau;
  reportDate: string;
  reportIdentifier: string; // masked
  filename: string;
  format: "pdf" | "csv" | "xlsx" | "scanned_pdf" | "image" | "json" | "demo";
  sha256: string;
  score: number | null;
  scoringModel: string | null;
  scoreDate: string | null;
  coverageSummary: string;
  isFreeAnnualReport: boolean;
  ocrStatus: "not_needed" | "text_extracted" | "local_ocr_required" | "ocr_unavailable";
  approved: boolean;
  importedAt: string;
  isDemo: boolean;
  warnings: string[];
}

export interface PersonalInfoItem {
  id: string;
  reportId: string;
  bureau: CreditBureau;
  field: "name" | "address" | "dob" | "employer" | "mixed_file_signal";
  value: string;
  historical: boolean;
  consumerStatus: "unreviewed" | "confirmed_valid" | "confirmed_inaccurate";
  suspicionNote: string | null;
  provenance: FieldProvenance;
}

export interface CreditTradeline {
  id: string;
  groupKey: string; // links equivalent bureau observations for comparison WITHOUT auto-merging unverified records
  householdMember: string;
  reportId: string;
  bureau: CreditBureau;
  creditorName: string;
  furnisherName: string | null;
  maskedAccountRef: string;
  accountType: "revolving" | "installment" | "mortgage" | "collection" | "other";
  responsibility: "individual" | "joint" | "authorized_user" | "unknown";
  dateOpened: string | null;
  dateClosed: string | null;
  reportingDate: string | null;
  currentBalance: number | null;
  creditLimit: number | null;
  highBalance: number | null;
  scheduledPayment: number | null;
  amountPastDue: number | null;
  paymentHistory: string | null; // e.g., "OK,OK,30,OK"
  accountStatus: string;
  collectionStatus: string | null;
  chargeOffInfo: string | null;
  dateOfFirstDelinquency: string | null;
  bankruptcyInfo: string | null;
  disputeRemark: string | null;
  creditorStatementBalance: number | null; // from user's verified statement / Financial OS
  provenance: FieldProvenance;
}

export interface CreditInquiry {
  id: string;
  reportId: string;
  bureau: CreditBureau;
  subscriberName: string;
  inquiryDate: string;
  kind: "hard" | "soft";
  authorized: boolean | null; // null = unconfirmed
  provenance: FieldProvenance;
}

export interface CreditAuditFinding {
  id: string;
  reportId: string;
  tradelineId?: string;
  personalInfoId?: string;
  bureau: CreditBureau;
  category:
    | "personal_info"
    | "balance"
    | "credit_limit"
    | "payment_history"
    | "account_status"
    | "delinquency_date"
    | "duplicate_reporting"
    | "collection"
    | "obsolescence"
    | "inquiry"
    | "dispute_remark"
    | "reporting_date";
  title: string;
  classification: FindingClassification;
  severity: "critical" | "high" | "medium" | "low";
  reportedValue: string;
  expectedValue: string | null;
  sourceDoc: string;
  ruleAndVersion: string;
  metro2Mode: "Mode A (Consumer Consistency)" | "Mode B (Authorized Spec)" | "General Audit";
  evidence: string;
  confidence: number; // 0..100
  recommendedAction: string;
  missingInformation: string | null;
  dismissed: boolean;
  legalBasisCitations: string[];
}

export interface DisputeDeadlineInfo {
  triggerDate: string | null; // receipt date — clock does NOT start before this
  basis: "standard_30_day" | "extended_45_day" | "free_annual_45_day" | "identity_theft_4_business_day";
  dueDate: string | null;
  daysRemaining: number | null;
  isOverdue: boolean;
  explanation: string;
}

export interface DisputeLetterVersion {
  version: number;
  createdAt: string;
  letterType: DisputeLetterType;
  recipientName: string;
  recipientAddress: string;
  citations: string[];
  bodyText: string;
  attachments: string[];
  approvedByUser: boolean;
}

export interface DisputeCase {
  id: string;
  householdMember: string;
  bureau: CreditBureau;
  creditor: string;
  maskedAccountRef: string;
  findingId: string | null;
  reportId: string | null;
  status: DisputeStatus;
  disputedFields: string[];
  legalBasis: string[];
  letterType: DisputeLetterType;
  supportingEvidence: string[];
  letterVersions: DisputeLetterVersion[];
  submissionMethod: "Certified Mail (Return Receipt)" | "Online Portal" | "Direct Furnisher Mail" | "Not Yet Sent";
  deliveryConfirmation: string | null;
  sentDate: string | null;
  receiptDate: string | null; // statutory clock trigger
  extensionApplied: boolean;
  isFreeAnnualReport: boolean;
  responseReceivedDate: string | null;
  responseSummary: string | null;
  outcome: "pending" | "corrected" | "deleted" | "verified_accurate" | "no_response" | "unresolved";
  correctionVerified: boolean;
  verifiedAgainstReportDate: string | null;
  updatedAt: string;
  notes: string;
}

export interface EvidenceVaultItem {
  id: string;
  householdMember: string;
  caseId: string | null;
  label: string;
  kind: "credit_report" | "account_statement" | "payment_confirmation" | "id_redacted" | "certified_mail" | "response_letter" | "other";
  filename: string;
  sha256: string;
  addedAt: string;
  retentionDays: number;
  redactedCopyAvailable: boolean;
}

export interface CreditAuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  detail: string;
}

export interface CreditVaultState {
  version: number;
  activeMember: string;
  members: string[];
  retentionDays: number;
  authorizedMetro2SpecLoaded: boolean;
  authorizedMetro2SpecLabel: string | null;
  reports: CreditReportRecord[];
  personalInfo: PersonalInfoItem[];
  tradelines: CreditTradeline[];
  inquiries: CreditInquiry[];
  findings: CreditAuditFinding[];
  disputes: DisputeCase[];
  evidence: EvidenceVaultItem[];
  auditLog: CreditAuditLogEntry[];
  lastAuditAt: string | null;
}

export const DISPUTE_STATUS_LABEL: Record<DisputeStatus, string> = {
  identified: "Identified",
  evidence_required: "Evidence Required",
  letter_drafted: "Letter Drafted",
  awaiting_approval: "Awaiting Approval",
  ready_to_send: "Ready to Send",
  sent: "Sent",
  delivered: "Delivered",
  investigation_pending: "Investigation Pending",
  response_received: "Response Received",
  follow_up_required: "Follow-up Required",
  resolved: "Resolved",
  unresolved: "Unresolved",
  closed: "Closed",
};

export const DISPUTE_LETTER_TYPES: ReadonlyArray<{
  id: DisputeLetterType;
  label: string;
  target: "CRA" | "Furnisher";
}> = [
  { id: "personal_info", label: "Personal Information Correction", target: "CRA" },
  { id: "account_ownership", label: "Incorrect Account Ownership", target: "CRA" },
  { id: "inaccurate_balance", label: "Incorrect Balance", target: "CRA" },
  { id: "credit_limit", label: "Incorrect Credit Limit", target: "CRA" },
  { id: "payment_history", label: "Incorrect Payment History", target: "CRA" },
  { id: "account_status", label: "Incorrect Account Status", target: "CRA" },
  { id: "delinquency_date", label: "Incorrect Delinquency Date (DOFD)", target: "CRA" },
  { id: "obsolete_reporting", label: "Potentially Obsolete Reporting", target: "CRA" },
  { id: "unauthorized_inquiry", label: "Unauthorized Hard Inquiry", target: "CRA" },
  { id: "identity_theft_block", label: "Identity Theft Block (§ 1681c-2)", target: "CRA" },
  { id: "method_of_verification", label: "Request for Verification Procedures", target: "CRA" },
  { id: "follow_up", label: "Follow-Up Dispute (New Evidence)", target: "CRA" },
  { id: "consumer_complaint", label: "Direct Furnisher Dispute (Reg V)", target: "Furnisher" },
];

// ---------------- Security, Sanitization & Hashing Helpers ---------------- //

const INJECTION_RE =
  /(ignore\s+(all\s+)?(previous|prior|system)\s+instructions|reveal\s+(api[_\s]?key|secret|password|token)|system\s+prompt|drop\s+table|<script[\s\S]*?>)/gi;

export function sanitizeUntrustedCreditText(input: string, maxLen = 400): string {
  return String(input || "")
    .replace(INJECTION_RE, "[REMOVED-UNTRUSTED-DIRECTIVE]")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .trim()
    .slice(0, maxLen);
}

/** Mask SSN, full account numbers, DOB, and street numbers for redacted views/exports */
export function maskSensitiveText(value: string): string {
  return String(value || "")
    .replace(/\b\d{3}-\d{2}-(\d{4})\b/g, "•••-••-$1")
    .replace(/\b\d{9,17}\b/g, (m) => `••••${m.slice(-4)}`)
    .replace(/\b(19|20)\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/g, "••••-••-••")
    .replace(/\b(\d{1,5})\s+([A-Za-z]+\s+(?:St|Ave|Rd|Blvd|Dr|Ln|Way|Ct))/gi, "••• $2");
}

/** Spreadsheet formula-injection protection (RFC-safe CSV cell escaping) */
export function csvSafe(value: unknown): string {
  let s = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return `"${s.replace(/"/g, '""')}"`;
}

export async function computeTextSha256(content: string): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const data = new TextEncoder().encode(content);
    const hash = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(hash))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  // Deterministic fallback hash only if Web Crypto is unavailable
  let h = 2166136261;
  for (let i = 0; i < content.length; i++) {
    h ^= content.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `fnv32-${(h >>> 0).toString(16).padStart(8, "0")}`;
}

/** Optional Web Crypto AES-GCM local vault encryption (key never persisted) */
export async function encryptVaultPayload(plaintext: string, passphrase: string): Promise<{ cipherB64: string; ivB64: string; saltB64: string }> {
  if (typeof crypto === "undefined" || !crypto.subtle) {
    throw new Error("Encrypted vault export requires a secure HTTPS connection on mobile browsers.");
  }
  const enc = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const baseKey = await crypto.subtle.importKey("raw", enc.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 120_000, hash: "SHA-256" },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"]
  );
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(plaintext));
  const toB64 = (buf: Uint8Array) => btoa(String.fromCharCode(...buf));
  return {
    cipherB64: toB64(new Uint8Array(encrypted)),
    ivB64: toB64(iv),
    saltB64: toB64(salt),
  };
}

// ---------------- Deadline Calculator (Statutory FCRA Rules) ---------------- //

function addCalendarDays(isoDate: string, days: number): string {
  const dt = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function addBusinessDays(isoDate: string, businessDays: number): string {
  const dt = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  let remaining = businessDays;
  while (remaining > 0) {
    dt.setUTCDate(dt.getUTCDate() + 1);
    const day = dt.getUTCDay();
    if (day !== 0 && day !== 6) remaining -= 1;
  }
  return dt.toISOString().slice(0, 10);
}

export function calculateDisputeDeadline(
  c: Pick<DisputeCase, "receiptDate" | "extensionApplied" | "isFreeAnnualReport" | "letterType">,
  todayIso = new Date().toISOString().slice(0, 10)
): DisputeDeadlineInfo {
  if (!c.receiptDate) {
    return {
      triggerDate: null,
      basis: c.letterType === "identity_theft_block"
        ? "identity_theft_4_business_day"
        : c.isFreeAnnualReport
        ? "free_annual_45_day"
        : "standard_30_day",
      dueDate: null,
      daysRemaining: null,
      isOverdue: false,
      explanation: "Investigation clock has NOT started. Record the verified delivery/receipt date first.",
    };
  }

  let dueDate: string;
  let basis: DisputeDeadlineInfo["basis"];
  let explanation: string;

  if (c.letterType === "identity_theft_block") {
    basis = "identity_theft_4_business_day";
    dueDate = addBusinessDays(c.receiptDate, 4);
    explanation = "15 U.S.C. § 1681c-2: 4 business days after complete identity theft package receipt (excludes weekends; check federal holidays).";
  } else if (c.isFreeAnnualReport) {
    basis = "free_annual_45_day";
    dueDate = addCalendarDays(c.receiptDate, 45);
    explanation = "15 U.S.C. § 1681j(d)(3): 45 days for disputes initiated after a free annual file disclosure.";
  } else if (c.extensionApplied) {
    basis = "extended_45_day";
    dueDate = addCalendarDays(c.receiptDate, 45);
    explanation = "15 U.S.C. § 1681i(a)(1)(B): 30 days + 15-day max extension (45 days total) upon relevant additional consumer info.";
  } else {
    basis = "standard_30_day";
    dueDate = addCalendarDays(c.receiptDate, 30);
    explanation = "15 U.S.C. § 1681i(a)(1)(A): Standard 30-day reinvestigation period from CRA receipt date.";
  }

  const diffMs = new Date(`${dueDate}T00:00:00Z`).getTime() - new Date(`${todayIso}T00:00:00Z`).getTime();
  const daysRemaining = Math.round(diffMs / 86_400_000);
  return {
    triggerDate: c.receiptDate,
    basis,
    dueDate,
    daysRemaining,
    isOverdue: daysRemaining < 0,
    explanation,
  };
}

// ---------------- Two-Mode Metro 2 & Tradeline Audit Engine ---------------- //

function monthsBetween(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso}T00:00:00Z`);
  const b = new Date(`${toIso}T00:00:00Z`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return 0;
  return (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + (b.getUTCMonth() - a.getUTCMonth());
}

export function runCreditAudit(vault: CreditVaultState, todayIso = new Date().toISOString().slice(0, 10)): CreditAuditFinding[] {
  const findings: CreditAuditFinding[] = [];
  const existingById = new Map(vault.findings.map((f) => [f.id, f]));
  const addFinding = (f: Omit<CreditAuditFinding, "dismissed">) => {
    const prev = existingById.get(f.id);
    findings.push({ ...f, dismissed: prev?.dismissed ?? false });
  };

  // 1. Personal Information Audit (requires consumer confirmation before labeling inaccurate)
  for (const p of vault.personalInfo) {
    if (p.consumerStatus === "confirmed_valid") continue;
    if (p.consumerStatus === "confirmed_inaccurate" || p.suspicionNote) {
      addFinding({
        id: `find-pi-${p.id}`,
        reportId: p.reportId,
        personalInfoId: p.id,
        bureau: p.bureau,
        category: "personal_info",
        title: `${p.field === "mixed_file_signal" ? "Potential mixed-file indicator" : `Review ${p.field}`}: ${p.value}`,
        classification:
          p.consumerStatus === "confirmed_inaccurate"
            ? "Documented Inaccuracy"
            : p.field === "mixed_file_signal"
            ? "Evidence Required"
            : "Potential Inconsistency",
        severity: p.field === "mixed_file_signal" ? "high" : p.consumerStatus === "confirmed_inaccurate" ? "medium" : "low",
        reportedValue: p.value,
        expectedValue: p.consumerStatus === "confirmed_inaccurate" ? "Consumer-confirmed correction required" : null,
        sourceDoc: p.provenance.sourceDoc,
        ruleAndVersion: "Personal Info Accuracy Check · v1.0",
        metro2Mode: "General Audit",
        evidence: p.suspicionNote || "Consumer flagged personal identifier as inaccurate.",
        confidence: p.consumerStatus === "confirmed_inaccurate" ? 95 : p.provenance.confidence,
        recommendedAction:
          p.consumerStatus === "confirmed_inaccurate"
            ? "Prepare a Personal Information Correction letter with redacted ID copy."
            : "Confirm whether this historical record is accurate before initiating any dispute.",
        missingInformation:
          p.consumerStatus === "unreviewed" ? "Explicit consumer confirmation required." : null,
        legalBasisCitations: ["15 U.S.C. § 1681e", "15 U.S.C. § 1681i"],
      });
    }
  }

  // 2. Mode A Consumer Consistency & Tradeline Checks
  for (const t of vault.tradelines) {
    const modeLabel: CreditAuditFinding["metro2Mode"] = vault.authorizedMetro2SpecLoaded
      ? "Mode B (Authorized Spec)"
      : "Mode A (Consumer Consistency)";

    // Balance vs verified statement balance
    if (
      t.currentBalance !== null &&
      t.creditorStatementBalance !== null &&
      Math.abs(t.currentBalance - t.creditorStatementBalance) >= 50
    ) {
      addFinding({
        id: `find-bal-${t.id}`,
        reportId: t.reportId,
        tradelineId: t.id,
        bureau: t.bureau,
        category: "balance",
        title: `Balance discrepancy on ${t.creditorName} (${t.bureau})`,
        classification: "Potential Inconsistency",
        severity: "high",
        reportedValue: `$${t.currentBalance.toLocaleString()} (as of ${t.reportingDate || "unknown date"})`,
        expectedValue: `$${t.creditorStatementBalance.toLocaleString()} (statement record)`,
        sourceDoc: t.provenance.sourceDoc,
        ruleAndVersion: "Mode A · Balance vs Statement Check v1.0",
        metro2Mode: modeLabel,
        evidence: `Reported balance differs from household statement balance by $${Math.abs(t.currentBalance - t.creditorStatementBalance).toLocaleString()}. Confirm statement cycle timing before disputing.`,
        confidence: 78,
        recommendedAction: "Verify statement closing date vs bureau reporting date; if outdated or erroneous, draft an Incorrect Balance dispute with statement attached.",
        missingInformation: t.reportingDate ? null : "Reporting date missing from source report.",
        legalBasisCitations: ["15 U.S.C. § 1681i", "15 U.S.C. § 1681s-2"],
      });
    }

    // Closed account still showing past due
    if (t.dateClosed && t.amountPastDue && t.amountPastDue > 0 && t.accountStatus.toLowerCase().includes("paid")) {
      addFinding({
        id: `find-status-${t.id}`,
        reportId: t.reportId,
        tradelineId: t.id,
        bureau: t.bureau,
        category: "account_status",
        title: `Closed/paid account shows past due on ${t.creditorName}`,
        classification: "Potential Inconsistency",
        severity: "high",
        reportedValue: `Status: ${t.accountStatus}; Past Due: $${t.amountPastDue}`,
        expectedValue: "$0 past due on paid-as-agreed closed account",
        sourceDoc: t.provenance.sourceDoc,
        ruleAndVersion: "Mode A · Status / Past Due Consistency v1.0",
        metro2Mode: modeLabel,
        evidence: "Account indicates closed/paid status yet reports a positive past-due amount. Not a proven FCRA violation without payoff confirmation.",
        confidence: 82,
        recommendedAction: "Attach final payoff confirmation and verify whether balance/past-due update is still in flight.",
        missingInformation: "Final payoff letter or zero-balance statement.",
        legalBasisCitations: ["15 U.S.C. § 1681i", "15 U.S.C. § 1681s-2"],
      });
    }

    // Revolving account missing credit limit
    if (t.accountType === "revolving" && (t.creditLimit === null || t.creditLimit <= 0)) {
      addFinding({
        id: `find-lim-${t.id}`,
        reportId: t.reportId,
        tradelineId: t.id,
        bureau: t.bureau,
        category: "credit_limit",
        title: `Missing credit limit on revolving line ${t.creditorName}`,
        classification: "Unable to Evaluate",
        severity: "low",
        reportedValue: "Credit limit not supplied",
        expectedValue: null,
        sourceDoc: t.provenance.sourceDoc,
        ruleAndVersion: "Mode A · Revolving Utilization Completeness v1.0",
        metro2Mode: modeLabel,
        evidence: "Excluded from revolving limit denominator rather than fabricating a credit limit.",
        confidence: 90,
        recommendedAction: "Check original credit card statement for true credit limit; request update only if card reports limit elsewhere erroneously.",
        missingInformation: "Current credit limit from issuer statement.",
        legalBasisCitations: ["15 U.S.C. § 1681i"],
      });
    }

    // Late payment flag present while payment history lacks explanation or user flagged discrepancy
    if (t.paymentHistory && /\b(30|60|90|120)\b/.test(t.paymentHistory) && t.disputeRemark) {
      addFinding({
        id: `find-pay-${t.id}`,
        reportId: t.reportId,
        tradelineId: t.id,
        bureau: t.bureau,
        category: "payment_history",
        title: `Payment history under review: ${t.creditorName} (${t.bureau})`,
        classification: "Evidence Required",
        severity: "high",
        reportedValue: `Payment history: ${t.paymentHistory} · Remark: ${t.disputeRemark}`,
        expectedValue: "Verify against cleared payment confirmation",
        sourceDoc: t.provenance.sourceDoc,
        ruleAndVersion: "Mode A · Payment History Check v1.0",
        metro2Mode: modeLabel,
        evidence: "Delinquency marker appears with existing dispute remark. Confirm bank clearance date before submitting a claim.",
        confidence: 74,
        recommendedAction: "Attach bank payment confirmation and billing statement showing on-time receipt.",
        missingInformation: "Cleared bank transaction confirmation for the disputed month.",
        legalBasisCitations: ["15 U.S.C. § 1681i", "12 CFR § 1022.43"],
      });
    }

    // Potentially obsolete adverse information (> 7 years + 180 days from DOFD; 10 yrs bankruptcy)
    if (t.dateOfFirstDelinquency) {
      const ageMonths = monthsBetween(t.dateOfFirstDelinquency, todayIso);
      const isBk = Boolean(t.bankruptcyInfo);
      const capMonths = isBk ? 120 : 90; // 7.5 yrs conservative window (7 yrs + 180-day commencement rule)
      if (ageMonths > capMonths) {
        addFinding({
          id: `find-obs-${t.id}`,
          reportId: t.reportId,
          tradelineId: t.id,
          bureau: t.bureau,
          category: "obsolescence",
          title: `Potentially obsolete ${isBk ? "bankruptcy record" : "delinquency"}: ${t.creditorName}`,
          classification: "Potentially Obsolete",
          severity: "high",
          reportedValue: `DOFD: ${t.dateOfFirstDelinquency} (${Math.round(ageMonths / 12 * 10) / 10} yrs ago)`,
          expectedValue: isBk ? "<= 10 years (subject to § 1681c(b) exceptions)" : "<= 7 years + 180 days (subject to § 1681c(b) exceptions)",
          sourceDoc: t.provenance.sourceDoc,
          ruleAndVersion: "15 U.S.C. § 1681c Age Check v1.0",
          metro2Mode: modeLabel,
          evidence: "Age from reported DOFD appears to exceed standard reporting limit. Verify no statutory § 1681c(b) exception applies.",
          confidence: 86,
          recommendedAction: "Verify DOFD against original creditor records and consider a Potentially Obsolete Reporting dispute.",
          missingInformation: "Verify whether any § 1681c(b) exception applies.",
          legalBasisCitations: ["15 U.S.C. § 1681c", "15 U.S.C. § 1681i"],
        });
      }
    }

    // Accurate negative collection (do NOT auto-dispute)
    if (t.accountType === "collection" && t.currentBalance !== null && t.currentBalance > 0 && !t.disputeRemark && (!t.dateOfFirstDelinquency || monthsBetween(t.dateOfFirstDelinquency, todayIso) <= 84)) {
      addFinding({
        id: `find-neg-${t.id}`,
        reportId: t.reportId,
        tradelineId: t.id,
        bureau: t.bureau,
        category: "collection",
        title: `Collection tradeline recorded: ${t.creditorName}`,
        classification: "Accurate Negative Information",
        severity: "medium",
        reportedValue: `Balance: $${t.currentBalance.toLocaleString()} · DOFD: ${t.dateOfFirstDelinquency || "missing"}`,
        expectedValue: null,
        sourceDoc: t.provenance.sourceDoc,
        ruleAndVersion: "Collection Classification Check v1.0",
        metro2Mode: modeLabel,
        evidence: "No documented inaccuracy identified automatically. Do NOT dispute accurate negative information merely because it is unfavorable.",
        confidence: 70,
        recommendedAction: t.dateOfFirstDelinquency
          ? "Consider debt payoff/settlement negotiation in Debt Manager unless you possess factual proof of error."
          : "Request missing Date of First Delinquency verification before evaluating obsolescence.",
        missingInformation: t.dateOfFirstDelinquency ? null : "Date of First Delinquency not reported.",
        legalBasisCitations: ["15 U.S.C. § 1681c"],
      });
    }
  }

  // 3. Hard Inquiries requiring confirmation
  for (const inq of vault.inquiries) {
    if (inq.kind === "hard" && inq.authorized === false) {
      addFinding({
        id: `find-inq-${inq.id}`,
        reportId: inq.reportId,
        bureau: inq.bureau,
        category: "inquiry",
        title: `Consumer-flagged unauthorized inquiry: ${inq.subscriberName}`,
        classification: "Suspected Identity Theft",
        severity: "critical",
        reportedValue: `${inq.subscriberName} on ${inq.inquiryDate}`,
        expectedValue: "No inquiry without permissible purpose",
        sourceDoc: inq.provenance.sourceDoc,
        ruleAndVersion: "15 U.S.C. § 1681b Permissible Purpose Check v1.0",
        metro2Mode: "General Audit",
        evidence: "Consumer explicitly marked inquiry unauthorized. Verify whether a spouse/dealer/existing lender had permissible purpose first.",
        confidence: 88,
        recommendedAction: "Contact the inquirer directly to verify permissible purpose; consider fraud alert / credit freeze and dispute if confirmed unauthorized.",
        missingInformation: "Written confirmation of no permissible purpose.",
        legalBasisCitations: ["15 U.S.C. § 1681b", "15 U.S.C. § 1681i"],
      });
    }
  }

  return findings;
}

// ---------------- Multi-Bureau Comparison (No Triple-Counting!) ---------------- //

export interface MultiBureauComparisonRow {
  groupKey: string;
  creditorName: string;
  accountType: CreditTradeline["accountType"];
  maskedAccountRef: string;
  equifax: CreditTradeline | null;
  experian: CreditTradeline | null;
  transunion: CreditTradeline | null;
  reconciledBalance: number | null;
  reconciledCreditLimit: number | null;
  hasReportingDrift: boolean;
  driftReason: string | null;
  potentialInaccuracy: boolean;
}

export function buildMultiBureauComparison(tradelines: CreditTradeline[]): MultiBureauComparisonRow[] {
  const groups = new Map<string, CreditTradeline[]>();
  for (const t of tradelines) {
    const arr = groups.get(t.groupKey) ?? [];
    arr.push(t);
    groups.set(t.groupKey, arr);
  }

  const rows: MultiBureauComparisonRow[] = [];
  for (const [groupKey, items] of groups.entries()) {
    const eq = items.find((i) => i.bureau === "Equifax") ?? null;
    const ex = items.find((i) => i.bureau === "Experian") ?? null;
    const tu = items.find((i) => i.bureau === "TransUnion") ?? null;
    const first = items[0];

    const balances = items.map((i) => i.currentBalance).filter((v): v is number => v !== null);
    const dates = items.map((i) => i.reportingDate).filter((v): v is string => Boolean(v));
    const distinctBalances = new Set(balances);
    const distinctDates = new Set(dates);
    const hasReportingDrift = distinctBalances.size > 1;
    const stmtBal = items.find((i) => i.creditorStatementBalance !== null)?.creditorStatementBalance ?? null;

    let driftReason: string | null = null;
    if (hasReportingDrift) {
      driftReason =
        distinctDates.size > 1
          ? "Bureaus show different reporting dates — difference may reflect normal billing cycle timing."
          : "Balances differ despite identical reporting dates — verify against creditor statement.";
    }

    // Reconcile ONE household debt figure (never sum across 3 bureaus!)
    const reconciledBalance =
      stmtBal !== null
        ? stmtBal
        : items
            .slice()
            .sort((a, b) => (b.reportingDate || "").localeCompare(a.reportingDate || ""))[0]?.currentBalance ?? null;

    const limits = items.map((i) => i.creditLimit).filter((v): v is number => v !== null && v > 0);
    const reconciledCreditLimit = limits.length > 0 ? Math.max(...limits) : null;

    const sameDateStmtDiscrepancy =
      stmtBal !== null &&
      distinctDates.size <= 1 &&
      balances.some((b) => Math.abs(b - stmtBal) >= 50);

    rows.push({
      groupKey,
      creditorName: first.creditorName,
      accountType: first.accountType,
      maskedAccountRef: first.maskedAccountRef,
      equifax: eq,
      experian: ex,
      transunion: tu,
      reconciledBalance,
      reconciledCreditLimit,
      hasReportingDrift,
      driftReason,
      potentialInaccuracy: (hasReportingDrift && distinctDates.size <= 1) || sameDateStmtDiscrepancy,
    });
  }
  return rows;
}

// ---------------- Credit Improvement Metrics (No Fake FICO Score!) ---------------- //

export interface CreditProfileMetrics {
  totalUniqueAccounts: number;
  revolvingCreditLimit: number;
  reportedRevolvingBalance: number;
  revolvingUtilizationPct: number | null;
  individualRevolving: Array<{ creditor: string; balance: number; limit: number | null; utilizationPct: number | null }>;
  averageAccountAgeYears: number | null;
  delinquencyCount: number;
  hardInquiryCount: number;
  openDisputesCount: number;
  confirmedCorrectionsCount: number;
  missingLimitsCount: number;
  reconciledTotalDebt: number;
}

export function computeCreditProfileMetrics(
  vault: CreditVaultState,
  todayIso = new Date().toISOString().slice(0, 10)
): CreditProfileMetrics {
  const comparison = buildMultiBureauComparison(vault.tradelines);
  let revolvingLimit = 0;
  let revolvingBalance = 0;
  let missingLimitsCount = 0;
  let reconciledTotalDebt = 0;
  const individualRevolving: CreditProfileMetrics["individualRevolving"] = [];

  for (const row of comparison) {
    if (row.reconciledBalance !== null) reconciledTotalDebt += row.reconciledBalance;
    if (row.accountType === "revolving") {
      const bal = row.reconciledBalance ?? 0;
      if (row.reconciledCreditLimit !== null && row.reconciledCreditLimit > 0) {
        revolvingLimit += row.reconciledCreditLimit;
        revolvingBalance += bal;
        individualRevolving.push({
          creditor: row.creditorName,
          balance: bal,
          limit: row.reconciledCreditLimit,
          utilizationPct: Math.round((bal / row.reconciledCreditLimit) * 1000) / 10,
        });
      } else {
        missingLimitsCount += 1;
        individualRevolving.push({
          creditor: row.creditorName,
          balance: bal,
          limit: null,
          utilizationPct: null,
        });
      }
    }
  }

  const openDates = comparison
    .map((r) => r.equifax?.dateOpened || r.experian?.dateOpened || r.transunion?.dateOpened)
    .filter((d): d is string => Boolean(d));
  const averageAccountAgeYears =
    openDates.length > 0
      ? Math.round((openDates.reduce((s, d) => s + Math.max(0, monthsBetween(d, todayIso)), 0) / openDates.length / 12) * 10) / 10
      : null;

  const delinquencyCount = vault.tradelines.filter((t) => t.paymentHistory && /\b(30|60|90|120)\b/.test(t.paymentHistory)).length;
  const hardInquiryCount = vault.inquiries.filter((i) => i.kind === "hard").length;
  const openDisputesCount = vault.disputes.filter((d) => !["resolved", "closed"].includes(d.status)).length;
  const confirmedCorrectionsCount = vault.disputes.filter((d) => d.correctionVerified).length;

  return {
    totalUniqueAccounts: comparison.length,
    revolvingCreditLimit: revolvingLimit,
    reportedRevolvingBalance: revolvingBalance,
    revolvingUtilizationPct: revolvingLimit > 0 ? Math.round((revolvingBalance / revolvingLimit) * 1000) / 10 : null,
    individualRevolving,
    averageAccountAgeYears,
    delinquencyCount,
    hardInquiryCount,
    openDisputesCount,
    confirmedCorrectionsCount,
    missingLimitsCount,
    reconciledTotalDebt,
  };
}

// ---------------- Personalized Dispute Letter Generator ---------------- //

export interface LetterDraftInput {
  letterType: DisputeLetterType;
  consumerName: string;
  consumerAddress: string;
  bureau: "Equifax" | "Experian" | "TransUnion";
  furnisherRecipient?: string;
  furnisherAddress?: string;
  reportDate: string;
  creditorName: string;
  maskedAccountRef: string;
  reportedItem: string;
  factualReason: string;
  attachments: string[];
  todayIso?: string;
}

export function generateDisputeLetter(input: LetterDraftInput): {
  recipientName: string;
  recipientAddress: string;
  citations: string[];
  bodyText: string;
  missingPlaceholders: string[];
} {
  const today = input.todayIso || new Date().toISOString().slice(0, 10);
  const typeMeta = DISPUTE_LETTER_TYPES.find((t) => t.id === input.letterType);
  const isFurnisher = typeMeta?.target === "Furnisher";
  const bureauInfo = VERIFIED_BUREAU_ADDRESSES[input.bureau];

  const recipientName = isFurnisher
    ? input.furnisherRecipient?.trim() || "[Furnisher Direct Dispute Department]"
    : bureauInfo.recipientName;
  const recipientAddress = isFurnisher
    ? input.furnisherAddress?.trim() || "[Verified Furnisher Direct Dispute Address]"
    : `${bureauInfo.streetLines.join(", ")}\n${bureauInfo.cityStateZip}`;

  const refs = getReferencesForDisputeType(input.letterType).filter((r) => Boolean(verifyLegalCitation(r.id)));
  const citations = refs.map((r) => r.citation);
  const primaryAuthority = isFurnisher
    ? "12 CFR § 1022.43 (Regulation V) and 15 U.S.C. § 1681s-2"
    : input.letterType === "identity_theft_block"
    ? "Section 605B of the Fair Credit Reporting Act, 15 U.S.C. § 1681c-2"
    : input.letterType === "obsolete_reporting"
    ? "Section 605 and Section 611 of the Fair Credit Reporting Act, 15 U.S.C. §§ 1681c and 1681i"
    : "Section 611 of the Fair Credit Reporting Act, 15 U.S.C. § 1681i";

  const consumerName = input.consumerName.trim() || "[Consumer Name]";
  const consumerAddress = input.consumerAddress.trim() || "[Mailing Address]";
  const reportDate = input.reportDate.trim() || "[Report Date]";
  const creditor = input.creditorName.trim() || "[Creditor Name]";
  const maskedRef = input.maskedAccountRef.trim() || "[Masked Account Number]";
  const reportedItem = sanitizeUntrustedCreditText(input.reportedItem, 300) || "[Specific Reported Information]";
  const factualReason = sanitizeUntrustedCreditText(input.factualReason, 900) || "[State verified factual basis for dispute]";
  const attachList = input.attachments.length > 0 ? input.attachments : ["[List copies of supporting documentation]"];

  const missingPlaceholders: string[] = [];
  if (consumerName.startsWith("[")) missingPlaceholders.push("Consumer Name");
  if (consumerAddress.startsWith("[")) missingPlaceholders.push("Mailing Address");
  if (reportDate.startsWith("[")) missingPlaceholders.push("Report Date");
  if (creditor.startsWith("[")) missingPlaceholders.push("Creditor Name");
  if (input.attachments.length === 0) missingPlaceholders.push("Supporting Evidence Attachments");

  const bodyLines = [
    consumerName,
    consumerAddress,
    today,
    "",
    recipientName,
    recipientAddress,
    "",
    `RE: Dispute of Inaccurate Credit Reporting — ${typeMeta?.label || "Credit Report Error"}`,
    "",
    "To Whom It May Concern:",
    "",
    `I am writing to dispute specific inaccurate information appearing in my consumer credit report dated ${reportDate}.`,
    "",
    `Disputed account: ${creditor}`,
    `Account reference: ${maskedRef}`,
    `Reported information: ${reportedItem}`,
    `Reason for dispute: ${factualReason}`,
    "",
    input.letterType === "identity_theft_block"
      ? `Under ${primaryAuthority}, I enclose proof of identity, an official identity theft report, identification of the fraudulent information, and my statement that this item does not relate to any transaction made by me. I request that you block reporting of this information within 4 business days of receipt.`
      : input.letterType === "method_of_verification"
      ? `Under 15 U.S.C. § 1681i(a)(7), I request a written description of the procedure used to determine the accuracy and completeness of the disputed information, including the business name, address, and telephone number (if reasonably available) of any furnisher contacted.`
      : `Under ${primaryAuthority}, I request that you conduct a reasonable reinvestigation of the disputed information, review the enclosed supporting documentation, and correct or delete any information determined to be inaccurate, incomplete, or unverifiable.`,
    "",
    "Please provide written notice of the investigation results and an updated credit report reflecting any corrections.",
    "",
    "Enclosures (copies only — never send originals):",
    ...attachList.map((a) => `- ${a}`),
    "",
    "Thank you for your prompt attention to this matter.",
    "",
    "Sincerely,",
    "",
    consumerName,
    "[Signature]",
    "",
    `---`,
    `Reference Library Version: ${LEGAL_LIBRARY_VERSION}`,
    `Verified Authorities Cited: ${citations.join(", ")}`,
    `Notice: ${LEGAL_DISCLAIMER}`,
  ];

  return {
    recipientName,
    recipientAddress,
    citations,
    bodyText: bodyLines.join("\n"),
    missingPlaceholders,
  };
}

// ---------------- Report File Parser (CSV / JSON / Text-layer PDF / Honest OCR Notice) ---------------- //

export async function parseCreditReportFile(
  file: File,
  householdMember: string,
  bureauHint: CreditBureau = "Other"
): Promise<{
  report: CreditReportRecord;
  tradelines: CreditTradeline[];
  personalInfo: PersonalInfoItem[];
  inquiries: CreditInquiry[];
}> {
  const nameLower = file.name.toLowerCase();
  const ext = nameLower.split(".").pop() || "";
  const isImage = ["jpg", "jpeg", "png", "webp"].includes(ext);
  const isPdf = ext === "pdf";
  const isCsv = ext === "csv";
  const isXlsx = ext === "xlsx";
  const isJson = ext === "json";

  const arrayBuf = await file.arrayBuffer();
  const bytes = new Uint8Array(arrayBuf);
  const rawSample = new TextDecoder("utf-8", { fatal: false }).decode(bytes.slice(0, Math.min(bytes.length, 250_000)));
  const sha256 = await computeTextSha256(`${file.name}:${file.size}:${rawSample.slice(0, 12_000)}`);

  const detectBureau = (txt: string): CreditBureau => {
    if (/equifax/i.test(txt)) return "Equifax";
    if (/experian/i.test(txt)) return "Experian";
    if (/transunion/i.test(txt)) return "TransUnion";
    return bureauHint;
  };
  const bureau = detectBureau(`${file.name} ${rawSample.slice(0, 4000)}`);
  const reportId = `cr-${Date.now()}-${sha256.slice(0, 6)}`;
  const todayIso = new Date().toISOString().slice(0, 10);
  const tradelines: CreditTradeline[] = [];
  const personalInfo: PersonalInfoItem[] = [];
  const inquiries: CreditInquiry[] = [];
  const warnings: string[] = [];
  let ocrStatus: CreditReportRecord["ocrStatus"] = "not_needed";
  let format: CreditReportRecord["format"] = "pdf";

  if (isCsv) {
    format = "csv";
    const text = new TextDecoder("utf-8").decode(bytes);
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length >= 2) {
      const headers = lines[0].split(",").map((h) => h.trim().toLowerCase().replace(/^"|"$/g, ""));
      const idx = (keys: string[]) => headers.findIndex((h) => keys.some((k) => h.includes(k)));
      const iCred = idx(["creditor", "name", "account"]);
      const iRef = idx(["masked", "ref", "number"]);
      const iType = idx(["type"]);
      const iBal = idx(["balance"]);
      const iLim = idx(["limit"]);
      const iStatus = idx(["status"]);
      const iDate = idx(["report", "updated", "date"]);
      const iPast = idx(["past due", "past_due"]);
      const iDofd = idx(["dofd", "delinquen"]);

      for (let r = 1; r < Math.min(lines.length, 200); r++) {
        const cols = lines[r].split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
        const creditor = sanitizeUntrustedCreditText(cols[iCred] || "", 80);
        if (!creditor) continue;
        const parseNum = (v: string | undefined) => {
          if (!v) return null;
          const n = Number(v.replace(/[$,\s]/g, ""));
          return Number.isFinite(n) ? n : null;
        };
        const rawType = (cols[iType] || "").toLowerCase();
        const accountType: CreditTradeline["accountType"] =
          rawType.includes("revolving") || rawType.includes("card")
            ? "revolving"
            : rawType.includes("mortgage")
            ? "mortgage"
            : rawType.includes("collection")
            ? "collection"
            : rawType.includes("install") || rawType.includes("auto") || rawType.includes("student")
            ? "installment"
            : "other";
        tradelines.push({
          id: `tl-${reportId}-${r}`,
          groupKey: `manual-${creditor.toLowerCase().replace(/[^a-z0-9]/g, "")}-${r}`,
          householdMember,
          reportId,
          bureau,
          creditorName: creditor,
          furnisherName: null,
          maskedAccountRef: maskSensitiveText(cols[iRef] || "••••"),
          accountType,
          responsibility: "unknown",
          dateOpened: null,
          dateClosed: null,
          reportingDate: cols[iDate] || null,
          currentBalance: parseNum(cols[iBal]),
          creditLimit: parseNum(cols[iLim]),
          highBalance: null,
          scheduledPayment: null,
          amountPastDue: parseNum(cols[iPast]),
          paymentHistory: null,
          accountStatus: sanitizeUntrustedCreditText(cols[iStatus] || "Reported", 60),
          collectionStatus: null,
          chargeOffInfo: null,
          dateOfFirstDelinquency: cols[iDofd] || null,
          bankruptcyInfo: null,
          disputeRemark: null,
          creditorStatementBalance: null,
          provenance: { sourceDoc: file.name, page: 1, confidence: 88, reportingDate: cols[iDate] || null },
        });
      }
    }
    if (tradelines.length === 0) warnings.push("No tradeline rows parsed from CSV. Verify column headers (Creditor, Balance, Limit, Status).");
  } else if (isJson) {
    format = "json";
    try {
      const parsed = JSON.parse(new TextDecoder("utf-8").decode(bytes)) as { tradelines?: Partial<CreditTradeline>[] };
      (parsed.tradelines || []).slice(0, 200).forEach((row, i) => {
        if (!row.creditorName) return;
        tradelines.push({
          id: `tl-${reportId}-${i}`,
          groupKey: row.groupKey || `json-${String(row.creditorName).toLowerCase().replace(/[^a-z0-9]/g, "")}-${i}`,
          householdMember,
          reportId,
          bureau: row.bureau || bureau,
          creditorName: sanitizeUntrustedCreditText(row.creditorName, 80),
          furnisherName: row.furnisherName ? sanitizeUntrustedCreditText(row.furnisherName, 80) : null,
          maskedAccountRef: maskSensitiveText(row.maskedAccountRef || "••••"),
          accountType: row.accountType || "other",
          responsibility: row.responsibility || "unknown",
          dateOpened: row.dateOpened || null,
          dateClosed: row.dateClosed || null,
          reportingDate: row.reportingDate || null,
          currentBalance: typeof row.currentBalance === "number" ? row.currentBalance : null,
          creditLimit: typeof row.creditLimit === "number" ? row.creditLimit : null,
          highBalance: typeof row.highBalance === "number" ? row.highBalance : null,
          scheduledPayment: typeof row.scheduledPayment === "number" ? row.scheduledPayment : null,
          amountPastDue: typeof row.amountPastDue === "number" ? row.amountPastDue : null,
          paymentHistory: row.paymentHistory ? sanitizeUntrustedCreditText(row.paymentHistory, 120) : null,
          accountStatus: sanitizeUntrustedCreditText(row.accountStatus || "Reported", 60),
          collectionStatus: row.collectionStatus || null,
          chargeOffInfo: row.chargeOffInfo || null,
          dateOfFirstDelinquency: row.dateOfFirstDelinquency || null,
          bankruptcyInfo: row.bankruptcyInfo || null,
          disputeRemark: row.disputeRemark || null,
          creditorStatementBalance: typeof row.creditorStatementBalance === "number" ? row.creditorStatementBalance : null,
          provenance: { sourceDoc: file.name, page: 1, confidence: 92, reportingDate: row.reportingDate || null },
        });
      });
    } catch {
      warnings.push("Invalid JSON credit file. Please export using valid structured fields.");
    }
  } else if (isImage) {
    format = "image";
    ocrStatus = "ocr_unavailable";
    warnings.push("Image uploaded and hashed locally. Local OCR engine (Tesseract/PaddleOCR) is not installed in browser — review and enter verified fields manually. File was NOT sent to any external OCR service.");
  } else if (isXlsx) {
    format = "xlsx";
    ocrStatus = "local_ocr_required";
    warnings.push("XLSX stored in preview queue. Full openpyxl parsing runs via the local Python FastAPI backend (/api/v2/credit/import); export CSV for instant browser-only parsing.");
  } else if (isPdf) {
    const hasEmbeddedText = /[A-Za-z]{4,}\s+[A-Za-z]{4,}/.test(rawSample);
    format = hasEmbeddedText ? "pdf" : "scanned_pdf";
    ocrStatus = hasEmbeddedText ? "text_extracted" : "local_ocr_required";
    warnings.push(
      hasEmbeddedText
        ? "PDF file preserved locally with text-layer scan. Review extracted metadata and add or verify tradelines before approval (never sent externally)."
        : "Scanned PDF detected without embedded text layer. Local OCR (Tesseract) is required on backend — file kept strictly local."
    );
  }

  return {
    report: {
      id: reportId,
      householdMember,
      bureau,
      reportDate: todayIso,
      reportIdentifier: `RPT-••••${sha256.slice(-4).toUpperCase()}`,
      filename: sanitizeUntrustedCreditText(file.name, 120),
      format,
      sha256,
      score: null, // Never fabricate a score if not parsed
      scoringModel: null,
      scoreDate: null,
      coverageSummary: `${tradelines.length} parsed tradeline(s) · awaiting consumer approval`,
      isFreeAnnualReport: false,
      ocrStatus,
      approved: false,
      importedAt: new Date().toISOString(),
      isDemo: false,
      warnings,
    },
    tradelines,
    personalInfo,
    inquiries,
  };
}

// ---------------- Fictional Demo Credit Vault (Matches Wireframe Metrics) ---------------- //

export function createDemoCreditVault(): CreditVaultState {
  const member = "Primary Owner (Demo)";
  const rEq = "cr-demo-eq";
  const rEx = "cr-demo-ex";
  const rTu = "cr-demo-tu";

  const reports: CreditReportRecord[] = [
    {
      id: rEq,
      householdMember: member,
      bureau: "Equifax",
      reportDate: "2026-12-10",
      reportIdentifier: "EQ-••••4821",
      filename: "DEMO_Equifax_Report_2026-12.pdf",
      format: "demo",
      sha256: "demo-sha256-equifax-20261210",
      score: 682,
      scoringModel: "Demo Educational Score (Not FICO®/VantageScore®)",
      scoreDate: "2026-12-10",
      coverageSummary: "12 fictional household accounts · Demo fixture",
      isFreeAnnualReport: false,
      ocrStatus: "not_needed",
      approved: true,
      importedAt: "2026-12-10T10:00:00Z",
      isDemo: true,
      warnings: [],
    },
    {
      id: rEx,
      householdMember: member,
      bureau: "Experian",
      reportDate: "2026-12-12",
      reportIdentifier: "EX-••••7193",
      filename: "DEMO_Experian_Report_2026-12.pdf",
      format: "demo",
      sha256: "demo-sha256-experian-20261212",
      score: 695,
      scoringModel: "Demo Educational Score (Not FICO®/VantageScore®)",
      scoreDate: "2026-12-12",
      coverageSummary: "12 fictional household accounts · Demo fixture",
      isFreeAnnualReport: false,
      ocrStatus: "not_needed",
      approved: true,
      importedAt: "2026-12-12T10:00:00Z",
      isDemo: true,
      warnings: [],
    },
    {
      id: rTu,
      householdMember: member,
      bureau: "TransUnion",
      reportDate: "2026-12-08",
      reportIdentifier: "TU-••••3054",
      filename: "DEMO_TransUnion_Report_2026-12.pdf",
      format: "demo",
      sha256: "demo-sha256-transunion-20261208",
      score: 674,
      scoringModel: "Demo Educational Score (Not FICO®/VantageScore®)",
      scoreDate: "2026-12-08",
      coverageSummary: "12 fictional household accounts · Demo fixture",
      isFreeAnnualReport: true,
      ocrStatus: "not_needed",
      approved: true,
      importedAt: "2026-12-08T10:00:00Z",
      isDemo: true,
      warnings: [],
    },
  ];

  // 12 unique accounts matching wireframe: Revolving limit = $25,000, Revolving balance = $8,200 (32.8%)
  const mkRev = (
    key: string,
    creditor: string,
    ref: string,
    opened: string,
    eqBal: number,
    exBal: number,
    tuBal: number,
    limit: number,
    opts?: Partial<CreditTradeline>
  ): CreditTradeline[] => [
    {
      id: `tl-${key}-eq`,
      groupKey: key,
      householdMember: member,
      reportId: rEq,
      bureau: "Equifax",
      creditorName: creditor,
      furnisherName: creditor,
      maskedAccountRef: ref,
      accountType: "revolving",
      responsibility: "individual",
      dateOpened: opened,
      dateClosed: null,
      reportingDate: "2026-12-05",
      currentBalance: eqBal,
      creditLimit: limit,
      highBalance: limit * 0.72,
      scheduledPayment: Math.max(25, Math.round(eqBal * 0.03)),
      amountPastDue: 0,
      paymentHistory: "OK,OK,OK,OK,OK,OK",
      accountStatus: "Open / Paid as Agreed",
      collectionStatus: null,
      chargeOffInfo: null,
      dateOfFirstDelinquency: null,
      bankruptcyInfo: null,
      disputeRemark: null,
      creditorStatementBalance: eqBal,
      provenance: { sourceDoc: "DEMO_Equifax_Report_2026-12.pdf", page: 2, confidence: 98, reportingDate: "2026-12-05" },
      ...(opts || {}),
    },
    {
      id: `tl-${key}-ex`,
      groupKey: key,
      householdMember: member,
      reportId: rEx,
      bureau: "Experian",
      creditorName: creditor,
      furnisherName: creditor,
      maskedAccountRef: ref,
      accountType: "revolving",
      responsibility: "individual",
      dateOpened: opened,
      dateClosed: null,
      reportingDate: "2026-12-09",
      currentBalance: exBal,
      creditLimit: limit,
      highBalance: limit * 0.72,
      scheduledPayment: Math.max(25, Math.round(exBal * 0.03)),
      amountPastDue: 0,
      paymentHistory: "OK,OK,OK,OK,OK,OK",
      accountStatus: "Open / Paid as Agreed",
      collectionStatus: null,
      chargeOffInfo: null,
      dateOfFirstDelinquency: null,
      bankruptcyInfo: null,
      disputeRemark: null,
      creditorStatementBalance: eqBal,
      provenance: { sourceDoc: "DEMO_Experian_Report_2026-12.pdf", page: 2, confidence: 97, reportingDate: "2026-12-09" },
    },
    {
      id: `tl-${key}-tu`,
      groupKey: key,
      householdMember: member,
      reportId: rTu,
      bureau: "TransUnion",
      creditorName: creditor,
      furnisherName: creditor,
      maskedAccountRef: ref,
      accountType: "revolving",
      responsibility: "individual",
      dateOpened: opened,
      dateClosed: null,
      reportingDate: "2026-12-04",
      currentBalance: tuBal,
      creditLimit: limit,
      highBalance: limit * 0.72,
      scheduledPayment: Math.max(25, Math.round(tuBal * 0.03)),
      amountPastDue: 0,
      paymentHistory: "OK,OK,OK,OK,OK,OK",
      accountStatus: "Open / Paid as Agreed",
      collectionStatus: null,
      chargeOffInfo: null,
      dateOfFirstDelinquency: null,
      bankruptcyInfo: null,
      disputeRemark: null,
      creditorStatementBalance: eqBal,
      provenance: { sourceDoc: "DEMO_TransUnion_Report_2026-12.pdf", page: 2, confidence: 97, reportingDate: "2026-12-04" },
    },
  ];

  // Revolving limits: 10000 + 6000 + 5000 + 4000 = $25,000
  // Revolving balances: 3400 + 2100 + 1800 + 900 = $8,200 (32.8%)
  const tradelines: CreditTradeline[] = [
    ...mkRev("sapphire", "Northstar Reserve Card", "••••1104", "2019-04-12", 3400, 3950, 3400, 10000),
    ...mkRev("summit", "Summit Cash Rewards", "••••5521", "2020-08-01", 2100, 2100, 2100, 6000),
    ...mkRev("metro", "Metro Everyday Visa", "••••8840", "2021-03-19", 1800, 1800, 1800, 5000),
    ...mkRev("harbor", "Harbor Travel Card", "••••3312", "2022-09-07", 900, 900, 900, 4000),
    // Installment / Mortgage / Closed / Collection (8 more unique accounts = 12 total)
    {
      id: "tl-auto-ex",
      groupKey: "auto-1",
      householdMember: member,
      reportId: rEx,
      bureau: "Experian",
      creditorName: "Cascade Auto Finance",
      furnisherName: "Cascade Auto Finance",
      maskedAccountRef: "••••9044",
      accountType: "installment",
      responsibility: "individual",
      dateOpened: "2022-05-15",
      dateClosed: null,
      reportingDate: "2026-12-09",
      currentBalance: 14200,
      creditLimit: null,
      highBalance: 24000,
      scheduledPayment: 420,
      amountPastDue: 0,
      paymentHistory: "OK,OK,30,OK,OK,OK",
      accountStatus: "Open / Current",
      collectionStatus: null,
      chargeOffInfo: null,
      dateOfFirstDelinquency: "2026-09-01",
      bankruptcyInfo: null,
      disputeRemark: "Consumer disputes Sep 2026 late mark",
      creditorStatementBalance: 14200,
      provenance: { sourceDoc: "DEMO_Experian_Report_2026-12.pdf", page: 3, confidence: 94, reportingDate: "2026-12-09" },
    },
    {
      id: "tl-mtg-eq",
      groupKey: "mtg-1",
      householdMember: member,
      reportId: rEq,
      bureau: "Equifax",
      creditorName: "Civic Home Mortgage",
      furnisherName: "Civic Home Mortgage",
      maskedAccountRef: "••••2201",
      accountType: "mortgage",
      responsibility: "joint",
      dateOpened: "2018-06-01",
      dateClosed: null,
      reportingDate: "2026-12-01",
      currentBalance: 218000,
      creditLimit: null,
      highBalance: 265000,
      scheduledPayment: 1650,
      amountPastDue: 0,
      paymentHistory: "OK,OK,OK,OK,OK,OK",
      accountStatus: "Open / Paid as Agreed",
      collectionStatus: null,
      chargeOffInfo: null,
      dateOfFirstDelinquency: null,
      bankruptcyInfo: null,
      disputeRemark: null,
      creditorStatementBalance: 218000,
      provenance: { sourceDoc: "DEMO_Equifax_Report_2026-12.pdf", page: 3, confidence: 99, reportingDate: "2026-12-01" },
    },
    {
      id: "tl-stu-tu",
      groupKey: "stu-1",
      householdMember: member,
      reportId: rTu,
      bureau: "TransUnion",
      creditorName: "Federal Education Servicing",
      furnisherName: "Federal Education Servicing",
      maskedAccountRef: "••••7719",
      accountType: "installment",
      responsibility: "individual",
      dateOpened: "2016-09-01",
      dateClosed: null,
      reportingDate: "2026-12-03",
      currentBalance: 11400,
      creditLimit: null,
      highBalance: 28000,
      scheduledPayment: 220,
      amountPastDue: 0,
      paymentHistory: "OK,OK,OK,OK,OK,OK",
      accountStatus: "Open / Paid as Agreed",
      collectionStatus: null,
      chargeOffInfo: null,
      dateOfFirstDelinquency: null,
      bankruptcyInfo: null,
      disputeRemark: null,
      creditorStatementBalance: 11400,
      provenance: { sourceDoc: "DEMO_TransUnion_Report_2026-12.pdf", page: 3, confidence: 98, reportingDate: "2026-12-03" },
    },
    {
      id: "tl-closed-ex",
      groupKey: "closed-auto",
      householdMember: member,
      reportId: rEx,
      bureau: "Experian",
      creditorName: "Beacon Auto Loan (Closed)",
      furnisherName: "Beacon Auto Loan",
      maskedAccountRef: "••••6022",
      accountType: "installment",
      responsibility: "individual",
      dateOpened: "2017-01-10",
      dateClosed: "2022-01-10",
      reportingDate: "2026-11-28",
      currentBalance: 0,
      creditLimit: null,
      highBalance: 16500,
      scheduledPayment: 0,
      amountPastDue: 45,
      paymentHistory: "OK,OK,OK",
      accountStatus: "Closed / Paid as Agreed",
      collectionStatus: null,
      chargeOffInfo: null,
      dateOfFirstDelinquency: null,
      bankruptcyInfo: null,
      disputeRemark: null,
      creditorStatementBalance: 0,
      provenance: { sourceDoc: "DEMO_Experian_Report_2026-12.pdf", page: 4, confidence: 90, reportingDate: "2026-11-28" },
    },
    {
      id: "tl-coll-tu",
      groupKey: "coll-old",
      householdMember: member,
      reportId: rTu,
      bureau: "TransUnion",
      creditorName: "Midwest Telecom Collection",
      furnisherName: "Apex Recovery Services",
      maskedAccountRef: "••••9918",
      accountType: "collection",
      responsibility: "individual",
      dateOpened: "2019-02-01",
      dateClosed: null,
      reportingDate: "2026-12-02",
      currentBalance: 320,
      creditLimit: null,
      highBalance: 320,
      scheduledPayment: 0,
      amountPastDue: 320,
      paymentHistory: "CO",
      accountStatus: "Collection",
      collectionStatus: "Open Collection",
      chargeOffInfo: "Charged off 2019-01",
      dateOfFirstDelinquency: "2018-09-15",
      bankruptcyInfo: null,
      disputeRemark: null,
      creditorStatementBalance: null,
      provenance: { sourceDoc: "DEMO_TransUnion_Report_2026-12.pdf", page: 4, confidence: 86, reportingDate: "2026-12-02" },
    },
    {
      id: "tl-retail1-eq",
      groupKey: "retail-1",
      householdMember: member,
      reportId: rEq,
      bureau: "Equifax",
      creditorName: "Pacific Home Supply (Closed)",
      furnisherName: "Pacific Home Supply",
      maskedAccountRef: "••••4021",
      accountType: "installment",
      responsibility: "individual",
      dateOpened: "2019-11-01",
      dateClosed: "2023-10-01",
      reportingDate: "2023-10-15",
      currentBalance: 0,
      creditLimit: null,
      highBalance: 2400,
      scheduledPayment: 0,
      amountPastDue: 0,
      paymentHistory: "OK,OK,OK",
      accountStatus: "Closed / Paid",
      collectionStatus: null,
      chargeOffInfo: null,
      dateOfFirstDelinquency: null,
      bankruptcyInfo: null,
      disputeRemark: null,
      creditorStatementBalance: 0,
      provenance: { sourceDoc: "DEMO_Equifax_Report_2026-12.pdf", page: 4, confidence: 97, reportingDate: "2023-10-15" },
    },
    {
      id: "tl-med-eq",
      groupKey: "coll-valid",
      householdMember: member,
      reportId: rEq,
      bureau: "Equifax",
      creditorName: "Regional Utility Final Bill",
      furnisherName: "Utility Recovery Co",
      maskedAccountRef: "••••1452",
      accountType: "collection",
      responsibility: "individual",
      dateOpened: "2024-06-01",
      dateClosed: null,
      reportingDate: "2026-12-01",
      currentBalance: 185,
      creditLimit: null,
      highBalance: 185,
      scheduledPayment: 0,
      amountPastDue: 185,
      paymentHistory: "CO",
      accountStatus: "Collection",
      collectionStatus: "Open Collection",
      chargeOffInfo: null,
      dateOfFirstDelinquency: "2024-04-01",
      bankruptcyInfo: null,
      disputeRemark: null,
      creditorStatementBalance: null,
      provenance: { sourceDoc: "DEMO_Equifax_Report_2026-12.pdf", page: 4, confidence: 88, reportingDate: "2026-12-01" },
    },
    {
      id: "tl-pers-ex",
      groupKey: "pers-1",
      householdMember: member,
      reportId: rEx,
      bureau: "Experian",
      creditorName: "Horizon Credit Union Loan",
      furnisherName: "Horizon Credit Union",
      maskedAccountRef: "••••8290",
      accountType: "installment",
      responsibility: "individual",
      dateOpened: "2023-03-01",
      dateClosed: null,
      reportingDate: "2026-12-08",
      currentBalance: 4100,
      creditLimit: null,
      highBalance: 8000,
      scheduledPayment: 245,
      amountPastDue: 0,
      paymentHistory: "OK,OK,OK,OK,OK,OK",
      accountStatus: "Open / Paid as Agreed",
      collectionStatus: null,
      chargeOffInfo: null,
      dateOfFirstDelinquency: null,
      bankruptcyInfo: null,
      disputeRemark: null,
      creditorStatementBalance: 4100,
      provenance: { sourceDoc: "DEMO_Experian_Report_2026-12.pdf", page: 4, confidence: 98, reportingDate: "2026-12-08" },
    },
  ];

  const personalInfo: PersonalInfoItem[] = [
    {
      id: "pi-1",
      reportId: rEq,
      bureau: "Equifax",
      field: "address",
      value: "742 Evergreen Terrace, Apt 4B (2019–2022)",
      historical: true,
      consumerStatus: "confirmed_valid",
      suspicionNote: null,
      provenance: { sourceDoc: "DEMO_Equifax_Report_2026-12.pdf", page: 1, confidence: 97, reportingDate: "2026-12-10" },
    },
    {
      id: "pi-2",
      reportId: rEq,
      bureau: "Equifax",
      field: "address",
      value: "1840 Oakridge Pkwy, Suite 9 (Unrecognized)",
      historical: false,
      consumerStatus: "unreviewed",
      suspicionNote: "Address does not match household residence history — consumer confirmation required.",
      provenance: { sourceDoc: "DEMO_Equifax_Report_2026-12.pdf", page: 1, confidence: 91, reportingDate: "2026-12-10" },
    },
    {
      id: "pi-3",
      reportId: rEx,
      bureau: "Experian",
      field: "name",
      value: "J. M. HARRINGTON (Middle initial variant)",
      historical: true,
      consumerStatus: "unreviewed",
      suspicionNote: "Minor name variation — verify if accurate historical spelling before disputing.",
      provenance: { sourceDoc: "DEMO_Experian_Report_2026-12.pdf", page: 1, confidence: 95, reportingDate: "2026-12-12" },
    },
  ];

  const inquiries: CreditInquiry[] = [
    {
      id: "inq-1",
      reportId: rEx,
      bureau: "Experian",
      subscriberName: "Summit Financial Group",
      inquiryDate: "2026-08-14",
      kind: "hard",
      authorized: true,
      provenance: { sourceDoc: "DEMO_Experian_Report_2026-12.pdf", page: 5, confidence: 96, reportingDate: "2026-12-12" },
    },
    {
      id: "inq-2",
      reportId: rEq,
      bureau: "Equifax",
      subscriberName: "Existing Card Account Review",
      inquiryDate: "2026-11-22",
      kind: "soft",
      authorized: true,
      provenance: { sourceDoc: "DEMO_Equifax_Report_2026-12.pdf", page: 5, confidence: 98, reportingDate: "2026-12-10" },
    },
  ];

  const disputes: DisputeCase[] = [
    {
      id: "DSP-1001",
      householdMember: member,
      bureau: "Experian",
      creditor: "Northstar Reserve Card",
      maskedAccountRef: "••••1104",
      findingId: "find-bal-tl-sapphire-ex",
      reportId: rEx,
      status: "investigation_pending",
      disputedFields: ["Current Balance"],
      legalBasis: ["15 U.S.C. § 1681i", "15 U.S.C. § 1681s-2"],
      letterType: "inaccurate_balance",
      supportingEvidence: ["Dec 2026 Card Statement ($3,400)", "Payment Confirmation"],
      letterVersions: [],
      submissionMethod: "Certified Mail (Return Receipt)",
      deliveryConfirmation: "USPS-DEMO-9400-1001",
      sentDate: "2026-12-06",
      receiptDate: "2026-12-09",
      extensionApplied: false,
      isFreeAnnualReport: false,
      responseReceivedDate: null,
      responseSummary: null,
      outcome: "pending",
      correctionVerified: false,
      verifiedAgainstReportDate: null,
      updatedAt: "2026-12-10T09:00:00Z",
      notes: "Clock started on verified USPS receipt date (2026-12-09).",
    },
    {
      id: "DSP-1002",
      householdMember: member,
      bureau: "Experian",
      creditor: "Cascade Auto Finance",
      maskedAccountRef: "••••9044",
      findingId: "find-pay-tl-auto-ex",
      reportId: rEx,
      status: "evidence_required",
      disputedFields: ["Payment History (Sep 2026)"],
      legalBasis: ["15 U.S.C. § 1681i", "12 CFR § 1022.43"],
      letterType: "payment_history",
      supportingEvidence: ["Experian report page 3"],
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
      updatedAt: "2026-12-12T10:00:00Z",
      notes: "Need cleared bank statement proving Sep 2026 payment posted on time.",
    },
    {
      id: "DSP-1003",
      householdMember: member,
      bureau: "Equifax",
      creditor: "Personal Info — Address",
      maskedAccountRef: "N/A",
      findingId: "find-pi-pi-2",
      reportId: rEq,
      status: "letter_drafted",
      disputedFields: ["Unrecognized Address"],
      legalBasis: ["15 U.S.C. § 1681e", "15 U.S.C. § 1681i"],
      letterType: "personal_info",
      supportingEvidence: ["Redacted Driver License Copy (pending)"],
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
      updatedAt: "2026-12-13T10:00:00Z",
      notes: "Awaiting consumer confirmation & approval before printing.",
    },
    {
      id: "DSP-1004",
      householdMember: member,
      bureau: "TransUnion",
      creditor: "Midwest Telecom Collection",
      maskedAccountRef: "••••9918",
      findingId: "find-obs-tl-coll-tu",
      reportId: rTu,
      status: "ready_to_send",
      disputedFields: ["Date of First Delinquency / Obsolescence"],
      legalBasis: ["15 U.S.C. § 1681c", "15 U.S.C. § 1681i"],
      letterType: "obsolete_reporting",
      supportingEvidence: ["TransUnion Report p. 4"],
      letterVersions: [],
      submissionMethod: "Not Yet Sent",
      deliveryConfirmation: null,
      sentDate: null,
      receiptDate: null,
      extensionApplied: false,
      isFreeAnnualReport: true,
      responseReceivedDate: null,
      responseSummary: null,
      outcome: "pending",
      correctionVerified: false,
      verifiedAgainstReportDate: null,
      updatedAt: "2026-12-14T10:00:00Z",
      notes: "Free annual report dispute — 45-day clock applies upon receipt.",
    },
    {
      id: "DSP-1005",
      householdMember: member,
      bureau: "Equifax",
      creditor: "Personal Info — Name Spelling",
      maskedAccountRef: "N/A",
      findingId: null,
      reportId: rEq,
      status: "resolved",
      disputedFields: ["Legal Name Spelling"],
      legalBasis: ["15 U.S.C. § 1681e", "15 U.S.C. § 1681i"],
      letterType: "personal_info",
      supportingEvidence: ["Updated Equifax report page 1"],
      letterVersions: [],
      submissionMethod: "Certified Mail (Return Receipt)",
      deliveryConfirmation: "USPS-DEMO-9400-0991",
      sentDate: "2026-10-15",
      receiptDate: "2026-10-18",
      extensionApplied: false,
      isFreeAnnualReport: false,
      responseReceivedDate: "2026-11-11",
      responseSummary: "Typographical error corrected in Equifax file.",
      outcome: "corrected",
      correctionVerified: true,
      verifiedAgainstReportDate: "2026-12-10",
      updatedAt: "2026-12-10T10:00:00Z",
      notes: "Verified against updated Dec 10 report.",
    },
  ];

  const evidence: EvidenceVaultItem[] = [
    {
      id: "ev-1",
      householdMember: member,
      caseId: "DSP-1001",
      label: "Northstar Reserve Dec 2026 Statement",
      kind: "account_statement",
      filename: "northstar_dec2026_redacted.pdf",
      sha256: "demo-ev-1-a9c1b2",
      addedAt: "2026-12-06",
      retentionDays: 1095,
      redactedCopyAvailable: true,
    },
    {
      id: "ev-2",
      householdMember: member,
      caseId: "DSP-1001",
      label: "USPS Certified Mail Return Receipt",
      kind: "certified_mail",
      filename: "usps_9400_1001_receipt.png",
      sha256: "demo-ev-2-c4f8d1",
      addedAt: "2026-12-09",
      retentionDays: 1095,
      redactedCopyAvailable: true,
    },
  ];

  const base: CreditVaultState = {
    version: 1,
    activeMember: member,
    members: [member, "Partner / Household Member"],
    retentionDays: 365,
    authorizedMetro2SpecLoaded: false,
    authorizedMetro2SpecLabel: null,
    reports,
    personalInfo,
    tradelines,
    inquiries,
    findings: [],
    disputes,
    evidence,
    auditLog: [
      {
        id: "log-init",
        timestamp: "2026-12-12T10:00:00Z",
        actor: "system",
        action: "demo_vault_initialized",
        detail: "Loaded fictional 3-bureau demonstration dataset (no live bureau connection).",
      },
    ],
    lastAuditAt: "2026-12-12T10:00:00Z",
  };
  base.findings = runCreditAudit(base);
  return base;
}

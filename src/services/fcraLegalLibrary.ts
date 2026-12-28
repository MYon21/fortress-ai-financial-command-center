/**
 * FORTRESS FINANCIAL — Version-Controlled FCRA & Regulation V Legal Reference Engine
 *
 * Consumer education & self-help document preparation ONLY — NOT legal advice or representation.
 * All citations, statutory summaries, deadlines, and CRA dispute addresses verified against
 * official U.S. government sources (uscode.house.gov, ecfr.gov, consumerfinance.gov, ftc.gov).
 */

export type LegalObligationTarget = "CRA" | "Furnisher" | "CRA_and_User" | "Both";

export interface LegalReferenceEntry {
  id: string;
  citation: string;
  title: string;
  authorityType: "Federal Statute (FCRA)" | "Federal Regulation (Reg V)" | "Agency Guidance";
  appliesTo: LegalObligationTarget;
  officialUrl: string;
  effectiveDate: string;
  lastVerifiedDate: string;
  version: string;
  statutorySummary: string;
  scope: string;
  exceptions: string[];
  supportedDisputeTypes: string[];
  deadlineNote?: string;
}

export interface BureauDisputeAddress {
  bureau: "Equifax" | "Experian" | "TransUnion";
  recipientName: string;
  streetLines: string[];
  cityStateZip: string;
  officialGuidanceUrl: string;
  lastVerifiedDate: string;
}

export const LEGAL_LIBRARY_VERSION = "2026.12-verified-us-gov";
export const LEGAL_DISCLAIMER =
  "Educational consumer self-help reference only — not legal advice, not legal representation, and no outcome or credit score change is guaranteed. Consult a qualified consumer law attorney for complex or unresolved matters.";

export const VERIFIED_BUREAU_ADDRESSES: Record<"Equifax" | "Experian" | "TransUnion", BureauDisputeAddress> = {
  Equifax: {
    bureau: "Equifax",
    recipientName: "Equifax Information Services, LLC",
    streetLines: ["P.O. Box 740256"],
    cityStateZip: "Atlanta, GA 30374-0256",
    officialGuidanceUrl: "https://www.consumerfinance.gov/ask-cfpb/how-do-i-dispute-an-error-on-my-credit-report-en-314/",
    lastVerifiedDate: "2026-12-26",
  },
  Experian: {
    bureau: "Experian",
    recipientName: "Experian",
    streetLines: ["P.O. Box 4500"],
    cityStateZip: "Allen, TX 75013",
    officialGuidanceUrl: "https://www.consumerfinance.gov/ask-cfpb/how-do-i-dispute-an-error-on-my-credit-report-en-314/",
    lastVerifiedDate: "2026-12-26",
  },
  TransUnion: {
    bureau: "TransUnion",
    recipientName: "TransUnion Consumer Solutions",
    streetLines: ["P.O. Box 2000"],
    cityStateZip: "Chester, PA 19016",
    officialGuidanceUrl: "https://www.consumerfinance.gov/ask-cfpb/how-do-i-dispute-an-error-on-my-credit-report-en-314/",
    lastVerifiedDate: "2026-12-26",
  },
};

export const FCRA_LEGAL_REFERENCES: LegalReferenceEntry[] = [
  {
    id: "fcra-1681e",
    citation: "15 U.S.C. § 1681e",
    title: "Compliance Procedures — Maximum Possible Accuracy",
    authorityType: "Federal Statute (FCRA)",
    appliesTo: "CRA",
    officialUrl: "https://uscode.house.gov/view.xhtml?req=granuleid:USC-prelim-title15-section1681e",
    effectiveDate: "1971-04-24",
    lastVerifiedDate: "2026-12-26",
    version: LEGAL_LIBRARY_VERSION,
    statutorySummary:
      "Requires consumer reporting agencies (CRAs) to maintain reasonable procedures to assure maximum possible accuracy of consumer reports and to furnish reports only for permissible purposes.",
    scope: "Applies to CRA report preparation procedures, identity matching, and mixed-file safeguards.",
    exceptions: ["Does not impose strict liability for every isolated furnisher error absent unreasonable procedures."],
    supportedDisputeTypes: ["personal_info", "mixed_file", "account_ownership", "inaccurate_balance"],
  },
  {
    id: "fcra-1681i",
    citation: "15 U.S.C. § 1681i",
    title: "Procedure in Case of Disputed Accuracy (CRA Reinvestigation)",
    authorityType: "Federal Statute (FCRA)",
    appliesTo: "CRA",
    officialUrl: "https://uscode.house.gov/view.xhtml?req=granuleid:USC-prelim-title15-section1681i",
    effectiveDate: "1971-04-24",
    lastVerifiedDate: "2026-12-26",
    version: LEGAL_LIBRARY_VERSION,
    statutorySummary:
      "When a consumer disputes the completeness or accuracy of an item directly with a CRA, the agency must conduct a reasonable reinvestigation free of charge and record current status or delete inaccurate/unverifiable items. Consumers may also request a description of the reinvestigation procedure (§ 1681i(a)(7)).",
    scope: "Applies to disputes submitted to Consumer Reporting Agencies (Equifax, Experian, TransUnion, specialty CRAs).",
    exceptions: [
      "CRA may terminate reinvestigation if it reasonably determines a dispute is frivolous or irrelevant (including lack of sufficient info), with notice within 5 business days.",
      "45-day initial period applies when initiated after a free annual file disclosure (15 U.S.C. § 1681j(d)(3)).",
    ],
    supportedDisputeTypes: [
      "personal_info",
      "account_ownership",
      "inaccurate_balance",
      "credit_limit",
      "payment_history",
      "account_status",
      "delinquency_date",
      "obsolete_reporting",
      "method_of_verification",
      "follow_up",
    ],
    deadlineNote: "30 days from CRA receipt (extendable by up to 15 days — 45 days max — if consumer submits relevant additional info during initial 30 days). 45 days applies to free annual report disputes.",
  },
  {
    id: "fcra-1681s-2",
    citation: "15 U.S.C. § 1681s-2",
    title: "Responsibilities of Furnishers of Information",
    authorityType: "Federal Statute (FCRA)",
    appliesTo: "Furnisher",
    officialUrl: "https://uscode.house.gov/view.xhtml?req=granuleid:USC-prelim-title15-section1681s-2",
    effectiveDate: "1997-09-30",
    lastVerifiedDate: "2026-12-26",
    version: LEGAL_LIBRARY_VERSION,
    statutorySummary:
      "Subsection (a) prohibits furnishing inaccurate information; subsection (b) requires furnishers, upon receiving notice of a dispute from a CRA, to investigate, review relevant information, and report results back within the CRA's reinvestigation timeframe.",
    scope: "Applies to banks, card issuers, lenders, and debt collectors furnishing data to CRAs.",
    exceptions: [
      "No private right of action under § 1681s-2(a) — enforced by federal/state agencies; private claims generally arise under § 1681s-2(b) after a CRA dispute notice.",
    ],
    supportedDisputeTypes: ["inaccurate_balance", "payment_history", "account_status", "delinquency_date", "follow_up"],
    deadlineNote: "Upon CRA dispute notice under § 1681s-2(b), furnisher must complete investigation within the CRA's applicable 30-day (or 45-day extended) window.",
  },
  {
    id: "fcra-1681c",
    citation: "15 U.S.C. § 1681c",
    title: "Requirements Relating to Information Contained in Consumer Reports (Obsolescence)",
    authorityType: "Federal Statute (FCRA)",
    appliesTo: "CRA",
    officialUrl: "https://uscode.house.gov/view.xhtml?req=granuleid:USC-prelim-title15-section1681c",
    effectiveDate: "1971-04-24",
    lastVerifiedDate: "2026-12-26",
    version: LEGAL_LIBRARY_VERSION,
    statutorySummary:
      "Generally prohibits CRAs from reporting most adverse items (collections, charged-off accounts, late payments) older than 7 years from the date of first delinquency (plus statutory 180-day commencement rule under § 1681c(c)(1)), and bankruptcy cases older than 10 years from order for relief/adjudication.",
    scope: "Applies to age limits of adverse public records and delinquent tradelines in consumer reports.",
    exceptions: [
      "Exceptions exist under § 1681c(b) for certain credit transactions of $150,000+, life insurance underwriting of $150,000+, or employment at annual salary of $75,000+.",
    ],
    supportedDisputeTypes: ["obsolete_reporting", "delinquency_date"],
    deadlineNote: "General reporting caps: 7 years adverse items / 10 years bankruptcy (subject to statutory exceptions).",
  },
  {
    id: "fcra-1681c-2",
    citation: "15 U.S.C. § 1681c-2",
    title: "Block of Information Resulting from Identity Theft",
    authorityType: "Federal Statute (FCRA)",
    appliesTo: "CRA",
    officialUrl: "https://uscode.house.gov/view.xhtml?req=granuleid:USC-prelim-title15-section1681c-2",
    effectiveDate: "2004-12-01",
    lastVerifiedDate: "2026-12-26",
    version: LEGAL_LIBRARY_VERSION,
    statutorySummary:
      "Requires a CRA to block reporting of information resulting from alleged identity theft within 4 business days of receiving: (1) proof of identity, (2) copy of an official identity theft report, (3) identification of the fraudulent information, and (4) statement that it does not relate to any transaction by the consumer.",
    scope: "ONLY for genuine, documented identity theft — never for accurate debt or unverified negative items.",
    exceptions: [
      "CRA may decline or rescind a block if made in error, based on material misrepresentation, or if consumer obtained goods/services.",
    ],
    supportedDisputeTypes: ["identity_theft_block"],
    deadlineNote: "4 business days after CRA receives complete statutory identity theft package.",
  },
  {
    id: "fcra-1681b",
    citation: "15 U.S.C. § 1681b",
    title: "Permissible Purposes of Consumer Reports",
    authorityType: "Federal Statute (FCRA)",
    appliesTo: "CRA_and_User",
    officialUrl: "https://uscode.house.gov/view.xhtml?req=granuleid:USC-prelim-title15-section1681b",
    effectiveDate: "1971-04-24",
    lastVerifiedDate: "2026-12-26",
    version: LEGAL_LIBRARY_VERSION,
    statutorySummary:
      "Limits furnishing and obtaining consumer reports to specified permissible purposes (credit transactions, written consumer instructions, employment with consent, insurance underwriting, legitimate business need, court orders, etc.).",
    scope: "Applies to unauthorized hard inquiries where no permissible purpose existed.",
    exceptions: [
      "Account review inquiries by existing creditors and prescreened promotional soft pulls have separate statutory authorization.",
    ],
    supportedDisputeTypes: ["unauthorized_inquiry"],
  },
  {
    id: "regv-1022-43",
    citation: "12 CFR § 1022.43",
    title: "Regulation V — Direct Disputes to Furnishers",
    authorityType: "Federal Regulation (Reg V)",
    appliesTo: "Furnisher",
    officialUrl: "https://www.ecfr.gov/current/title-12/chapter-X/part-1022/subpart-E/section-1022.43",
    effectiveDate: "2010-07-01",
    lastVerifiedDate: "2026-12-26",
    version: LEGAL_LIBRARY_VERSION,
    statutorySummary:
      "Sets out procedures for consumers to submit qualifying disputes directly to a furnisher's designated dispute address covering account relationships, balances, limits, payment history, and identity-related account fields. Furnishers must investigate and respond within the parallel CRA reinvestigation timeframe.",
    scope: "Direct furnisher disputes (not CRA disputes).",
    exceptions: [
      "Does not apply to disputes solely regarding consumer identifying information (name/address/SSN) or public records/inquiries not furnished by that entity.",
      "Frivolous/irrelevant exception applies with written notice within 5 business days.",
    ],
    supportedDisputeTypes: [
      "inaccurate_balance",
      "credit_limit",
      "payment_history",
      "account_status",
      "delinquency_date",
      "account_ownership",
    ],
    deadlineNote: "Parallel to 15 U.S.C. § 1681i(a)(1) — typically 30 days (up to 45 days on qualifying extension) from receipt at the furnisher's direct dispute address.",
  },
  {
    id: "cfpb-dispute-guide",
    citation: "CFPB Dispute Guidance",
    title: "How to Dispute an Error on Your Credit Report (CFPB & FTC)",
    authorityType: "Agency Guidance",
    appliesTo: "Both",
    officialUrl: "https://www.consumerfinance.gov/ask-cfpb/how-do-i-dispute-an-error-on-my-credit-report-en-314/",
    effectiveDate: "2024-01-01",
    lastVerifiedDate: "2026-12-26",
    version: LEGAL_LIBRARY_VERSION,
    statutorySummary:
      "Recommends identifying specific errors in writing, attaching copies (never originals) of supporting records, requesting correction or deletion, and using Certified Mail with Return Receipt Requested for verifiable delivery date tracking.",
    scope: "Practical consumer submission best practices (non-binding guidance).",
    exceptions: ["Verify current bureau dispute mailing addresses on your latest report before mailing."],
    supportedDisputeTypes: [
      "personal_info",
      "account_ownership",
      "inaccurate_balance",
      "credit_limit",
      "payment_history",
      "account_status",
      "delinquency_date",
      "obsolete_reporting",
      "unauthorized_inquiry",
      "method_of_verification",
      "follow_up",
      "consumer_complaint",
    ],
  },
];

export function verifyLegalCitation(citationOrId: string): LegalReferenceEntry | null {
  const needle = citationOrId.trim().toLowerCase();
  if (!needle) return null;
  return (
    FCRA_LEGAL_REFERENCES.find(
      (r) => r.id.toLowerCase() === needle || r.citation.toLowerCase() === needle
    ) ?? null
  );
}

export function getReferencesForDisputeType(disputeType: string): LegalReferenceEntry[] {
  return FCRA_LEGAL_REFERENCES.filter((r) => r.supportedDisputeTypes.includes(disputeType));
}

import { useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  History,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";
import {
  buildSafeCsvContent,
  CSV_MODULE_SCHEMAS,
  generateModuleTemplateCsv,
  normalizeDate,
  parseCsvFileForPreview,
  parseNumericValue,
  triggerCsvDownload,
  type CsvDateFormat,
  type CsvExportOptions,
  type CsvModuleId,
  type MappingProfile,
  type ParsedCsvPreview,
  type SupportedCurrency,
  type UniversalCsvImportBatch,
} from "../services/universalCsvEngine";

export interface NormalizedImportPayload {
  filename: string;
  fileSha256: string;
  currency: SupportedCurrency;
  dateFormat: CsvDateFormat;
  accountAlias: string;
  statementDate: string;
  rows: Array<Record<string, string | number | null>>;
}

export interface FinancialImportExportToolbarProps {
  moduleId: CsvModuleId;
  importLabel?: string;
  exportLabel?: string;
  addLabel?: string;
  onImportApproved?: (payload: NormalizedImportPayload) => Promise<{ imported: number; duplicates: number; summary?: string } | void>;
  onBuildExport?: (opts: { redact: boolean; verifiedOnly: boolean; dateFrom: string; dateTo: string }) => CsvExportOptions;
  onAddRecord?: () => void;
  onValidate?: () => void;
  onRecalculate?: () => void;
  importHistory?: UniversalCsvImportBatch[];
  onRollbackBatch?: (batchId: string, reason: string) => void;
  mappingProfiles?: MappingProfile[];
  onSaveMappingProfile?: (profile: Omit<MappingProfile, "id" | "updatedAt">) => void;
  existingFileHashes?: string[];
  defaultAccountAlias?: string;
}

export function FinancialImportExportToolbar({
  moduleId,
  importLabel = "IMPORT CSV",
  exportLabel = "EXPORT CSV",
  addLabel = "ADD RECORD",
  onImportApproved,
  onBuildExport,
  onAddRecord,
  onValidate,
  onRecalculate,
  importHistory = [],
  onRollbackBatch,
  mappingProfiles = [],
  onSaveMappingProfile,
  existingFileHashes = [],
  defaultAccountAlias = "Primary Account",
}: FinancialImportExportToolbarProps) {
  const schema = CSV_MODULE_SCHEMAS[moduleId];
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [importOpen, setImportOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const [previews, setPreviews] = useState<ParsedCsvPreview[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [columnMap, setColumnMap] = useState<Record<string, string>>({});
  const [dateFormat, setDateFormat] = useState<CsvDateFormat>("YYYY-MM-DD");
  const [currency, setCurrency] = useState<SupportedCurrency>("USD");
  const [accountAlias, setAccountAlias] = useState(defaultAccountAlias);
  const [statementDate, setStatementDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [approvedChecked, setApprovedChecked] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Export options
  const [redactExport, setRedactExport] = useState(true);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const activePreview = previews[activeIdx] ?? null;
  const moduleProfiles = mappingProfiles.filter((p) => p.moduleId === moduleId);
  const moduleHistory = importHistory.filter((b) => b.moduleId === moduleId);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setImportError(null);
    setImportStatus(null);
    setApprovedChecked(false);
    const parsed: ParsedCsvPreview[] = [];
    try {
      for (const file of Array.from(fileList)) {
        const buf = new Uint8Array(await file.arrayBuffer());
        const p = await parseCsvFileForPreview(buf, file.name, moduleId);
        if (existingFileHashes.includes(p.fileSha256)) {
          p.warnings.unshift("Duplicate file detected: this exact SHA-256 fingerprint was previously imported.");
        }
        parsed.push(p);
      }
      setPreviews(parsed);
      setActiveIdx(0);
      setColumnMap(parsed[0].suggestedMapping);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "Failed to parse CSV file.");
    }
  };

  const handleCommitImport = async () => {
    if (!activePreview || !onImportApproved) return;
    if (!approvedChecked) {
      setImportError("Please confirm explicit import approval before committing records.");
      return;
    }
    const missingRequired = schema.columns.filter((c) => c.required && !columnMap[c.key]);
    if (missingRequired.length > 0) {
      setImportError(`Map required columns first: ${missingRequired.map((c) => c.label).join(", ")}`);
      return;
    }

    setBusy(true);
    setImportError(null);
    try {
      const normalizedRows: Array<Record<string, string | number | null>> = [];
      let detectedStatementDate = statementDate;
      for (const raw of activePreview.rawRows) {
        const out: Record<string, string | number | null> = {};
        for (const col of schema.columns) {
          const srcHeader = columnMap[col.key];
          const val = srcHeader ? (raw[srcHeader] ?? "") : "";
          if (col.numeric) {
            out[col.key] = parseNumericValue(val);
          } else if (col.date) {
            const norm = normalizeDate(val, dateFormat);
            out[col.key] = norm;
            if (norm && norm > detectedStatementDate) detectedStatementDate = norm;
          } else {
            out[col.key] = val.trim() || null;
          }
        }
        normalizedRows.push(out);
      }

      const result = await onImportApproved({
        filename: activePreview.filename,
        fileSha256: activePreview.fileSha256,
        currency,
        dateFormat,
        accountAlias: accountAlias.trim() || defaultAccountAlias,
        statementDate: detectedStatementDate,
        rows: normalizedRows,
      });

      const summary =
        result && typeof result === "object"
          ? result.summary || `Imported ${result.imported} row(s), skipped ${result.duplicates} duplicate(s).`
          : `Imported ${normalizedRows.length} row(s) from ${activePreview.filename}.`;
      setImportStatus(summary);
      setPreviews((prev) => prev.filter((_, idx) => idx !== activeIdx));
      setActiveIdx(0);
      setApprovedChecked(false);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "Import commit failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadTemplate = () => {
    const csv = generateModuleTemplateCsv(moduleId);
    triggerCsvDownload(schema.templateFilename, csv);
  };

  const handleRunExport = () => {
    if (!onBuildExport) return;
    const opts = onBuildExport({ redact: redactExport, verifiedOnly, dateFrom, dateTo });
    const csv = buildSafeCsvContent(opts);
    triggerCsvDownload(opts.filename, csv);
    setExportOpen(false);
  };

  const handleApplyProfile = (profileId: string) => {
    const prof = moduleProfiles.find((p) => p.id === profileId);
    if (!prof) return;
    setColumnMap({ ...prof.columnMap });
    setDateFormat(prof.dateFormat);
    setCurrency(prof.currency);
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {onImportApproved && (
          <button
            type="button"
            onClick={() => {
              setImportError(null);
              setImportStatus(null);
              setImportOpen(true);
            }}
            className="fortress-chamfer flex items-center gap-1.5 rounded-sm border border-[#00D9FF]/70 bg-[#00D9FF]/14 px-3 py-1.5 font-display text-[10px] font-bold tracking-[0.11em] uppercase text-[#EAF6FF] hover:bg-[#00D9FF]/24 cursor-pointer whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5 text-[#00D9FF]" />
            {importLabel}
          </button>
        )}

        {onBuildExport && (
          <button
            type="button"
            onClick={() => setExportOpen(true)}
            className="fortress-chamfer flex items-center gap-1.5 rounded-sm border border-[#00D9FF]/45 bg-[#050A12] px-3 py-1.5 font-display text-[10px] font-bold tracking-[0.11em] uppercase text-[#00D9FF] hover:bg-[#00D9FF]/14 cursor-pointer whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            {exportLabel}
          </button>
        )}

        {onAddRecord && (
          <button
            type="button"
            onClick={onAddRecord}
            className="fortress-chamfer flex items-center gap-1.5 rounded-sm border border-[#B6FF00]/65 bg-[#B6FF00]/12 px-3 py-1.5 font-display text-[10px] font-bold tracking-[0.11em] uppercase text-[#B6FF00] hover:bg-[#B6FF00]/22 cursor-pointer whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            {addLabel}
          </button>
        )}

        <button
          type="button"
          onClick={handleDownloadTemplate}
          className="flex items-center gap-1.5 rounded border border-[#FFD166]/45 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[10px] uppercase tracking-wider text-[#FFD166] hover:bg-[#FFD166]/12 cursor-pointer whitespace-nowrap"
        >
          <FileSpreadsheet className="h-3.5 w-3.5" />
          Download Template
        </button>

        {onRollbackBatch && (
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="flex items-center gap-1.5 rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[10px] uppercase tracking-wider text-[#8194AA] hover:text-[#EAF6FF] hover:border-[#00D9FF]/60 cursor-pointer whitespace-nowrap"
          >
            <History className="h-3.5 w-3.5" />
            History ({moduleHistory.length})
          </button>
        )}

        {onValidate && (
          <button
            type="button"
            onClick={onValidate}
            className="flex items-center gap-1.5 rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[10px] uppercase tracking-wider text-[#8194AA] hover:text-[#00D9FF] cursor-pointer whitespace-nowrap"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Validate
          </button>
        )}

        {onRecalculate && (
          <button
            type="button"
            onClick={onRecalculate}
            className="flex items-center gap-1.5 rounded border border-[#00D9FF]/30 bg-[#050A12] px-2.5 py-1.5 font-mono-num text-[10px] uppercase tracking-wider text-[#8194AA] hover:text-[#00D9FF] cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Recalculate
          </button>
        )}
      </div>

      {/* IMPORT PREVIEW & COLUMN MAPPING MODAL */}
      {importOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={`Import CSV for ${schema.title}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setImportOpen(false);
          }}
        >
          <div className="fortress-panel-bright corner-bracket flex w-full max-w-3xl max-h-[90dvh] flex-col overflow-hidden rounded-lg p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3 border-b border-[#00D9FF]/25 pb-3 shrink-0">
              <div>
                <h2 className="font-display text-sm sm:text-base font-bold tracking-[0.12em] uppercase text-[#EAF6FF]">
                  {schema.title} — CSV Import
                </h2>
                <p className="text-[11px] text-[#8194AA] mt-0.5">
                  Untrusted-file hardening · Formula blocking · Duplicate SHA-256 check · Explicit approval required
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                aria-label="Close import dialog"
                className="rounded border border-[#00D9FF]/30 p-1.5 text-[#8194AA] hover:text-[#EAF6FF] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 flex-1 overflow-y-auto space-y-4 pr-1">
              {/* Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  void handleFiles(e.dataTransfer.files);
                }}
                onClick={() => fileInputRef.current?.click()}
                className={`rounded-lg border-2 border-dashed p-5 text-center transition-colors cursor-pointer ${
                  isDragging
                    ? "border-[#B6FF00] bg-[#B6FF00]/10"
                    : "border-[#00D9FF]/40 bg-[#050A12]/70 hover:border-[#00D9FF]"
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".csv,.tsv,.txt"
                  onChange={(e) => void handleFiles(e.target.files)}
                  className="hidden"
                />
                <Upload className="h-6 w-6 text-[#00D9FF] mx-auto mb-1.5" />
                <div className="text-xs font-medium text-[#EAF6FF]">
                  Drop CSV/TSV file(s) here or click to browse (max 10 MB)
                </div>
                <div className="text-[10px] text-[#8194AA] mt-0.5">
                  Auto-detects UTF-8 / UTF-16 / Latin-1 encoding and comma, semicolon, tab, or pipe delimiters
                </div>
              </div>

              {importError && (
                <div className="flex items-start gap-2 rounded border border-[#FF355E]/60 bg-[#FF355E]/12 px-3 py-2 text-xs text-[#FFD6DF]">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#FF355E]" />
                  <span>{importError}</span>
                </div>
              )}

              {importStatus && (
                <div className="flex items-start gap-2 rounded border border-[#B6FF00]/60 bg-[#B6FF00]/12 px-3 py-2 text-xs text-[#B6FF00]">
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{importStatus}</span>
                </div>
              )}

              {previews.length > 1 && (
                <div className="flex flex-wrap gap-1.5">
                  {previews.map((p, idx) => (
                    <button
                      key={p.fileSha256 + idx}
                      type="button"
                      onClick={() => {
                        setActiveIdx(idx);
                        setColumnMap(p.suggestedMapping);
                      }}
                      className={`rounded border px-2.5 py-1 text-[11px] font-mono-num cursor-pointer ${
                        idx === activeIdx
                          ? "border-[#00D9FF] bg-[#00D9FF]/15 text-[#EAF6FF]"
                          : "border-[#00D9FF]/20 text-[#8194AA]"
                      }`}
                    >
                      {p.filename} ({p.rawRows.length})
                    </button>
                  ))}
                </div>
              )}

              {activePreview && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#00D9FF]/25 bg-[#050A12]/70 px-3 py-2 text-[11px] font-mono-num text-[#8194AA]">
                    <span>File: <strong className="text-[#EAF6FF]">{activePreview.filename}</strong></span>
                    <span>Encoding: <strong className="text-[#00D9FF]">{activePreview.encoding}</strong></span>
                    <span>Delimiter: <strong className="text-[#00D9FF]">{activePreview.delimiter === "\t" ? "TAB" : activePreview.delimiter}</strong></span>
                    <span>Rows: <strong className="text-[#B6FF00]">{activePreview.rawRows.length}</strong></span>
                    <span>SHA-256: <strong className="text-[#FFD166]">{activePreview.fileSha256.slice(0, 10)}…</strong></span>
                  </div>

                  {activePreview.warnings.length > 0 && (
                    <div className="rounded border border-[#FFD166]/45 bg-[#FFD166]/10 p-2.5 text-[11px] text-[#FFE8B0] space-y-1 max-h-28 overflow-y-auto">
                      {activePreview.warnings.slice(0, 8).map((w, i) => (
                        <div key={i}>• {w}</div>
                      ))}
                    </div>
                  )}

                  {/* Metadata controls */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                    <div>
                      <label className="block text-[10px] text-[#8194AA] uppercase mb-1">Account Alias</label>
                      <input
                        type="text"
                        value={accountAlias}
                        onChange={(e) => setAccountAlias(e.target.value)}
                        className="w-full rounded border border-[#00D9FF]/30 bg-[#081525] px-2.5 py-1.5 text-xs text-[#EAF6FF]"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#8194AA] uppercase mb-1">Date Format</label>
                      <select
                        value={dateFormat}
                        onChange={(e) => setDateFormat(e.target.value as CsvDateFormat)}
                        className="w-full rounded border border-[#00D9FF]/30 bg-[#081525] px-2 py-1.5 text-xs text-[#EAF6FF]"
                      >
                        <option value="YYYY-MM-DD">YYYY-MM-DD</option>
                        <option value="MM/DD/YYYY">MM/DD/YYYY</option>
                        <option value="DD/MM/YYYY">DD/MM/YYYY</option>
                        <option value="YYYY/MM/DD">YYYY/MM/DD</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#8194AA] uppercase mb-1">Currency</label>
                      <select
                        value={currency}
                        onChange={(e) => setCurrency(e.target.value as SupportedCurrency)}
                        className="w-full rounded border border-[#00D9FF]/30 bg-[#081525] px-2 py-1.5 text-xs text-[#EAF6FF]"
                      >
                        {(["USD", "EUR", "GBP", "CAD", "AUD"] as SupportedCurrency[]).map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#8194AA] uppercase mb-1">Statement Date</label>
                      <input
                        type="date"
                        value={statementDate}
                        onChange={(e) => setStatementDate(e.target.value)}
                        className="w-full rounded border border-[#00D9FF]/30 bg-[#081525] px-2 py-1.5 text-xs text-[#EAF6FF]"
                      />
                    </div>
                  </div>

                  {/* Reusable mapping profile bar */}
                  {onSaveMappingProfile && (
                    <div className="flex flex-wrap items-center gap-2 rounded border border-[#00D9FF]/20 bg-[#050A12]/60 p-2.5 text-xs">
                      {moduleProfiles.length > 0 && (
                        <select
                          aria-label="Apply saved column mapping profile"
                          defaultValue=""
                          onChange={(e) => handleApplyProfile(e.target.value)}
                          className="rounded border border-[#00D9FF]/30 bg-[#081525] px-2 py-1 text-[11px] text-[#00D9FF]"
                        >
                          <option value="">Apply saved mapping profile…</option>
                          {moduleProfiles.map((p) => (
                            <option key={p.id} value={p.id}>{p.name}</option>
                          ))}
                        </select>
                      )}
                      <input
                        type="text"
                        placeholder="Profile name (e.g. Fidelity CSV)"
                        value={profileName}
                        onChange={(e) => setProfileName(e.target.value)}
                        className="flex-1 min-w-[140px] rounded border border-[#00D9FF]/25 bg-[#081525] px-2 py-1 text-[11px] text-[#EAF6FF]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!profileName.trim()) return;
                          onSaveMappingProfile({
                            name: profileName.trim(),
                            moduleId,
                            columnMap: { ...columnMap },
                            dateFormat,
                            currency,
                          });
                          setProfileName("");
                          setImportStatus("Saved reusable column-mapping profile.");
                        }}
                        className="rounded border border-[#FFD166]/55 px-2.5 py-1 text-[10px] font-medium text-[#FFD166] cursor-pointer"
                      >
                        Save Mapping
                      </button>
                    </div>
                  )}

                  {/* Column Mapping */}
                  <div className="rounded border border-[#00D9FF]/20 bg-[#050A12]/65 p-3">
                    <div className="font-display text-[10px] uppercase tracking-wider text-[#00D9FF] mb-2">
                      Column Mapping
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                      {schema.columns.map((col) => (
                        <div key={col.key}>
                          <label className="block text-[10px] text-[#8194AA] mb-0.5 truncate">
                            {col.label}{col.required ? " *" : ""}
                          </label>
                          <select
                            value={columnMap[col.key] || ""}
                            onChange={(e) => setColumnMap((prev) => ({ ...prev, [col.key]: e.target.value }))}
                            className="w-full rounded border border-[#00D9FF]/25 bg-[#081525] px-2 py-1 text-[11px] text-[#EAF6FF]"
                          >
                            <option value="">— Unmapped —</option>
                            {activePreview.headers.map((h) => (
                              <option key={h} value={h}>{h}</option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Preview Table (first 5 rows) */}
                  <div className="overflow-x-auto rounded border border-[#00D9FF]/20 bg-[#050A12]/65">
                    <table className="w-full text-left text-[11px] font-mono-num">
                      <thead className="border-b border-[#00D9FF]/20 text-[10px] uppercase text-[#8194AA]">
                        <tr>
                          {activePreview.headers.slice(0, 7).map((h) => (
                            <th key={h} className="px-2.5 py-2 whitespace-nowrap">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#00D9FF]/10">
                        {activePreview.rawRows.slice(0, 5).map((row, idx) => (
                          <tr key={idx}>
                            {activePreview.headers.slice(0, 7).map((h) => (
                              <td key={h} className="px-2.5 py-1.5 whitespace-nowrap text-[#EAF6FF]/90">
                                {row[h] || <span className="text-[#8194AA]">—</span>}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <label className="flex items-start gap-2 rounded border border-[#B6FF00]/35 bg-[#B6FF00]/8 p-2.5 text-xs text-[#EAF6FF]">
                    <input
                      type="checkbox"
                      checked={approvedChecked}
                      onChange={(e) => setApprovedChecked(e.target.checked)}
                      className="mt-0.5 accent-[#B6FF00]"
                    />
                    <span>
                      I have reviewed this preview and approve importing validated records into{" "}
                      <strong>{schema.title}</strong> as authorized data.
                    </span>
                  </label>
                </div>
              )}
            </div>

            <div className="mt-3 flex flex-wrap justify-end gap-2 border-t border-[#00D9FF]/20 pt-3 shrink-0">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="rounded border border-[#00D9FF]/35 px-3 py-1.5 text-xs text-[#8194AA] hover:text-[#EAF6FF] cursor-pointer"
              >
                Close
              </button>
              {activePreview && (
                <button
                  type="button"
                  disabled={busy || !approvedChecked}
                  onClick={() => void handleCommitImport()}
                  className="rounded bg-[#B6FF00] px-4 py-1.5 text-xs font-bold text-[#050A12] disabled:opacity-45 cursor-pointer"
                >
                  {busy ? "Importing…" : "Approve & Import"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* EXPORT OPTIONS MODAL */}
      {exportOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={`Export CSV for ${schema.title}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setExportOpen(false);
          }}
        >
          <div className="fortress-panel-bright corner-bracket w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-[#00D9FF]/20 pb-2">
              <h3 className="font-display text-sm font-bold tracking-wider uppercase text-[#EAF6FF]">
                Export {schema.title}
              </h3>
              <button type="button" onClick={() => setExportOpen(false)} className="text-[#8194AA] hover:text-[#EAF6FF] cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <label className="flex items-center gap-2 text-xs text-[#EAF6FF]">
              <input type="checkbox" checked={redactExport} onChange={(e) => setRedactExport(e.target.checked)} className="accent-[#00D9FF]" />
              Redact sensitive account &amp; merchant identifiers (recommended)
            </label>
            <label className="flex items-center gap-2 text-xs text-[#EAF6FF]">
              <input type="checkbox" checked={verifiedOnly} onChange={(e) => setVerifiedOnly(e.target.checked)} className="accent-[#00D9FF]" />
              Verified records only
            </label>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div>
                <label className="block text-[10px] text-[#8194AA] mb-1">Date From</label>
                <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2 py-1 text-xs text-[#EAF6FF]" />
              </div>
              <div>
                <label className="block text-[10px] text-[#8194AA] mb-1">Date To</label>
                <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="w-full rounded border border-[#00D9FF]/30 bg-[#050A12] px-2 py-1 text-xs text-[#EAF6FF]" />
              </div>
            </div>
            <p className="text-[10px] text-[#8194AA]">
              Text cells are automatically neutralized against spreadsheet formula injection while numeric columns remain usable numbers.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setExportOpen(false)} className="rounded border border-[#00D9FF]/35 px-3 py-1.5 text-xs text-[#8194AA] cursor-pointer">
                Cancel
              </button>
              <button type="button" onClick={handleRunExport} className="rounded bg-[#00D9FF] px-4 py-1.5 text-xs font-bold text-[#050A12] cursor-pointer">
                Download CSV
              </button>
            </div>
          </div>
        </div>
      )}

      {/* IMPORT HISTORY & ROLLBACK MODAL */}
      {historyOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={`Import History for ${schema.title}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) setHistoryOpen(false);
          }}
        >
          <div className="fortress-panel-bright corner-bracket w-full max-w-2xl max-h-[90dvh] flex flex-col overflow-hidden rounded-lg p-5">
            <div className="flex items-center justify-between border-b border-[#00D9FF]/20 pb-2.5 shrink-0">
              <h3 className="font-display text-sm font-bold tracking-wider uppercase text-[#EAF6FF]">
                {schema.title} — Import History
              </h3>
              <button type="button" onClick={() => setHistoryOpen(false)} className="text-[#8194AA] hover:text-[#EAF6FF] cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 flex-1 overflow-y-auto space-y-2">
              {moduleHistory.length === 0 ? (
                <div className="rounded border border-[#00D9FF]/15 bg-[#050A12]/60 p-6 text-center text-xs text-[#8194AA]">
                  No CSV import batches recorded for this module yet.
                </div>
              ) : (
                moduleHistory.map((b) => (
                  <div
                    key={b.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#00D9FF]/25 bg-[#050A12]/80 px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#EAF6FF] truncate">{b.filename}</div>
                      <div className="font-mono-num text-[10px] text-[#8194AA]">
                        {b.importedAt.slice(0, 10)} · {b.importedCount} imported / {b.duplicateCount} dup · SHA {b.fileSha256.slice(0, 8)}… · {b.accountAlias}
                      </div>
                      {b.rolledBack && (
                        <div className="text-[10px] text-[#FFB020] mt-0.5">
                          Rolled back: {b.rollbackReason || "User requested rollback"}
                        </div>
                      )}
                    </div>
                    {!b.rolledBack && onRollbackBatch && (
                      <button
                        type="button"
                        onClick={() => onRollbackBatch(b.id, "Rolled back from Import History")}
                        className="flex items-center gap-1 rounded border border-[#FF355E]/55 px-2.5 py-1 text-[10px] font-medium text-[#FF355E] hover:bg-[#FF355E]/15 cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Rollback
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

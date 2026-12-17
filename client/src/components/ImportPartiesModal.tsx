import React, { useState } from "react";
import {
  FileSpreadsheet,
  Download,
  Upload,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Loader2,
} from "lucide-react";
import { api } from "@/lib/api";
import {
  downloadSamplePartyTemplate,
  parseAndValidatePartiesExcel,
  downloadPartyErrorReport,
  type PartyImportKind,
  type ValidatedPartyRow,
} from "@/lib/partyExcel";
import { Button, Dialog, Badge } from "@/components/ui";

interface ImportPartiesModalProps {
  open: boolean;
  onClose: () => void;
  kind: PartyImportKind;
  existingRecords: any[];
  onImported: () => Promise<void>;
}

type Step = "UPLOAD" | "PREVIEW" | "CONFIRM" | "RESULT";

export function ImportPartiesModal({
  open,
  onClose,
  kind,
  existingRecords,
  onImported,
}: ImportPartiesModalProps) {
  const [step, setStep] = useState<Step>("UPLOAD");
  const [fileName, setFileName] = useState("");
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [downloadingSample, setDownloadingSample] = useState(false);
  const [error, setError] = useState("");
  const [rows, setRows] = useState<ValidatedPartyRow[]>([]);
  const [summary, setSummary] = useState({
    totalRows: 0,
    validRows: 0,
    invalidRows: 0,
    duplicateRows: 0,
  });
  const [result, setResult] = useState<{
    importedCount: number;
    failedCount: number;
    failedRecords: { rowNumber?: number; name: string; reason: string }[];
  } | null>(null);

  const label = kind === "CUSTOMER" ? "Customers" : "Vendors";
  const singular = kind === "CUSTOMER" ? "Customer" : "Vendor";

  const resetAndClose = () => {
    setStep("UPLOAD");
    setFileName("");
    setError("");
    setRows([]);
    setResult(null);
    onClose();
  };

  const handleDownloadSample = async () => {
    setDownloadingSample(true);
    setError("");
    try {
      await downloadSamplePartyTemplate(kind);
    } catch (err: any) {
      setError(err?.message || "Failed to download sample template.");
    } finally {
      setDownloadingSample(false);
    }
  };

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError("");
    setParsing(true);
    setFileName(file.name);
    try {
      const parsed = await parseAndValidatePartiesExcel(file, kind, existingRecords);
      setRows(parsed.rows);
      setSummary(parsed.summary);
      setStep("PREVIEW");
    } catch (err: any) {
      setError(err?.message || "Failed to parse Excel file.");
    } finally {
      setParsing(false);
    }
  };

  const handleConfirmImport = async () => {
    const valid = rows
      .filter((r) => r.status === "VALID")
      .map((r) => ({ rowNumber: r.rowNumber, ...r.data }));
    if (valid.length === 0) {
      setError(`No valid ${label.toLowerCase()} to import.`);
      return;
    }
    setImporting(true);
    setError("");
    try {
      const url = kind === "CUSTOMER" ? "/customers/import" : "/vendors/import";
      const bodyKey = kind === "CUSTOMER" ? "customers" : "vendors";
      const res = await api<any>(url, {
        method: "POST",
        body: JSON.stringify({ fileName, [bodyKey]: valid }),
      });
      setResult(res);
      await onImported();
      setStep("RESULT");
    } catch (err: any) {
      setError(err?.message || `Failed to import ${label.toLowerCase()}.`);
    } finally {
      setImporting(false);
    }
  };

  return (
    <Dialog open={open} onClose={resetAndClose} title={`Import ${label}`} maxWidth="max-w-4xl">
      <div className="space-y-4">
        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {step === "UPLOAD" && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 text-xs text-slate-700 space-y-2">
              <div className="flex items-center gap-2 font-semibold text-slate-900">
                <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                <span>Bulk {singular} Import Instructions</span>
              </div>
              <ul className="list-disc pl-5 space-y-1 text-slate-600">
                <li>
                  Download Sample Excel Template (
                  <code>
                    {kind === "CUSTOMER" ? "sample_import_customers.xlsx" : "sample_import_vendors.xlsx"}
                  </code>
                  ).
                </li>
                <li>Upload your completed Excel file (<code>.xlsx</code> or <code>.xls</code>).</li>
                <li>
                  Required field: <strong className="text-rose-700">{singular} Name</strong>. Mobile,
                  Email, GSTIN, PAN, Address, Credit Limit &amp; Opening Balance are optional.
                </li>
              </ul>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-slate-300 bg-white p-5">
              <div>
                <p className="text-sm font-semibold text-slate-800">Step 1: Download Sample Template</p>
                <p className="text-xs text-slate-500">19-column Excel template with formatting &amp; guide.</p>
              </div>
              <Button type="button" variant="outline" onClick={handleDownloadSample} disabled={downloadingSample}>
                {downloadingSample ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4 text-indigo-600" />}
                Download Sample Excel
              </Button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-indigo-300 bg-indigo-50/40 p-5">
              <div>
                <p className="text-sm font-semibold text-slate-800">Step 2: Upload Completed Excel File</p>
                <p className="text-xs text-slate-500">Validates GSTIN, PAN, email, mobile &amp; duplicates before saving.</p>
              </div>
              <label className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer shadow-xs">
                {parsing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                {parsing ? "Validating..." : "Upload Excel File"}
                <input type="file" accept=".xlsx,.xls" className="hidden" disabled={parsing} onChange={handleFileSelect} />
              </label>
            </div>

            <div className="flex justify-end border-t border-slate-200 pt-3">
              <Button type="button" variant="outline" onClick={resetAndClose}>Close</Button>
            </div>
          </div>
        )}

        {step === "PREVIEW" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-600">File: <strong>{fileName}</strong></p>
              {(summary.invalidRows > 0 || summary.duplicateRows > 0) && (
                <Button type="button" size="sm" variant="outline" onClick={() => downloadPartyErrorReport(rows, kind)}>
                  <Download className="h-3.5 w-3.5 text-rose-600" /> Download Error Report
                </Button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-[11px] text-slate-500">Total Rows</p>
                <p className="text-lg font-bold text-slate-900">{summary.totalRows}</p>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3">
                <p className="text-[11px] text-emerald-700">Valid Rows</p>
                <p className="text-lg font-bold text-emerald-800">{summary.validRows}</p>
              </div>
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-3">
                <p className="text-[11px] text-rose-700">Invalid Rows</p>
                <p className="text-lg font-bold text-rose-800">{summary.invalidRows}</p>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                <p className="text-[11px] text-amber-700">Duplicates</p>
                <p className="text-lg font-bold text-amber-800">{summary.duplicateRows}</p>
              </div>
            </div>

            {(summary.invalidRows > 0 || summary.duplicateRows > 0) && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  {summary.invalidRows + summary.duplicateRows} row(s) have errors or duplicates and
                  will not be imported. Existing {label.toLowerCase()} will never be overwritten.
                </span>
              </div>
            )}

            <div className="max-h-72 overflow-auto rounded-lg border border-slate-200">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-slate-100 text-[11px] font-semibold uppercase text-slate-600">
                  <tr>
                    <th className="border-b border-slate-200 px-3 py-2">Row</th>
                    <th className="border-b border-slate-200 px-3 py-2">Status</th>
                    <th className="border-b border-slate-200 px-3 py-2">Name</th>
                    <th className="border-b border-slate-200 px-3 py-2">Mobile</th>
                    <th className="border-b border-slate-200 px-3 py-2">GSTIN</th>
                    <th className="border-b border-slate-200 px-3 py-2">Validation Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {rows.map((r) => (
                    <tr key={r.rowNumber}>
                      <td className="px-3 py-2 font-mono text-slate-500">#{r.rowNumber}</td>
                      <td className="px-3 py-2">
                        {r.status === "VALID" ? (
                          <Badge variant="success">Valid</Badge>
                        ) : r.status === "DUPLICATE" ? (
                          <Badge variant="warning">Duplicate</Badge>
                        ) : (
                          <Badge variant="danger">Invalid</Badge>
                        )}
                      </td>
                      <td className="px-3 py-2 font-medium text-slate-800">{r.data.name || "-"}</td>
                      <td className="px-3 py-2">{r.data.phone || "-"}</td>
                      <td className="px-3 py-2 font-mono text-[11px]">{r.data.gstin || "-"}</td>
                      <td className="px-3 py-2 text-rose-700">
                        {r.errors.length ? r.errors.join("; ") : <span className="text-emerald-700">Ready</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-between border-t border-slate-200 pt-3">
              <Button type="button" variant="outline" onClick={() => setStep("UPLOAD")}>Back</Button>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={resetAndClose}>Cancel</Button>
                <Button type="button" disabled={summary.validRows === 0} onClick={() => setStep("CONFIRM")}>
                  Continue ({summary.validRows} Valid)
                </Button>
              </div>
            </div>
          </div>
        )}

        {step === "CONFIRM" && (
          <div className="space-y-4">
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-5 space-y-2">
              <h4 className="text-sm font-bold text-slate-900">Confirm {singular} Import</h4>
              <p className="text-xs text-slate-700">
                Ready to import <strong>{summary.validRows}</strong> {label.toLowerCase()} into your organization.
              </p>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
              <Button type="button" variant="outline" onClick={() => setStep("PREVIEW")} disabled={importing}>
                Cancel
              </Button>
              <Button type="button" onClick={handleConfirmImport} disabled={importing}>
                {importing ? <><Loader2 className="h-4 w-4 animate-spin" /> Importing...</> : <><CheckCircle2 className="h-4 w-4" /> Confirm Import</>}
              </Button>
            </div>
          </div>
        )}

        {step === "RESULT" && result && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
              <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-600 shrink-0" />
              <div className="text-xs text-emerald-900">
                <p className="text-sm font-bold">
                  Import Complete: {result.importedCount} {label.toLowerCase()} imported
                </p>
                <p>All records have been saved and logged in the audit trail.</p>
              </div>
            </div>
            <div className="flex justify-end border-t border-slate-200 pt-3">
              <Button type="button" onClick={resetAndClose}>Close</Button>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}

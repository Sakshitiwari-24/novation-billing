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
import { formatINR } from "@/lib/format";
import {
  downloadSampleInventoryTemplate,
  parseAndValidateInventoryExcel,
  type ImportValidationResult,
} from "@/lib/inventoryExcel";
import { Button, Dialog, Badge } from "@/components/ui";

interface ImportItemsModalProps {
  open: boolean;
  onClose: () => void;
  existingItems: any[];
  onImported: () => Promise<void>;
}

type Step = "UPLOAD" | "PREVIEW" | "CONFIRM" | "RESULT";

export function ImportItemsModal({
  open,
  onClose,
  existingItems,
  onImported,
}: ImportItemsModalProps) {
  const [step, setStep] = useState<Step>("UPLOAD");
  const [fileName, setFileName] = useState("");
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [downloadingSample, setDownloadingSample] = useState(false);
  const [error, setError] = useState("");
  const [validation, setValidation] = useState<ImportValidationResult | null>(null);
  const [importResult, setImportResult] = useState<{
    importedCount: number;
    failedCount: number;
    failedRecords: { rowNumber?: number; name: string; reason: string }[];
  } | null>(null);

  const resetAndClose = () => {
    setStep("UPLOAD");
    setFileName("");
    setError("");
    setValidation(null);
    setImportResult(null);
    onClose();
  };

  const handleDownloadSample = async () => {
    setDownloadingSample(true);
    setError("");
    try {
      await downloadSampleInventoryTemplate();
    } catch (err: any) {
      setError(err?.message || "Failed to generate sample Excel template.");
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
      const parsed = await parseAndValidateInventoryExcel(file, existingItems);
      setValidation(parsed);
      setStep("PREVIEW");
    } catch (err: any) {
      setError(err?.message || "Failed to read Excel file.");
    } finally {
      setParsing(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!validation) return;
    const validPayload = validation.rows
      .filter((r) => r.status === "VALID")
      .map((r) => ({ rowNumber: r.rowNumber, ...r.data }));

    if (validPayload.length === 0) {
      setError("No valid rows available to import.");
      return;
    }

    setImporting(true);
    setError("");
    try {
      const res = await api<{
        importedCount: number;
        failedCount: number;
        failedRecords: { rowNumber?: number; name: string; reason: string }[];
      }>("/inventory/items/import", {
        method: "POST",
        body: JSON.stringify({ fileName, items: validPayload }),
      });
      setImportResult(res);
      await onImported();
      setStep("RESULT");
    } catch (err: any) {
      setError(err?.message || "Failed to import inventory items.");
    } finally {
      setImporting(false);
    }
  };

  const validCount = validation?.summary.validRows ?? 0;
  const invalidCount = validation?.summary.invalidRows ?? 0;
  const duplicateCount = validation?.summary.duplicateRows ?? 0;

  return (
    <Dialog open={open} onClose={resetAndClose} title="Import Items" maxWidth="max-w-4xl">
      <div className="space-y-4">
        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* STEP 1: UPLOAD */}
        {step === "UPLOAD" && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 text-xs text-slate-700 space-y-2">
              <div className="flex items-center gap-2 font-semibold text-slate-900">
                <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                <span>Bulk Product Import Instructions</span>
              </div>
              <ul className="list-disc pl-5 space-y-1 text-slate-600">
                <li>Download Sample Excel Template (<code className="text-slate-800">sample_import_items.xlsx</code>).</li>
                <li>Upload your completed Excel file (<code className="text-slate-800">.xlsx</code> or <code className="text-slate-800">.xls</code>).</li>
                <li>
                  Required fields: <strong className="text-rose-700">Name</strong>,{" "}
                  <strong className="text-rose-700">Unit</strong>, and{" "}
                  <strong className="text-rose-700">Sell Price</strong>.
                </li>
                <li>Other fields (Category, Brand, Product Code, Stock, GST, HSN, MRP, etc.) are optional.</li>
              </ul>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-slate-300 bg-white p-6">
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-800">
                  Step 1: Get the formatted Excel template
                </p>
                <p className="text-xs text-slate-500">
                  Includes highlighted mandatory headers, sample row, and an Instructions sheet.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={handleDownloadSample}
                disabled={downloadingSample}
              >
                {downloadingSample ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4 text-indigo-600" />
                )}
                Download Sample
              </Button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-indigo-300 bg-indigo-50/40 p-6">
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-800">
                  Step 2: Upload completed Excel file
                </p>
                <p className="text-xs text-slate-500">
                  All rows will be validated and previewed before anything is saved.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer shadow-xs">
                {parsing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="h-4 w-4" />
                )}
                {parsing ? "Processing File..." : "Upload Excel File"}
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  className="hidden"
                  disabled={parsing}
                  onChange={handleFileSelect}
                />
              </label>
            </div>

            <div className="flex justify-end border-t border-slate-200 pt-3">
              <Button type="button" variant="outline" onClick={resetAndClose}>
                Close
              </Button>
            </div>
          </div>
        )}

        {/* STEP 2: PREVIEW & VALIDATION SUMMARY */}
        {step === "PREVIEW" && validation && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-600">
                File: <strong className="text-slate-900">{fileName}</strong>
              </p>
              <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer">
                <Upload className="h-3.5 w-3.5" /> Choose Different File
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  className="hidden"
                  onChange={handleFileSelect}
                />
              </label>
            </div>

            {/* Validation Summary */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-[11px] font-medium text-slate-500">Total Rows</p>
                <p className="text-lg font-bold text-slate-900">{validation.summary.totalRows}</p>
              </div>
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3">
                <p className="text-[11px] font-medium text-emerald-700">Valid Rows</p>
                <p className="text-lg font-bold text-emerald-800">{validCount}</p>
              </div>
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-3">
                <p className="text-[11px] font-medium text-rose-700">Invalid Rows</p>
                <p className="text-lg font-bold text-rose-800">{invalidCount}</p>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
                <p className="text-[11px] font-medium text-amber-700">Duplicate Products</p>
                <p className="text-lg font-bold text-amber-800">{duplicateCount}</p>
              </div>
            </div>

            {(invalidCount > 0 || duplicateCount > 0) && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  {invalidCount + duplicateCount} row(s) have validation or duplicate errors. You can
                  fix them in your Excel file and re-upload, or proceed to import only the{" "}
                  <strong>{validCount}</strong> valid row(s).
                </span>
              </div>
            )}

            {/* Preview Table */}
            <div className="max-h-72 overflow-auto rounded-lg border border-slate-200">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-slate-100 text-[11px] font-semibold uppercase text-slate-600">
                  <tr>
                    <th className="border-b border-slate-200 px-3 py-2">Row</th>
                    <th className="border-b border-slate-200 px-3 py-2">Status</th>
                    <th className="border-b border-slate-200 px-3 py-2">Name</th>
                    <th className="border-b border-slate-200 px-3 py-2">Unit</th>
                    <th className="border-b border-slate-200 px-3 py-2">Sell Price</th>
                    <th className="border-b border-slate-200 px-3 py-2">Product Code</th>
                    <th className="border-b border-slate-200 px-3 py-2">Stock</th>
                    <th className="border-b border-slate-200 px-3 py-2">Validation Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {validation.rows.map((r) => (
                    <tr
                      key={r.rowNumber}
                      className={
                        r.status === "INVALID"
                          ? "bg-rose-50/40"
                          : r.status === "DUPLICATE"
                            ? "bg-amber-50/40"
                            : ""
                      }
                    >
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
                      <td className="px-3 py-2">{r.data.unit || "-"}</td>
                      <td className="px-3 py-2">{formatINR(r.data.sellPrice)}</td>
                      <td className="px-3 py-2 font-mono text-[11px]">{r.data.productCode || "-"}</td>
                      <td className="px-3 py-2">{r.data.stock}</td>
                      <td className="px-3 py-2 text-rose-700">
                        {r.errors.length ? r.errors.join("; ") : <span className="text-emerald-700">Ready</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap justify-between gap-2 border-t border-slate-200 pt-3">
              <Button type="button" variant="outline" onClick={() => setStep("UPLOAD")}>
                Back
              </Button>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={resetAndClose}>
                  Close
                </Button>
                <Button
                  type="button"
                  disabled={validCount === 0}
                  onClick={() => setStep("CONFIRM")}
                >
                  Continue ({validCount} Valid)
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 3: CONFIRMATION */}
        {step === "CONFIRM" && validation && (
          <div className="space-y-4">
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-5 space-y-2">
              <h4 className="text-sm font-bold text-slate-900">Confirm Bulk Import</h4>
              <p className="text-xs text-slate-700">
                You are about to import <strong>{validCount}</strong> new product(s) into your
                inventory from <strong>{fileName}</strong>.
              </p>
              {(invalidCount > 0 || duplicateCount > 0) && (
                <p className="text-xs text-amber-800">
                  Note: <strong>{invalidCount}</strong> invalid row(s) and{" "}
                  <strong>{duplicateCount}</strong> duplicate product(s) will not be imported and
                  existing inventory items will not be overwritten.
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => setStep("PREVIEW")}
                disabled={importing}
              >
                Cancel
              </Button>
              <Button type="button" onClick={handleConfirmImport} disabled={importing}>
                {importing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Importing...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4" /> Confirm Import
                  </>
                )}
              </Button>
            </div>
          </div>
        )}

        {/* STEP 4: RESULT SUMMARY */}
        {step === "RESULT" && importResult && (
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
              <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-600 shrink-0" />
              <div className="space-y-1 text-xs text-emerald-900">
                <p className="text-sm font-bold">
                  Import Complete: {importResult.importedCount} product(s) imported
                </p>
                <p>
                  All imported items and opening stock movements have been saved and logged in the
                  audit trail.
                </p>
              </div>
            </div>

            {importResult.failedCount > 0 && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 space-y-2">
                <p className="text-xs font-semibold text-rose-800">
                  Failed Records ({importResult.failedCount}):
                </p>
                <ul className="list-disc pl-5 text-xs text-rose-700 space-y-1">
                  {importResult.failedRecords.map((f, idx) => (
                    <li key={idx}>
                      {f.rowNumber ? `Row #${f.rowNumber} ` : ""}
                      <strong>{f.name}</strong>: {f.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="flex justify-end border-t border-slate-200 pt-3">
              <Button type="button" onClick={resetAndClose}>
                Close
              </Button>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}

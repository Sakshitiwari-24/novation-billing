import React, { useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { formatDate, formatINR } from "@/lib/format";
import { Button, Card, Input } from "@/components/ui";

export type GstViewId = "GSTR_1" | "GSTR_2" | "GST_SUMMARY";

interface GstReportViewProps {
  activeId: GstViewId;
  onSelectView: (id: GstViewId) => void;
  data: any;
}

export function GstReportView({ activeId, onSelectView, data }: GstReportViewProps) {
  const [search, setSearch] = useState("");
  const [regFilter, setRegFilter] = useState<"ALL" | "B2B" | "B2C">("ALL");

  const gstr1Rows: any[] = data?.gstr1?.records || [];
  const gstr2Rows: any[] = data?.gstr2?.records || [];
  const hsnRows: any[] = data?.gstr1?.hsnSummary || [];

  const filteredRows = useMemo(() => {
    const source = activeId === "GSTR_1" ? gstr1Rows : gstr2Rows;
    const q = search.trim().toLowerCase();
    return source.filter((r) => {
      const hasGst = Boolean(r.gstNumber && r.gstNumber !== "-");
      if (regFilter === "B2B" && !hasGst) return false;
      if (regFilter === "B2C" && hasGst) return false;
      if (!q) return true;
      const party = (r.customerName || r.supplierName || "").toLowerCase();
      return (
        String(r.invoiceNo || "").toLowerCase().includes(q) ||
        party.includes(q) ||
        String(r.gstNumber || "").toLowerCase().includes(q)
      );
    });
  }, [activeId, gstr1Rows, gstr2Rows, search, regFilter]);

  const totals = useMemo(() => {
    return filteredRows.reduce(
      (acc, r) => ({
        taxable: acc.taxable + Number(r.taxableAmount || 0),
        discount: acc.discount + Number(r.discountAmount || 0),
        gst: acc.gst + Number(r.gstAmount || 0),
        cgst: acc.cgst + Number(r.cgstAmount || 0),
        sgst: acc.sgst + Number(r.sgstAmount || 0),
        igst: acc.igst + Number(r.igstAmount || 0),
        roundOff: acc.roundOff + Number(r.roundOff || 0),
        total: acc.total + Number(r.invoiceTotal || 0),
      }),
      { taxable: 0, discount: 0, gst: 0, cgst: 0, sgst: 0, igst: 0, roundOff: 0, total: 0 }
    );
  }, [filteredRows]);

  const hsnTotals = useMemo(() => {
    return hsnRows.reduce(
      (acc, h) => ({
        qty: acc.qty + Number(h.qty || 0),
        taxable: acc.taxable + Number(h.taxableValue || 0),
        cgst: acc.cgst + Number(h.cgst || 0),
        sgst: acc.sgst + Number(h.sgst || 0),
        igst: acc.igst + Number(h.igst || 0),
        totalTax: acc.totalTax + Number(h.totalTax || 0),
      }),
      { qty: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, totalTax: 0 }
    );
  }, [hsnRows]);

  return (
    <div className="space-y-4">
      {/* Quick GST Sub-module Switcher */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200/80 bg-white px-4 py-2.5 shadow-2xs no-print">
        <span className="text-xs font-semibold text-slate-500 mr-1">GST Register:</span>
        <Button
          size="sm"
          variant={activeId === "GSTR_1" ? "primary" : "outline"}
          onClick={() => onSelectView("GSTR_1")}
        >
          GSTR-1 (Outward Sales)
        </Button>
        <Button
          size="sm"
          variant={activeId === "GSTR_2" ? "primary" : "outline"}
          onClick={() => onSelectView("GSTR_2")}
        >
          GSTR-2 (Inward Purchases)
        </Button>
        <Button
          size="sm"
          variant={activeId === "GST_SUMMARY" ? "primary" : "outline"}
          onClick={() => onSelectView("GST_SUMMARY")}
        >
          GSTR-1 &amp; ITC / HSN Summary
        </Button>
      </div>

      {/* ==================== GSTR-1 & GSTR-2 ==================== */}
      {(activeId === "GSTR_1" || activeId === "GSTR_2") && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="border-t-2 border-t-slate-700 p-4">
              <p className="text-xs font-medium text-slate-500">
                {activeId === "GSTR_1" ? "Outward Invoices" : "Inward Purchase Bills"}
              </p>
              <p className="mt-1 text-xl font-bold text-slate-900">{filteredRows.length}</p>
              {activeId === "GSTR_1" ? (
                <p className="mt-0.5 text-[11px] text-slate-500">
                  B2B: {data?.gstr1?.b2bCount || 0} • B2C: {data?.gstr1?.b2cCount || 0}
                </p>
              ) : (
                <p className="mt-0.5 text-[11px] text-slate-500">Active Purchase Bills &amp; GRNs</p>
              )}
            </Card>
            <Card className="border-t-2 border-t-indigo-500 p-4">
              <p className="text-xs font-medium text-slate-500">Taxable Value</p>
              <p className="mt-1 text-xl font-bold text-slate-900">{formatINR(totals.taxable)}</p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Discount: {formatINR(totals.discount)}
              </p>
            </Card>
            <Card className="border-t-2 border-t-amber-500 p-4">
              <p className="text-xs font-medium text-slate-500">
                {activeId === "GSTR_1" ? "Total Output GST" : "Total Input Tax Credit (GST)"}
              </p>
              <p className="mt-1 text-xl font-bold text-indigo-700">{formatINR(totals.gst)}</p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                CGST {formatINR(totals.cgst)} • SGST {formatINR(totals.sgst)} • IGST{" "}
                {formatINR(totals.igst)}
              </p>
            </Card>
            <Card className="border-t-2 border-t-emerald-600 p-4">
              <p className="text-xs font-medium text-slate-500">
                {activeId === "GSTR_1" ? "Total Invoice Value" : "Total Purchase Value"}
              </p>
              <p className="mt-1 text-xl font-bold text-emerald-700">{formatINR(totals.total)}</p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Round Off: {formatINR(totals.roundOff)}
              </p>
            </Card>
          </div>

          <Card className="overflow-hidden border border-slate-200 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/90 px-4 py-3">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-slate-800">
                  {activeId === "GSTR_1" ? "GSTR-1 Sales Register" : "GSTR-2 Purchase Register"}
                </h3>
                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 border border-indigo-100">
                  {filteredRows.length} records
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 no-print">
                <div className="flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] font-semibold">
                  {(["ALL", "B2B", "B2C"] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setRegFilter(f)}
                      className={`rounded-md px-2.5 py-1 transition-colors cursor-pointer ${
                        regFilter === f
                          ? "bg-indigo-600 text-white"
                          : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {f === "ALL" ? "All" : f === "B2B" ? "B2B (GSTIN)" : "B2C"}
                    </button>
                  ))}
                </div>
                <div className="relative w-56">
                  <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                  <Input
                    placeholder="Search invoice, party, GSTIN..."
                    className="h-8 pl-8 pr-7 text-xs bg-white"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch("")}
                      className="absolute right-2 top-2 text-slate-400 hover:text-slate-700"
                      aria-label="Clear search"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100/90 text-[11px] font-bold uppercase tracking-wide text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2.5">#</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Invoice No.</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">
                      {activeId === "GSTR_1" ? "Sales Date" : "Purchase Date"}
                    </th>
                    <th className="px-3 py-2.5 whitespace-nowrap">
                      {activeId === "GSTR_1" ? "Customer Name" : "Supplier Name"}
                    </th>
                    <th className="px-3 py-2.5 whitespace-nowrap">GST Number</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Taxable Amt</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Discount</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">GST</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">CGST</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">SGST</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">IGST</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Round Off</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap">Invoice Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {filteredRows.map((r, idx) => (
                    <tr key={r.id || idx} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-3 py-2.5 text-slate-400">{idx + 1}</td>
                      <td className="px-3 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                        {r.invoiceNo}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 whitespace-nowrap">
                        {formatDate(activeId === "GSTR_1" ? r.salesDate : r.purchaseDate)}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-slate-800 whitespace-nowrap">
                        {activeId === "GSTR_1" ? r.customerName : r.supplierName}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {r.gstNumber || "-"}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        {formatINR(r.taxableAmount)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-600 whitespace-nowrap">
                        {formatINR(r.discountAmount)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-medium text-indigo-700 whitespace-nowrap">
                        {formatINR(r.gstAmount)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-600 whitespace-nowrap">
                        {formatINR(r.cgstAmount)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-600 whitespace-nowrap">
                        {formatINR(r.sgstAmount)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-600 whitespace-nowrap">
                        {formatINR(r.igstAmount)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-500 whitespace-nowrap">
                        {formatINR(r.roundOff)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold text-slate-900 whitespace-nowrap">
                        {formatINR(r.invoiceTotal)}
                      </td>
                    </tr>
                  ))}
                  {filteredRows.length === 0 && (
                    <tr>
                      <td colSpan={13} className="px-4 py-8 text-center text-slate-400">
                        No GST records found for the selected filter.
                      </td>
                    </tr>
                  )}
                </tbody>
                {filteredRows.length > 0 && (
                  <tfoot className="bg-slate-50 font-bold text-slate-900 border-t-2 border-slate-200">
                    <tr>
                      <td colSpan={5} className="px-3 py-2.5 text-right uppercase text-[11px] text-slate-600">
                        Totals ({filteredRows.length} records)
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">{formatINR(totals.taxable)}</td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">{formatINR(totals.discount)}</td>
                      <td className="px-3 py-2.5 text-right text-indigo-700 whitespace-nowrap">{formatINR(totals.gst)}</td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">{formatINR(totals.cgst)}</td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">{formatINR(totals.sgst)}</td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">{formatINR(totals.igst)}</td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">{formatINR(totals.roundOff)}</td>
                      <td className="px-3 py-2.5 text-right text-emerald-700 whitespace-nowrap">{formatINR(totals.total)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </Card>
        </>
      )}

      {/* ==================== GSTR-1 & ITC / HSN SUMMARY ==================== */}
      {activeId === "GST_SUMMARY" && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card className="border-t-2 border-t-amber-500 p-4">
              <p className="text-xs font-medium text-slate-500">Output GST (Sales)</p>
              <p className="mt-1 text-xl font-bold text-slate-900">
                {formatINR(data?.gstr1?.outputTax)}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                CGST {formatINR(data?.gstr1?.outputCgst)} • SGST {formatINR(data?.gstr1?.outputSgst)} • IGST{" "}
                {formatINR(data?.gstr1?.outputIgst)}
              </p>
            </Card>
            <Card className="border-t-2 border-t-emerald-600 p-4">
              <p className="text-xs font-medium text-slate-500">Input Tax Credit (Purchases)</p>
              <p className="mt-1 text-xl font-bold text-emerald-700">
                {formatINR(data?.itc?.inputTaxCredit)}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                From {data?.itc?.purchaseCount || 0} purchase bills
              </p>
            </Card>
            <Card className="border-t-2 border-t-indigo-600 p-4">
              <p className="text-xs font-medium text-slate-500">Net GST Payable</p>
              <p
                className={`mt-1 text-xl font-bold ${
                  (data?.itc?.netGstPayable || 0) >= 0 ? "text-indigo-700" : "text-emerald-700"
                }`}
              >
                {formatINR(data?.itc?.netGstPayable)}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">Output GST minus Input Tax Credit</p>
            </Card>
          </div>

          <Card className="overflow-hidden border border-slate-200 shadow-2xs">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/90 px-4 py-3">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-slate-800">HSN / SAC Summary Table</h3>
                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 border border-indigo-100">
                  {hsnRows.length} HSN codes
                </span>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100/90 text-[11px] font-bold uppercase tracking-wide text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5">#</th>
                    <th className="px-4 py-2.5">HSN / SAC</th>
                    <th className="px-4 py-2.5 text-right">Total Qty</th>
                    <th className="px-4 py-2.5 text-right">Taxable Value</th>
                    <th className="px-4 py-2.5 text-right">CGST</th>
                    <th className="px-4 py-2.5 text-right">SGST</th>
                    <th className="px-4 py-2.5 text-right">IGST</th>
                    <th className="px-4 py-2.5 text-right">Total Tax</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {hsnRows.map((h, idx) => (
                    <tr key={h.hsnCode || idx} className="hover:bg-slate-50/80">
                      <td className="px-4 py-2.5 text-slate-400">{idx + 1}</td>
                      <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">
                        {h.hsnCode}
                      </td>
                      <td className="px-4 py-2.5 text-right">{h.qty}</td>
                      <td className="px-4 py-2.5 text-right">{formatINR(h.taxableValue)}</td>
                      <td className="px-4 py-2.5 text-right">{formatINR(h.cgst)}</td>
                      <td className="px-4 py-2.5 text-right">{formatINR(h.sgst)}</td>
                      <td className="px-4 py-2.5 text-right">{formatINR(h.igst)}</td>
                      <td className="px-4 py-2.5 text-right font-bold text-indigo-700">
                        {formatINR(h.totalTax)}
                      </td>
                    </tr>
                  ))}
                  {hsnRows.length === 0 && (
                    <tr>
                      <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                        No HSN summary data available for this period.
                      </td>
                    </tr>
                  )}
                </tbody>
                {hsnRows.length > 0 && (
                  <tfoot className="bg-slate-50 font-bold text-slate-900 border-t-2 border-slate-200">
                    <tr>
                      <td colSpan={2} className="px-4 py-2.5 text-right uppercase text-[11px] text-slate-600">
                        Totals
                      </td>
                      <td className="px-4 py-2.5 text-right">{hsnTotals.qty}</td>
                      <td className="px-4 py-2.5 text-right">{formatINR(hsnTotals.taxable)}</td>
                      <td className="px-4 py-2.5 text-right">{formatINR(hsnTotals.cgst)}</td>
                      <td className="px-4 py-2.5 text-right">{formatINR(hsnTotals.sgst)}</td>
                      <td className="px-4 py-2.5 text-right">{formatINR(hsnTotals.igst)}</td>
                      <td className="px-4 py-2.5 text-right text-indigo-700">
                        {formatINR(hsnTotals.totalTax)}
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

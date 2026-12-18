import React, { useEffect, useMemo, useState } from "react";
import { Plus, CheckCircle, ArrowLeft, ScanLine, UserPlus, PackagePlus, X } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { formatDate, formatINR } from "@/lib/format";
import { Button, Input, Select, Badge, DataTable, Card } from "@/components/ui";
import {
  ProductItemsTable,
  createEmptyProductRow,
  computeProductRows,
  type ProductItemRow,
} from "@/components/ProductItemsTable";
import { PurchaseOcrModal, type OcrExtractionResult } from "@/components/PurchaseOcrModal";
import type { ColumnDef } from "@tanstack/react-table";

export function PurchasesPage() {
  const { shop } = useAuth();
  const [view, setView] = useState<"LIST" | "CREATE">("LIST");
  const [purchases, setPurchases] = useState<any[]>([]);
  const [vendors, setVendors] = useState<any[]>([]);
  const [items, setItems] = useState<any[]>([]);

  const [purchaseType, setPurchaseType] = useState<"" | "BILL" | "PO" | "GRN" | "DEBIT_NOTE">("");
  const [vendorId, setVendorId] = useState("");
  const [vendorBillNo, setVendorBillNo] = useState("");
  const [discountMode, setDiscountMode] = useState<"RS" | "PCT">("PCT");
  const [rows, setRows] = useState<ProductItemRow[]>([createEmptyProductRow()]);

  const [dueDate, setDueDate] = useState("");
  const [termsTitle, setTermsTitle] = useState("");
  const [termsDetail, setTermsDetail] = useState("");
  const [chargeName, setChargeName] = useState("");
  const [chargeSign, setChargeSign] = useState<"+" | "-">("+");
  const [chargeMode, setChargeMode] = useState<"RS" | "PCT">("PCT");
  const [chargeValue, setChargeValue] = useState<number>(0);
  const [paidAmount, setPaidAmount] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [ocrOpen, setOcrOpen] = useState(false);
  const [ocrContext, setOcrContext] = useState<OcrExtractionResult | null>(null);
  const [creatingVendor, setCreatingVendor] = useState(false);
  const [creatingItemIdx, setCreatingItemIdx] = useState<number | null>(null);

  const applyOcrResult = (res: OcrExtractionResult) => {
    setOcrContext(res);
    setError("");
    setPurchaseType("BILL");
    setVendorId(res.matchedVendor?.id || "");
    setVendorBillNo(res.extracted.header.billNumber || "");
    setDueDate(res.extracted.header.dueDate || "");
    setPaidAmount(Number(res.extracted.totals.paidAmount || 0));

    if (res.extracted.totals.otherCharges && res.extracted.totals.otherCharges > 0) {
      setChargeName("Other Charges");
      setChargeSign("+");
      setChargeMode("RS");
      setChargeValue(Number(res.extracted.totals.otherCharges));
    } else {
      setChargeValue(0);
    }

    const mappedRows: ProductItemRow[] = res.matchedItems.map((m, idx) => {
      const matched = m.matchedItemId ? items.find((it) => it.id === m.matchedItemId) : null;
      return {
        key: `ocr-${Date.now()}-${idx}`,
        itemId: matched?.id || "",
        itemName: matched?.name || m.name || "",
        itemNote: matched ? "" : m.name ? `OCR: ${m.name}` : "",
        barcode: matched?.barcode || "",
        hsnCode: matched?.hsnCode || m.hsnCode || "",
        quantity: Number(m.quantity || 1),
        unitName: matched?.baseUnit || m.unit || "pcs",
        conversionFactor: 1,
        rate: Number(m.rate ?? matched?.purchasePrice ?? 0),
        discountValue: Number(m.discountPct ?? m.discountAmount ?? 0),
        gstRate: Number(m.gstRate ?? matched?.gstRate ?? 18),
        availableUnits: matched?.units || [],
      };
    });

    if (res.matchedItems.some((m) => m.discountAmount && !m.discountPct)) {
      setDiscountMode("RS");
    } else {
      setDiscountMode("PCT");
    }

    setRows(mappedRows.length > 0 ? mappedRows : [createEmptyProductRow()]);
    setView("CREATE");
  };

  const handleQuickCreateVendor = async () => {
    if (!ocrContext?.extracted.vendor.name) return;
    setCreatingVendor(true);
    setError("");
    try {
      const v = ocrContext.extracted.vendor;
      const res = await api<{ vendor: any }>("/vendors", {
        method: "POST",
        body: JSON.stringify({
          name: v.name,
          phone: v.mobile || "0000000000",
          gstin: v.gstin || "",
          pan: v.pan || "",
          registrationType: v.gstin ? "Regular" : "Unregistered",
          address: v.address || "",
          state: v.state || shop?.state || "Maharashtra",
          stateCode: v.gstin ? v.gstin.slice(0, 2) : shop?.stateCode || "27",
        }),
      });
      await load();
      setVendorId(res.vendor.id);
      setOcrContext((prev) =>
        prev
          ? {
              ...prev,
              matchedVendor: {
                id: res.vendor.id,
                name: res.vendor.name,
                reason: "Created from bill",
                confidence: "HIGH",
              },
            }
          : null
      );
    } catch (err: any) {
      setError(err?.message || "Failed to create vendor from OCR details");
    } finally {
      setCreatingVendor(false);
    }
  };

  const handleQuickCreateProduct = async (idx: number) => {
    if (!ocrContext) return;
    const m = ocrContext.matchedItems[idx];
    if (!m?.name) return;
    setCreatingItemIdx(idx);
    setError("");
    try {
      const rate = Number(m.rate || 0);
      const res = await api<{ item: any }>("/inventory/items", {
        method: "POST",
        body: JSON.stringify({
          name: m.name,
          hsnCode: m.hsnCode || "",
          baseUnit: m.unit || "pcs",
          gstRate: Number(m.gstRate ?? 18),
          purchasePrice: rate,
          sellingPrice: rate,
        }),
      });
      await load();
      setRows((prev) =>
        prev.map((r, rIdx) =>
          rIdx === idx
            ? {
                ...r,
                itemId: res.item.id,
                itemName: res.item.name,
                itemNote: "",
                hsnCode: res.item.hsnCode || r.hsnCode,
                unitName: res.item.baseUnit || r.unitName,
              }
            : r
        )
      );
      setOcrContext((prev) =>
        prev
          ? {
              ...prev,
              matchedItems: prev.matchedItems.map((it, i) =>
                i === idx
                  ? {
                      ...it,
                      matchedItemId: res.item.id,
                      matchedItemName: res.item.name,
                      matchReason: "Created from bill",
                      confidence: "HIGH",
                    }
                  : it
              ),
            }
          : null
      );
    } catch (err: any) {
      setError(err?.message || "Failed to create product from OCR details");
    } finally {
      setCreatingItemIdx(null);
    }
  };

  const load = async () => {
    const [pRes, vRes, iRes] = await Promise.all([
      api<{ purchases: any[] }>("/purchases"),
      api<{ vendors: any[] }>("/vendors"),
      api<{ items: any[] }>("/inventory/items"),
    ]);
    setPurchases(pRes.purchases);
    setVendors(vRes.vendors);
    setItems(iRes.items);
  };

  useEffect(() => {
    load();
  }, []);

  const selectedVendor = vendors.find((v) => v.id === vendorId);
  const isInterState = selectedVendor
    ? selectedVendor.stateCode !== (shop?.stateCode || "27")
    : false;

  const computedRows = useMemo(
    () => computeProductRows(rows, discountMode),
    [rows, discountMode]
  );

  const summary = useMemo(() => {
    const totalTaxable = computedRows.reduce((s, r) => s + r.taxable, 0);
    const totalTax = computedRows.reduce((s, r) => s + r.taxAmt, 0);
    let extraAmt = 0;
    if (chargeValue > 0) {
      const raw = chargeMode === "PCT" ? (totalTaxable * chargeValue) / 100 : chargeValue;
      extraAmt = chargeSign === "+" ? raw : -raw;
    }
    const grandTotal = Math.round(totalTaxable + totalTax + extraAmt);
    return { totalTaxable, totalTax, extraAmt, grandTotal };
  }, [computedRows, chargeValue, chargeMode, chargeSign]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!purchaseType) {
      setError("Please select a Document Type.");
      return;
    }
    if (!vendorId) {
      setError("Please select a Vendor.");
      return;
    }
    const validRows = computedRows.filter((r) => r.itemId && r.quantity > 0);
    if (validRows.length === 0) {
      setError("Please select at least one product item.");
      return;
    }
    setError("");
    setSaving(true);
    try {
      await api("/purchases", {
        method: "POST",
        body: JSON.stringify({
          purchaseType,
          vendorId,
          vendorBillNo: vendorBillNo || null,
          dueDate: dueDate || null,
          notes: termsTitle || termsDetail ? `${termsTitle} ${termsDetail}`.trim() : null,
          paidAmount: Number(paidAmount),
          items: validRows.map((r) => ({
            itemId: r.itemId,
            itemName: r.itemName,
            hsnCode: r.hsnCode || null,
            quantity: r.quantity,
            unitName: r.unitName,
            conversionFactor: r.conversionFactor,
            rate: r.rate,
            discountAmount: r.discAmt,
            gstRate: r.gstRate,
          })),
        }),
      });
      setView("LIST");
      setRows([createEmptyProductRow()]);
      setVendorBillNo("");
      setPaidAmount(0);
      setChargeValue(0);
      await load();
    } catch (err: any) {
      setError(err.message || "Failed to save purchase");
    } finally {
      setSaving(false);
    }
  };

  const handleReceivePO = async (po: any) => {
    const billNo = prompt("Enter Vendor Bill No. (optional):", "");
    await api(`/purchases/${po.id}/receive`, {
      method: "POST",
      body: JSON.stringify({ vendorBillNo: billNo }),
    });
    load();
  };

  const columns: ColumnDef<any>[] = [
    {
      accessorKey: "purchaseNumber",
      header: "Doc #",
      cell: ({ row }) => (
        <div>
          <p className="font-semibold text-slate-900">{row.original.purchaseNumber}</p>
          <p className="text-[11px] text-slate-400">{row.original.purchaseType}</p>
        </div>
      ),
    },
    {
      accessorKey: "purchaseDate",
      header: "Date",
      cell: ({ row }) => formatDate(row.original.purchaseDate),
    },
    {
      accessorKey: "vendor.name",
      header: "Vendor",
      cell: ({ row }) => (
        <div>
          <p className="font-medium">{row.original.vendor?.name}</p>
          {row.original.vendorBillNo && (
            <p className="text-[11px] text-slate-400">Bill: {row.original.vendorBillNo}</p>
          )}
        </div>
      ),
    },
    {
      accessorKey: "totalAmount",
      header: "Total",
      cell: ({ row }) => <span className="font-semibold">{formatINR(row.original.totalAmount)}</span>,
    },
    {
      accessorKey: "balanceAmount",
      header: "Payable",
      cell: ({ row }) =>
        row.original.balanceAmount > 0 ? (
          <span className="text-rose-600 font-medium">{formatINR(row.original.balanceAmount)}</span>
        ) : (
          <span className="text-emerald-600">₹0.00</span>
        ),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => (
        <Badge
          variant={
            row.original.status === "PAID"
              ? "success"
              : row.original.status === "ORDERED"
                ? "info"
                : "warning"
          }
        >
          {row.original.status}
        </Badge>
      ),
    },
    {
      id: "actions",
      header: "Actions",
      cell: ({ row }) =>
        row.original.purchaseType === "PO" && (
          <Button size="sm" variant="outline" onClick={() => handleReceivePO(row.original)}>
            <CheckCircle className="h-3.5 w-3.5 text-emerald-600" /> Receive GRN
          </Button>
        ),
    },
  ];

  if (view === "LIST") {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button variant="outline" onClick={() => setOcrOpen(true)}>
            <ScanLine className="h-4 w-4 text-indigo-600" /> Create from Image (OCR)
          </Button>
          <Button
            onClick={() => {
              setOcrContext(null);
              setView("CREATE");
            }}
          >
            <Plus className="h-4 w-4" /> New Purchase / PO / GRN
          </Button>
        </div>
        <DataTable data={purchases} columns={columns} />
        <PurchaseOcrModal
          open={ocrOpen}
          onClose={() => setOcrOpen(false)}
          onExtracted={applyOcrResult}
        />
      </div>
    );
  }

  return (
    <form onSubmit={handleCreate} className="space-y-4">
      <div className="flex items-center justify-between">
        <Button type="button" variant="outline" size="sm" onClick={() => setView("LIST")}>
          <ArrowLeft className="h-4 w-4" /> Back to Purchases
        </Button>
        <h2 className="text-base font-bold text-slate-900">Create Purchase / GRN / PO</h2>
      </div>

      {ocrContext && (
        <Card className="border-indigo-200 bg-indigo-50/50 p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                <ScanLine className="h-3 w-3" /> Bill Extracted ({ocrContext.provider})
              </span>
              {ocrContext.extracted.totals.grandTotal != null && (
                <span className="rounded-full bg-white px-2.5 py-0.5 font-semibold text-slate-700 border border-slate-200">
                  Bill Total on Image: {formatINR(ocrContext.extracted.totals.grandTotal)}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setOcrContext(null)}
              className="text-slate-400 hover:text-slate-700 cursor-pointer"
              aria-label="Dismiss OCR summary"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white border border-slate-200 px-3 py-2">
            <div>
              {ocrContext.matchedVendor ? (
                <span className="font-medium text-emerald-700">
                  Matched Vendor: <strong>{ocrContext.matchedVendor.name}</strong> ({ocrContext.matchedVendor.reason})
                </span>
              ) : (
                <span className="font-medium text-amber-700">
                  New vendor detected:{" "}
                  <strong>{ocrContext.extracted.vendor.name || "Unknown Vendor"}</strong>
                  {ocrContext.extracted.vendor.gstin ? ` (${ocrContext.extracted.vendor.gstin})` : ""}
                </span>
              )}
            </div>
            {!ocrContext.matchedVendor && ocrContext.extracted.vendor.name && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleQuickCreateVendor}
                disabled={creatingVendor}
              >
                <UserPlus className="h-3.5 w-3.5 text-indigo-600" />
                {creatingVendor ? "Creating..." : "Create Vendor"}
              </Button>
            )}
          </div>

          {ocrContext.matchedItems.some((m) => !m.matchedItemId) && (
            <div className="space-y-1.5 rounded-xl bg-white border border-amber-200 p-3">
              <p className="font-semibold text-amber-800">
                Unmatched Items — select an existing product in the table below or create one:
              </p>
              <div className="flex flex-wrap gap-2">
                {ocrContext.matchedItems.map((m, idx) =>
                  !m.matchedItemId ? (
                    <div
                      key={idx}
                      className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5"
                    >
                      <span className="font-medium text-slate-800">
                        Row {idx + 1}: {m.name || "Unnamed"}
                      </span>
                      <Badge variant="warning">{m.confidence}</Badge>
                      {m.name && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => handleQuickCreateProduct(idx)}
                          disabled={creatingItemIdx === idx}
                        >
                          <PackagePlus className="h-3 w-3 text-emerald-600" />
                          {creatingItemIdx === idx ? "Adding..." : "Create Product"}
                        </Button>
                      )}
                    </div>
                  ) : null
                )}
              </div>
            </div>
          )}
        </Card>
      )}

      <Card className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Document Type *</label>
            <Select value={purchaseType} onChange={(e) => setPurchaseType(e.target.value as any)} required>
              <option value="">-- Select Type --</option>
              <option value="BILL">Purchase Bill (Updates Stock)</option>
              <option value="GRN">GRN (Goods Receipt Note)</option>
              <option value="PO">Purchase Order (PO)</option>
              <option value="DEBIT_NOTE">Purchase Return / Debit Note</option>
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Vendor *</label>
            <Select value={vendorId} onChange={(e) => setVendorId(e.target.value)} required>
              <option value="">-- Select Vendor --</option>
              {vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({v.state})
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">Vendor Bill #</label>
            <Input
              placeholder="e.g. AST-2026-88"
              value={vendorBillNo}
              onChange={(e) => setVendorBillNo(e.target.value)}
            />
          </div>
        </div>
      </Card>

      <ProductItemsTable
        items={items}
        rows={rows}
        setRows={setRows}
        discountMode={discountMode}
        setDiscountMode={setDiscountMode}
        isInterState={isInterState}
        priceMode="BUY"
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card className="p-5 space-y-4 lg:col-span-6">
          <div className="grid grid-cols-3 items-center gap-3">
            <label className="text-xs font-medium text-slate-600">Due Date</label>
            <div className="col-span-2">
              <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </div>
          </div>

          <div className="border-t border-slate-200 pt-3 space-y-3">
            <p className="text-xs font-semibold text-slate-800">
              Terms &amp; Condition / Additional Note
            </p>
            <div className="grid grid-cols-3 items-center gap-3">
              <label className="text-xs text-slate-600">Title</label>
              <Input
                className="col-span-2"
                placeholder="Title"
                value={termsTitle}
                onChange={(e) => setTermsTitle(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-3 items-start gap-3">
              <label className="text-xs text-slate-600 pt-1">Detail</label>
              <textarea
                rows={3}
                placeholder="Detail..."
                value={termsDetail}
                onChange={(e) => setTermsDetail(e.target.value)}
                className="col-span-2 w-full rounded-xl border border-slate-200 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>
        </Card>

        <Card className="p-5 space-y-3 lg:col-span-6 text-xs">
          <div className="flex justify-between font-semibold text-slate-800">
            <span>Taxable</span>
            <span>{summary.totalTaxable.toFixed(2)}</span>
          </div>
          <div className="flex justify-end">
            <span className="text-xs font-semibold text-emerald-600">Add Additional Charge</span>
          </div>
          <div className="flex justify-between font-semibold text-slate-800 border-t border-slate-100 pt-2">
            <span>Total Taxable</span>
            <span>{summary.totalTaxable.toFixed(2)}</span>
          </div>
          <div className="flex justify-between font-semibold text-slate-800">
            <span>Total Tax</span>
            <span>{summary.totalTax.toFixed(2)}</span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Input
              className="w-36 h-8 border-dashed"
              value={chargeName}
              onChange={(e) => setChargeName(e.target.value)}
              placeholder="Freight"
            />
            <div className="flex items-center gap-1">
              <Select
                className="w-14 h-8 px-1.5"
                value={chargeSign}
                onChange={(e) => setChargeSign(e.target.value as "+" | "-")}
              >
                <option value="+">+</option>
                <option value="-">-</option>
              </Select>
              <Input
                type="number"
                className="w-24 h-8"
                value={chargeValue || ""}
                onChange={(e) => setChargeValue(Number(e.target.value))}
              />
              <Select
                className="w-14 h-8 px-1.5"
                value={chargeMode}
                onChange={(e) => setChargeMode(e.target.value as "RS" | "PCT")}
              >
                <option value="PCT">%</option>
                <option value="RS">₹</option>
              </Select>
            </div>
            <span className="font-semibold">{formatINR(summary.extraAmt)}</span>
          </div>

          <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold text-slate-900">
            <span>Grand Total</span>
            <span>{formatINR(summary.grandTotal)}</span>
          </div>

          {purchaseType !== "PO" && purchaseType !== "DEBIT_NOTE" && (
            <div className="w-48 pt-2">
              <label className="mb-1 block text-xs font-medium text-slate-600">Paid Amount (₹)</label>
              <Input
                type="number"
                value={paidAmount}
                onChange={(e) => setPaidAmount(Number(e.target.value))}
              />
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3">
            <Button type="button" variant="outline" onClick={() => setView("LIST")}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Save Purchase"}
            </Button>
          </div>
        </Card>
      </div>
    </form>
  );
}

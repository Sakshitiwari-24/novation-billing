import React, { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { UserPlus, PauseCircle, CheckCircle2, PlayCircle, Printer, Plus, Trash2, Truck, ChevronDown, ChevronUp } from "lucide-react";
import { api, readApiCache } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { formatINR } from "@/lib/format";
import { Button, Input, Select, Card, Dialog } from "@/components/ui";
import { InvoicePrintModal, type PrintableInvoice } from "@/components/print/InvoicePrintModal";
import { PartyFormModal } from "@/components/PartyFormModal";
import {
  EMPTY_TRANSPORT_DETAILS,
  extractTransportDetails,
  TransportDetailsData,
  TransportDetailsSection,
} from "@/components/TransportDetailsSection";
import {
  ProductItemsTable,
  createEmptyProductRow,
  computeProductRows,
  type ProductItemRow,
} from "@/components/ProductItemsTable";

export function CreateInvoicePage() {
  const { shop } = useAuth();
  const location = useLocation();
  const duplicateFrom = (location.state as any)?.duplicateFrom;
  const editInvoice = (location.state as any)?.editInvoice;
  const sourceInvoice = editInvoice || duplicateFrom;
  const isEditing = Boolean(editInvoice?.id);

  const [items, setItems] = useState<any[]>(
    () => readApiCache<{ items: any[] }>("/inventory/items")?.items || []
  );
  const [customers, setCustomers] = useState<any[]>(
    () =>
      readApiCache<{ customers: any[] }>("/customers")?.customers ||
      readApiCache<{ customers: any[] }>("/customers?search=")?.customers ||
      []
  );
  const [heldBills, setHeldBills] = useState<any[]>([]);
  const [customerAdvances, setCustomerAdvances] = useState<any[]>(
    () => readApiCache<{ payments: any[] }>("/accounts/payments?advanceOnly=true&partyType=CUSTOMER")?.payments || []
  );
  const [transport, setTransport] = useState<TransportDetailsData>({ ...EMPTY_TRANSPORT_DETAILS });
  const [showTransport, setShowTransport] = useState(false);
  const [adjustAdvanceEnabled, setAdjustAdvanceEnabled] = useState(false);
  const [adjustAdvanceInput, setAdjustAdvanceInput] = useState("");

  const [invoiceType, setInvoiceType] = useState<"" | "REGULAR" | "BILL_OF_SUPPLY">("");
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerGstin, setCustomerGstin] = useState("");
  const [customerState, setCustomerState] = useState("");
  const [customerStateCode, setCustomerStateCode] = useState("");

  // Invoice & Purchase Order Details
  const [customInvoiceNumber, setCustomInvoiceNumber] = useState("");
  const [invoiceDate, setInvoiceDate] = useState("");
  const [poNumber, setPoNumber] = useState("");
  const [poDate, setPoDate] = useState("");
  const [customFields, setCustomFields] = useState<{ label: string; value: string }[]>([]);

  const [discountMode, setDiscountMode] = useState<"RS" | "PCT">("PCT");
  const [rows, setRows] = useState<ProductItemRow[]>([createEmptyProductRow()]);

  const [dueDate, setDueDate] = useState("");
  const [termsTitle, setTermsTitle] = useState("");
  const [termsDetail, setTermsDetail] = useState("");

  const [chargeName, setChargeName] = useState("");
  const [chargeSign, setChargeSign] = useState<"+" | "-">("+");
  const [chargeMode, setChargeMode] = useState<"RS" | "PCT">("PCT");
  const [chargeValue, setChargeValue] = useState<number>(0);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const [quickCustOpen, setQuickCustOpen] = useState(false);
  const [heldModalOpen, setHeldModalOpen] = useState(false);
  const [printedInvoice, setPrintedInvoice] = useState<PrintableInvoice | null>(null);

  const loadData = async () => {
    const [itRes, cuRes, heldRes, advRes, nextRes] = await Promise.all([
      api<{ items: any[] }>("/inventory/items").catch(() => null),
      api<{ customers: any[] }>("/customers").catch(() => null),
      api<{ invoices: any[] }>("/sales?status=HELD").catch(() => null),
      api<{ payments: any[] }>("/accounts/payments?advanceOnly=true&partyType=CUSTOMER").catch(() => null),
      !isEditing
        ? api<{ nextNumber: string }>(
            `/sales/next-number?invoiceType=${encodeURIComponent(invoiceType || "REGULAR")}`
          ).catch(() => null)
        : Promise.resolve(null),
    ]);
    if (itRes?.items) setItems(itRes.items);
    if (cuRes?.customers) setCustomers(cuRes.customers);
    if (heldRes?.invoices) setHeldBills(heldRes.invoices);
    if (advRes?.payments) setCustomerAdvances(advRes.payments);
    if (nextRes?.nextNumber && !isEditing) {
      setCustomInvoiceNumber(nextRes.nextNumber);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const hasUnsavedWork = Boolean(rows.some((r) => r.itemId));
  useEffect(() => {
    if (!hasUnsavedWork) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [hasUnsavedWork]);

  const belowCostItems = useMemo(() => {
    return rows
      .filter((r) => r.itemId && r.rate > 0)
      .filter((r) => {
        const prod = items.find((it) => it.id === r.itemId);
        return prod && Number(prod.purchasePrice) > 0 && r.rate < Number(prod.purchasePrice);
      })
      .map((r) => r.itemName);
  }, [rows, items]);

  // Pre-fill when duplicating or editing an invoice
  useEffect(() => {
    if (!sourceInvoice) return;
    setInvoiceType(sourceInvoice.invoiceType === "BILL_OF_SUPPLY" ? "BILL_OF_SUPPLY" : "REGULAR");
    setSelectedCustomerId(sourceInvoice.customerId || "");
    setCustomerName(sourceInvoice.customerName || "");
    setCustomerPhone(sourceInvoice.customerPhone || "");
    setCustomerGstin(sourceInvoice.customerGstin || "");
    setCustomerState(sourceInvoice.customerState || "");
    setCustomerStateCode(sourceInvoice.customerStateCode || "");
    if (isEditing) {
      setCustomInvoiceNumber(sourceInvoice.invoiceNumber || "");
      setInvoiceDate(
        sourceInvoice.invoiceDate ? String(sourceInvoice.invoiceDate).slice(0, 10) : ""
      );
    }
    setDueDate(sourceInvoice.dueDate ? String(sourceInvoice.dueDate).slice(0, 10) : "");
    setPoNumber(sourceInvoice.poNumber || "");
    setPoDate(sourceInvoice.poDate ? String(sourceInvoice.poDate).slice(0, 10) : "");
    setTransport(extractTransportDetails(sourceInvoice));
    if (sourceInvoice.transportName || sourceInvoice.vehicleNumber || sourceInvoice.transportDocNo) {
      setShowTransport(true);
    }
    setTermsTitle(sourceInvoice.termsTitle || "");
    setTermsDetail(sourceInvoice.termsDetail || "");
    if (sourceInvoice.additionalChargeAmount) {
      setChargeName(sourceInvoice.additionalChargeName || "");
      setChargeSign(sourceInvoice.additionalChargeAmount < 0 ? "-" : "+");
      setChargeMode("RS");
      setChargeValue(Math.abs(sourceInvoice.additionalChargeAmount));
    }
    if (sourceInvoice.customFields) {
      try {
        setCustomFields(JSON.parse(sourceInvoice.customFields));
      } catch {
        // ignore
      }
    }
    if (sourceInvoice.items?.length) {
      setRows(
        sourceInvoice.items.map((it: any) => ({
          key: `${Date.now()}-${Math.random()}`,
          itemId: it.itemId,
          itemName: it.itemName,
          itemNote: it.itemNote || "",
          barcode: "",
          hsnCode: it.hsnCode || "",
          quantity: it.quantity,
          unitName: it.unitName || "pcs",
          conversionFactor: it.conversionFactor || 1,
          rate: it.rate,
          discountValue: it.discountPercent || 0,
          gstRate: it.gstRate,
          availableUnits: [
            { unitName: it.unitName || "pcs", conversionFactor: it.conversionFactor || 1 },
          ],
        }))
      );
    }
  }, [sourceInvoice, isEditing]);

  const isInterState =
    Boolean(customerStateCode) && customerStateCode !== (shop?.stateCode || "27");
  const selectedCust = customers.find((c) => c.id === selectedCustomerId);
  const advanceFromPayments = useMemo(() => {
    if (!selectedCustomerId) return 0;
    const total = customerAdvances
      .filter(
        (p) =>
          p.customerId === selectedCustomerId &&
          p.direction === "IN" &&
          !p.invoiceId &&
          p.approvalStatus !== "REJECTED"
      )
      .reduce((sum, p) => sum + Math.max(0, Number(p.amount || 0) - Number(p.adjustedAmount || 0)), 0);
    return Math.round(total * 100) / 100;
  }, [customerAdvances, selectedCustomerId]);

  const negativeBalCredit =
    selectedCust && Number(selectedCust.currentBalance || 0) < 0
      ? Math.round(Math.abs(Number(selectedCust.currentBalance)) * 100) / 100
      : 0;
  const availableAdvance = Math.max(advanceFromPayments, negativeBalCredit);

  const handleCustomerChange = (id: string) => {
    setSelectedCustomerId(id);
    setAdjustAdvanceEnabled(false);
    setAdjustAdvanceInput("");
    const cust = customers.find((c) => c.id === id);
    if (cust) {
      setCustomerName(cust.name);
      setCustomerPhone(cust.phone || "");
      setCustomerGstin(cust.gstin || "");
      setCustomerState(cust.state || "");
      setCustomerStateCode(cust.stateCode || "");
      setTransport(extractTransportDetails(cust));
    } else {
      setCustomerName("");
      setTransport({ ...EMPTY_TRANSPORT_DETAILS });
      setCustomerPhone("");
      setCustomerGstin("");
      setCustomerState("");
      setCustomerStateCode("");
    }
  };

  const effectiveRows = useMemo(
    () =>
      invoiceType === "BILL_OF_SUPPLY"
        ? rows.map((r) => ({ ...r, gstRate: 0 }))
        : rows,
    [rows, invoiceType]
  );

  const computedRows = useMemo(
    () => computeProductRows(effectiveRows, discountMode),
    [effectiveRows, discountMode]
  );

  const summary = useMemo(() => {
    const totalTaxable = computedRows.reduce((s, r) => s + r.taxable, 0);
    const totalTax = computedRows.reduce((s, r) => s + r.taxAmt, 0);

    let extraAmt = 0;
    if (chargeValue > 0) {
      const raw = chargeMode === "PCT" ? (totalTaxable * chargeValue) / 100 : chargeValue;
      extraAmt = chargeSign === "+" ? raw : -raw;
    }

    const rawGrand = totalTaxable + totalTax + extraAmt;
    const grandTotal = Math.round(rawGrand);
    const roundOff = grandTotal - rawGrand;

    return { totalTaxable, totalTax, extraAmt, roundOff, grandTotal };
  }, [computedRows, chargeValue, chargeMode, chargeSign]);

  const handleSave = async (isHeld = false) => {
    if (!invoiceType) {
      setError("Please select an Invoice Type.");
      return;
    }
    if (!selectedCustomerId) {
      setError("Please select a customer before saving the invoice.");
      return;
    }
    const validRows = computedRows.filter((r) => r.itemId && r.quantity > 0);
    if (validRows.length === 0) {
      setError("Please select at least one product item.");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      const paid = isHeld ? 0 : isEditing ? Math.max(0, Number(editInvoice.paidAmount || 0)) : 0;
      const effectiveAdvance =
        !isHeld && !isEditing && adjustAdvanceEnabled
          ? Math.min(
              Math.max(0, Number(adjustAdvanceInput) || 0),
              availableAdvance,
              summary.grandTotal
            )
          : 0;

      const resolvedCustomerName = (customerName || selectedCust?.name || "").trim();
      if (!resolvedCustomerName) {
        setError("Customer name is missing. Please re-select the customer.");
        setSubmitting(false);
        return;
      }

      const cleanCustomFields = customFields.filter((f) => f.label.trim() && f.value.trim());

      const url = isEditing ? `/sales/${editInvoice.id}` : "/sales";
      const method = isEditing ? "PUT" : "POST";

      const res = await api<{ invoice: PrintableInvoice }>(url, {
        method,
        body: JSON.stringify({
          invoiceType,
          customInvoiceNumber: isHeld ? null : customInvoiceNumber.trim() || null,
          invoiceDate: invoiceDate || null,
          poNumber: poNumber.trim() || null,
          poDate: poDate || null,
          customFields: cleanCustomFields.length ? cleanCustomFields : null,
          isHeld,
          customerId: selectedCustomerId,
          customerName: resolvedCustomerName,
          customerPhone: customerPhone || null,
          customerGstin: customerGstin || null,
          customerState: customerState || shop?.state || "Maharashtra",
          customerStateCode: customerStateCode || shop?.stateCode || "27",
          dueDate: dueDate || null,
          additionalChargeName: chargeValue > 0 ? chargeName || "Additional Charge" : null,
          additionalChargeAmount: Number.isFinite(summary.extraAmt) ? summary.extraAmt : 0,
          termsTitle: termsTitle || null,
          termsDetail: termsDetail || null,
          paidAmount: paid,
          adjustAdvanceAmount: effectiveAdvance,
          paymentMode: "CASH",
          transportDelivery: transport.transportDelivery || null,
          transportName: transport.transportName.trim() || null,
          transportPerson: transport.transportPerson.trim() || null,
          transportPhone: transport.transportPhone.trim() || null,
          transportId: transport.transportId.trim() || null,
          vehicleNumber: transport.vehicleNumber.trim() || null,
          transportDocNo: transport.transportDocNo.trim() || null,
          transportDocDate: transport.transportDocDate || null,
          ewayDistance: transport.ewayDistance ? Number(transport.ewayDistance) : null,
          items: validRows.map((r) => ({
            itemId: r.itemId,
            itemName: r.itemName || "Item",
            itemNote: r.itemNote || null,
            hsnCode: r.hsnCode || null,
            quantity: Number(r.quantity) > 0 ? Number(r.quantity) : 1,
            unitName: r.unitName || "pcs",
            conversionFactor: Number(r.conversionFactor) > 0 ? Number(r.conversionFactor) : 1,
            rate: Math.max(0, Number(r.rate) || 0),
            discountPercent:
              discountMode === "PCT"
                ? Math.min(100, Math.max(0, Number(r.discountValue) || 0))
                : 0,
            discountAmount:
              discountMode === "RS" ? Math.max(0, Number(r.discAmt) || 0) : 0,
            gstRate:
              invoiceType === "BILL_OF_SUPPLY"
                ? 0
                : Math.min(28, Math.max(0, Number(r.gstRate) || 0)),
          })),
        }),
      });

      setRows([createEmptyProductRow()]);
      setChargeValue(0);
      setCustomInvoiceNumber("");
      setInvoiceDate("");
      setPoNumber("");
      setPoDate("");
      setCustomFields([]);
      setAdjustAdvanceEnabled(false);
      setAdjustAdvanceInput("");
      await loadData();
      if (!isHeld) {
        setPrintedInvoice(res.invoice);
      }
    } catch (err: any) {
      setError(err.message || "Failed to save invoice");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card className="p-4 space-y-4">
        {error && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-medium text-rose-700">
            {error}
          </div>
        )}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 items-end">
          <div className="sm:col-span-4">
            <label className="mb-1 block text-xs font-medium text-slate-600">Invoice Type *</label>
            <Select value={invoiceType} onChange={(e) => setInvoiceType(e.target.value as any)}>
              <option value="">-- Select Invoice Type --</option>
              <option value="REGULAR">Regular</option>
              <option value="BILL_OF_SUPPLY">Bill of Supply</option>
            </Select>
          </div>

          <div className="sm:col-span-6">
            <label className="mb-1 block text-xs font-medium text-slate-600">
              Customer / Party *
            </label>
            <div className="flex gap-2">
              <Select
                value={selectedCustomerId}
                onChange={(e) => handleCustomerChange(e.target.value)}
              >
                <option value="">-- Select Customer --</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.phone}) — {c.customerType}
                  </option>
                ))}
              </Select>
              <Button
                type="button"
                variant="outline"
                onClick={() => setQuickCustOpen(true)}
                title="Add Customer / Vendor"
              >
                <UserPlus className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className="sm:col-span-2 flex justify-end">
            {heldBills.length > 0 && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setHeldModalOpen(true)}
                className="w-full text-amber-700 border-amber-300 bg-amber-50"
              >
                <PlayCircle className="h-4 w-4" /> Held ({heldBills.length})
              </Button>
            )}
          </div>
        </div>

        {/* Invoice Number, Invoice Date, Purchase Order Number, Purchase Order Date */}
        <div className="border-t border-slate-100 pt-3 grid grid-cols-1 gap-3 sm:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">
              Invoice Number (Prefix: {shop?.invoicePrefix || "INV"}-)
            </label>
            <Input
              value={customInvoiceNumber}
              onChange={(e) => setCustomInvoiceNumber(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">
              Invoice Date
            </label>
            <Input
              type="date"
              value={invoiceDate}
              onChange={(e) => setInvoiceDate(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">
              Purchase Order Number
            </label>
            <Input
              placeholder="PO Number"
              value={poNumber}
              onChange={(e) => setPoNumber(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-600">
              Purchase Order Date
            </label>
            <Input
              type="date"
              value={poDate}
              onChange={(e) => setPoDate(e.target.value)}
            />
          </div>
        </div>

        {/* Customize Field Section */}
        <div className="border-t border-slate-100 pt-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Additional Custom Details (Optional)
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setCustomFields((prev) => [...prev, { label: "", value: "" }])}
            >
              <Plus className="h-3.5 w-3.5" /> Customize Field
            </Button>
          </div>
          {customFields.map((cf, idx) => (
            <div key={idx} className="grid grid-cols-12 gap-2 items-center">
              <div className="col-span-5">
                <Input
                  placeholder="Field Name (e.g. Vehicle No. / Site)"
                  value={cf.label}
                  onChange={(e) => {
                    const copy = [...customFields];
                    copy[idx].label = e.target.value;
                    setCustomFields(copy);
                  }}
                />
              </div>
              <div className="col-span-6">
                <Input
                  placeholder="Value"
                  value={cf.value}
                  onChange={(e) => {
                    const copy = [...customFields];
                    copy[idx].value = e.target.value;
                    setCustomFields(copy);
                  }}
                />
              </div>
              <div className="col-span-1 text-center">
                <button
                  type="button"
                  onClick={() =>
                    setCustomFields((prev) => prev.filter((_, i) => i !== idx))
                  }
                  className="text-slate-400 hover:text-rose-600 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </Card>

      {error && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
          {error}
        </div>
      )}

      <ProductItemsTable
        items={items}
        rows={effectiveRows}
        setRows={setRows}
        discountMode={discountMode}
        setDiscountMode={setDiscountMode}
        isInterState={isInterState}
        priceMode="SELL"
        customerType={selectedCust?.customerType}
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

          <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3">
            <button
              type="button"
              onClick={() => setShowTransport((v) => !v)}
              className="flex w-full items-center justify-between text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <Truck className="h-4 w-4 text-indigo-600" />
                Transport Details (For E-Way Bill)
                {(transport.transportName || transport.vehicleNumber) && (
                  <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-medium text-indigo-700">
                    Added
                  </span>
                )}
              </span>
              {showTransport ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
            {showTransport && (
              <div className="mt-3 border-t border-slate-200 pt-3">
                <TransportDetailsSection value={transport} onChange={setTransport} />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Input
              className="w-36 h-8 border-dashed"
              value={chargeName}
              onChange={(e) => setChargeName(e.target.value)}
              placeholder="Freight / Charge"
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

          {!isEditing && (
            <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/50 p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={adjustAdvanceEnabled}
                    disabled={!selectedCust || availableAdvance <= 0}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setAdjustAdvanceEnabled(checked);
                      if (checked) {
                        const maxAdj = Math.min(availableAdvance, summary.grandTotal);
                        setAdjustAdvanceInput(maxAdj > 0 ? String(maxAdj) : "");
                      } else {
                        setAdjustAdvanceInput("");
                      }
                    }}
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  Adjust Advance
                </label>
                <span
                  className={
                    availableAdvance > 0
                      ? "rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700"
                      : "text-[11px] text-slate-500"
                  }
                >
                  {!selectedCust
                    ? "Select customer to check advance"
                    : availableAdvance > 0
                      ? `Available Advance: ${formatINR(availableAdvance)}`
                      : "Available Advance: ₹0.00"}
                </span>
              </div>

              {adjustAdvanceEnabled && availableAdvance > 0 && (
                <div className="space-y-1.5 pt-1 border-t border-indigo-200/60">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600">Advance to Adjust (₹)</span>
                    <div className="flex items-center gap-1.5">
                      <Input
                        type="number"
                        min={0}
                        max={Math.min(availableAdvance, summary.grandTotal)}
                        step="0.01"
                        className="w-28 h-8"
                        value={adjustAdvanceInput}
                        onChange={(e) => setAdjustAdvanceInput(e.target.value)}
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setAdjustAdvanceInput(
                            String(Math.min(availableAdvance, summary.grandTotal))
                          )
                        }
                      >
                        Max
                      </Button>
                    </div>
                  </div>
                  <div className="flex justify-between font-semibold text-indigo-800">
                    <span>Net Balance After Advance</span>
                    <span>
                      {formatINR(
                        Math.max(
                          0,
                          summary.grandTotal -
                            Math.min(
                              Math.max(0, Number(adjustAdvanceInput) || 0),
                              availableAdvance,
                              summary.grandTotal
                            )
                        )
                      )}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}

          {belowCostItems.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              Warning: Selling rate is below purchase cost for:{" "}
              <strong>{belowCostItems.join(", ")}</strong>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3">
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => handleSave(true)}
            >
              <PauseCircle className="h-4 w-4" /> Hold Bill
            </Button>
            <Button
              type="button"
              size="lg"
              disabled={submitting}
              onClick={() => handleSave(false)}
            >
              <CheckCircle2 className="h-4 w-4" />{" "}
              {submitting
                ? "Saving..."
                : isEditing
                  ? "Update & Print Invoice"
                  : "Save & Print Invoice"}
            </Button>
          </div>
        </Card>
      </div>

      <PartyFormModal
        open={quickCustOpen}
        onClose={() => setQuickCustOpen(false)}
        defaultCompanyType="CUSTOMER"
        onSaved={async (created) => {
          if (created?.id) {
            setCustomers((prev) => [created, ...prev.filter((c) => c.id !== created.id)]);
            setSelectedCustomerId(created.id);
            setCustomerName(created.name || "");
            setCustomerPhone(created.phone || "");
            setCustomerGstin(created.gstin || "");
            setCustomerState(created.state || "");
            setCustomerStateCode(created.stateCode || "");
          }
          await loadData();
        }}
      />

      <Dialog open={heldModalOpen} onClose={() => setHeldModalOpen(false)} title="Held Bills">
        <div className="divide-y divide-slate-200">
          {heldBills.map((b) => (
            <div key={b.id} className="flex items-center justify-between py-3">
              <div>
                <p className="font-semibold text-sm">{b.invoiceNumber}</p>
                <p className="text-xs text-slate-500">
                  {b.customerName} • {b.items?.length} items • {formatINR(b.totalAmount)}
                </p>
              </div>
              <Button
                size="sm"
                onClick={async () => {
                  const res = await api<{ invoice: PrintableInvoice }>(`/sales/${b.id}/convert`, {
                    method: "POST",
                    body: JSON.stringify({
                      invoiceType: "REGULAR",
                      paidAmount: b.totalAmount,
                      paymentMode: "CASH",
                    }),
                  });
                  setHeldModalOpen(false);
                  await loadData();
                  setPrintedInvoice(res.invoice);
                }}
              >
                <Printer className="h-3.5 w-3.5" /> Resume &amp; Bill
              </Button>
            </div>
          ))}
        </div>
      </Dialog>

      <InvoicePrintModal invoice={printedInvoice} onClose={() => setPrintedInvoice(null)} />
    </div>
  );
}

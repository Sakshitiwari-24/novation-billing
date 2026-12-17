import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  UserPlus,
  Trash2,
  PauseCircle,
  PlayCircle,
  Printer,
  CheckCircle2,
  Barcode,
} from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { formatINR, INDIAN_STATES } from "@/lib/format";
import { Button, Input, Select, Card, Badge, Dialog } from "@/components/ui";
import { InvoicePrintModal, type PrintableInvoice } from "@/components/print/InvoicePrintModal";

interface CartLine {
  key: string;
  itemId: string;
  variantId?: string | null;
  itemName: string;
  hsnCode?: string | null;
  quantity: number;
  unitName: string;
  conversionFactor: number;
  rate: number;
  discountPercent: number;
  gstRate: number;
  availableUnits: { unitName: string; conversionFactor: number; sellingPrice?: number | null }[];
  baseSellingPrice: number;
  wholesalePrice: number;
}

export function PosBillingPage() {
  const { shop } = useAuth();
  const [items, setItems] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [heldBills, setHeldBills] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);

  const [invoiceType, setInvoiceType] = useState<
    "CASH" | "CREDIT" | "QUOTATION" | "CHALLAN" | "PROFORMA"
  >("CASH");
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [customerName, setCustomerName] = useState("Walk-in Customer");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerGstin, setCustomerGstin] = useState("");
  const [customerState, setCustomerState] = useState(shop?.state || "Maharashtra");
  const [customerStateCode, setCustomerStateCode] = useState(shop?.stateCode || "27");

  const [paymentMode, setPaymentMode] = useState<
    "CASH" | "UPI" | "CARD" | "BANK_TRANSFER" | "CHEQUE"
  >("CASH");
  const [paidAmount, setPaidAmount] = useState<string>("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const [quickCustOpen, setQuickCustOpen] = useState(false);
  const [newCust, setNewCust] = useState({
    name: "",
    phone: "",
    gstin: "",
    customerType: "RETAIL",
    state: "Maharashtra",
    stateCode: "27",
  });
  const [heldModalOpen, setHeldModalOpen] = useState(false);
  const [printedInvoice, setPrintedInvoice] = useState<PrintableInvoice | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);
  const custRef = useRef<HTMLSelectElement>(null);

  const loadData = async () => {
    const [itRes, cuRes, heldRes] = await Promise.all([
      api<{ items: any[] }>("/inventory/items"),
      api<{ customers: any[] }>("/customers"),
      api<{ invoices: any[] }>("/sales?status=HELD"),
    ]);
    setItems(itRes.items);
    setCustomers(cuRes.customers);
    setHeldBills(heldRes.invoices);
  };

  useEffect(() => {
    loadData();
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === "F4") {
        e.preventDefault();
        custRef.current?.focus();
      } else if (e.key === "F8") {
        e.preventDefault();
        if (cart.length > 0) handleSave(true);
      } else if (e.key === "F9") {
        e.preventDefault();
        if (cart.length > 0) handleSave(false);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  });

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items.slice(0, 18);
    return items
      .filter(
        (i) =>
          i.name.toLowerCase().includes(q) ||
          i.sku.toLowerCase().includes(q) ||
          (i.barcode && i.barcode.toLowerCase().includes(q))
      )
      .slice(0, 24);
  }, [items, search]);

  const addToCart = (item: any) => {
    const cust = customers.find((c) => c.id === selectedCustomerId);
    const useWholesale = cust?.customerType === "WHOLESALE" && item.wholesalePrice > 0;
    const rate = useWholesale ? item.wholesalePrice : item.sellingPrice;

    const availableUnits = [
      { unitName: item.baseUnit, conversionFactor: 1, sellingPrice: rate },
      ...(item.units || []).map((u: any) => ({
        unitName: u.unitName,
        conversionFactor: u.conversionFactor,
        sellingPrice: u.sellingPrice || rate * u.conversionFactor,
      })),
    ];

    setCart((prev) => {
      const idx = prev.findIndex((l) => l.itemId === item.id && l.unitName === item.baseUnit);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + 1 };
        return copy;
      }
      return [
        ...prev,
        {
          key: `${item.id}-${Date.now()}`,
          itemId: item.id,
          itemName: item.name,
          hsnCode: item.hsnCode,
          quantity: 1,
          unitName: item.baseUnit,
          conversionFactor: 1,
          rate,
          discountPercent: 0,
          gstRate: item.gstRate,
          availableUnits,
          baseSellingPrice: item.sellingPrice,
          wholesalePrice: item.wholesalePrice,
        },
      ];
    });
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && search.trim()) {
      const q = search.trim().toLowerCase();
      const exact = items.find(
        (i) => i.barcode?.toLowerCase() === q || i.sku.toLowerCase() === q
      );
      if (exact) {
        addToCart(exact);
        setSearch("");
      } else if (filteredItems.length === 1) {
        addToCart(filteredItems[0]);
        setSearch("");
      }
    }
  };

  const handleCustomerChange = (id: string) => {
    setSelectedCustomerId(id);
    const cust = customers.find((c) => c.id === id);
    if (cust) {
      setCustomerName(cust.name);
      setCustomerPhone(cust.phone || "");
      setCustomerGstin(cust.gstin || "");
      setCustomerState(cust.state || "Maharashtra");
      setCustomerStateCode(cust.stateCode || "27");
    } else {
      setCustomerName("Walk-in Customer");
      setCustomerPhone("");
      setCustomerGstin("");
      setCustomerState(shop?.state || "Maharashtra");
      setCustomerStateCode(shop?.stateCode || "27");
    }
  };

  const isInterState = customerStateCode !== (shop?.stateCode || "27");

  const totals = useMemo(() => {
    let taxable = 0;
    let cgst = 0;
    let sgst = 0;
    let igst = 0;
    let rawTotal = 0;

    for (const line of cart) {
      const gross = line.quantity * line.rate;
      const disc = (gross * line.discountPercent) / 100;
      const lineTaxable = gross - disc;
      const tax = (lineTaxable * line.gstRate) / 100;
      taxable += lineTaxable;
      if (isInterState) {
        igst += tax;
      } else {
        cgst += tax / 2;
        sgst += tax / 2;
      }
      rawTotal += lineTaxable + tax;
    }

    const grandTotal = Math.round(rawTotal);
    const roundOff = grandTotal - rawTotal;
    return { taxable, cgst, sgst, igst, roundOff, grandTotal };
  }, [cart, isInterState]);

  const handleSave = async (isHeld = false) => {
    if (cart.length === 0) {
      setError("Add at least one item to the bill.");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      const paid = isHeld
        ? 0
        : invoiceType === "CASH"
          ? paidAmount !== ""
            ? Number(paidAmount)
            : totals.grandTotal
          : Number(paidAmount || 0);

      const res = await api<{ invoice: PrintableInvoice }>("/sales", {
        method: "POST",
        body: JSON.stringify({
          invoiceType,
          isHeld,
          customerId: selectedCustomerId || null,
          customerName,
          customerPhone: customerPhone || null,
          customerGstin: customerGstin || null,
          customerState,
          customerStateCode,
          paidAmount: paid,
          paymentMode,
          notes: notes || null,
          items: cart.map((l) => ({
            itemId: l.itemId,
            variantId: l.variantId || null,
            itemName: l.itemName,
            hsnCode: l.hsnCode || null,
            quantity: l.quantity,
            unitName: l.unitName,
            conversionFactor: l.conversionFactor,
            rate: l.rate,
            discountPercent: l.discountPercent,
            gstRate: l.gstRate,
          })),
        }),
      });

      setCart([]);
      setPaidAmount("");
      setNotes("");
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

  const handleResumeHeld = async (bill: any) => {
    try {
      const res = await api<{ invoice: PrintableInvoice }>(`/sales/${bill.id}/convert`, {
        method: "POST",
        body: JSON.stringify({ invoiceType: "CASH", paidAmount: bill.totalAmount, paymentMode: "CASH" }),
      });
      setHeldModalOpen(false);
      await loadData();
      setPrintedInvoice(res.invoice);
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleQuickAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api<{ customer: any }>("/customers", {
        method: "POST",
        body: JSON.stringify(newCust),
      });
      await loadData();
      handleCustomerChange(res.customer.id);
      setQuickCustOpen(false);
      setNewCust({
        name: "",
        phone: "",
        gstin: "",
        customerType: "RETAIL",
        state: "Maharashtra",
        stateCode: "27",
      });
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Left: Item Catalog & Barcode Search */}
      <div className="space-y-4 lg:col-span-5">
        <Card className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Item Search / Barcode (F2)
            </span>
            <Badge variant="info" className="gap-1">
              <Barcode className="h-3 w-3" /> Scanner Ready
            </Badge>
          </div>
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              ref={searchRef}
              placeholder="Scan barcode or type item name / SKU..."
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              autoFocus
            />
          </div>

          <div className="grid max-h-[65vh] grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2">
            {filteredItems.map((it) => (
              <button
                key={it.id}
                type="button"
                onClick={() => addToCart(it)}
                className="flex flex-col justify-between rounded-lg border border-slate-200 p-3 text-left hover:border-indigo-400 hover:bg-indigo-50/40 transition-colors cursor-pointer"
              >
                <div>
                  <p className="line-clamp-2 text-xs font-semibold text-slate-900">{it.name}</p>
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {it.sku} • GST {it.gstRate}%
                  </p>
                </div>
                <div className="mt-2 flex items-center justify-between">
                  <span className="text-sm font-bold text-indigo-700">
                    {formatINR(it.sellingPrice)}
                  </span>
                  <Badge variant={it.currentStock <= it.minStock ? "danger" : "default"}>
                    {it.currentStock} {it.baseUnit}
                  </Badge>
                </div>
              </button>
            ))}
          </div>
        </Card>
      </div>

      {/* Right: Bill Cart & Checkout */}
      <div className="space-y-4 lg:col-span-7">
        <Card className="p-4 space-y-4">
          {/* Bill Header Controls */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Document Type</label>
              <Select
                value={invoiceType}
                onChange={(e) => setInvoiceType(e.target.value as any)}
              >
                <option value="CASH">Cash Tax Invoice</option>
                <option value="CREDIT">Credit Tax Invoice</option>
                <option value="QUOTATION">Quotation / Estimate</option>
                <option value="CHALLAN">Delivery Challan</option>
                <option value="PROFORMA">Proforma Invoice</option>
              </Select>
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-600">
                Customer (F4)
              </label>
              <div className="flex gap-2">
                <Select
                  ref={custRef}
                  value={selectedCustomerId}
                  onChange={(e) => handleCustomerChange(e.target.value)}
                >
                  <option value="">Walk-in Customer</option>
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
                  title="Quick Add Customer"
                >
                  <UserPlus className="h-4 w-4" />
                </Button>
                {heldBills.length > 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setHeldModalOpen(true)}
                    className="whitespace-nowrap text-amber-700 border-amber-300 bg-amber-50"
                  >
                    <PlayCircle className="h-4 w-4" /> Held ({heldBills.length})
                  </Button>
                )}
              </div>
            </div>
          </div>

          {error && (
            <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}

          {/* Cart Table */}
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase">
                <tr>
                  <th className="px-3 py-2">Item</th>
                  <th className="px-2 py-2 w-24">Unit</th>
                  <th className="px-2 py-2 w-20">Qty</th>
                  <th className="px-2 py-2 w-24">Rate (₹)</th>
                  <th className="px-2 py-2 w-16">Disc %</th>
                  <th className="px-2 py-2 text-right">Amount</th>
                  <th className="px-2 py-2 w-8"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cart.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                      Cart is empty. Click an item or scan a barcode to start billing.
                    </td>
                  </tr>
                ) : (
                  cart.map((line, idx) => {
                    const gross = line.quantity * line.rate;
                    const taxable = gross - (gross * line.discountPercent) / 100;
                    const lineTotal = taxable * (1 + line.gstRate / 100);
                    return (
                      <tr key={line.key}>
                        <td className="px-3 py-2 font-medium text-slate-800">
                          {line.itemName}
                          <span className="block text-[10px] text-slate-400">
                            GST {line.gstRate}%
                          </span>
                        </td>
                        <td className="px-2 py-2">
                          <Select
                            className="h-7 text-xs px-1.5"
                            value={line.unitName}
                            onChange={(e) => {
                              const u = line.availableUnits.find(
                                (x) => x.unitName === e.target.value
                              );
                              if (!u) return;
                              setCart((prev) =>
                                prev.map((c, i) =>
                                  i === idx
                                    ? {
                                        ...c,
                                        unitName: u.unitName,
                                        conversionFactor: u.conversionFactor,
                                        rate: u.sellingPrice ?? c.rate,
                                      }
                                    : c
                                )
                              );
                            }}
                          >
                            {line.availableUnits.map((u) => (
                              <option key={u.unitName} value={u.unitName}>
                                {u.unitName}
                              </option>
                            ))}
                          </Select>
                        </td>
                        <td className="px-2 py-2">
                          <Input
                            type="number"
                            min={0.1}
                            step="any"
                            className="h-7 text-xs px-2"
                            value={line.quantity}
                            onChange={(e) => {
                              const val = Math.max(0.01, Number(e.target.value));
                              setCart((prev) =>
                                prev.map((c, i) => (i === idx ? { ...c, quantity: val } : c))
                              );
                            }}
                          />
                        </td>
                        <td className="px-2 py-2">
                          <Input
                            type="number"
                            min={0}
                            step="any"
                            className="h-7 text-xs px-2"
                            value={line.rate}
                            onChange={(e) => {
                              const val = Math.max(0, Number(e.target.value));
                              setCart((prev) =>
                                prev.map((c, i) => (i === idx ? { ...c, rate: val } : c))
                              );
                            }}
                          />
                        </td>
                        <td className="px-2 py-2">
                          <Input
                            type="number"
                            min={0}
                            max={100}
                            className="h-7 text-xs px-2"
                            value={line.discountPercent}
                            onChange={(e) => {
                              const val = Math.min(100, Math.max(0, Number(e.target.value)));
                              setCart((prev) =>
                                prev.map((c, i) => (i === idx ? { ...c, discountPercent: val } : c))
                              );
                            }}
                          />
                        </td>
                        <td className="px-2 py-2 text-right font-semibold">
                          {formatINR(lineTotal)}
                        </td>
                        <td className="px-2 py-2 text-center">
                          <button
                            type="button"
                            onClick={() => setCart((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Totals & Payment */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Payment Mode
                  </label>
                  <Select
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value as any)}
                  >
                    <option value="CASH">Cash</option>
                    <option value="UPI">UPI</option>
                    <option value="CARD">Card</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                    <option value="CHEQUE">Cheque</option>
                  </Select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    Paid Amount (₹)
                  </label>
                  <Input
                    type="number"
                    placeholder={
                      invoiceType === "CASH" ? String(totals.grandTotal) : "0"
                    }
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(e.target.value)}
                  />
                </div>
              </div>
              <Input
                placeholder="Notes / Vehicle No. / Site Ref..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>

            <div className="rounded-xl bg-slate-50 p-4 border border-slate-200 space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Taxable Amount:</span>
                <span>{formatINR(totals.taxable)}</span>
              </div>
              {isInterState ? (
                <div className="flex justify-between text-slate-600">
                  <span>IGST (Inter-state):</span>
                  <span>{formatINR(totals.igst)}</span>
                </div>
              ) : (
                <>
                  <div className="flex justify-between text-slate-600">
                    <span>CGST:</span>
                    <span>{formatINR(totals.cgst)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>SGST:</span>
                    <span>{formatINR(totals.sgst)}</span>
                  </div>
                </>
              )}
              <div className="flex justify-between text-slate-500">
                <span>Round Off:</span>
                <span>{totals.roundOff.toFixed(2)}</span>
              </div>
              <div className="flex justify-between border-t border-slate-300 pt-2 text-base font-bold text-slate-900">
                <span>Grand Total:</span>
                <span>{formatINR(totals.grandTotal)}</span>
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-3">
            <Button
              type="button"
              variant="outline"
              disabled={cart.length === 0 || submitting}
              onClick={() => handleSave(true)}
            >
              <PauseCircle className="h-4 w-4" /> Hold Bill (F8)
            </Button>
            <Button
              type="button"
              size="lg"
              disabled={cart.length === 0 || submitting}
              onClick={() => handleSave(false)}
            >
              <CheckCircle2 className="h-4 w-4" />{" "}
              {submitting ? "Saving..." : "Save & Print (F9)"}
            </Button>
          </div>
        </Card>
      </div>

      {/* Quick Add Customer Dialog */}
      <Dialog
        open={quickCustOpen}
        onClose={() => setQuickCustOpen(false)}
        title="Quick Add Customer"
      >
        <form onSubmit={handleQuickAddCustomer} className="space-y-3">
          <Input
            placeholder="Customer / Firm Name *"
            value={newCust.name}
            onChange={(e) => setNewCust({ ...newCust, name: e.target.value })}
            required
          />
          <Input
            placeholder="Phone Number *"
            value={newCust.phone}
            onChange={(e) => setNewCust({ ...newCust, phone: e.target.value })}
            required
          />
          <div className="grid grid-cols-2 gap-2">
            <Select
              value={newCust.customerType}
              onChange={(e) => setNewCust({ ...newCust, customerType: e.target.value })}
            >
              <option value="RETAIL">Retail</option>
              <option value="CONTRACTOR">Contractor</option>
              <option value="WHOLESALE">Wholesale</option>
            </Select>
            <Select
              value={newCust.stateCode}
              onChange={(e) => {
                const st = INDIAN_STATES.find((s) => s.code === e.target.value);
                setNewCust({
                  ...newCust,
                  stateCode: e.target.value,
                  state: st?.name || "Maharashtra",
                });
              }}
            >
              {INDIAN_STATES.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.name} ({s.code})
                </option>
              ))}
            </Select>
          </div>
          <Input
            placeholder="GSTIN (Optional)"
            value={newCust.gstin}
            onChange={(e) => setNewCust({ ...newCust, gstin: e.target.value.toUpperCase() })}
          />
          <Button type="submit" className="w-full">
            Save Customer
          </Button>
        </form>
      </Dialog>

      {/* Held Bills Dialog */}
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
              <Button size="sm" onClick={() => handleResumeHeld(b)}>
                <Printer className="h-3.5 w-3.5" /> Resume &amp; Bill
              </Button>
            </div>
          ))}
        </div>
      </Dialog>

      {/* Print Modal */}
      <InvoicePrintModal invoice={printedInvoice} onClose={() => setPrintedInvoice(null)} />
    </div>
  );
}

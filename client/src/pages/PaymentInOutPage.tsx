import React, { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { Plus, Printer, Search, X, Download, CheckCircle2, XCircle, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { formatDate, formatINR } from "@/lib/format";
import { exportToExcel } from "@/lib/export";
import { amountInIndianWords, printPaymentVoucher } from "@/lib/paymentVoucherPrint";
import { Button, Input, Select, Badge, DataTable, Dialog } from "@/components/ui";
import type { ColumnDef } from "@tanstack/react-table";

interface UnpaidBill {
  id: string;
  docNumber: string;
  date: string;
  totalAmount: number;
  balanceAmount: number;
}

export function PaymentInOutPage({ modeType }: { modeType: "IN" | "OUT" }) {
  const { shop, user } = useAuth();
  const isAdmin = user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";
  const isPaymentIn = modeType === "IN";
  const partyType = isPaymentIn ? "CUSTOMER" : "VENDOR";
  const location = useLocation();
  const prefillInvoice = (location.state as any)?.prefillInvoice;

  const [payments, setPayments] = useState<any[]>([]);
  const [parties, setParties] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [search, setSearch] = useState("");
  const [modeFilter, setModeFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  // Slide-over drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedPartyId, setSelectedPartyId] = useState("");
  const [unpaidBills, setUnpaidBills] = useState<UnpaidBill[]>([]);
  const [billPayMap, setBillPayMap] = useState<Record<string, number>>({});
  const [payMode, setPayMode] = useState("CASH");
  const [onAccountAmount, setOnAccountAmount] = useState<string>("");
  const [referenceNo, setReferenceNo] = useState("");
  const [notes, setNotes] = useState("");
  const [chequeNumber, setChequeNumber] = useState("");
  const [chequeBank, setChequeBank] = useState("");
  const [saving, setSaving] = useState(false);

  const [receiptPrint, setReceiptPrint] = useState<any | null>(null);

  const load = async () => {
    const params = new URLSearchParams({ partyType });
    if (modeFilter) params.set("mode", modeFilter);
    if (fromDate) params.set("from", fromDate);
    if (toDate) params.set("to", toDate);

    const [payRes, partyRes, accRes] = await Promise.all([
      api<{ payments: any[] }>(`/accounts/payments?${params.toString()}`),
      isPaymentIn
        ? api<{ customers: any[] }>("/customers")
        : api<{ vendors: any[] }>("/vendors"),
      api<{ accounts: any[] }>("/accounts/list").catch(() => ({ accounts: [] })),
    ]);
    setPayments(payRes.payments);
    setParties(isPaymentIn ? (partyRes as any).customers : (partyRes as any).vendors);
    setAccounts(accRes.accounts || []);
  };

  useEffect(() => {
    load();
  }, [modeType, modeFilter]);

  useEffect(() => {
    if (isPaymentIn && prefillInvoice) {
      setDrawerOpen(true);
      setSelectedPartyId(prefillInvoice.customerId || "");
      setNotes(`Payment against ${prefillInvoice.invoiceNumber}`);
    }
  }, [isPaymentIn, prefillInvoice?.id]);

  useEffect(() => {
    if (!selectedPartyId) {
      setUnpaidBills([]);
      setBillPayMap({});
      return;
    }
    api<{ bills: UnpaidBill[] }>(
      `/accounts/unpaid-bills?partyType=${partyType}&partyId=${selectedPartyId}`
    ).then((res) => {
      setUnpaidBills(res.bills);
      if (isPaymentIn && prefillInvoice && prefillInvoice.customerId === selectedPartyId) {
        const matched = res.bills.find((b) => b.id === prefillInvoice.id);
        if (matched) {
          setBillPayMap({ [matched.id]: matched.balanceAmount });
          setOnAccountAmount("");
        } else {
          setBillPayMap({});
          const amt =
            prefillInvoice.balanceAmount > 0
              ? prefillInvoice.balanceAmount
              : prefillInvoice.totalAmount || 0;
          setOnAccountAmount(amt > 0 ? String(amt) : "");
        }
      } else {
        setBillPayMap({});
      }
    });
  }, [selectedPartyId, partyType]);

  const allocatedTotal = useMemo(
    () => Object.values(billPayMap).reduce((s, v) => s + (Number(v) || 0), 0),
    [billPayMap]
  );

  const finalAmount = allocatedTotal > 0 ? allocatedTotal : Number(onAccountAmount || 0);

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return payments;
    return payments.filter((p) => {
      const partyName = (p.customer?.name || p.vendor?.name || "").toLowerCase();
      return p.receiptNumber.toLowerCase().includes(q) || partyName.includes(q);
    });
  }, [payments, search]);

  const handleSavePayment = async () => {
    if (!selectedPartyId || finalAmount <= 0) return;
    setSaving(true);
    try {
      const allocations = Object.entries(billPayMap)
        .filter(([, amt]) => Number(amt) > 0)
        .map(([billId, amount]) => ({ billId, amount: Number(amount) }));

      await api("/accounts/payments", {
        method: "POST",
        body: JSON.stringify({
          partyType,
          customerId: isPaymentIn ? selectedPartyId : null,
          vendorId: !isPaymentIn ? selectedPartyId : null,
          allocations: allocations.length > 0 ? allocations : undefined,
          mode: payMode,
          amount: finalAmount,
          chequeNumber: payMode === "CHEQUE" ? chequeNumber : null,
          chequeBank: payMode === "CHEQUE" ? chequeBank : null,
          referenceNo: referenceNo || null,
          notes: notes || null,
          accountId: selectedAccountId || null,
        }),
      });
      setDrawerOpen(false);
      setSelectedPartyId("");
      setSelectedAccountId("");
      setBillPayMap({});
      setOnAccountAmount("");
      setReferenceNo("");
      setNotes("");
      await load();
    } finally {
      setSaving(false);
    }
  };

  const columns: ColumnDef<any>[] = [
    { accessorKey: "receiptNumber", header: "Receipt #" },
    {
      accessorKey: "paymentDate",
      header: "Date",
      cell: ({ row }) => formatDate(row.original.paymentDate),
    },
    {
      header: isPaymentIn ? "Customer" : "Vendor",
      cell: ({ row }) => (
        <span className="font-medium text-slate-900">
          {row.original.customer?.name || row.original.vendor?.name || "-"}
        </span>
      ),
    },
    {
      accessorKey: "mode",
      header: "Mode",
      cell: ({ row }) => <Badge variant="info">{row.original.mode}</Badge>,
    },
    {
      accessorKey: "accountName",
      header: "Bank / Account",
      cell: ({ row }) => (
        <span className="text-xs font-medium text-indigo-700">
          {row.original.accountName || "-"}
        </span>
      ),
    },
    {
      accessorKey: "amount",
      header: "Amount",
      cell: ({ row }) => (
        <span className={`font-bold ${isPaymentIn ? "text-emerald-700" : "text-rose-600"}`}>
          {formatINR(row.original.amount)}
        </span>
      ),
    },
    { accessorKey: "referenceNo", header: "Ref #", cell: ({ row }) => row.original.referenceNo || "-" },
    {
      accessorKey: "approvalStatus",
      header: "Status",
      cell: ({ row }) => {
        const st = row.original.approvalStatus || "PENDING";
        return (
          <Badge
            variant={st === "APPROVED" ? "success" : st === "REJECTED" ? "danger" : "warning"}
          >
            {st}
          </Badge>
        );
      },
    },
    {
      id: "actions",
      header: "Actions",
      cell: ({ row }) => {
        const p = row.original;
        const st = p.approvalStatus || "PENDING";
        const canDelete = st !== "APPROVED" || isAdmin;
        return (
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setReceiptPrint(p)}
              title="Print Receipt"
            >
              <Printer className="h-3.5 w-3.5" />
            </Button>
            {isAdmin && st !== "APPROVED" && (
              <Button
                size="sm"
                variant="outline"
                title="Approve Payment"
                onClick={async () => {
                  await api(`/accounts/payments/${p.id}/approval`, {
                    method: "PATCH",
                    body: JSON.stringify({ status: "APPROVED" }),
                  });
                  await load();
                }}
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              </Button>
            )}
            {isAdmin && st !== "REJECTED" && (
              <Button
                size="sm"
                variant="outline"
                title="Reject Payment"
                onClick={async () => {
                  await api(`/accounts/payments/${p.id}/approval`, {
                    method: "PATCH",
                    body: JSON.stringify({ status: "REJECTED" }),
                  });
                  await load();
                }}
              >
                <XCircle className="h-3.5 w-3.5 text-amber-600" />
              </Button>
            )}
            {canDelete && (
              <Button
                size="sm"
                variant="outline"
                title="Delete Payment"
                onClick={async () => {
                  if (!window.confirm(`Delete payment ${p.receiptNumber}?`)) return;
                  try {
                    await api(`/accounts/payments/${p.id}`, { method: "DELETE" });
                    await load();
                  } catch (err: any) {
                    alert(err?.message || "Failed to delete payment.");
                  }
                }}
              >
                <Trash2 className="h-3.5 w-3.5 text-rose-600" />
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-4">
      {/* Header + Separate Payment In / Payment Out Action */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            {isPaymentIn ? "Payment In (Customer Receipts)" : "Payment Out (Vendor Payments)"}
          </h2>
          <p className="text-xs text-slate-500">
            {isPaymentIn
              ? "Record money received from customers against invoices or on account"
              : "Record payments made to vendors against purchase bills"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            onClick={() => {
              const rows = payments.map((p: any) => ({
                ReceiptNumber: p.receiptNumber,
                Date: formatDate(p.paymentDate),
                Party: p.customer?.name || p.vendor?.name || "-",
                InvoiceOrBillNo:
                  p.invoice?.invoiceNumber || p.purchase?.purchaseNumber || "On Account",
                Mode: p.mode,
                Amount: p.amount,
                Reference: p.referenceNo || "",
                Notes: p.notes || "",
              }));
              exportToExcel(
                rows,
                `Novation_${isPaymentIn ? "PaymentIn" : "PaymentOut"}_${new Date().toISOString().slice(0, 10)}`,
                isPaymentIn ? "PaymentIn" : "PaymentOut"
              );
            }}
          >
            <Download className="h-4 w-4 text-emerald-600" /> Export
          </Button>
          <Button
            onClick={() => setDrawerOpen(true)}
            className={isPaymentIn ? "bg-emerald-600 hover:bg-emerald-700" : "bg-indigo-600 hover:bg-indigo-700"}
          >
            <Plus className="h-4 w-4" />
            {isPaymentIn ? "Create Payment In" : "Create Payment Out"}
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-60">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            placeholder="Search receipt # or party..."
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Input type="date" className="w-36" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
        <Input type="date" className="w-36" value={toDate} onChange={(e) => setToDate(e.target.value)} />
        <Select className="w-40" value={modeFilter} onChange={(e) => setModeFilter(e.target.value)}>
          <option value="">All Modes</option>
          <option value="CASH">Cash</option>
          <option value="UPI">UPI</option>
          <option value="CARD">Card</option>
          <option value="BANK_TRANSFER">Bank Transfer</option>
          <option value="CHEQUE">Cheque</option>
        </Select>
        <Button variant="outline" onClick={load}>
          Filter
        </Button>
      </div>

      <DataTable data={filteredPayments} columns={columns} />

      {/* Slide-over Create Payment Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/50 backdrop-blur-xs">
          <div className="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h3 className="text-base font-bold text-slate-900">
                {isPaymentIn ? "Create Payment In" : "Create Payment Out"}
              </h3>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  disabled={!selectedPartyId || finalAmount <= 0 || saving}
                  onClick={handleSavePayment}
                >
                  {saving ? "Saving..." : "Save"}
                </Button>
                <Button size="sm" variant="outline" onClick={() => setDrawerOpen(false)}>
                  Cancel
                </Button>
              </div>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-slate-700">
                    {isPaymentIn ? "Select Customer *" : "Select Vendor *"}
                  </label>
                  <Select
                    value={selectedPartyId}
                    onChange={(e) => setSelectedPartyId(e.target.value)}
                  >
                    <option value="">-- Select --</option>
                    {parties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} (Bal: {formatINR(p.currentBalance)})
                      </option>
                    ))}
                  </Select>
                </div>

                <div>
                  <label className="mb-1 block font-medium text-slate-700">Payment Mode</label>
                  <Select value={payMode} onChange={(e) => setPayMode(e.target.value)}>
                    <option value="CASH">Cash</option>
                    <option value="UPI">UPI</option>
                    <option value="CARD">Card</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                    <option value="CHEQUE">Cheque</option>
                  </Select>
                </div>

                <div className="sm:col-span-2">
                  <div className="mb-1 flex items-center justify-between">
                    <label className="block font-medium text-slate-700">
                      Bank / Cash Account
                    </label>
                    {accounts.length === 0 && (
                      <a
                        href="/settings"
                        className="text-[11px] font-semibold text-indigo-600 hover:underline"
                      >
                        + Add Account in Organization Settings
                      </a>
                    )}
                  </div>
                  <Select
                    value={selectedAccountId}
                    onChange={(e) => setSelectedAccountId(e.target.value)}
                  >
                    <option value="">-- Select Bank / Cash Account --</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.accountName} ({a.accountNumber}) — Bal: {formatINR(a.balance)}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              {payMode === "CHEQUE" && (
                <div className="grid grid-cols-2 gap-3">
                  <Input
                    placeholder="Cheque Number"
                    value={chequeNumber}
                    onChange={(e) => setChequeNumber(e.target.value)}
                  />
                  <Input
                    placeholder="Bank Name"
                    value={chequeBank}
                    onChange={(e) => setChequeBank(e.target.value)}
                  />
                </div>
              )}

              {/* Unpaid Bills Table */}
              <div className="rounded-lg border border-slate-200 overflow-hidden">
                <div className="bg-slate-50 px-3 py-2 font-semibold text-slate-700 border-b border-slate-200">
                  {isPaymentIn ? "Pending Customer Invoices" : "Pending Vendor Bills"}
                </div>
                {unpaidBills.length === 0 ? (
                  <p className="p-4 text-center text-slate-400">
                    {selectedPartyId
                      ? "No pending unpaid bills. Enter an On-Account amount below."
                      : "Select a party to view pending bills."}
                  </p>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 border-b">
                      <tr>
                        <th className="p-2.5 w-8"></th>
                        <th className="p-2.5">Bill #</th>
                        <th className="p-2.5">Date</th>
                        <th className="p-2.5 text-right">Total</th>
                        <th className="p-2.5 text-right">Balance</th>
                        <th className="p-2.5 w-28 text-right">Pay</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {unpaidBills.map((b) => {
                        const checked = (billPayMap[b.id] ?? 0) > 0;
                        return (
                          <tr key={b.id} className={checked ? "bg-indigo-50/40" : ""}>
                            <td className="p-2.5">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setBillPayMap((prev) => ({
                                      ...prev,
                                      [b.id]: b.balanceAmount,
                                    }));
                                  } else {
                                    setBillPayMap((prev) => {
                                      const copy = { ...prev };
                                      delete copy[b.id];
                                      return copy;
                                    });
                                  }
                                }}
                              />
                            </td>
                            <td className="p-2.5 font-semibold text-slate-800">{b.docNumber}</td>
                            <td className="p-2.5 text-slate-500">{formatDate(b.date)}</td>
                            <td className="p-2.5 text-right">{formatINR(b.totalAmount)}</td>
                            <td className="p-2.5 text-right font-medium text-rose-600">
                              {formatINR(b.balanceAmount)}
                            </td>
                            <td className="p-2.5">
                              <Input
                                type="number"
                                min={0}
                                max={b.balanceAmount}
                                step="any"
                                placeholder="Pay"
                                className="h-7 text-right"
                                value={billPayMap[b.id] ?? ""}
                                onChange={(e) => {
                                  const val = Number(e.target.value);
                                  setBillPayMap((prev) => ({
                                    ...prev,
                                    [b.id]: Math.min(b.balanceAmount, Math.max(0, val)),
                                  }));
                                }}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>

              {allocatedTotal === 0 && (
                <div>
                  <label className="mb-1 block font-medium text-slate-700">
                    On-Account / Advance Amount (₹)
                  </label>
                  <Input
                    type="number"
                    min={0}
                    step="any"
                    placeholder="Enter amount..."
                    value={onAccountAmount}
                    onChange={(e) => setOnAccountAmount(e.target.value)}
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <Input
                  placeholder="Reference / UTR #"
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                />
                <Input
                  placeholder="Notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-5 py-4">
              <span className="text-sm font-semibold text-slate-700">Total</span>
              <span className="rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-base font-bold text-slate-900">
                {formatINR(finalAmount)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Printable Receipt */}
      <Dialog
        open={Boolean(receiptPrint)}
        onClose={() => setReceiptPrint(null)}
        title={`${isPaymentIn ? "Receipt Voucher" : "Payment Voucher"} — ${receiptPrint?.receiptNumber}`}
        maxWidth="max-w-lg"
      >
        {receiptPrint && (
          <div className="space-y-3 text-sm">
            <div className="rounded-lg border border-slate-200 p-4 space-y-2 text-xs">
              <div className="flex justify-between border-b border-slate-100 pb-2">
                <div>
                  <p className="font-bold text-slate-900">{shop?.name || "Company"}</p>
                  {shop?.gstin && <p className="text-slate-500">GSTIN: {shop.gstin}</p>}
                </div>
                <div className="text-right">
                  <p className="font-bold text-indigo-700">{receiptPrint.receiptNumber}</p>
                  <p className="text-slate-500">{formatDate(receiptPrint.paymentDate)}</p>
                </div>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{isPaymentIn ? "Customer:" : "Vendor:"}</span>
                <span className="font-semibold text-slate-900">
                  {receiptPrint.customer?.name || receiptPrint.vendor?.name || "-"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Against Document:</span>
                <span className="font-medium">
                  {receiptPrint.invoice?.invoiceNumber ||
                    receiptPrint.purchase?.purchaseNumber ||
                    "On Account"}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Mode / Ref:</span>
                <span>
                  {receiptPrint.mode}
                  {receiptPrint.referenceNo ? ` (${receiptPrint.referenceNo})` : ""}
                </span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold">
                <span>Total Amount:</span>
                <span>{formatINR(receiptPrint.amount)}</span>
              </div>
              <p className="text-[11px] text-slate-500 uppercase">
                {amountInIndianWords(receiptPrint.amount)}
              </p>
            </div>
            <Button
              className="w-full no-print"
              onClick={() => printPaymentVoucher(receiptPrint, shop)}
            >
              <Printer className="h-4 w-4" /> Print {isPaymentIn ? "Receipt Voucher" : "Payment Voucher"}
            </Button>
          </div>
        )}
      </Dialog>
    </div>
  );
}

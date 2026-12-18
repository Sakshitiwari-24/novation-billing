import React, { useEffect, useState } from "react";
import { Plus, Printer, Download } from "lucide-react";
import { api, readApiCache } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { formatDate, formatINR } from "@/lib/format";
import { exportToExcel } from "@/lib/export";
import { printPaymentVoucher } from "@/lib/paymentVoucherPrint";
import { Button, Input, Select, Badge, Dialog, DataTable, Card } from "@/components/ui";
import type { ColumnDef } from "@tanstack/react-table";

export function AccountsPage() {
  const { shop } = useAuth();
  const [tab, setTab] = useState<"PAYMENTS" | "EXPENSES" | "CASHBOOK" | "BANKBOOK" | "DAYEND">(
    "PAYMENTS"
  );
  const [payments, setPayments] = useState<any[]>(
    () => readApiCache<{ payments: any[] }>("/accounts/payments")?.payments || []
  );
  const [expenses, setExpenses] = useState<any[]>(
    () => readApiCache<{ expenses: any[] }>("/accounts/expenses")?.expenses || []
  );
  const [bookData, setBookData] = useState<any | null>(null);
  const [dayEndData, setDayEndData] = useState<any | null>(null);
  const [customers, setCustomers] = useState<any[]>(
    () => readApiCache<{ customers: any[] }>("/customers")?.customers || []
  );
  const [vendors, setVendors] = useState<any[]>(
    () => readApiCache<{ vendors: any[] }>("/vendors")?.vendors || []
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [payOpen, setPayOpen] = useState(false);
  const [payForm, setPayForm] = useState<any>({
    partyType: "CUSTOMER",
    customerId: "",
    vendorId: "",
    mode: "CASH",
    amount: 0,
    autoAdjust: true,
    chequeNumber: "",
    chequeBank: "",
    referenceNo: "",
    notes: "",
  });

  const [expOpen, setExpOpen] = useState(false);
  const [expForm, setExpForm] = useState({
    category: "TRANSPORT",
    description: "",
    amount: 0,
    mode: "CASH",
  });

  const [actualCash, setActualCash] = useState(0);
  const [closingNotes, setClosingNotes] = useState("");
  const [receiptPrint, setReceiptPrint] = useState<any | null>(null);

  useEffect(() => {
    Promise.all([
      api<{ customers: any[] }>("/customers"),
      api<{ vendors: any[] }>("/vendors"),
    ])
      .then(([cu, ve]) => {
        setCustomers(cu.customers || []);
        setVendors(ve.vendors || []);
      })
      .catch(() => {});
  }, []);

  const load = async () => {
    setError("");
    setLoading(true);
    try {
      if (tab === "PAYMENTS") {
        const res = await api<{ payments: any[] }>("/accounts/payments");
        setPayments(res.payments || []);
      } else if (tab === "EXPENSES") {
        const res = await api<{ expenses: any[] }>("/accounts/expenses");
        setExpenses(res.expenses || []);
      } else if (tab === "CASHBOOK") {
        setBookData(await api("/accounts/cash-bank-book?book=CASH"));
      } else if (tab === "BANKBOOK") {
        setBookData(await api("/accounts/cash-bank-book?book=BANK"));
      } else {
        const res = await api<any>("/accounts/day-closing");
        setDayEndData(res);
        setActualCash(res?.todaySummary?.expectedCash ?? 0);
      }
    } catch (err: any) {
      setError(err?.message || "Failed to load Cash Book / Day-End data. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [tab]);

  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    await api("/accounts/payments", {
      method: "POST",
      body: JSON.stringify({
        ...payForm,
        amount: Number(payForm.amount),
      }),
    });
    setPayOpen(false);
    load();
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    await api("/accounts/expenses", {
      method: "POST",
      body: JSON.stringify({
        ...expForm,
        amount: Number(expForm.amount),
      }),
    });
    setExpOpen(false);
    load();
  };

  const handleDayClosing = async (e: React.FormEvent) => {
    e.preventDefault();
    await api("/accounts/day-closing", {
      method: "POST",
      body: JSON.stringify({
        ...dayEndData.todaySummary,
        actualCash: Number(actualCash),
        notes: closingNotes,
      }),
    });
    load();
  };

  const paymentCols: ColumnDef<any>[] = [
    { accessorKey: "receiptNumber", header: "Receipt #" },
    {
      accessorKey: "paymentDate",
      header: "Date",
      cell: ({ row }) => formatDate(row.original.paymentDate),
    },
    {
      header: "Party",
      cell: ({ row }) => row.original.customer?.name || row.original.vendor?.name || "-",
    },
    {
      accessorKey: "direction",
      header: "Type",
      cell: ({ row }) => (
        <Badge variant={row.original.direction === "IN" ? "success" : "warning"}>
          {row.original.direction === "IN" ? "Received" : "Paid"}
        </Badge>
      ),
    },
    {
      accessorKey: "mode",
      header: "Mode",
      cell: ({ row }) => (
        <div>
          <span>{row.original.mode}</span>
          {row.original.chequeStatus && (
            <Badge className="ml-1.5" variant="info">
              {row.original.chequeStatus}
            </Badge>
          )}
        </div>
      ),
    },
    {
      accessorKey: "amount",
      header: "Amount",
      cell: ({ row }) => <span className="font-bold">{formatINR(row.original.amount)}</span>,
    },
    {
      id: "actions",
      header: "Receipt",
      cell: ({ row }) => (
        <Button size="sm" variant="outline" onClick={() => setReceiptPrint(row.original)}>
          <Printer className="h-3.5 w-3.5" />
        </Button>
      ),
    },
  ];

  const expenseCols: ColumnDef<any>[] = [
    { accessorKey: "expenseNumber", header: "Exp #" },
    {
      accessorKey: "expenseDate",
      header: "Date",
      cell: ({ row }) => formatDate(row.original.expenseDate),
    },
    { accessorKey: "category", header: "Category" },
    { accessorKey: "description", header: "Description" },
    { accessorKey: "mode", header: "Mode" },
    {
      accessorKey: "amount",
      header: "Amount",
      cell: ({ row }) => <span className="font-semibold text-rose-600">{formatINR(row.original.amount)}</span>,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "PAYMENTS", label: "Payments" },
              { id: "EXPENSES", label: "Expenses" },
              { id: "CASHBOOK", label: "Cash Book" },
              { id: "BANKBOOK", label: "Bank / UPI Book" },
              { id: "DAYEND", label: "Day-End Closing" },
            ] as const
          ).map((t) => (
            <Button
              key={t.id}
              size="sm"
              variant={tab === t.id ? "primary" : "outline"}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </Button>
          ))}
        </div>

        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              const today = new Date().toISOString().slice(0, 10);
              if (tab === "PAYMENTS") {
                const rows = payments.map((p: any) => ({
                  ReceiptNumber: p.receiptNumber,
                  Date: formatDate(p.paymentDate),
                  Party: p.customer?.name || p.vendor?.name || "-",
                  Type: p.direction === "IN" ? "Received" : "Paid",
                  Mode: p.mode,
                  ChequeStatus: p.chequeStatus || "",
                  Amount: p.amount,
                  Reference: p.referenceNo || "",
                  Notes: p.notes || "",
                }));
                exportToExcel(rows, `Novation_Payments_${today}`, "Payments");
              } else if (tab === "EXPENSES") {
                const rows = expenses.map((ex: any) => ({
                  ExpenseNumber: ex.expenseNumber,
                  Date: formatDate(ex.expenseDate),
                  Category: ex.category,
                  Description: ex.description,
                  Mode: ex.mode,
                  Amount: ex.amount,
                }));
                exportToExcel(rows, `Novation_Expenses_${today}`, "Expenses");
              } else if (tab === "CASHBOOK" || tab === "BANKBOOK") {
                const rows = (bookData?.entries || []).map((e: any) => ({
                  Date: formatDate(e.date),
                  Reference: e.ref,
                  PartyOrCategory: e.party,
                  Mode: e.mode,
                  InAmount: e.inAmount || 0,
                  OutAmount: e.outAmount || 0,
                }));
                exportToExcel(
                  rows,
                  `Novation_${tab === "CASHBOOK" ? "CashBook" : "BankBook"}_${today}`,
                  tab === "CASHBOOK" ? "CashBook" : "BankBook"
                );
              } else if (tab === "DAYEND") {
                const rows = (dayEndData?.closings || []).map((h: any) => ({
                  Date: formatDate(h.closingDate),
                  OpeningCash: h.openingCash,
                  CashReceipts: h.cashReceipts,
                  CashPayments: h.cashPayments,
                  CashExpenses: h.cashExpenses,
                  ExpectedCash: h.expectedCash,
                  ActualCash: h.actualCash,
                  Variance: h.variance,
                  Notes: h.notes || "",
                }));
                exportToExcel(rows, `Novation_DayEndClosing_${today}`, "DayEnd");
              }
            }}
          >
            <Download className="h-4 w-4 text-emerald-600" /> Export
          </Button>
          <Button size="sm" onClick={() => setPayOpen(true)}>
            <Plus className="h-4 w-4" /> Record Payment
          </Button>
          <Button size="sm" variant="outline" onClick={() => setExpOpen(true)}>
            <Plus className="h-4 w-4" /> Add Expense
          </Button>
        </div>
      </div>

      {error && (
        <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700">
          <span>{error}</span>
          <Button size="sm" variant="outline" onClick={load}>
            Retry
          </Button>
        </div>
      )}

      {loading && !payments.length && !bookData && !dayEndData && (
        <Card className="p-6 text-center text-xs text-slate-500">Loading {tab.toLowerCase()}...</Card>
      )}

      {tab === "PAYMENTS" && <DataTable data={payments} columns={paymentCols} />}
      {tab === "EXPENSES" && <DataTable data={expenses} columns={expenseCols} />}

      {(tab === "CASHBOOK" || tab === "BANKBOOK") && bookData && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card className="p-4">
              <p className="text-xs text-slate-500">Total In</p>
              <p className="text-lg font-bold text-emerald-600">{formatINR(bookData.totalIn)}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Total Out</p>
              <p className="text-lg font-bold text-rose-600">{formatINR(bookData.totalOut)}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Net Balance</p>
              <p className="text-lg font-bold text-slate-900">{formatINR(bookData.netBalance)}</p>
            </Card>
          </div>
          <DataTable
            data={bookData.entries || []}
            columns={[
              { accessorKey: "date", header: "Date", cell: ({ row }) => formatDate(row.original.date) },
              { accessorKey: "ref", header: "Ref" },
              { accessorKey: "party", header: "Party / Category" },
              { accessorKey: "mode", header: "Mode" },
              {
                accessorKey: "inAmount",
                header: "In",
                cell: ({ row }) => (row.original.inAmount ? formatINR(row.original.inAmount) : "-"),
              },
              {
                accessorKey: "outAmount",
                header: "Out",
                cell: ({ row }) => (row.original.outAmount ? formatINR(row.original.outAmount) : "-"),
              },
            ]}
          />
        </div>
      )}

      {tab === "DAYEND" && dayEndData && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card className="p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-800">Today&apos;s Cash Register</h3>
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">Opening Cash:</span>
                <span>{formatINR(dayEndData.todaySummary.openingCash)}</span>
              </div>
              <div className="flex justify-between text-emerald-700">
                <span>+ Cash Receipts:</span>
                <span>{formatINR(dayEndData.todaySummary.cashReceipts)}</span>
              </div>
              <div className="flex justify-between text-rose-600">
                <span>- Cash Vendor Payments:</span>
                <span>{formatINR(dayEndData.todaySummary.cashPayments)}</span>
              </div>
              <div className="flex justify-between text-rose-600">
                <span>- Cash Expenses:</span>
                <span>{formatINR(dayEndData.todaySummary.cashExpenses)}</span>
              </div>
              <div className="flex justify-between border-t pt-2 font-bold">
                <span>Expected Closing Cash:</span>
                <span>{formatINR(dayEndData.todaySummary.expectedCash)}</span>
              </div>
            </div>
            <form onSubmit={handleDayClosing} className="space-y-3 border-t pt-3">
              <div>
                <label className="mb-1 block text-xs font-medium">Actual Counted Cash (₹)</label>
                <Input
                  type="number"
                  value={actualCash}
                  onChange={(e) => setActualCash(Number(e.target.value))}
                  required
                />
              </div>
              <Input
                placeholder="Closing remarks..."
                value={closingNotes}
                onChange={(e) => setClosingNotes(e.target.value)}
              />
              <Button type="submit" className="w-full">
                Close Cash Register for Today
              </Button>
            </form>
          </Card>

          <Card className="p-5">
            <h3 className="mb-3 text-sm font-bold text-slate-800">Recent Day Closings</h3>
            <div className="divide-y text-xs">
              {(dayEndData.closings || []).map((c: any) => (
                <div key={c.id} className="flex justify-between py-2.5">
                  <div>
                    <p className="font-semibold">{formatDate(c.closingDate)}</p>
                    <p className="text-slate-400">Closed by {c.closedBy?.name}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold">{formatINR(c.actualCash)}</p>
                    <p className={c.variance === 0 ? "text-emerald-600" : "text-rose-600"}>
                      Variance: {formatINR(c.variance)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {/* Payment Modal */}
      <Dialog open={payOpen} onClose={() => setPayOpen(false)} title="Record Payment">
        <form onSubmit={handleSavePayment} className="space-y-3 text-xs">
          <Select
            value={payForm.partyType}
            onChange={(e) => setPayForm({ ...payForm, partyType: e.target.value })}
          >
            <option value="CUSTOMER">Receive from Customer (IN)</option>
            <option value="VENDOR">Pay to Vendor (OUT)</option>
          </Select>

          {payForm.partyType === "CUSTOMER" ? (
            <Select
              value={payForm.customerId}
              onChange={(e) => setPayForm({ ...payForm, customerId: e.target.value })}
              required
            >
              <option value="">Select Customer...</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} (Due: {formatINR(c.currentBalance)})
                </option>
              ))}
            </Select>
          ) : (
            <Select
              value={payForm.vendorId}
              onChange={(e) => setPayForm({ ...payForm, vendorId: e.target.value })}
              required
            >
              <option value="">Select Vendor...</option>
              {vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} (Payable: {formatINR(v.currentBalance)})
                </option>
              ))}
            </Select>
          )}

          <div className="grid grid-cols-2 gap-2">
            <Select
              value={payForm.mode}
              onChange={(e) => setPayForm({ ...payForm, mode: e.target.value })}
            >
              <option value="CASH">Cash</option>
              <option value="UPI">UPI</option>
              <option value="CARD">Card</option>
              <option value="BANK_TRANSFER">Bank Transfer</option>
              <option value="CHEQUE">Cheque</option>
            </Select>
            <Input
              type="number"
              min={1}
              step="any"
              placeholder="Amount (₹)"
              value={payForm.amount}
              onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })}
              required
            />
          </div>

          {payForm.mode === "CHEQUE" && (
            <div className="grid grid-cols-2 gap-2">
              <Input
                placeholder="Cheque No."
                value={payForm.chequeNumber}
                onChange={(e) => setPayForm({ ...payForm, chequeNumber: e.target.value })}
              />
              <Input
                placeholder="Bank Name"
                value={payForm.chequeBank}
                onChange={(e) => setPayForm({ ...payForm, chequeBank: e.target.value })}
              />
            </div>
          )}

          <Input
            placeholder="Reference / Notes"
            value={payForm.notes}
            onChange={(e) => setPayForm({ ...payForm, notes: e.target.value })}
          />
          <Button type="submit" className="w-full">
            Save Payment (Auto-Adjust Oldest Bills)
          </Button>
        </form>
      </Dialog>

      {/* Expense Modal */}
      <Dialog open={expOpen} onClose={() => setExpOpen(false)} title="Add Expense">
        <form onSubmit={handleSaveExpense} className="space-y-3 text-xs">
          <Select
            value={expForm.category}
            onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
          >
            <option value="RENT">Shop Rent</option>
            <option value="SALARY">Staff Salary</option>
            <option value="TRANSPORT">Transport / Loading</option>
            <option value="ELECTRICITY">Electricity / Utilities</option>
            <option value="MAINTENANCE">Maintenance</option>
            <option value="MISC">Miscellaneous</option>
          </Select>
          <Input
            placeholder="Description *"
            value={expForm.description}
            onChange={(e) => setExpForm({ ...expForm, description: e.target.value })}
            required
          />
          <div className="grid grid-cols-2 gap-2">
            <Input
              type="number"
              min={1}
              placeholder="Amount (₹)"
              value={expForm.amount}
              onChange={(e) => setExpForm({ ...expForm, amount: Number(e.target.value) })}
              required
            />
            <Select
              value={expForm.mode}
              onChange={(e) => setExpForm({ ...expForm, mode: e.target.value })}
            >
              <option value="CASH">Cash</option>
              <option value="UPI">UPI</option>
              <option value="BANK_TRANSFER">Bank Transfer</option>
            </Select>
          </div>
          <Button type="submit" className="w-full">
            Save Expense
          </Button>
        </form>
      </Dialog>

      {/* Printable Payment Receipt */}
      <Dialog
        open={Boolean(receiptPrint)}
        onClose={() => setReceiptPrint(null)}
        title={`Payment Receipt — ${receiptPrint?.receiptNumber}`}
      >
        {receiptPrint && (
          <div className="space-y-3 text-sm">
            <div className="rounded-lg border p-4 space-y-2">
              <div className="flex justify-between">
                <span className="text-slate-500">Receipt #:</span>
                <span className="font-bold">{receiptPrint.receiptNumber}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Date:</span>
                <span>{formatDate(receiptPrint.paymentDate)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Party:</span>
                <span className="font-semibold">
                  {receiptPrint.customer?.name || receiptPrint.vendor?.name}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Mode:</span>
                <span>{receiptPrint.mode}</span>
              </div>
              <div className="flex justify-between border-t pt-2 text-base font-bold">
                <span>Amount:</span>
                <span>{formatINR(receiptPrint.amount)}</span>
              </div>
            </div>
            <Button
              className="w-full no-print"
              onClick={() => printPaymentVoucher(receiptPrint, shop)}
            >
              <Printer className="h-4 w-4" /> Print Receipt
            </Button>
          </div>
        )}
      </Dialog>
    </div>
  );
}

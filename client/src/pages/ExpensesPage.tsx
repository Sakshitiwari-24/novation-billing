import React, { useEffect, useMemo, useState } from "react";
import { Plus, Download, Search, Trash2, Receipt, Landmark } from "lucide-react";
import { api, readApiCache } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { formatDate, formatINR } from "@/lib/format";
import { exportToExcel } from "@/lib/export";
import { Button, Input, Select, Badge, Dialog, DataTable, Card } from "@/components/ui";
import type { ColumnDef } from "@tanstack/react-table";

const EXPENSE_CATEGORIES = [
  { value: "RENT", label: "Shop Rent" },
  { value: "SALARY", label: "Staff Salary" },
  { value: "TRANSPORT", label: "Transport / Loading" },
  { value: "ELECTRICITY", label: "Electricity / Utilities" },
  { value: "MAINTENANCE", label: "Maintenance" },
  { value: "MISC", label: "Miscellaneous" },
];

export function ExpensesPage() {
  const { user } = useAuth();
  const canDelete = user?.role === "ADMIN" || user?.role === "MANAGER";

  const [expenses, setExpenses] = useState<any[]>(
    () => readApiCache<{ expenses: any[] }>("/accounts/expenses")?.expenses || []
  );
  const [accounts, setAccounts] = useState<any[]>(
    () => readApiCache<{ accounts: any[] }>("/accounts/list")?.accounts || []
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const [expOpen, setExpOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [expForm, setExpForm] = useState({
    category: "TRANSPORT",
    description: "",
    amount: "",
    mode: "CASH",
    accountId: "",
    referenceNo: "",
    expenseDate: new Date().toISOString().slice(0, 10),
  });

  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadExpenses = async () => {
    setError("");
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (categoryFilter) params.set("category", categoryFilter);
      if (fromDate) params.set("from", fromDate);
      if (toDate) params.set("to", toDate);
      const qs = params.toString() ? `?${params.toString()}` : "";
      const res = await api<{ expenses: any[] }>(`/accounts/expenses${qs}`);
      setExpenses(res.expenses || []);
    } catch (err: any) {
      setError(err?.message || "Failed to load expenses.");
    } finally {
      setLoading(false);
    }
  };

  const loadAccounts = async () => {
    try {
      const res = await api<{ accounts: any[] }>("/accounts/list");
      setAccounts(res.accounts || []);
    } catch {
      // ignore background account list error
    }
  };

  useEffect(() => {
    loadExpenses();
  }, [categoryFilter, fromDate, toDate]);

  useEffect(() => {
    loadAccounts();
  }, []);

  const filteredExpenses = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return expenses;
    return expenses.filter((ex) =>
      [
        ex.expenseNumber,
        ex.category,
        ex.description,
        ex.mode,
        ex.accountName,
        ex.referenceNo,
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [expenses, search]);

  const summary = useMemo(() => {
    let total = 0;
    let cashTotal = 0;
    let bankTotal = 0;
    for (const ex of filteredExpenses) {
      const amt = Number(ex.amount || 0);
      total += amt;
      if (ex.mode === "CASH") cashTotal += amt;
      else bankTotal += amt;
    }
    return { total, cashTotal, bankTotal, count: filteredExpenses.length };
  }, [filteredExpenses]);

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    const amt = Number(expForm.amount);
    if (!amt || amt <= 0) {
      setFormError("Please enter a valid expense amount greater than 0.");
      return;
    }
    if (!expForm.description.trim()) {
      setFormError("Please enter an expense description.");
      return;
    }
    setSaving(true);
    try {
      await api("/accounts/expenses", {
        method: "POST",
        body: JSON.stringify({
          category: expForm.category,
          description: expForm.description.trim(),
          amount: amt,
          mode: expForm.mode,
          accountId: expForm.accountId || null,
          referenceNo: expForm.referenceNo.trim() || null,
          expenseDate: expForm.expenseDate || null,
        }),
      });
      setExpOpen(false);
      setExpForm({
        category: "TRANSPORT",
        description: "",
        amount: "",
        mode: "CASH",
        accountId: "",
        referenceNo: "",
        expenseDate: new Date().toISOString().slice(0, 10),
      });
      await Promise.all([loadExpenses(), loadAccounts()]);
    } catch (err: any) {
      setFormError(err?.message || "Failed to save expense.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteExpense = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/accounts/expenses/${deleteTarget.id}`, { method: "DELETE" });
      setDeleteTarget(null);
      await Promise.all([loadExpenses(), loadAccounts()]);
    } catch (err: any) {
      setError(err?.message || "Failed to delete expense.");
    } finally {
      setDeleting(false);
    }
  };

  const handleExport = () => {
    const today = new Date().toISOString().slice(0, 10);
    const rows = filteredExpenses.map((ex) => ({
      ExpenseNumber: ex.expenseNumber,
      Date: formatDate(ex.expenseDate),
      Category: ex.category,
      Description: ex.description,
      PaymentMode: ex.mode,
      BankAccount: ex.accountName || (ex.mode === "CASH" ? "Cash" : "-"),
      ReferenceNo: ex.referenceNo || "",
      Amount: ex.amount,
    }));
    exportToExcel(rows, `Novation_Expenses_${today}`, "Expenses");
  };

  const columns: ColumnDef<any>[] = [
    {
      accessorKey: "expenseNumber",
      header: "Exp #",
      cell: ({ row }) => (
        <span className="font-mono text-xs font-semibold text-slate-800">
          {row.original.expenseNumber}
        </span>
      ),
    },
    {
      accessorKey: "expenseDate",
      header: "Date",
      cell: ({ row }) => formatDate(row.original.expenseDate),
    },
    {
      accessorKey: "category",
      header: "Category",
      cell: ({ row }) => <Badge variant="info">{row.original.category}</Badge>,
    },
    {
      accessorKey: "description",
      header: "Description",
      cell: ({ row }) => (
        <div>
          <p className="font-medium text-slate-800">{row.original.description}</p>
          {row.original.referenceNo && (
            <p className="text-[11px] text-slate-400">Ref: {row.original.referenceNo}</p>
          )}
        </div>
      ),
    },
    {
      accessorKey: "mode",
      header: "Mode",
      cell: ({ row }) => <Badge variant="default">{row.original.mode}</Badge>,
    },
    {
      header: "Bank / Account",
      cell: ({ row }) =>
        row.original.accountName ? (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-indigo-700">
            <Landmark className="h-3.5 w-3.5" />
            {row.original.accountName}
          </span>
        ) : (
          <span className="text-xs text-slate-400">
            {row.original.mode === "CASH" ? "Cash Register" : "-"}
          </span>
        ),
    },
    {
      accessorKey: "amount",
      header: "Amount",
      cell: ({ row }) => (
        <span className="font-semibold text-rose-600">{formatINR(row.original.amount)}</span>
      ),
    },
    ...(canDelete
      ? [
          {
            id: "actions",
            header: "Action",
            cell: ({ row }: { row: { original: any } }) => (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setDeleteTarget(row.original)}
                title="Delete expense"
              >
                <Trash2 className="h-3.5 w-3.5 text-rose-600" />
              </Button>
            ),
          } as ColumnDef<any>,
        ]
      : []),
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
            <Receipt className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">Expenses</h2>
            <p className="text-xs text-slate-500">
              Track shop rent, salaries, utilities, transport & bank-linked expenses
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={handleExport}>
            <Download className="h-4 w-4 text-emerald-600" /> Export Excel
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setFormError("");
              setExpOpen(true);
            }}
          >
            <Plus className="h-4 w-4" /> Add Expense
          </Button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <p className="text-xs text-slate-500">Total Expenses</p>
          <p className="mt-1 text-lg font-bold text-rose-600">{formatINR(summary.total)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Cash Expenses</p>
          <p className="mt-1 text-lg font-bold text-slate-900">{formatINR(summary.cashTotal)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Bank / UPI / Card</p>
          <p className="mt-1 text-lg font-bold text-indigo-700">{formatINR(summary.bankTotal)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Total Entries</p>
          <p className="mt-1 text-lg font-bold text-slate-900">{summary.count}</p>
        </Card>
      </div>

      {/* Search & Filters */}
      <Card className="p-3">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <Input
              className="pl-8"
              placeholder="Search expense #, description, bank account..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
            <option value="">All Categories</option>
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>
          <Input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            title="From Date"
          />
          <div className="flex gap-2">
            <Input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              title="To Date"
            />
            {(search || categoryFilter || fromDate || toDate) && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setSearch("");
                  setCategoryFilter("");
                  setFromDate("");
                  setToDate("");
                }}
              >
                Clear
              </Button>
            )}
          </div>
        </div>
      </Card>

      {error && (
        <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700">
          <span>{error}</span>
          <Button size="sm" variant="outline" onClick={loadExpenses}>
            Retry
          </Button>
        </div>
      )}

      {loading && !expenses.length ? (
        <Card className="p-6 text-center text-xs text-slate-500">Loading expenses...</Card>
      ) : (
        <DataTable data={filteredExpenses} columns={columns} />
      )}

      {/* Add Expense Modal */}
      <Dialog open={expOpen} onClose={() => setExpOpen(false)} title="Add Expense">
        <form onSubmit={handleSaveExpense} className="space-y-3 text-xs">
          {formError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700">Category *</label>
              <Select
                value={expForm.category}
                onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">Expense Date *</label>
              <Input
                type="date"
                value={expForm.expenseDate}
                onChange={(e) => setExpForm({ ...expForm, expenseDate: e.target.value })}
                required
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium text-slate-700">Description *</label>
            <Input
              placeholder="e.g., Freight charges, Shop electricity bill"
              value={expForm.description}
              onChange={(e) => setExpForm({ ...expForm, description: e.target.value })}
              required
            />
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-slate-700">Amount (₹) *</label>
              <Input
                type="number"
                min={0.01}
                step="0.01"
                placeholder="Enter amount"
                value={expForm.amount}
                onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-slate-700">Payment Mode *</label>
              <Select
                value={expForm.mode}
                onChange={(e) => setExpForm({ ...expForm, mode: e.target.value })}
              >
                <option value="CASH">Cash</option>
                <option value="UPI">UPI</option>
                <option value="CARD">Card</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="CHEQUE">Cheque</option>
              </Select>
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium text-slate-700">
              Select Bank Account{" "}
              <span className="font-normal text-slate-400">
                (Optional — deducts from account balance)
              </span>
            </label>
            <Select
              value={expForm.accountId}
              onChange={(e) => setExpForm({ ...expForm, accountId: e.target.value })}
            >
              <option value="">-- None / Cash Register --</option>
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.accountName} ({acc.accountNumber}) — Bal: {formatINR(acc.balance)}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <label className="mb-1 block font-medium text-slate-700">
              Reference / Bill No. <span className="font-normal text-slate-400">(Optional)</span>
            </label>
            <Input
              placeholder="UPI Ref / Voucher / Bill No."
              value={expForm.referenceNo}
              onChange={(e) => setExpForm({ ...expForm, referenceNo: e.target.value })}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setExpOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Save Expense"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Delete Confirmation */}
      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Expense"
      >
        <div className="space-y-3 text-xs">
          <p className="text-slate-600">
            Are you sure you want to delete expense{" "}
            <span className="font-semibold text-slate-900">{deleteTarget?.expenseNumber}</span> (
            {formatINR(deleteTarget?.amount || 0)})?
            {deleteTarget?.accountName
              ? ` This will also restore the amount to ${deleteTarget.accountName}.`
              : ""}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              className="bg-rose-600 hover:bg-rose-700 text-white"
              onClick={handleDeleteExpense}
              disabled={deleting}
            >
              {deleting ? "Deleting..." : "Confirm Delete"}
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

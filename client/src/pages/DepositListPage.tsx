import React, { useEffect, useState } from "react";
import { Plus, Trash2, Download, Printer, Search } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { formatDate, formatINR } from "@/lib/format";
import { exportToCsv, exportToExcel } from "@/lib/export";
import { Button, Input, Select, Card, Dialog } from "@/components/ui";

export function DepositListPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";

  const [accounts, setAccounts] = useState<any[]>([]);
  const [deposits, setDeposits] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [depSearch, setDepSearch] = useState("");
  const [depDate, setDepDate] = useState("");
  const [depDebitAcc, setDepDebitAcc] = useState("");
  const [depCreditAcc, setDepCreditAcc] = useState("");
  const [depUser, setDepUser] = useState("");
  const [addDepOpen, setAddDepOpen] = useState(false);
  const [depForm, setDepForm] = useState({
    depositDate: new Date().toISOString().slice(0, 10),
    referenceNo: "",
    debitAccountId: "",
    creditAccountId: "",
    amount: 0,
    notes: "",
  });

  const loadAccounts = async () => {
    const r = await api<{ accounts: any[] }>("/accounts/list");
    setAccounts(r.accounts || []);
  };

  const loadDeposits = async () => {
    const p = new URLSearchParams();
    if (depDate) p.set("date", depDate);
    if (depDebitAcc) p.set("debitAccountId", depDebitAcc);
    if (depCreditAcc) p.set("creditAccountId", depCreditAcc);
    if (depUser) p.set("userId", depUser);
    const qs = p.toString() ? `?${p.toString()}` : "";
    const r = await api<{ deposits: any[] }>(`/accounts/deposits${qs}`);
    setDeposits(r.deposits || []);
  };

  useEffect(() => {
    loadAccounts();
    loadDeposits();
    api<{ users: any[] }>("/accounts/transactions")
      .then((r) => setUsers(r.users || []))
      .catch(() => {});
  }, []);

  const handleAddDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    await api("/accounts/deposits", {
      method: "POST",
      body: JSON.stringify({
        ...depForm,
        debitAccountId: depForm.debitAccountId || null,
        amount: Number(depForm.amount),
      }),
    });
    setAddDepOpen(false);
    setDepForm({
      depositDate: new Date().toISOString().slice(0, 10),
      referenceNo: "",
      debitAccountId: "",
      creditAccountId: "",
      amount: 0,
      notes: "",
    });
    await Promise.all([loadDeposits(), loadAccounts()]);
  };

  const handleDeleteDeposit = async (id: string) => {
    if (!window.confirm("Delete this deposit and reverse account balances?")) return;
    await api(`/accounts/deposits/${id}`, { method: "DELETE" });
    await Promise.all([loadDeposits(), loadAccounts()]);
  };

  const filteredDeposits = deposits.filter((d) => {
    const q = depSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      (d.referenceNo || "").toLowerCase().includes(q) ||
      (d.debitAccountName || "").toLowerCase().includes(q) ||
      (d.creditAccountName || "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Deposit List</h2>
          <p className="text-xs text-slate-500">
            View, search, and record bank deposits &amp; account-to-account transfers
          </p>
        </div>
        <Button onClick={() => setAddDepOpen(true)}>
          <Plus className="h-4 w-4" /> New Deposit
        </Button>
      </div>

      <Card className="p-4 space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4 text-xs">
          <div>
            <label className="mb-1 block font-medium text-slate-600">Deposit Date</label>
            <Input type="date" value={depDate} onChange={(e) => setDepDate(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">Debit Account</label>
            <Select value={depDebitAcc} onChange={(e) => setDepDebitAcc(e.target.value)}>
              <option value="">All Accounts</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.accountName}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">Credit Account</label>
            <Select value={depCreditAcc} onChange={(e) => setDepCreditAcc(e.target.value)}>
              <option value="">All Accounts</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.accountName}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className="mb-1 block font-medium text-slate-600">Users</label>
            <div className="flex gap-1.5">
              <Select value={depUser} onChange={(e) => setDepUser(e.target.value)}>
                <option value="">All</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </Select>
              <Button size="sm" variant="outline" onClick={loadDeposits}>
                Apply
              </Button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <div className="relative w-64">
            <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <Input
              placeholder="Search reference or account..."
              className="pl-8 h-8 text-xs"
              value={depSearch}
              onChange={(e) => setDepSearch(e.target.value)}
            />
          </div>
          <div className="flex gap-1.5">
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                exportToExcel(
                  filteredDeposits.map((d) => ({
                    DepositDate: formatDate(d.depositDate),
                    ReferenceNo: d.referenceNo || "",
                    DebitAccount: d.debitAccountName || "",
                    CreditAccount: d.creditAccountName,
                    Amount: d.amount,
                    CreatedBy: d.createdByName,
                  })),
                  `Deposit_List_${new Date().toISOString().slice(0, 10)}`
                )
              }
            >
              <Download className="h-3.5 w-3.5 text-emerald-600" /> Excel
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                exportToCsv(
                  filteredDeposits.map((d) => ({
                    DepositDate: formatDate(d.depositDate),
                    ReferenceNo: d.referenceNo || "",
                    DebitAccount: d.debitAccountName || "",
                    CreditAccount: d.creditAccountName,
                    Amount: d.amount,
                    CreatedBy: d.createdByName,
                  })),
                  `Deposit_List_${new Date().toISOString().slice(0, 10)}`
                )
              }
            >
              CSV
            </Button>
            <Button size="sm" variant="outline" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" /> Print
            </Button>
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100 text-slate-700 font-semibold">
              <tr>
                <th className="p-2.5">Deposit Date</th>
                <th className="p-2.5">Reference No.</th>
                <th className="p-2.5">Debit Account</th>
                <th className="p-2.5">Credit Account</th>
                <th className="p-2.5 text-right">Amount</th>
                <th className="p-2.5">Created by</th>
                <th className="p-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredDeposits.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50">
                  <td className="p-2.5">{formatDate(d.depositDate)}</td>
                  <td className="p-2.5">{d.referenceNo || "-"}</td>
                  <td className="p-2.5">{d.debitAccountName || "-"}</td>
                  <td className="p-2.5 font-semibold text-slate-800">{d.creditAccountName}</td>
                  <td className="p-2.5 text-right font-semibold">{formatINR(d.amount)}</td>
                  <td className="p-2.5 text-slate-600">{d.createdByName || "Admin"}</td>
                  <td className="p-2.5 text-right">
                    {isAdmin && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleDeleteDeposit(d.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
              {filteredDeposits.length === 0 && (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-400">
                    No deposits recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* New Deposit Modal */}
      <Dialog open={addDepOpen} onClose={() => setAddDepOpen(false)} title="New Deposit">
        <form onSubmit={handleAddDeposit} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block font-medium">Deposit Date *</label>
              <Input
                type="date"
                value={depForm.depositDate}
                onChange={(e) => setDepForm({ ...depForm, depositDate: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">Reference No.</label>
              <Input
                placeholder="Optional"
                value={depForm.referenceNo}
                onChange={(e) => setDepForm({ ...depForm, referenceNo: e.target.value })}
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium">Debit Account (From)</label>
            <Select
              value={depForm.debitAccountId}
              onChange={(e) => setDepForm({ ...depForm, debitAccountId: e.target.value })}
            >
              <option value="">-- Optional --</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.accountName} ({formatINR(a.balance)})
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className="mb-1 block font-medium">Credit Account (To) *</label>
            <Select
              value={depForm.creditAccountId}
              onChange={(e) => setDepForm({ ...depForm, creditAccountId: e.target.value })}
              required
            >
              <option value="">Select Account...</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.accountName} ({formatINR(a.balance)})
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label className="mb-1 block font-medium">Amount (₹) *</label>
            <Input
              type="number"
              min={1}
              step="any"
              value={depForm.amount}
              onChange={(e) => setDepForm({ ...depForm, amount: Number(e.target.value) })}
              required
            />
          </div>
          <div>
            <label className="mb-1 block font-medium">Notes</label>
            <Input
              placeholder="Optional"
              value={depForm.notes}
              onChange={(e) => setDepForm({ ...depForm, notes: e.target.value })}
            />
          </div>
          <Button type="submit" className="w-full">
            Save Deposit
          </Button>
        </form>
      </Dialog>
    </div>
  );
}

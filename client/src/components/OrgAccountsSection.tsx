import React, { useEffect, useState } from "react";
import { Plus, Trash2, Download, Printer, Search } from "lucide-react";
import { api } from "@/lib/api";
import { formatINR } from "@/lib/format";
import { exportToCsv, exportToExcel } from "@/lib/export";
import { Button, Input, Card, Dialog } from "@/components/ui";

export function OrgAccountsSection({ isAdmin }: { isAdmin: boolean }) {
  const [accounts, setAccounts] = useState<any[]>([]);
  const [accSearch, setAccSearch] = useState("");
  const [addAccOpen, setAddAccOpen] = useState(false);
  const [accForm, setAccForm] = useState({
    accountNumber: "",
    accountName: "",
    parentAccountName: "",
    openingBalance: 0,
  });

  const loadAccounts = async () => {
    const r = await api<{ accounts: any[] }>("/accounts/list");
    setAccounts(r.accounts || []);
  };

  useEffect(() => {
    loadAccounts();
  }, []);

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    await api("/accounts/list", {
      method: "POST",
      body: JSON.stringify({
        ...accForm,
        openingBalance: Number(accForm.openingBalance || 0),
      }),
    });
    setAddAccOpen(false);
    setAccForm({ accountNumber: "", accountName: "", parentAccountName: "", openingBalance: 0 });
    await loadAccounts();
  };

  const handleDeleteAccount = async (id: string) => {
    if (!window.confirm("Delete this account?")) return;
    await api(`/accounts/list/${id}`, { method: "DELETE" });
    await loadAccounts();
  };

  const filteredAccounts = accounts.filter((a) => {
    const q = accSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      a.accountNumber?.toLowerCase().includes(q) ||
      a.accountName?.toLowerCase().includes(q) ||
      (a.parentAccountName || "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-4">
      <Card className="p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Accounts List</h3>
            <p className="text-xs text-slate-500">
              Add bank &amp; cash accounts here so they can be selected in Payment In, Payment Out, and Deposit List.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-56">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <Input
                placeholder="Search account..."
                className="pl-8 h-8 text-xs"
                value={accSearch}
                onChange={(e) => setAccSearch(e.target.value)}
              />
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                exportToExcel(
                  filteredAccounts.map((a) => ({
                    AccountNumber: a.accountNumber,
                    AccountName: a.accountName,
                    ParentAccountName: a.parentAccountName || "",
                    Balance: a.balance,
                    CreatedBy: a.createdByName,
                  })),
                  `Accounts_List_${new Date().toISOString().slice(0, 10)}`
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
                  filteredAccounts.map((a) => ({
                    AccountNumber: a.accountNumber,
                    AccountName: a.accountName,
                    ParentAccountName: a.parentAccountName || "",
                    Balance: a.balance,
                    CreatedBy: a.createdByName,
                  })),
                  `Accounts_List_${new Date().toISOString().slice(0, 10)}`
                )
              }
            >
              CSV
            </Button>
            <Button size="sm" variant="outline" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" /> Print
            </Button>
            <Button size="sm" onClick={() => setAddAccOpen(true)}>
              <Plus className="h-3.5 w-3.5" /> Add Account
            </Button>
          </div>
        </div>

        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100 text-slate-700 font-semibold">
              <tr>
                <th className="p-2.5">Account Number</th>
                <th className="p-2.5">Account Name</th>
                <th className="p-2.5">Parent Account Name</th>
                <th className="p-2.5 text-right">Balance</th>
                <th className="p-2.5">Created by</th>
                <th className="p-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredAccounts.map((a) => (
                <tr key={a.id} className="hover:bg-slate-50">
                  <td className="p-2.5 font-medium text-slate-900">{a.accountNumber}</td>
                  <td className="p-2.5 font-semibold text-slate-800">{a.accountName}</td>
                  <td className="p-2.5 text-slate-500">{a.parentAccountName || "-"}</td>
                  <td
                    className={`p-2.5 text-right font-semibold ${
                      a.balance < 0 ? "text-rose-600" : "text-slate-900"
                    }`}
                  >
                    {formatINR(a.balance)}
                  </td>
                  <td className="p-2.5 text-slate-600">{a.createdByName || "Admin"}</td>
                  <td className="p-2.5 text-right">
                    {isAdmin && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleDeleteAccount(a.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
              {filteredAccounts.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-slate-400">
                    No accounts added yet. Click &quot;+ Add Account&quot; to create one.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Add Account Modal */}
      <Dialog open={addAccOpen} onClose={() => setAddAccOpen(false)} title="Add Account">
        <form onSubmit={handleAddAccount} className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium">Account Number *</label>
            <Input
              placeholder="e.g. AC0001 or Bank Account No."
              value={accForm.accountNumber}
              onChange={(e) => setAccForm({ ...accForm, accountNumber: e.target.value })}
              required
            />
          </div>
          <div>
            <label className="mb-1 block font-medium">Account Name *</label>
            <Input
              placeholder="e.g. INDIAN BANK / KOTAK BANK / CASH"
              value={accForm.accountName}
              onChange={(e) => setAccForm({ ...accForm, accountName: e.target.value })}
              required
            />
          </div>
          <div>
            <label className="mb-1 block font-medium">Parent Account Name</label>
            <Input
              placeholder="Optional"
              value={accForm.parentAccountName}
              onChange={(e) => setAccForm({ ...accForm, parentAccountName: e.target.value })}
            />
          </div>
          <div>
            <label className="mb-1 block font-medium">Opening Balance (₹)</label>
            <Input
              type="number"
              step="any"
              value={accForm.openingBalance}
              onChange={(e) => setAccForm({ ...accForm, openingBalance: Number(e.target.value) })}
            />
          </div>
          <Button type="submit" className="w-full">
            Save Account
          </Button>
        </form>
      </Dialog>
    </div>
  );
}

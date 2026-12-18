import React, { useEffect, useState } from "react";
import { Plus, Trash2, Download, Printer, Link2, Search } from "lucide-react";
import { api } from "@/lib/api";
import { formatDate, formatINR } from "@/lib/format";
import { exportToCsv, exportToExcel } from "@/lib/export";
import { Button, Input, Select, Card, Dialog } from "@/components/ui";

type AccountsSubTab = "ACCOUNTS_LIST" | "DEPOSIT_LIST" | "CASH_TRANSACTIONS";

export function OrgAccountsSection({ isAdmin }: { isAdmin: boolean }) {
  const [subTab, setSubTab] = useState<AccountsSubTab>("ACCOUNTS_LIST");

  // Accounts List
  const [accounts, setAccounts] = useState<any[]>([]);
  const [accSearch, setAccSearch] = useState("");
  const [addAccOpen, setAddAccOpen] = useState(false);
  const [accForm, setAccForm] = useState({
    accountNumber: "",
    accountName: "",
    parentAccountName: "",
    openingBalance: 0,
  });

  // Deposit List
  const [deposits, setDeposits] = useState<any[]>([]);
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

  // Cash Transactions
  const [txs, setTxs] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [txFrom, setTxFrom] = useState("");
  const [txTo, setTxTo] = useState("");
  const [txUser, setTxUser] = useState("");
  const [linkTarget, setLinkTarget] = useState<any | null>(null);
  const [linkAccountId, setLinkAccountId] = useState("");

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

  const loadTransactions = async () => {
    const p = new URLSearchParams();
    if (txFrom) p.set("from", txFrom);
    if (txTo) p.set("to", txTo);
    if (txUser) p.set("userId", txUser);
    const qs = p.toString() ? `?${p.toString()}` : "";
    const r = await api<{ transactions: any[]; users: any[] }>(`/accounts/transactions${qs}`);
    setTxs(r.transactions || []);
    setUsers(r.users || []);
  };

  useEffect(() => {
    loadAccounts();
    loadTransactions();
  }, []);

  useEffect(() => {
    if (subTab === "ACCOUNTS_LIST") loadAccounts();
    else if (subTab === "DEPOSIT_LIST") loadDeposits();
    else loadTransactions();
  }, [subTab]);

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

  const handleLinkAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkTarget || !linkAccountId) return;
    await api(`/accounts/transactions/${linkTarget.id}/link-account`, {
      method: "PATCH",
      body: JSON.stringify({ accountId: linkAccountId }),
    });
    setLinkTarget(null);
    setLinkAccountId("");
    await loadTransactions();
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
      {/* 3 Sub-section Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
        <Button
          size="sm"
          variant={subTab === "ACCOUNTS_LIST" ? "primary" : "outline"}
          onClick={() => setSubTab("ACCOUNTS_LIST")}
        >
          Accounts List
        </Button>
        <Button
          size="sm"
          variant={subTab === "DEPOSIT_LIST" ? "primary" : "outline"}
          onClick={() => setSubTab("DEPOSIT_LIST")}
        >
          Deposit List
        </Button>
        <Button
          size="sm"
          variant={subTab === "CASH_TRANSACTIONS" ? "primary" : "outline"}
          onClick={() => setSubTab("CASH_TRANSACTIONS")}
        >
          Cash Transactions
        </Button>
      </div>

      {/* ==================== 1. ACCOUNTS LIST ==================== */}
      {subTab === "ACCOUNTS_LIST" && (
        <Card className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Accounts List</h3>
              <p className="text-xs text-slate-500">View / Search Accounts</p>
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
      )}

      {/* ==================== 2. DEPOSIT LIST ==================== */}
      {subTab === "DEPOSIT_LIST" && (
        <Card className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Deposit List</h3>
              <p className="text-xs text-slate-500">View / Search Deposits &amp; Account Transfers</p>
            </div>
            <Button size="sm" onClick={() => setAddDepOpen(true)}>
              <Plus className="h-3.5 w-3.5" /> New Deposit
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-4 text-xs">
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

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative w-56">
              <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <Input
                placeholder="Search deposits..."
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
                    <td colSpan={7} className="p-6 text-center text-slate-400">
                      No deposits recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* ==================== 3. CASH TRANSACTIONS ==================== */}
      {subTab === "CASH_TRANSACTIONS" && (
        <Card className="p-4 space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-xs flex-1 max-w-2xl">
              <div>
                <label className="mb-1 block font-medium text-slate-600">From Date</label>
                <Input type="date" value={txFrom} onChange={(e) => setTxFrom(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">To Date</label>
                <Input type="date" value={txTo} onChange={(e) => setTxTo(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-600">Users</label>
                <div className="flex gap-1.5">
                  <Select value={txUser} onChange={(e) => setTxUser(e.target.value)}>
                    <option value="">All</option>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </Select>
                  <Button size="sm" variant="outline" onClick={loadTransactions}>
                    Show
                  </Button>
                </div>
              </div>
            </div>

            <div className="flex gap-1.5">
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  exportToExcel(
                    txs.map((t) => ({
                      Date: formatDate(t.date),
                      PaymentCode: t.paymentCode,
                      PaymentType: t.paymentType,
                      Payment: t.payment,
                      Note: t.note,
                      CreatedBy: t.createdBy,
                      Account: t.accountName,
                    })),
                    `Cash_Transactions_${new Date().toISOString().slice(0, 10)}`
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
                    txs.map((t) => ({
                      Date: formatDate(t.date),
                      PaymentCode: t.paymentCode,
                      PaymentType: t.paymentType,
                      Payment: t.payment,
                      Note: t.note,
                      CreatedBy: t.createdBy,
                      Account: t.accountName,
                    })),
                    `Cash_Transactions_${new Date().toISOString().slice(0, 10)}`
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
                  <th className="p-2.5">Date</th>
                  <th className="p-2.5">Payment Code</th>
                  <th className="p-2.5">Payment Type</th>
                  <th className="p-2.5 text-right">Payment</th>
                  <th className="p-2.5">Note</th>
                  <th className="p-2.5">Created by</th>
                  <th className="p-2.5">Account</th>
                  <th className="p-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {txs.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50">
                    <td className="p-2.5 whitespace-nowrap">{formatDate(t.date)}</td>
                    <td className="p-2.5 font-semibold text-slate-900">{t.paymentCode}</td>
                    <td className="p-2.5">{t.paymentType}</td>
                    <td className="p-2.5 text-right font-semibold">{formatINR(t.payment)}</td>
                    <td className="p-2.5 text-slate-500">{t.note || "-"}</td>
                    <td className="p-2.5 text-slate-600">{t.createdBy}</td>
                    <td className="p-2.5 font-medium text-indigo-700">{t.accountName || "-"}</td>
                    <td className="p-2.5 text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setLinkTarget(t);
                          setLinkAccountId(t.accountId || "");
                        }}
                      >
                        <Link2 className="h-3.5 w-3.5 text-indigo-600" /> Link Account
                      </Button>
                    </td>
                  </tr>
                ))}
                {txs.length === 0 && (
                  <tr>
                    <td colSpan={8} className="p-6 text-center text-slate-400">
                      No transactions found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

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

      {/* Link Account Modal */}
      <Dialog
        open={Boolean(linkTarget)}
        onClose={() => setLinkTarget(null)}
        title={`Link Account — ${linkTarget?.paymentCode || ""}`}
      >
        <form onSubmit={handleLinkAccount} className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium">Select Account *</label>
            <Select
              value={linkAccountId}
              onChange={(e) => setLinkAccountId(e.target.value)}
              required
            >
              <option value="">Select Account...</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.accountName} ({a.accountNumber})
                </option>
              ))}
            </Select>
          </div>
          <Button type="submit" className="w-full">
            Save Linked Account
          </Button>
        </form>
      </Dialog>
    </div>
  );
}

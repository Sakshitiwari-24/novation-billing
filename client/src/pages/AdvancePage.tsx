import React, { useEffect, useMemo, useState } from "react";
import {
  Plus,
  Search,
  Download,
  Printer,
  CheckCircle2,
  XCircle,
  Trash2,
} from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { formatDate, formatINR } from "@/lib/format";
import { exportToExcel } from "@/lib/export";
import { printPaymentVoucher } from "@/lib/paymentVoucherPrint";
import { Button, Input, Select, Badge, Card, DataTable, Dialog } from "@/components/ui";
import type { ColumnDef } from "@tanstack/react-table";

export function AdvancePage() {
  const { shop, user } = useAuth();
  const isAdmin = user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";

  const [advances, setAdvances] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [vendors, setVendors] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [filterType, setFilterType] = useState<"ALL" | "CUSTOMER" | "VENDOR">("ALL");
  const [search, setSearch] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    partyType: "CUSTOMER" as "CUSTOMER" | "VENDOR",
    partyId: "",
    mode: "CASH",
    accountId: "",
    amount: "",
    referenceNo: "",
    notes: "",
  });

  const load = async () => {
    const [advRes, custRes, vendRes, accRes] = await Promise.all([
      api<{ payments: any[] }>("/accounts/payments?advanceOnly=true"),
      api<{ customers: any[] }>("/customers").catch(() => ({ customers: [] })),
      api<{ vendors: any[] }>("/vendors").catch(() => ({ vendors: [] })),
      api<{ accounts: any[] }>("/accounts/list").catch(() => ({ accounts: [] })),
    ]);
    setAdvances(advRes.payments || []);
    setCustomers(custRes.customers || []);
    setVendors(vendRes.vendors || []);
    setAccounts(accRes.accounts || []);
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return advances.filter((p) => {
      if (filterType !== "ALL" && p.partyType !== filterType) return false;
      if (!q) return true;
      const party = (p.customer?.name || p.vendor?.name || "").toLowerCase();
      return (
        String(p.receiptNumber || "").toLowerCase().includes(q) ||
        party.includes(q) ||
        String(p.referenceNo || "").toLowerCase().includes(q)
      );
    });
  }, [advances, filterType, search]);

  const totals = useMemo(() => {
    const custAdv = advances
      .filter((p) => p.partyType === "CUSTOMER")
      .reduce((s, p) => s + Number(p.amount || 0), 0);
    const vendAdv = advances
      .filter((p) => p.partyType === "VENDOR")
      .reduce((s, p) => s + Number(p.amount || 0), 0);
    return { custAdv, vendAdv, count: advances.length };
  }, [advances]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(form.amount);
    if (!form.partyId || !Number.isFinite(amt) || amt <= 0) return;
    setSaving(true);
    try {
      await api("/accounts/payments", {
        method: "POST",
        body: JSON.stringify({
          partyType: form.partyType,
          customerId: form.partyType === "CUSTOMER" ? form.partyId : null,
          vendorId: form.partyType === "VENDOR" ? form.partyId : null,
          mode: form.mode,
          accountId: form.accountId || null,
          amount: amt,
          autoAdjust: false,
          referenceNo: form.referenceNo || null,
          notes: form.notes || "Advance Payment",
        }),
      });
      setModalOpen(false);
      setForm({
        partyType: "CUSTOMER",
        partyId: "",
        mode: "CASH",
        accountId: "",
        amount: "",
        referenceNo: "",
        notes: "",
      });
      await load();
    } finally {
      setSaving(false);
    }
  };

  const columns: ColumnDef<any>[] = [
    { accessorKey: "receiptNumber", header: "Voucher #" },
    {
      accessorKey: "paymentDate",
      header: "Date",
      cell: ({ row }) => formatDate(row.original.paymentDate),
    },
    {
      accessorKey: "partyType",
      header: "Type",
      cell: ({ row }) => (
        <Badge variant={row.original.partyType === "CUSTOMER" ? "success" : "info"}>
          {row.original.partyType === "CUSTOMER" ? "Customer Advance" : "Vendor Advance"}
        </Badge>
      ),
    },
    {
      header: "Party",
      cell: ({ row }) => (
        <span className="font-medium text-slate-900">
          {row.original.customer?.name || row.original.vendor?.name || "-"}
        </span>
      ),
    },
    { accessorKey: "mode", header: "Mode" },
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
        <span
          className={`font-bold ${
            row.original.partyType === "CUSTOMER" ? "text-emerald-700" : "text-rose-600"
          }`}
        >
          {formatINR(row.original.amount)}
        </span>
      ),
    },
    {
      accessorKey: "approvalStatus",
      header: "Status",
      cell: ({ row }) => {
        const st = row.original.approvalStatus || "PENDING";
        return (
          <Badge variant={st === "APPROVED" ? "success" : st === "REJECTED" ? "danger" : "warning"}>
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
              title="Print Voucher"
              onClick={() => printPaymentVoucher(p, shop)}
            >
              <Printer className="h-3.5 w-3.5" />
            </Button>
            {isAdmin && st !== "APPROVED" && (
              <Button
                size="sm"
                variant="outline"
                title="Approve"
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
                title="Reject"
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
                title="Delete"
                onClick={async () => {
                  if (!window.confirm(`Delete advance ${p.receiptNumber}?`)) return;
                  try {
                    await api(`/accounts/payments/${p.id}`, { method: "DELETE" });
                    await load();
                  } catch (err: any) {
                    alert(err?.message || "Failed to delete advance.");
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

  const partyOptions = form.partyType === "CUSTOMER" ? customers : vendors;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Advance Payments</h2>
          <p className="text-xs text-slate-500">
            Track customer advance receipts and vendor advance payments
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={() =>
              exportToExcel(
                filtered.map((p) => ({
                  VoucherNo: p.receiptNumber,
                  Date: formatDate(p.paymentDate),
                  Type: p.partyType === "CUSTOMER" ? "Customer Advance" : "Vendor Advance",
                  Party: p.customer?.name || p.vendor?.name || "-",
                  Mode: p.mode,
                  BankAccount: p.accountName || "-",
                  Amount: p.amount,
                  Status: p.approvalStatus || "PENDING",
                })),
                `Novation_Advances_${new Date().toISOString().slice(0, 10)}`
              )
            }
          >
            <Download className="h-4 w-4 text-emerald-600" /> Export
          </Button>
          <Button onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" /> Record Advance
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="p-4">
          <p className="text-xs text-slate-500">Customer Advances (Received)</p>
          <p className="mt-1 text-lg font-bold text-emerald-700">{formatINR(totals.custAdv)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Vendor Advances (Paid)</p>
          <p className="mt-1 text-lg font-bold text-rose-600">{formatINR(totals.vendAdv)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs text-slate-500">Total Advance Entries</p>
          <p className="mt-1 text-lg font-bold text-slate-900">{totals.count}</p>
        </Card>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-64">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            placeholder="Search voucher # or party..."
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex gap-1.5">
          {(["ALL", "CUSTOMER", "VENDOR"] as const).map((t) => (
            <Button
              key={t}
              size="sm"
              variant={filterType === t ? "primary" : "outline"}
              onClick={() => setFilterType(t)}
            >
              {t === "ALL" ? "All" : t === "CUSTOMER" ? "Customer Advances" : "Vendor Advances"}
            </Button>
          ))}
        </div>
      </div>

      <DataTable data={filtered} columns={columns} />

      <Dialog open={modalOpen} onClose={() => setModalOpen(false)} title="Record Advance Payment">
        <form onSubmit={handleSave} className="space-y-3 text-xs">
          <div>
            <label className="mb-1 block font-medium">Advance Type *</label>
            <Select
              value={form.partyType}
              onChange={(e) =>
                setForm({
                  ...form,
                  partyType: e.target.value as "CUSTOMER" | "VENDOR",
                  partyId: "",
                })
              }
            >
              <option value="CUSTOMER">Customer Advance (Received)</option>
              <option value="VENDOR">Vendor Advance (Paid)</option>
            </Select>
          </div>
          <div>
            <label className="mb-1 block font-medium">
              {form.partyType === "CUSTOMER" ? "Customer *" : "Vendor *"}
            </label>
            <Select
              value={form.partyId}
              onChange={(e) => setForm({ ...form, partyId: e.target.value })}
              required
            >
              <option value="">-- Select --</option>
              {partyOptions.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block font-medium">Mode</label>
              <Select
                value={form.mode}
                onChange={(e) => setForm({ ...form, mode: e.target.value })}
              >
                <option value="CASH">Cash</option>
                <option value="UPI">UPI</option>
                <option value="CARD">Card</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="CHEQUE">Cheque</option>
              </Select>
            </div>
            <div>
              <label className="mb-1 block font-medium">Amount (₹) *</label>
              <Input
                type="number"
                min={1}
                step="any"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                required
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block font-medium">Bank / Cash Account</label>
            <Select
              value={form.accountId}
              onChange={(e) => setForm({ ...form, accountId: e.target.value })}
            >
              <option value="">-- Select Bank / Cash Account --</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.accountName} ({a.accountNumber})
                </option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Input
              placeholder="Reference / UTR #"
              value={form.referenceNo}
              onChange={(e) => setForm({ ...form, referenceNo: e.target.value })}
            />
            <Input
              placeholder="Notes"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </div>
          <Button type="submit" className="w-full" disabled={saving}>
            {saving ? "Saving..." : "Save Advance"}
          </Button>
        </form>
      </Dialog>
    </div>
  );
}

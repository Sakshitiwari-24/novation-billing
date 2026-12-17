import React, { useEffect, useState } from "react";
import { Plus, BookOpen, Search, Edit2 } from "lucide-react";
import { api } from "@/lib/api";
import { formatDate, formatINR } from "@/lib/format";
import { Button, Input, Badge, Dialog, DataTable } from "@/components/ui";
import { PartyFormModal } from "@/components/PartyFormModal";
import type { ColumnDef } from "@tanstack/react-table";

export function CustomersPage() {
  const [tab, setTab] = useState<"LIST" | "AGING">("LIST");
  const [customers, setCustomers] = useState<any[]>([]);
  const [aging, setAging] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [ledgerData, setLedgerData] = useState<any | null>(null);

  const load = async () => {
    if (tab === "LIST") {
      const res = await api<{ customers: any[] }>(
        `/customers?search=${encodeURIComponent(search)}`
      );
      setCustomers(res.customers);
    } else {
      const res = await api<{ aging: any[] }>("/customers/reports/aging");
      setAging(res.aging);
    }
  };

  useEffect(() => {
    load();
  }, [tab]);

  const openLedger = async (cust: any) => {
    const res = await api(`/customers/${cust.id}/ledger`);
    setLedgerData(res);
  };

  const columns: ColumnDef<any>[] = [
    {
      accessorKey: "name",
      header: "Company / Customer",
      cell: ({ row }) => (
        <div>
          <p className="font-semibold text-slate-900">{row.original.name}</p>
          <p className="text-[11px] text-slate-400">
            {row.original.contactPerson ? `${row.original.contactPerson} • ` : ""}
            {row.original.phone} {row.original.gstin ? `• ${row.original.gstin}` : ""}
          </p>
        </div>
      ),
    },
    {
      accessorKey: "city",
      header: "City / State",
      cell: ({ row }) => (
        <span className="text-xs">
          {row.original.city ? `${row.original.city}, ` : ""}
          {row.original.state}
        </span>
      ),
    },
    {
      accessorKey: "customerType",
      header: "Type",
      cell: ({ row }) => <Badge variant="info">{row.original.customerType}</Badge>,
    },
    {
      accessorKey: "currentBalance",
      header: "Outstanding",
      cell: ({ row }) => (
        <span
          className={
            row.original.currentBalance > 0 ? "font-semibold text-rose-600" : "text-emerald-600"
          }
        >
          {formatINR(row.original.currentBalance)}
        </span>
      ),
    },
    {
      id: "actions",
      header: "Actions",
      cell: ({ row }) => (
        <div className="flex gap-1">
          <Button
            size="sm"
            variant="outline"
            onClick={() => openLedger(row.original)}
            title="View Ledger"
          >
            <BookOpen className="h-3.5 w-3.5 text-indigo-600" /> Ledger
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setEditing(row.original);
              setModalOpen(true);
            }}
          >
            <Edit2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      ),
    },
  ];

  const agingColumns: ColumnDef<any>[] = [
    { accessorKey: "name", header: "Customer" },
    { accessorKey: "phone", header: "Phone" },
    {
      accessorKey: "bucket0_30",
      header: "0–30 Days",
      cell: ({ row }) => formatINR(row.original.bucket0_30),
    },
    {
      accessorKey: "bucket31_60",
      header: "31–60 Days",
      cell: ({ row }) => formatINR(row.original.bucket31_60),
    },
    {
      accessorKey: "bucket60Plus",
      header: "60+ Days",
      cell: ({ row }) => (
        <span className="text-rose-600 font-medium">{formatINR(row.original.bucket60Plus)}</span>
      ),
    },
    {
      accessorKey: "totalDue",
      header: "Total Due",
      cell: ({ row }) => <span className="font-bold">{formatINR(row.original.totalDue)}</span>,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <Button
            size="sm"
            variant={tab === "LIST" ? "primary" : "outline"}
            onClick={() => setTab("LIST")}
          >
            All Customers
          </Button>
          <Button
            size="sm"
            variant={tab === "AGING" ? "primary" : "outline"}
            onClick={() => setTab("AGING")}
          >
            Outstanding &amp; Aging
          </Button>
        </div>

        <div className="flex items-center gap-2">
          {tab === "LIST" && (
            <div className="relative w-60">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                placeholder="Search name, phone, GSTIN..."
                className="pl-9"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && load()}
              />
            </div>
          )}
          <Button
            onClick={() => {
              setEditing(null);
              setModalOpen(true);
            }}
          >
            <Plus className="h-4 w-4" /> Add Customer / Vendor
          </Button>
        </div>
      </div>

      {tab === "LIST" ? (
        <DataTable data={customers} columns={columns} />
      ) : (
        <DataTable data={aging} columns={agingColumns} />
      )}

      <PartyFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        defaultCompanyType="CUSTOMER"
        editingRecord={editing}
        onSaved={load}
      />

      <Dialog
        open={Boolean(ledgerData)}
        onClose={() => setLedgerData(null)}
        title={`Customer Ledger — ${ledgerData?.customer?.name}`}
        maxWidth="max-w-3xl"
      >
        <div className="space-y-3">
          <div className="flex justify-between rounded-lg bg-slate-50 p-3 text-sm">
            <span>Closing Balance:</span>
            <span className="font-bold text-indigo-700">
              {formatINR(ledgerData?.closingBalance)}
            </span>
          </div>
          <div className="max-h-96 overflow-y-auto border rounded-lg">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="p-2.5">Date</th>
                  <th className="p-2.5">Type</th>
                  <th className="p-2.5">Ref</th>
                  <th className="p-2.5 text-right">Debit (Bill)</th>
                  <th className="p-2.5 text-right">Credit (Paid)</th>
                  <th className="p-2.5 text-right">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {ledgerData?.ledger?.map((row: any, i: number) => (
                  <tr key={i}>
                    <td className="p-2.5">{formatDate(row.date)}</td>
                    <td className="p-2.5">{row.type}</td>
                    <td className="p-2.5 font-medium">{row.ref}</td>
                    <td className="p-2.5 text-right">{row.debit ? formatINR(row.debit) : "-"}</td>
                    <td className="p-2.5 text-right text-emerald-600">
                      {row.credit ? formatINR(row.credit) : "-"}
                    </td>
                    <td className="p-2.5 text-right font-semibold">
                      {formatINR(row.runningBalance)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

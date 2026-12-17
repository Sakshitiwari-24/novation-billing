import React, { useEffect, useState } from "react";
import { Plus, BookOpen, Search, Edit2 } from "lucide-react";
import { api } from "@/lib/api";
import { formatDate, formatINR } from "@/lib/format";
import { Button, Input, Dialog, DataTable } from "@/components/ui";
import { PartyFormModal } from "@/components/PartyFormModal";
import type { ColumnDef } from "@tanstack/react-table";

export function VendorsPage() {
  const [vendors, setVendors] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [ledgerData, setLedgerData] = useState<any | null>(null);

  const load = async () => {
    const res = await api<{ vendors: any[] }>(`/vendors?search=${encodeURIComponent(search)}`);
    setVendors(res.vendors);
  };

  useEffect(() => {
    load();
  }, []);

  const columns: ColumnDef<any>[] = [
    {
      accessorKey: "name",
      header: "Company / Vendor",
      cell: ({ row }) => (
        <div>
          <p className="font-semibold text-slate-900">{row.original.name}</p>
          <p className="text-[11px] text-slate-400">
            {row.original.contactPerson ? `${row.original.contactPerson} • ` : ""}
            {row.original.phone}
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
    { accessorKey: "gstin", header: "GSTIN", cell: ({ row }) => row.original.gstin || "-" },
    {
      accessorKey: "currentBalance",
      header: "Payable Balance",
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
            onClick={async () => setLedgerData(await api(`/vendors/${row.original.id}/ledger`))}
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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-64">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            placeholder="Search vendor..."
            className="pl-9"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && load()}
          />
        </div>
        <Button
          onClick={() => {
            setEditing(null);
            setModalOpen(true);
          }}
        >
          <Plus className="h-4 w-4" /> Add Customer / Vendor
        </Button>
      </div>

      <DataTable data={vendors} columns={columns} />

      <PartyFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        defaultCompanyType="VENDOR"
        editingRecord={editing}
        onSaved={load}
      />

      <Dialog
        open={Boolean(ledgerData)}
        onClose={() => setLedgerData(null)}
        title={`Vendor Ledger — ${ledgerData?.vendor?.name}`}
        maxWidth="max-w-3xl"
      >
        <div className="space-y-3">
          <div className="flex justify-between rounded-lg bg-slate-50 p-3 text-sm">
            <span>Closing Payable:</span>
            <span className="font-bold text-rose-600">{formatINR(ledgerData?.closingPayable)}</span>
          </div>
          <div className="max-h-96 overflow-y-auto border rounded-lg">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="p-2.5">Date</th>
                  <th className="p-2.5">Type</th>
                  <th className="p-2.5">Ref</th>
                  <th className="p-2.5 text-right">Credit (Purchase)</th>
                  <th className="p-2.5 text-right">Debit (Paid)</th>
                  <th className="p-2.5 text-right">Payable</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {ledgerData?.ledger?.map((row: any, i: number) => (
                  <tr key={i}>
                    <td className="p-2.5">{formatDate(row.date)}</td>
                    <td className="p-2.5">{row.type}</td>
                    <td className="p-2.5 font-medium">{row.ref}</td>
                    <td className="p-2.5 text-right">{row.credit ? formatINR(row.credit) : "-"}</td>
                    <td className="p-2.5 text-right text-emerald-600">
                      {row.debit ? formatINR(row.debit) : "-"}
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

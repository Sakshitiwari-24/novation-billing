import React, { useEffect, useState } from "react";
import { Plus, BookOpen, Search, Edit2, Users, Truck, Trash2, Upload, Download, Printer } from "lucide-react";
import { api, readApiCache } from "@/lib/api";
import { formatDate, formatINR } from "@/lib/format";
import { exportPartiesToExcel } from "@/lib/partyExcel";
import { exportLedgerAccountExcel, printLedgerAccount, type LedgerPartyInfo } from "@/lib/ledgerExport";
import { useAuth } from "@/store/auth";
import { Button, Input, Badge, Dialog, DataTable } from "@/components/ui";
import { PartyFormModal } from "@/components/PartyFormModal";
import { ImportPartiesModal } from "@/components/ImportPartiesModal";
import type { ColumnDef } from "@tanstack/react-table";

export function CustomerVendorsPage({ defaultSection = "CUSTOMERS" }: { defaultSection?: "CUSTOMERS" | "VENDORS" }) {
  const { shop } = useAuth();
  const [section, setSection] = useState<"CUSTOMERS" | "VENDORS">(defaultSection);
  const [custSubTab, setCustSubTab] = useState<"LIST" | "AGING">("LIST");

  const [customers, setCustomers] = useState<any[]>(() => readApiCache<{ customers: any[] }>("/customers?search=")?.customers || []);
  const [aging, setAging] = useState<any[]>([]);
  const [vendors, setVendors] = useState<any[]>(() => readApiCache<{ vendors: any[] }>("/vendors?search=")?.vendors || []);
  const [search, setSearch] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editing, setEditing] = useState<any | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    name: string;
    type: "CUSTOMER" | "VENDOR";
  } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [ledgerError, setLedgerError] = useState("");
  const [ledgerData, setLedgerData] = useState<{
    title: string;
    balanceLabel: string;
    balance: number;
    isPayable?: boolean;
    party: LedgerPartyInfo;
    rows: any[];
  } | null>(null);

  const load = async () => {
    if (section === "CUSTOMERS") {
      if (custSubTab === "LIST") {
        const res = await api<{ customers: any[] }>(
          `/customers?search=${encodeURIComponent(search)}`
        );
        setCustomers(res.customers);
      } else {
        const res = await api<{ aging: any[] }>("/customers/reports/aging");
        setAging(res.aging);
      }
    } else {
      const res = await api<{ vendors: any[] }>(
        `/vendors?search=${encodeURIComponent(search)}`
      );
      setVendors(res.vendors);
    }
  };

  useEffect(() => {
    setSelectedIds([]);
    load();
  }, [section, custSubTab]);

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const activeList = section === "CUSTOMERS" ? customers : vendors;
  const allSelected = activeList.length > 0 && activeList.every((r) => selectedIds.includes(r.id));
  const toggleSelectAll = () => {
    if (allSelected) setSelectedIds([]);
    else setSelectedIds(activeList.map((r) => r.id));
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const url =
        deleteTarget.type === "CUSTOMER"
          ? `/customers/${deleteTarget.id}`
          : `/vendors/${deleteTarget.id}`;
      await api(url, { method: "DELETE" });
      setDeleteTarget(null);
      await load();
    } finally {
      setDeleting(false);
    }
  };

  const openCustomerLedger = async (cust: any) => {
    const custId = cust.id || cust.customerId;
    setLedgerOpen(true);
    setLedgerLoading(true);
    setLedgerError("");
    setLedgerData(null);
    try {
      const res = await api<any>(`/customers/${custId}/ledger`);
      setLedgerData({
        title: `Customer Ledger — ${res.customer.name}`,
        balanceLabel: "Closing Receivable Balance",
        balance: res.closingBalance,
        party: {
          name: res.customer.name,
          gstin: res.customer.gstin || cust.gstin,
          address: res.customer.address || cust.address,
          city: res.customer.city || cust.city,
          state: res.customer.state || cust.state,
          phone: res.customer.phone || cust.phone,
        },
        rows: res.ledger || [],
      });
    } catch (err: any) {
      setLedgerError(err?.message || "Failed to load customer ledger.");
    } finally {
      setLedgerLoading(false);
    }
  };

  const openVendorLedger = async (vendor: any) => {
    const vendorId = vendor.id || vendor.vendorId;
    setLedgerOpen(true);
    setLedgerLoading(true);
    setLedgerError("");
    setLedgerData(null);
    try {
      const res = await api<any>(`/vendors/${vendorId}/ledger`);
      setLedgerData({
        title: `Vendor Ledger — ${res.vendor.name}`,
        balanceLabel: "Closing Payable Balance",
        balance: res.closingPayable,
        isPayable: true,
        party: {
          name: res.vendor.name,
          gstin: res.vendor.gstin || vendor.gstin,
          address: res.vendor.address || vendor.address,
          city: res.vendor.city || vendor.city,
          state: res.vendor.state || vendor.state,
          phone: res.vendor.phone || vendor.phone,
        },
        rows: res.ledger || [],
      });
    } catch (err: any) {
      setLedgerError(err?.message || "Failed to load vendor ledger.");
    } finally {
      setLedgerLoading(false);
    }
  };

  const customerColumns: ColumnDef<any>[] = [
    {
      id: "select",
      header: () => (
        <input
          type="checkbox"
          checked={allSelected}
          onChange={toggleSelectAll}
          aria-label="Select all customers"
          className="h-3.5 w-3.5 rounded border-slate-300"
        />
      ),
      cell: ({ row }) => (
        <input
          type="checkbox"
          checked={selectedIds.includes(row.original.id)}
          onChange={() => toggleSelected(row.original.id)}
          aria-label={`Select ${row.original.name}`}
          className="h-3.5 w-3.5 rounded border-slate-300"
        />
      ),
    },
    {
      accessorKey: "name",
      header: "Company / Customer",
      cell: ({ row }) => (
        <div className="flex items-center gap-2.5">
          {row.original.imageUrl && (
            <img
              src={row.original.imageUrl}
              alt={row.original.name}
              className="h-8 w-8 rounded-lg border border-slate-200 object-cover shrink-0"
            />
          )}
          <div>
            <p className="font-semibold text-slate-900">{row.original.name}</p>
            <p className="text-[11px] text-slate-400">
              {row.original.contactPerson ? `${row.original.contactPerson} • ` : ""}
              {row.original.phone} {row.original.gstin ? `• ${row.original.gstin}` : ""}
            </p>
          </div>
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
      header: "Receivable",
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
            type="button"
            size="sm"
            variant="outline"
            onClick={(e) => {
              e.stopPropagation();
              openCustomerLedger(row.original);
            }}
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
            title="Edit Customer"
          >
            <Edit2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setDeleteTarget({
                id: row.original.id,
                name: row.original.name,
                type: "CUSTOMER",
              })
            }
            title="Delete Customer"
          >
            <Trash2 className="h-3.5 w-3.5 text-rose-600" />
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
    {
      id: "actions",
      header: "Actions",
      cell: ({ row }) => (
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => openCustomerLedger(row.original)}
        >
          <BookOpen className="h-3.5 w-3.5 text-indigo-600" /> Ledger
        </Button>
      ),
    },
  ];

  const vendorColumns: ColumnDef<any>[] = [
    {
      id: "select",
      header: () => (
        <input
          type="checkbox"
          checked={allSelected}
          onChange={toggleSelectAll}
          aria-label="Select all vendors"
          className="h-3.5 w-3.5 rounded border-slate-300"
        />
      ),
      cell: ({ row }) => (
        <input
          type="checkbox"
          checked={selectedIds.includes(row.original.id)}
          onChange={() => toggleSelected(row.original.id)}
          aria-label={`Select ${row.original.name}`}
          className="h-3.5 w-3.5 rounded border-slate-300"
        />
      ),
    },
    {
      accessorKey: "name",
      header: "Company / Vendor",
      cell: ({ row }) => (
        <div className="flex items-center gap-2.5">
          {row.original.imageUrl && (
            <img
              src={row.original.imageUrl}
              alt={row.original.name}
              className="h-8 w-8 rounded-lg border border-slate-200 object-cover shrink-0"
            />
          )}
          <div>
            <p className="font-semibold text-slate-900">{row.original.name}</p>
            <p className="text-[11px] text-slate-400">
              {row.original.contactPerson ? `${row.original.contactPerson} • ` : ""}
              {row.original.phone}
            </p>
          </div>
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
      header: "Payable",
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
            type="button"
            size="sm"
            variant="outline"
            onClick={(e) => {
              e.stopPropagation();
              openVendorLedger(row.original);
            }}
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
            title="Edit Vendor"
          >
            <Edit2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setDeleteTarget({
                id: row.original.id,
                name: row.original.name,
                type: "VENDOR",
              })
            }
            title="Delete Vendor"
          >
            <Trash2 className="h-3.5 w-3.5 text-rose-600" />
          </Button>
        </div>
      ),
    },
  ];

  const handleExportParties = async (scope: "ALL" | "FILTERED" | "SELECTED") => {
    setExporting(true);
    try {
      if (scope === "SELECTED") {
        const chosen = activeList.filter((r) => selectedIds.includes(r.id));
        await exportPartiesToExcel(section === "CUSTOMERS" ? "CUSTOMER" : "VENDOR", chosen);
      } else if (scope === "FILTERED") {
        await exportPartiesToExcel(section === "CUSTOMERS" ? "CUSTOMER" : "VENDOR", activeList);
      } else if (section === "CUSTOMERS") {
        const res = await api<{ customers: any[] }>("/customers");
        await exportPartiesToExcel("CUSTOMER", res.customers || customers);
      } else {
        const res = await api<{ vendors: any[] }>("/vendors");
        await exportPartiesToExcel("VENDOR", res.vendors || vendors);
      }
      setExportModalOpen(false);
    } catch (err: any) {
      alert(err?.message || "Failed to export records.");
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Section Switcher: Separate Customers & Vendors Sections */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="flex items-center gap-2">
          <Button
            variant={section === "CUSTOMERS" ? "primary" : "outline"}
            onClick={() => {
              setSection("CUSTOMERS");
              setSearch("");
            }}
          >
            <Users className="h-4 w-4" /> Customers Details
          </Button>
          <Button
            variant={section === "VENDORS" ? "primary" : "outline"}
            onClick={() => {
              setSection("VENDORS");
              setSearch("");
            }}
          >
            <Truck className="h-4 w-4" /> Vendors Details
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-60">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              placeholder={
                section === "CUSTOMERS" ? "Search customer..." : "Search vendor..."
              }
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && load()}
            />
          </div>
          <Button type="button" variant="outline" onClick={() => setImportModalOpen(true)}>
            <Upload className="h-3.5 w-3.5 text-indigo-600" />{" "}
            {section === "CUSTOMERS" ? "Import Customers" : "Import Vendors"}
          </Button>
          <Button type="button" variant="outline" onClick={() => setExportModalOpen(true)}>
            <Download className="h-3.5 w-3.5 text-emerald-600" />{" "}
            {section === "CUSTOMERS" ? "Export Customers" : "Export Vendors"}
          </Button>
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

      {/* Section Content */}
      {section === "CUSTOMERS" ? (
        <div className="space-y-3">
          <div className="flex gap-2">
            <Button
              size="sm"
              variant={custSubTab === "LIST" ? "secondary" : "outline"}
              onClick={() => setCustSubTab("LIST")}
            >
              Customer Directory
            </Button>
            <Button
              size="sm"
              variant={custSubTab === "AGING" ? "secondary" : "outline"}
              onClick={() => setCustSubTab("AGING")}
            >
              Outstanding &amp; Aging
            </Button>
          </div>
          {custSubTab === "LIST" ? (
            <DataTable data={customers} columns={customerColumns} />
          ) : (
            <DataTable data={aging} columns={agingColumns} />
          )}
        </div>
      ) : (
        <DataTable data={vendors} columns={vendorColumns} />
      )}

      <PartyFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        defaultCompanyType={section === "CUSTOMERS" ? "CUSTOMER" : "VENDOR"}
        editingRecord={editing}
        onSaved={() => load()}
      />

      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={`Confirm Delete ${deleteTarget?.type === "VENDOR" ? "Vendor" : "Customer"}`}
        maxWidth="max-w-md"
      >
        <div className="space-y-4 text-sm">
          <p className="text-slate-600">
            Are you sure you want to delete{" "}
            <span className="font-bold text-slate-900">{deleteTarget?.name}</span>?
          </p>
          <p className="text-xs text-slate-400">
            This will remove them from your active directory while preserving past invoice and
            ledger history.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button variant="danger" disabled={deleting} onClick={handleConfirmDelete}>
              {deleting ? "Deleting..." : "Confirm Delete"}
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={ledgerOpen}
        onClose={() => {
          setLedgerOpen(false);
          setLedgerData(null);
          setLedgerError("");
        }}
        title={ledgerData?.title || "Party Ledger"}
        maxWidth="max-w-3xl"
      >
        {ledgerLoading && (
          <div className="py-10 text-center text-xs text-slate-500">
            Loading ledger entries...
          </div>
        )}
        {ledgerError && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700">
            {ledgerError}
          </div>
        )}
        {ledgerData && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 no-print">
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    exportLedgerAccountExcel({
                      shop,
                      party: ledgerData.party,
                      rows: ledgerData.rows,
                      closingBalance: ledgerData.balance,
                      isPayable: ledgerData.isPayable,
                    })
                  }
                >
                  <Download className="h-3.5 w-3.5 text-emerald-600" /> Export in Excel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    printLedgerAccount({
                      shop,
                      party: ledgerData.party,
                      rows: ledgerData.rows,
                      closingBalance: ledgerData.balance,
                      isPayable: ledgerData.isPayable,
                    })
                  }
                >
                  <Printer className="h-3.5 w-3.5" /> Print
                </Button>
              </div>
            </div>

            <div className="flex justify-between rounded-xl bg-slate-50 border border-slate-200 p-3 text-sm">
              <span>{ledgerData.balanceLabel}:</span>
              <span
                className={`font-bold ${
                  ledgerData.isPayable ? "text-rose-600" : "text-indigo-700"
                }`}
              >
                {formatINR(ledgerData.balance)}
              </span>
            </div>
            <div className="max-h-96 overflow-y-auto border border-slate-200 rounded-xl">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="p-2.5">Date</th>
                    <th className="p-2.5">Type</th>
                    <th className="p-2.5">Ref</th>
                    <th className="p-2.5 text-right">
                      {ledgerData.isPayable ? "Credit (Purchase)" : "Debit (Bill)"}
                    </th>
                    <th className="p-2.5 text-right">
                      {ledgerData.isPayable ? "Debit (Paid)" : "Credit (Paid)"}
                    </th>
                    <th className="p-2.5 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {ledgerData.rows.map((row: any, i: number) => (
                    <tr key={i}>
                      <td className="p-2.5">{formatDate(row.date)}</td>
                      <td className="p-2.5">{row.type}</td>
                      <td className="p-2.5 font-medium">{row.ref}</td>
                      <td className="p-2.5 text-right">
                        {ledgerData.isPayable
                          ? row.credit
                            ? formatINR(row.credit)
                            : "-"
                          : row.debit
                            ? formatINR(row.debit)
                            : "-"}
                      </td>
                      <td className="p-2.5 text-right text-emerald-600">
                        {ledgerData.isPayable
                          ? row.debit
                            ? formatINR(row.debit)
                            : "-"
                          : row.credit
                            ? formatINR(row.credit)
                            : "-"}
                      </td>
                      <td className="p-2.5 text-right font-semibold">
                        {formatINR(row.runningBalance)}
                      </td>
                    </tr>
                  ))}
                  {ledgerData.rows.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-slate-400">
                        No ledger transactions found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Dialog>

      <ImportPartiesModal
        open={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        kind={section === "CUSTOMERS" ? "CUSTOMER" : "VENDOR"}
        existingRecords={section === "CUSTOMERS" ? customers : vendors}
        onImported={load}
      />

      <Dialog
        open={exportModalOpen}
        onClose={() => setExportModalOpen(false)}
        title={section === "CUSTOMERS" ? "Export Customers" : "Export Vendors"}
      >
        <div className="space-y-3">
          <p className="text-xs text-slate-600">
            Choose which records to export to Excel (<code>.xlsx</code>):
          </p>
          <div className="space-y-2">
            <Button
              type="button"
              className="w-full justify-between"
              variant="outline"
              disabled={exporting}
              onClick={() => handleExportParties("ALL")}
            >
              <span>Export All {section === "CUSTOMERS" ? "Customers" : "Vendors"}</span>
              <Download className="h-4 w-4 text-emerald-600" />
            </Button>
            <Button
              type="button"
              className="w-full justify-between"
              variant="outline"
              disabled={exporting || activeList.length === 0}
              onClick={() => handleExportParties("FILTERED")}
            >
              <span>Export Filtered Records ({activeList.length})</span>
              <Download className="h-4 w-4 text-indigo-600" />
            </Button>
            <Button
              type="button"
              className="w-full justify-between"
              variant="outline"
              disabled={exporting || selectedIds.length === 0}
              onClick={() => handleExportParties("SELECTED")}
            >
              <span>Export Selected Records ({selectedIds.length})</span>
              <Download className="h-4 w-4 text-amber-600" />
            </Button>
          </div>
          <div className="flex justify-end border-t border-slate-200 pt-3">
            <Button type="button" variant="outline" onClick={() => setExportModalOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

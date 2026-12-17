import React, { useEffect, useState } from "react";
import { Download, Printer } from "lucide-react";
import { api } from "@/lib/api";
import { formatDate, formatINR } from "@/lib/format";
import { exportToCsv, exportToExcel } from "@/lib/export";
import { Button, Input, Card, DataTable } from "@/components/ui";

export function ReportsPage() {
  const [tab, setTab] = useState<"SALES" | "PURCHASE" | "PL" | "GST">("SALES");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [data, setData] = useState<any>(null);

  const load = async () => {
    const params = new URLSearchParams();
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    const qs = params.toString() ? `?${params.toString()}` : "";

    if (tab === "SALES") setData(await api(`/reports/sales${qs}`));
    else if (tab === "PURCHASE") setData(await api(`/reports/purchases${qs}`));
    else if (tab === "PL") setData(await api(`/reports/profit-loss${qs}`));
    else setData(await api(`/reports/gst${qs}`));
  };

  useEffect(() => {
    load();
  }, [tab]);

  const getExportRows = (): Record<string, unknown>[] => {
    if (!data) return [];
    if (tab === "SALES") {
      return (data.invoices || []).map((i: any) => ({
        InvoiceNumber: i.invoiceNumber,
        Date: formatDate(i.invoiceDate),
        Customer: i.customerName,
        Type: i.invoiceType,
        Taxable: i.taxableAmount,
        CGST: i.cgstAmount,
        SGST: i.sgstAmount,
        IGST: i.igstAmount,
        Total: i.totalAmount,
        Status: i.status,
      }));
    }
    if (tab === "PURCHASE") {
      return (data.purchases || []).map((p: any) => ({
        PurchaseNumber: p.purchaseNumber,
        Date: formatDate(p.purchaseDate),
        Vendor: p.vendor?.name,
        BillNo: p.vendorBillNo || "",
        Total: p.totalAmount,
        Status: p.status,
      }));
    }
    if (tab === "PL") {
      return data.itemMargins || [];
    }
    return data.gstr1?.hsnSummary || [];
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "SALES", label: "Sales Report" },
              { id: "PURCHASE", label: "Purchase Report" },
              { id: "PL", label: "Profit & Loss / Margin" },
              { id: "GST", label: "GSTR-1 & ITC" },
            ] as const
          ).map((t) => (
            <Button
              key={t.id}
              size="sm"
              variant={tab === t.id ? "primary" : "outline"}
              onClick={() => {
                setData(null);
                setTab(t.id);
              }}
            >
              {t.label}
            </Button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Input type="date" className="w-36" value={from} onChange={(e) => setFrom(e.target.value)} />
          <Input type="date" className="w-36" value={to} onChange={(e) => setTo(e.target.value)} />
          <Button size="sm" variant="outline" onClick={load}>
            Apply
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => exportToExcel(getExportRows(), `Novation_${tab}_Report`)}
          >
            <Download className="h-3.5 w-3.5" /> Excel
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => exportToCsv(getExportRows(), `Novation_${tab}_Report`)}
          >
            CSV
          </Button>
          <Button size="sm" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" /> Print / PDF
          </Button>
        </div>
      </div>

      {!data ? (
        <p className="text-sm text-slate-400">Loading report...</p>
      ) : tab === "SALES" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card className="p-4">
              <p className="text-xs text-slate-500">Invoices</p>
              <p className="text-xl font-bold">{data.summary.invoiceCount}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Total Sales</p>
              <p className="text-xl font-bold text-indigo-700">{formatINR(data.summary.totalSales)}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Total GST Collected</p>
              <p className="text-xl font-bold">{formatINR(data.summary.totalTax)}</p>
            </Card>
          </div>

          <DataTable
            data={data.byItem || []}
            columns={[
              { accessorKey: "itemName", header: "Item Name" },
              { accessorKey: "qty", header: "Qty Sold (Base Units)" },
              {
                accessorKey: "revenue",
                header: "Revenue",
                cell: ({ row }) => formatINR(row.original.revenue),
              },
            ]}
          />
        </div>
      ) : tab === "PURCHASE" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card className="p-4">
              <p className="text-xs text-slate-500">Purchase Bills</p>
              <p className="text-xl font-bold">{data.summary.count}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Total Purchases</p>
              <p className="text-xl font-bold">{formatINR(data.summary.totalPurchases)}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Input GST (ITC)</p>
              <p className="text-xl font-bold text-emerald-700">{formatINR(data.summary.totalGst)}</p>
            </Card>
          </div>
          <DataTable
            data={data.purchases || []}
            columns={[
              { accessorKey: "purchaseNumber", header: "Doc #" },
              { accessorKey: "purchaseDate", header: "Date", cell: ({ row }) => formatDate(row.original.purchaseDate) },
              { accessorKey: "vendor.name", header: "Vendor" },
              { accessorKey: "totalAmount", header: "Amount", cell: ({ row }) => formatINR(row.original.totalAmount) },
              { accessorKey: "status", header: "Status" },
            ]}
          />
        </div>
      ) : tab === "PL" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
            <Card className="p-4">
              <p className="text-xs text-slate-500">Taxable Revenue</p>
              <p className="text-lg font-bold">{formatINR(data.summary.totalRevenue)}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Cost of Goods</p>
              <p className="text-lg font-bold">{formatINR(data.summary.totalCost)}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Gross Profit</p>
              <p className="text-lg font-bold text-emerald-700">{formatINR(data.summary.grossProfit)}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Expenses</p>
              <p className="text-lg font-bold text-rose-600">{formatINR(data.summary.totalExpenses)}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Net Profit</p>
              <p className="text-lg font-bold text-indigo-700">{formatINR(data.summary.netProfit)}</p>
            </Card>
          </div>
          <DataTable
            data={data.itemMargins || []}
            columns={[
              { accessorKey: "itemName", header: "Item" },
              { accessorKey: "qty", header: "Qty Sold" },
              { accessorKey: "revenue", header: "Revenue", cell: ({ row }) => formatINR(row.original.revenue) },
              { accessorKey: "cost", header: "Cost", cell: ({ row }) => formatINR(row.original.cost) },
              { accessorKey: "profit", header: "Gross Profit", cell: ({ row }) => formatINR(row.original.profit) },
              { accessorKey: "marginPct", header: "Margin %", cell: ({ row }) => `${row.original.marginPct}%` },
            ]}
          />
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <Card className="p-4">
              <p className="text-xs text-slate-500">B2B Taxable ({data.gstr1.b2bCount})</p>
              <p className="text-lg font-bold">{formatINR(data.gstr1.b2bTaxable)}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">B2C Taxable ({data.gstr1.b2cCount})</p>
              <p className="text-lg font-bold">{formatINR(data.gstr1.b2cTaxable)}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Output Tax (GSTR-1)</p>
              <p className="text-lg font-bold text-rose-600">{formatINR(data.gstr1.outputTax)}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Net GST Payable (Output - ITC)</p>
              <p className="text-lg font-bold text-indigo-700">{formatINR(data.itc.netGstPayable)}</p>
            </Card>
          </div>
          <DataTable
            data={data.gstr1.hsnSummary || []}
            columns={[
              { accessorKey: "hsnCode", header: "HSN Code" },
              { accessorKey: "qty", header: "Total Qty" },
              { accessorKey: "taxableValue", header: "Taxable Value", cell: ({ row }) => formatINR(row.original.taxableValue) },
              { accessorKey: "cgst", header: "CGST", cell: ({ row }) => formatINR(row.original.cgst) },
              { accessorKey: "sgst", header: "SGST", cell: ({ row }) => formatINR(row.original.sgst) },
              { accessorKey: "igst", header: "IGST", cell: ({ row }) => formatINR(row.original.igst) },
              { accessorKey: "totalTax", header: "Total Tax", cell: ({ row }) => formatINR(row.original.totalTax) },
            ]}
          />
        </div>
      )}
    </div>
  );
}

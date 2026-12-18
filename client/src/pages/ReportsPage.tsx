import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Award,
  BarChart3,
  Boxes,
  Download,
  FileText,
  FolderKanban,
  Info,
  LayoutGrid,
  PackageCheck,
  Printer,
  Search,
  ShoppingBag,
  Store,
  Tag,
  TrendingUp,
  AlertTriangle,
  ChevronRight,
  X,
} from "lucide-react";
import { api, readApiCache } from "@/lib/api";
import { formatDate, formatINR } from "@/lib/format";
import { exportToCsv, exportToExcel } from "@/lib/export";
import { DatePresetKey, getDatePresetRange } from "@/lib/datePresets";
import { Button, Input, Card, DataTable, Select } from "@/components/ui";

type ReportId =
  | "SALES_BY_CUSTOMER"
  | "SALES_BY_CATEGORY"
  | "SALES_BY_BRAND"
  | "SALES_REGISTER"
  | "STOCK_SUMMARY"
  | "ITEM_DETAILS"
  | "LOW_STOCK_SUMMARY"
  | "STOCK_BY_CATEGORY"
  | "STOCK_BY_BRAND"
  | "GSTR_1"
  | "GSTR_2"
  | "GST_SUMMARY"
  | "PURCHASE_REPORT"
  | "PROFIT_LOSS";

type CategoryId = "ALL" | "SALES" | "ITEM" | "GST" | "PURCHASE" | "FINANCE";

interface ReportTile {
  id: ReportId;
  category: Exclude<CategoryId, "ALL">;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
  endpoint: "sales" | "items" | "gst" | "purchases" | "profit-loss";
}

const REPORT_TILES: ReportTile[] = [
  // Sales
  {
    id: "SALES_BY_CUSTOMER",
    category: "SALES",
    title: "Sales By Customer",
    subtitle: "Revenue by customer",
    icon: Store,
    endpoint: "sales",
  },
  {
    id: "SALES_BY_CATEGORY",
    category: "SALES",
    title: "Sales By Category",
    subtitle: "Revenue by product group",
    icon: Tag,
    endpoint: "sales",
  },
  {
    id: "SALES_BY_BRAND",
    category: "SALES",
    title: "Sales By Brand",
    subtitle: "Brand portfolio performance",
    icon: Award,
    endpoint: "sales",
  },
  {
    id: "SALES_REGISTER",
    category: "SALES",
    title: "Sales Register",
    subtitle: "Invoice-wise sales summary",
    icon: FileText,
    endpoint: "sales",
  },
  // Item
  {
    id: "STOCK_SUMMARY",
    category: "ITEM",
    title: "Stock Summary",
    subtitle: "Current stock position",
    icon: PackageCheck,
    endpoint: "items",
  },
  {
    id: "ITEM_DETAILS",
    category: "ITEM",
    title: "Item Details",
    subtitle: "Product master catalogue",
    icon: Info,
    endpoint: "items",
  },
  {
    id: "LOW_STOCK_SUMMARY",
    category: "ITEM",
    title: "Low Stock Summary",
    subtitle: "Reorder & replenishment",
    icon: AlertTriangle,
    endpoint: "items",
  },
  {
    id: "STOCK_BY_CATEGORY",
    category: "ITEM",
    title: "Stock Summary By Category",
    subtitle: "Inventory by category",
    icon: FolderKanban,
    endpoint: "items",
  },
  {
    id: "STOCK_BY_BRAND",
    category: "ITEM",
    title: "Stock Summary By Brand",
    subtitle: "Inventory by brand",
    icon: Award,
    endpoint: "items",
  },
  // GST, Purchase, Finance
  {
    id: "GSTR_1",
    category: "GST",
    title: "GSTR-1 Report",
    subtitle: "Outward sales GST register",
    icon: FileText,
    endpoint: "gst",
  },
  {
    id: "GSTR_2",
    category: "GST",
    title: "GSTR-2 Report",
    subtitle: "Inward purchase GST register",
    icon: FileText,
    endpoint: "gst",
  },
  {
    id: "GST_SUMMARY",
    category: "GST",
    title: "GSTR-1 & ITC Summary",
    subtitle: "HSN & tax summary",
    icon: BarChart3,
    endpoint: "gst",
  },
  {
    id: "PURCHASE_REPORT",
    category: "PURCHASE",
    title: "Purchase Report",
    subtitle: "Vendor bills & GRNs",
    icon: ShoppingBag,
    endpoint: "purchases",
  },
  {
    id: "PROFIT_LOSS",
    category: "FINANCE",
    title: "Profit & Loss",
    subtitle: "Gross margin & net profit",
    icon: TrendingUp,
    endpoint: "profit-loss",
  },
];

const CATEGORIES: { id: CategoryId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "ALL", label: "All Reports", icon: LayoutGrid },
  { id: "SALES", label: "Sales", icon: Store },
  { id: "ITEM", label: "Item", icon: Boxes },
  { id: "GST", label: "GST", icon: FileText },
  { id: "PURCHASE", label: "Purchase", icon: ShoppingBag },
  { id: "FINANCE", label: "Profit & Loss", icon: TrendingUp },
];

const CATEGORY_THEMES: Record<
  Exclude<CategoryId, "ALL">,
  {
    sectionIcon: string;
    sectionBadge: string;
    tileIcon: string;
    tileHover: string;
    tileTitleHover: string;
    viewText: string;
  }
> = {
  SALES: {
    sectionIcon: "bg-indigo-100 text-indigo-700",
    sectionBadge: "bg-indigo-50 text-indigo-700 border border-indigo-100",
    tileIcon:
      "border-indigo-100 bg-indigo-50/80 text-indigo-600 group-hover:border-indigo-200 group-hover:bg-indigo-600 group-hover:text-white",
    tileHover: "hover:border-indigo-300 hover:shadow-indigo-100/70",
    tileTitleHover: "group-hover:text-indigo-700",
    viewText: "text-indigo-600",
  },
  ITEM: {
    sectionIcon: "bg-emerald-100 text-emerald-700",
    sectionBadge: "bg-emerald-50 text-emerald-700 border border-emerald-100",
    tileIcon:
      "border-emerald-100 bg-emerald-50/80 text-emerald-600 group-hover:border-emerald-200 group-hover:bg-emerald-600 group-hover:text-white",
    tileHover: "hover:border-emerald-300 hover:shadow-emerald-100/70",
    tileTitleHover: "group-hover:text-emerald-700",
    viewText: "text-emerald-600",
  },
  GST: {
    sectionIcon: "bg-amber-100 text-amber-700",
    sectionBadge: "bg-amber-50 text-amber-700 border border-amber-100",
    tileIcon:
      "border-amber-100 bg-amber-50/80 text-amber-600 group-hover:border-amber-200 group-hover:bg-amber-600 group-hover:text-white",
    tileHover: "hover:border-amber-300 hover:shadow-amber-100/70",
    tileTitleHover: "group-hover:text-amber-700",
    viewText: "text-amber-600",
  },
  PURCHASE: {
    sectionIcon: "bg-sky-100 text-sky-700",
    sectionBadge: "bg-sky-50 text-sky-700 border border-sky-100",
    tileIcon:
      "border-sky-100 bg-sky-50/80 text-sky-600 group-hover:border-sky-200 group-hover:bg-sky-600 group-hover:text-white",
    tileHover: "hover:border-sky-300 hover:shadow-sky-100/70",
    tileTitleHover: "group-hover:text-sky-700",
    viewText: "text-sky-600",
  },
  FINANCE: {
    sectionIcon: "bg-violet-100 text-violet-700",
    sectionBadge: "bg-violet-50 text-violet-700 border border-violet-100",
    tileIcon:
      "border-violet-100 bg-violet-50/80 text-violet-600 group-hover:border-violet-200 group-hover:bg-violet-600 group-hover:text-white",
    tileHover: "hover:border-violet-300 hover:shadow-violet-100/70",
    tileTitleHover: "group-hover:text-violet-700",
    viewText: "text-violet-600",
  },
};

export function ReportsPage() {
  const [selectedCategory, setSelectedCategory] = useState<CategoryId>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [activeReport, setActiveReport] = useState<ReportTile | null>(null);
  const [datePreset, setDatePreset] = useState<DatePresetKey>("ALL");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  // Prefetch all 5 report endpoints on Reports directory mount for instant tile opening
  useEffect(() => {
    const endpoints = ["gst", "sales", "items", "purchases", "profit-loss"];
    endpoints.forEach((ep) => {
      const path = `/reports/${ep}`;
      if (!readApiCache(path)) {
        api(path).catch(() => {});
      }
    });
  }, []);

  const handlePresetChange = (preset: DatePresetKey) => {
    setDatePreset(preset);
    if (preset === "CUSTOM") return;
    const range = getDatePresetRange(preset);
    setFrom(range.from);
    setTo(range.to);
    if (activeReport) {
      loadReport(activeReport, range.from, range.to);
    }
  };

  const loadReport = async (tile: ReportTile, customFrom = from, customTo = to) => {
    const params = new URLSearchParams();
    if (customFrom) params.set("from", customFrom);
    if (customTo) params.set("to", customTo);
    const qs = params.toString() ? `?${params.toString()}` : "";
    const path = `/reports/${tile.endpoint}${qs}`;
    const cached = readApiCache(path);
    if (cached) setData(cached);
    else setLoading(true);
    try {
      const fresh = await api(path);
      setData(fresh);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (activeReport) {
      loadReport(activeReport);
    }
  }, [activeReport]);

  const visibleSections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const cats = CATEGORIES.filter((c) => c.id !== "ALL").filter(
      (c) => selectedCategory === "ALL" || c.id === selectedCategory
    );
    return cats
      .map((cat) => ({
        ...cat,
        tiles: REPORT_TILES.filter(
          (t) =>
            t.category === cat.id &&
            (!q ||
              t.title.toLowerCase().includes(q) ||
              t.subtitle.toLowerCase().includes(q))
        ),
      }))
      .filter((sec) => sec.tiles.length > 0);
  }, [selectedCategory, searchQuery]);

  const getExportRows = (): Record<string, unknown>[] => {
    if (!data || !activeReport) return [];
    switch (activeReport.id) {
      case "SALES_BY_CUSTOMER":
        return (data.byCustomer || []).map((r: any) => ({
          Customer: r.customerName,
          Invoices: r.count,
          TotalSales: r.revenue,
          Received: r.paidAmount,
          Balance: r.balanceAmount,
        }));
      case "SALES_BY_CATEGORY":
        return (data.byCategory || []).map((r: any) => ({
          Category: r.category,
          QuantitySold: r.qty,
          Revenue: r.revenue,
        }));
      case "SALES_BY_BRAND":
        return (data.byBrand || []).map((r: any) => ({
          Brand: r.brand,
          QuantitySold: r.qty,
          Revenue: r.revenue,
        }));
      case "SALES_REGISTER":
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
      case "STOCK_SUMMARY":
        return (data.items || []).map((i: any) => ({
          Item: i.name,
          Category: i.categoryName,
          Brand: i.brandName,
          Unit: i.baseUnit,
          StockQty: i.currentStock,
          PurchaseValue: i.stockPurchaseValue,
          SellingValue: i.stockSellingValue,
        }));
      case "ITEM_DETAILS":
        return (data.items || []).map((i: any) => ({
          Name: i.name,
          SKU: i.sku,
          Barcode: i.barcode || "",
          Category: i.categoryName,
          Brand: i.brandName,
          HSN: i.hsnCode || "",
          Unit: i.baseUnit,
          GST: i.gstRate,
          PurchasePrice: i.purchasePrice,
          SellingPrice: i.sellingPrice,
          MRP: i.mrp,
          Rack: i.rackLocation || "",
        }));
      case "LOW_STOCK_SUMMARY":
        return (data.lowStock || []).map((i: any) => ({
          Item: i.name,
          Category: i.categoryName,
          Brand: i.brandName,
          CurrentStock: i.currentStock,
          MinStock: i.minStock,
          Shortage: i.shortage,
          Unit: i.baseUnit,
        }));
      case "STOCK_BY_CATEGORY":
        return (data.byCategory || []).map((c: any) => ({
          Category: c.category,
          Items: c.itemCount,
          TotalStock: c.totalStock,
          PurchaseValue: c.purchaseValue,
          SellingValue: c.sellingValue,
        }));
      case "STOCK_BY_BRAND":
        return (data.byBrand || []).map((b: any) => ({
          Brand: b.brand,
          Items: b.itemCount,
          TotalStock: b.totalStock,
          PurchaseValue: b.purchaseValue,
          SellingValue: b.sellingValue,
        }));
      case "PURCHASE_REPORT":
        return (data.purchases || []).map((p: any) => ({
          PurchaseNumber: p.purchaseNumber,
          Date: formatDate(p.purchaseDate),
          Vendor: p.vendor?.name,
          BillNo: p.vendorBillNo || "",
          Total: p.totalAmount,
          Status: p.status,
        }));
      case "PROFIT_LOSS":
        return data.itemMargins || [];
      case "GSTR_1":
        return (data.gstr1?.records || []).map((r: any) => ({
          "#": r.srNo,
          "Invoice No.": r.invoiceNo,
          "Sales Date": formatDate(r.salesDate),
          "Customer Name": r.customerName,
          "GST Number": r.gstNumber,
          Rate: r.taxableAmount,
          "Discount Amount": r.discountAmount,
          GST: r.gstAmount,
          CGST: r.cgstAmount,
          SGST: r.sgstAmount,
          IGST: r.igstAmount,
          "Round Off": r.roundOff,
          "Invoice Total": r.invoiceTotal,
        }));
      case "GSTR_2":
        return (data.gstr2?.records || []).map((r: any) => ({
          "#": r.srNo,
          "Invoice No.": r.invoiceNo,
          "Purchase Date": formatDate(r.purchaseDate),
          "Supplier Name": r.supplierName,
          "GST Number": r.gstNumber,
          Rate: r.taxableAmount,
          "Discount Amount": r.discountAmount,
          GST: r.gstAmount,
          CGST: r.cgstAmount,
          SGST: r.sgstAmount,
          IGST: r.igstAmount,
          "Round Off": r.roundOff,
          "Invoice Total": r.invoiceTotal,
        }));
      case "GST_SUMMARY":
        return (data.gstr1?.hsnSummary || []).map((h: any) => ({
          "HSN/SAC": h.hsnCode,
          Qty: h.qty,
          Taxable: h.taxableValue,
          CGST: h.cgst,
          SGST: h.sgst,
          IGST: h.igst,
          "Total Tax": h.totalTax,
        }));
    }
  };

  // ==================== TILE DIRECTORY VIEW ====================
  if (!activeReport) {
    return (
      <div className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 shadow-sm md:flex-row min-h-[75vh]">
        {/* Left Dark-Blue Categories Sidebar */}
        <aside className="w-full shrink-0 bg-gradient-to-b from-[#0f2b6b] to-[#0b1f4e] p-4 text-white md:w-60">
          <div className="mb-5 flex items-center gap-2.5 px-2 pt-1">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-500/30 text-blue-200">
              <LayoutGrid className="h-4 w-4" />
            </div>
            <span className="text-base font-bold tracking-tight">Reports</span>
          </div>

          <p className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-wider text-blue-200/70">
            Categories
          </p>

          <nav className="space-y-1">
            {CATEGORIES.map((cat) => {
              const CatIcon = cat.icon;
              const count =
                cat.id === "ALL"
                  ? REPORT_TILES.length
                  : REPORT_TILES.filter((t) => t.category === cat.id).length;
              const active = selectedCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-xs font-medium transition-all cursor-pointer ${
                    active
                      ? "bg-white/15 text-white ring-1 ring-white/20 shadow-xs"
                      : "text-blue-100/80 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <CatIcon className={`h-3.5 w-3.5 ${active ? "text-blue-200" : "text-blue-300/70"}`} />
                    <span>{cat.label}</span>
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      active ? "bg-blue-400/35 text-white" : "bg-white/10 text-blue-200"
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </nav>

          <div className="mt-6 border-t border-white/10 pt-3 px-2 text-[11px] text-blue-200/70">
            {CATEGORIES.length - 1} Categories • {REPORT_TILES.length} Reports
          </div>
        </aside>

        {/* Right Tiles Content Area */}
        <div className="flex-1 p-5 sm:p-6 space-y-6 bg-slate-50/70">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white px-5 py-4 shadow-2xs">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold tracking-tight text-slate-900">Business Reports</h2>
                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-700 border border-indigo-100">
                  {REPORT_TILES.length} Reports
                </span>
                <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 border border-emerald-100">
                  Excel • CSV • PDF
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Select any report tile below to view live analytics, filter by date, and export.
              </p>
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                placeholder="Search reports..."
                className="pl-9 pr-8 bg-slate-50/80 focus:bg-white"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Clear report search"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2.5 top-2.5 rounded-full p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {visibleSections.length === 0 ? (
            <Card className="p-8 text-center text-sm text-slate-500">
              No reports match "{searchQuery}".{" "}
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="font-semibold text-indigo-600 hover:underline cursor-pointer"
              >
                Clear search
              </button>
            </Card>
          ) : (
            <div className="space-y-6">
              {visibleSections.map((sec) => {
                const SecIcon = sec.icon;
                const theme = CATEGORY_THEMES[sec.id as Exclude<CategoryId, "ALL">];
                return (
                  <div key={sec.id} className="space-y-3">
                    <div className="flex items-center gap-2.5 border-b border-slate-200/80 pb-2">
                      <span className={`inline-flex h-7 w-7 items-center justify-center rounded-lg ${theme.sectionIcon}`}>
                        <SecIcon className="h-3.5 w-3.5" />
                      </span>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                        {sec.label}
                      </h3>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${theme.sectionBadge}`}>
                        {sec.tiles.length}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                      {sec.tiles.map((tile) => {
                        const Icon = tile.icon;
                        return (
                          <button
                            key={tile.id}
                            type="button"
                            onClick={() => {
                              const params = new URLSearchParams();
                              if (from) params.set("from", from);
                              if (to) params.set("to", to);
                              const qs = params.toString() ? `?${params.toString()}` : "";
                              const cached = readApiCache(`/reports/${tile.endpoint}${qs}`);
                              setData(cached || null);
                              setActiveReport(tile);
                            }}
                            className={`group flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-4.5 text-left shadow-2xs transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md cursor-pointer ${theme.tileHover}`}
                          >
                            <div className="flex items-start gap-3.5">
                              <div
                                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-colors ${theme.tileIcon}`}
                              >
                                <Icon className="h-5 w-5" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className={`text-sm font-semibold text-slate-900 transition-colors ${theme.tileTitleHover}`}>
                                  {tile.title}
                                </p>
                                <p className="mt-0.5 text-xs text-slate-500 leading-relaxed">
                                  {tile.subtitle}
                                </p>
                              </div>
                            </div>
                            <div className="mt-3.5 flex items-center justify-between border-t border-slate-100 pt-2.5">
                              <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                                {sec.label}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 text-[11px] font-semibold opacity-75 transition-all group-hover:opacity-100 group-hover:translate-x-0.5 ${theme.viewText}`}
                              >
                                Open Report <ChevronRight className="h-3 w-3" />
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ==================== ACTIVE REPORT DETAIL VIEW ====================
  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200/80 bg-white px-5 py-3.5 shadow-2xs space-y-3 no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setActiveReport(null);
                setData(null);
              }}
            >
              <ArrowLeft className="h-3.5 w-3.5" /> All Reports
            </Button>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-900">{activeReport.title}</h2>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-600">
                  {activeReport.category}
                </span>
              </div>
              <p className="text-xs text-slate-500">{activeReport.subtitle}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => exportToExcel(getExportRows(), `Novation_${activeReport.id}`)}
            >
              <Download className="h-3.5 w-3.5 text-emerald-600" /> Excel
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => exportToCsv(getExportRows(), `Novation_${activeReport.id}`)}
            >
              CSV
            </Button>
            <Button size="sm" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" /> Print / PDF
            </Button>
          </div>
        </div>

        {activeReport.endpoint !== "items" && (
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
            <span className="text-xs font-medium text-slate-500 mr-1">Date Filter:</span>
            <Select
              className="w-36"
              value={datePreset}
              onChange={(e) => handlePresetChange(e.target.value as DatePresetKey)}
            >
              <option value="ALL">All Dates</option>
              <option value="TODAY">Today</option>
              <option value="YESTERDAY">Yesterday</option>
              <option value="THIS_WEEK">This Week</option>
              <option value="LAST_WEEK">Last Week</option>
              <option value="THIS_MONTH">This Month</option>
              <option value="LAST_MONTH">Last Month</option>
              <option value="THIS_QUARTER">This Quarter</option>
              <option value="THIS_FY">This FY</option>
              <option value="CUSTOM">Custom Range</option>
            </Select>
            <Input
              type="date"
              className="w-36"
              value={from}
              onChange={(e) => {
                setDatePreset("CUSTOM");
                setFrom(e.target.value);
              }}
            />
            <Input
              type="date"
              className="w-36"
              value={to}
              onChange={(e) => {
                setDatePreset("CUSTOM");
                setTo(e.target.value);
              }}
            />
            <Button
              size="sm"
              variant="outline"
              onClick={() => loadReport(activeReport, from, to)}
            >
              Apply
            </Button>
            {(from || to || datePreset !== "ALL") && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setDatePreset("ALL");
                  setFrom("");
                  setTo("");
                  loadReport(activeReport, "", "");
                }}
              >
                Reset
              </Button>
            )}
          </div>
        )}
      </div>

      {loading && !data ? (
        <p className="text-sm text-slate-400">Loading report...</p>
      ) : !data ? null : activeReport.id === "SALES_BY_CUSTOMER" ? (
        <DataTable
          data={data.byCustomer || []}
          columns={[
            { accessorKey: "customerName", header: "Customer" },
            { accessorKey: "count", header: "Invoices" },
            {
              accessorKey: "revenue",
              header: "Total Sales",
              cell: ({ row }) => (
                <span className="font-semibold">{formatINR(row.original.revenue)}</span>
              ),
            },
            {
              accessorKey: "paidAmount",
              header: "Received",
              cell: ({ row }) => (
                <span className="text-emerald-700">{formatINR(row.original.paidAmount)}</span>
              ),
            },
            {
              accessorKey: "balanceAmount",
              header: "Balance Due",
              cell: ({ row }) => (
                <span className="text-rose-600">{formatINR(row.original.balanceAmount)}</span>
              ),
            },
          ]}
        />
      ) : activeReport.id === "SALES_BY_CATEGORY" ? (
        <DataTable
          data={data.byCategory || []}
          columns={[
            { accessorKey: "category", header: "Category" },
            { accessorKey: "qty", header: "Qty Sold" },
            {
              accessorKey: "revenue",
              header: "Revenue",
              cell: ({ row }) => (
                <span className="font-semibold">{formatINR(row.original.revenue)}</span>
              ),
            },
          ]}
        />
      ) : activeReport.id === "SALES_BY_BRAND" ? (
        <DataTable
          data={data.byBrand || []}
          columns={[
            { accessorKey: "brand", header: "Brand" },
            { accessorKey: "qty", header: "Qty Sold" },
            {
              accessorKey: "revenue",
              header: "Revenue",
              cell: ({ row }) => (
                <span className="font-semibold">{formatINR(row.original.revenue)}</span>
              ),
            },
          ]}
        />
      ) : activeReport.id === "SALES_REGISTER" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card className="p-4">
              <p className="text-xs text-slate-500">Invoices</p>
              <p className="text-xl font-bold">{data.summary?.invoiceCount ?? 0}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Total Sales</p>
              <p className="text-xl font-bold text-indigo-700">
                {formatINR(data.summary?.totalSales)}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Total GST Collected</p>
              <p className="text-xl font-bold">{formatINR(data.summary?.totalTax)}</p>
            </Card>
          </div>
          <DataTable
            data={data.invoices || []}
            columns={[
              { accessorKey: "invoiceNumber", header: "Invoice #" },
              {
                accessorKey: "invoiceDate",
                header: "Date",
                cell: ({ row }) => formatDate(row.original.invoiceDate),
              },
              { accessorKey: "customerName", header: "Customer" },
              { accessorKey: "invoiceType", header: "Type" },
              {
                accessorKey: "taxableAmount",
                header: "Taxable",
                cell: ({ row }) => formatINR(row.original.taxableAmount),
              },
              {
                accessorKey: "totalAmount",
                header: "Total",
                cell: ({ row }) => (
                  <span className="font-semibold">{formatINR(row.original.totalAmount)}</span>
                ),
              },
              { accessorKey: "status", header: "Status" },
            ]}
          />
        </div>
      ) : activeReport.id === "STOCK_SUMMARY" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <Card className="p-4">
              <p className="text-xs text-slate-500">Total Items</p>
              <p className="text-xl font-bold">{data.summary?.totalItems ?? 0}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Total Stock Qty</p>
              <p className="text-xl font-bold">{data.summary?.totalStockQty ?? 0}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Purchase Valuation</p>
              <p className="text-xl font-bold">{formatINR(data.summary?.totalPurchaseValue)}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Selling Valuation</p>
              <p className="text-xl font-bold text-indigo-700">
                {formatINR(data.summary?.totalSellingValue)}
              </p>
            </Card>
          </div>
          <DataTable
            data={data.items || []}
            columns={[
              { accessorKey: "name", header: "Item" },
              { accessorKey: "categoryName", header: "Category" },
              { accessorKey: "brandName", header: "Brand" },
              {
                accessorKey: "currentStock",
                header: "Stock",
                cell: ({ row }: any) => `${row.original.currentStock} ${row.original.baseUnit || ""}`,
              },
              {
                accessorKey: "stockPurchaseValue",
                header: "Purchase Value",
                cell: ({ row }) => formatINR(row.original.stockPurchaseValue),
              },
              {
                accessorKey: "stockSellingValue",
                header: "Selling Value",
                cell: ({ row }) => (
                  <span className="font-semibold">{formatINR(row.original.stockSellingValue)}</span>
                ),
              },
            ]}
          />
        </div>
      ) : activeReport.id === "ITEM_DETAILS" ? (
        <DataTable
          data={data.items || []}
          columns={[
            { accessorKey: "name", header: "Product Name" },
            { accessorKey: "sku", header: "SKU / Code" },
            { accessorKey: "categoryName", header: "Category" },
            { accessorKey: "brandName", header: "Brand" },
            { accessorKey: "hsnCode", header: "HSN" },
            { accessorKey: "gstRate", header: "GST %" },
            {
              accessorKey: "purchasePrice",
              header: "Purchase",
              cell: ({ row }) => formatINR(row.original.purchasePrice),
            },
            {
              accessorKey: "sellingPrice",
              header: "Selling",
              cell: ({ row }) => (
                <span className="font-semibold">{formatINR(row.original.sellingPrice)}</span>
              ),
            },
            {
              accessorKey: "mrp",
              header: "MRP",
              cell: ({ row }) => formatINR(row.original.mrp),
            },
          ]}
        />
      ) : activeReport.id === "LOW_STOCK_SUMMARY" ? (
        <DataTable
          data={data.lowStock || []}
          columns={[
            { accessorKey: "name", header: "Item" },
            { accessorKey: "categoryName", header: "Category" },
            { accessorKey: "brandName", header: "Brand" },
            {
              accessorKey: "currentStock",
              header: "Current Stock",
              cell: ({ row }: any) => (
                <span className="font-semibold text-rose-600">
                  {row.original.currentStock} {row.original.baseUnit || ""}
                </span>
              ),
            },
            { accessorKey: "minStock", header: "Min Stock" },
            {
              accessorKey: "shortage",
              header: "Shortage",
              cell: ({ row }: any) => `${row.original.shortage} ${row.original.baseUnit || ""}`,
            },
          ]}
        />
      ) : activeReport.id === "STOCK_BY_CATEGORY" ? (
        <DataTable
          data={data.byCategory || []}
          columns={[
            { accessorKey: "category", header: "Category" },
            { accessorKey: "itemCount", header: "Products" },
            { accessorKey: "totalStock", header: "Total Stock Qty" },
            {
              accessorKey: "purchaseValue",
              header: "Purchase Value",
              cell: ({ row }) => formatINR(row.original.purchaseValue),
            },
            {
              accessorKey: "sellingValue",
              header: "Selling Value",
              cell: ({ row }) => (
                <span className="font-semibold">{formatINR(row.original.sellingValue)}</span>
              ),
            },
          ]}
        />
      ) : activeReport.id === "STOCK_BY_BRAND" ? (
        <DataTable
          data={data.byBrand || []}
          columns={[
            { accessorKey: "brand", header: "Brand" },
            { accessorKey: "itemCount", header: "Products" },
            { accessorKey: "totalStock", header: "Total Stock Qty" },
            {
              accessorKey: "purchaseValue",
              header: "Purchase Value",
              cell: ({ row }) => formatINR(row.original.purchaseValue),
            },
            {
              accessorKey: "sellingValue",
              header: "Selling Value",
              cell: ({ row }) => (
                <span className="font-semibold">{formatINR(row.original.sellingValue)}</span>
              ),
            },
          ]}
        />
      ) : activeReport.id === "PURCHASE_REPORT" ? (
        <div className="space-y-4">
          <Card className="p-4">
            <p className="text-xs text-slate-500">Total Purchases</p>
            <p className="text-xl font-bold">{formatINR(data.summary?.totalPurchases)}</p>
          </Card>
          <DataTable
            data={data.purchases || []}
            columns={[
              { accessorKey: "purchaseNumber", header: "Purchase #" },
              {
                accessorKey: "purchaseDate",
                header: "Date",
                cell: ({ row }) => formatDate(row.original.purchaseDate),
              },
              { accessorKey: "vendor.name", header: "Vendor" },
              { accessorKey: "vendorBillNo", header: "Vendor Bill" },
              {
                accessorKey: "totalAmount",
                header: "Total",
                cell: ({ row }) => formatINR(row.original.totalAmount),
              },
              { accessorKey: "status", header: "Status" },
            ]}
          />
        </div>
      ) : activeReport.id === "PROFIT_LOSS" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <Card className="p-4">
              <p className="text-xs text-slate-500">Sales Revenue (Excl. Tax)</p>
              <p className="text-lg font-bold">{formatINR(data.salesRevenue)}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">COGS</p>
              <p className="text-lg font-bold">{formatINR(data.cogs)}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Gross Profit ({data.grossMarginPct}%)</p>
              <p className="text-lg font-bold text-emerald-700">{formatINR(data.grossProfit)}</p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Net Profit (After Expenses)</p>
              <p
                className={`text-lg font-bold ${
                  data.netProfit >= 0 ? "text-emerald-700" : "text-rose-600"
                }`}
              >
                {formatINR(data.netProfit)}
              </p>
            </Card>
          </div>
          <DataTable
            data={data.itemMargins || []}
            columns={[
              { accessorKey: "itemName", header: "Item" },
              { accessorKey: "qty", header: "Qty Sold" },
              {
                accessorKey: "revenue",
                header: "Revenue",
                cell: ({ row }) => formatINR(row.original.revenue),
              },
              {
                accessorKey: "cost",
                header: "Cost",
                cell: ({ row }) => formatINR(row.original.cost),
              },
              {
                accessorKey: "margin",
                header: "Gross Margin",
                cell: ({ row }) => (
                  <span className="font-semibold text-emerald-700">
                    {formatINR(row.original.margin)}
                  </span>
                ),
              },
            ]}
          />
        </div>
      ) : activeReport.id === "GSTR_1" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <Card className="p-4">
              <p className="text-xs text-slate-500">Outward Invoices</p>
              <p className="text-lg font-bold text-slate-900">
                {(data.gstr1?.records || []).length}
              </p>
              <p className="text-[11px] text-slate-400">
                B2B: {data.gstr1?.b2bCount || 0} • B2C: {data.gstr1?.b2cCount || 0}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Taxable Value</p>
              <p className="text-lg font-bold text-slate-900">
                {formatINR((data.gstr1?.b2bTaxable || 0) + (data.gstr1?.b2cTaxable || 0))}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Total Output GST</p>
              <p className="text-lg font-bold text-indigo-700">
                {formatINR(data.gstr1?.outputTax)}
              </p>
              <p className="text-[11px] text-slate-400">
                CGST {formatINR(data.gstr1?.outputCgst)} • SGST {formatINR(data.gstr1?.outputSgst)} • IGST{" "}
                {formatINR(data.gstr1?.outputIgst)}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Total Invoice Value</p>
              <p className="text-lg font-bold text-emerald-700">
                {formatINR(
                  (data.gstr1?.records || []).reduce(
                    (s: number, r: any) => s + Number(r.invoiceTotal || 0),
                    0
                  )
                )}
              </p>
            </Card>
          </div>
          <Card className="overflow-hidden border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/80 px-4 py-3">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-800">Records Table</h3>
                <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                  {(data.gstr1?.records || []).length} records
                </span>
              </div>
            </div>
            <div className="p-3">
              <DataTable
                data={data.gstr1?.records || []}
                columns={[
                  { accessorKey: "srNo", header: "#" },
                  {
                    accessorKey: "invoiceNo",
                    header: "Invoice No.",
                    cell: ({ row }) => (
                      <span className="font-semibold text-slate-900">{row.original.invoiceNo}</span>
                    ),
                  },
                  {
                    accessorKey: "salesDate",
                    header: "Sales Date",
                    cell: ({ row }) => formatDate(row.original.salesDate),
                  },
                  { accessorKey: "customerName", header: "Customer Name" },
                  { accessorKey: "gstNumber", header: "GST Number" },
                  {
                    accessorKey: "taxableAmount",
                    header: "Taxable Rate",
                    cell: ({ row }) => formatINR(row.original.taxableAmount),
                  },
                  {
                    accessorKey: "discountAmount",
                    header: "Discount Amount",
                    cell: ({ row }) => formatINR(row.original.discountAmount),
                  },
                  {
                    accessorKey: "gstAmount",
                    header: "GST",
                    cell: ({ row }) => formatINR(row.original.gstAmount),
                  },
                  {
                    accessorKey: "cgstAmount",
                    header: "CGST",
                    cell: ({ row }) => formatINR(row.original.cgstAmount),
                  },
                  {
                    accessorKey: "sgstAmount",
                    header: "SGST",
                    cell: ({ row }) => formatINR(row.original.sgstAmount),
                  },
                  {
                    accessorKey: "igstAmount",
                    header: "IGST",
                    cell: ({ row }) => formatINR(row.original.igstAmount),
                  },
                  {
                    accessorKey: "roundOff",
                    header: "Round Off",
                    cell: ({ row }) => formatINR(row.original.roundOff),
                  },
                  {
                    accessorKey: "invoiceTotal",
                    header: "Invoice Total",
                    cell: ({ row }) => (
                      <span className="font-semibold text-slate-900">
                        {formatINR(row.original.invoiceTotal)}
                      </span>
                    ),
                  },
                ]}
              />
            </div>
          </Card>
        </div>
      ) : activeReport.id === "GSTR_2" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <Card className="p-4">
              <p className="text-xs text-slate-500">Inward Purchase Bills</p>
              <p className="text-lg font-bold text-slate-900">
                {(data.gstr2?.records || []).length}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Taxable Value</p>
              <p className="text-lg font-bold text-slate-900">
                {formatINR(data.gstr2?.totalTaxable)}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Total Input Tax Credit (GST)</p>
              <p className="text-lg font-bold text-emerald-700">
                {formatINR(data.gstr2?.totalGst)}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Total Purchase Value</p>
              <p className="text-lg font-bold text-indigo-700">
                {formatINR(data.gstr2?.totalAmount)}
              </p>
            </Card>
          </div>
          <Card className="overflow-hidden border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/80 px-4 py-3">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-800">Records Table</h3>
                <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                  {(data.gstr2?.records || []).length} records
                </span>
              </div>
            </div>
            <div className="p-3">
              <DataTable
                data={data.gstr2?.records || []}
                columns={[
                  { accessorKey: "srNo", header: "#" },
                  {
                    accessorKey: "invoiceNo",
                    header: "Invoice No.",
                    cell: ({ row }) => (
                      <span className="font-semibold text-slate-900">{row.original.invoiceNo}</span>
                    ),
                  },
                  {
                    accessorKey: "purchaseDate",
                    header: "Purchase Date",
                    cell: ({ row }) => formatDate(row.original.purchaseDate),
                  },
                  { accessorKey: "supplierName", header: "Supplier Name" },
                  { accessorKey: "gstNumber", header: "GST Number" },
                  {
                    accessorKey: "taxableAmount",
                    header: "Taxable Rate",
                    cell: ({ row }) => formatINR(row.original.taxableAmount),
                  },
                  {
                    accessorKey: "discountAmount",
                    header: "Discount Amount",
                    cell: ({ row }) => formatINR(row.original.discountAmount),
                  },
                  {
                    accessorKey: "gstAmount",
                    header: "GST",
                    cell: ({ row }) => formatINR(row.original.gstAmount),
                  },
                  {
                    accessorKey: "cgstAmount",
                    header: "CGST",
                    cell: ({ row }) => formatINR(row.original.cgstAmount),
                  },
                  {
                    accessorKey: "sgstAmount",
                    header: "SGST",
                    cell: ({ row }) => formatINR(row.original.sgstAmount),
                  },
                  {
                    accessorKey: "igstAmount",
                    header: "IGST",
                    cell: ({ row }) => formatINR(row.original.igstAmount),
                  },
                  {
                    accessorKey: "roundOff",
                    header: "Round Off",
                    cell: ({ row }) => formatINR(row.original.roundOff),
                  },
                  {
                    accessorKey: "invoiceTotal",
                    header: "Invoice Total",
                    cell: ({ row }) => (
                      <span className="font-semibold text-slate-900">
                        {formatINR(row.original.invoiceTotal)}
                      </span>
                    ),
                  },
                ]}
              />
            </div>
          </Card>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card className="p-4">
              <p className="text-xs text-slate-500">Output GST (Sales)</p>
              <p className="text-lg font-bold">{formatINR(data.gstr1?.outputTax)}</p>
              <p className="text-[11px] text-slate-400">
                CGST {formatINR(data.gstr1?.outputCgst)} • SGST {formatINR(data.gstr1?.outputSgst)} • IGST{" "}
                {formatINR(data.gstr1?.outputIgst)}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Input Tax Credit (Purchases)</p>
              <p className="text-lg font-bold text-emerald-700">
                {formatINR(data.itc?.inputTaxCredit)}
              </p>
            </Card>
            <Card className="p-4">
              <p className="text-xs text-slate-500">Net GST Payable</p>
              <p className="text-lg font-bold text-indigo-700">
                {formatINR(data.itc?.netGstPayable)}
              </p>
            </Card>
          </div>
          <Card className="overflow-hidden border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/80 px-4 py-3">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-800">HSN / SAC Summary Table</h3>
                <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                  {(data.gstr1?.hsnSummary || []).length} HSN codes
                </span>
              </div>
            </div>
            <div className="p-3">
              <DataTable
                data={data.gstr1?.hsnSummary || []}
                columns={[
                  { accessorKey: "hsnCode", header: "HSN/SAC" },
                  { accessorKey: "qty", header: "Qty" },
                  {
                    accessorKey: "taxableValue",
                    header: "Taxable Value",
                    cell: ({ row }) => formatINR(row.original.taxableValue),
                  },
                  {
                    accessorKey: "cgst",
                    header: "CGST",
                    cell: ({ row }) => formatINR(row.original.cgst),
                  },
                  {
                    accessorKey: "sgst",
                    header: "SGST",
                    cell: ({ row }) => formatINR(row.original.sgst),
                  },
                  {
                    accessorKey: "igst",
                    header: "IGST",
                    cell: ({ row }) => formatINR(row.original.igst),
                  },
                  {
                    accessorKey: "totalTax",
                    header: "Total Tax",
                    cell: ({ row }) => (
                      <span className="font-semibold">{formatINR(row.original.totalTax)}</span>
                    ),
                  },
                ]}
              />
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}

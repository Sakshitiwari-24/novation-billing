import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import {
  IndianRupee,
  TrendingUp,
  AlertTriangle,
  Users,
  Truck,
  ShoppingCart,
  ArrowRight,
  ArrowDownLeft,
  ArrowUpRight,
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { api, readApiCache } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { formatDate, formatINR } from "@/lib/format";
import { Card, Badge, Button } from "@/components/ui";

const COLORS = ["#4f46e5", "#0ea5e9", "#10b981", "#f59e0b", "#ec4899", "#8b5cf6"];

export function DashboardPage() {
  const { shop } = useAuth();
  const cached = readApiCache("/reports/dashboard");
  const [data, setData] = useState<any>(cached);
  const [loading, setLoading] = useState(!cached);

  useEffect(() => {
    api("/reports/dashboard")
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  if (loading || !data) {
    return <div className="p-8 text-sm text-slate-500">Loading dashboard...</div>;
  }

  const kpis = [
    {
      label: "Today's Sales",
      value: formatINR(data.kpis.todaySales),
      sub: `${data.kpis.todayInvoices} invoices today`,
      icon: IndianRupee,
      color: "bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100",
      accent: "border-t-4 border-t-indigo-500",
    },
    {
      label: "Monthly Sales",
      value: formatINR(data.kpis.monthSales),
      sub: "Current calendar month",
      icon: TrendingUp,
      color: "bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100",
      accent: "border-t-4 border-t-emerald-500",
    },
    {
      label: "Customer Receivables",
      value: formatINR(data.kpis.totalReceivables),
      sub: "Total pending dues",
      icon: Users,
      color: "bg-amber-50 text-amber-600 ring-1 ring-amber-100",
      accent: "border-t-4 border-t-amber-500",
    },
    {
      label: "Vendor Payables",
      value: formatINR(data.kpis.totalPayables),
      sub: "Due to suppliers",
      icon: Truck,
      color: "bg-rose-50 text-rose-600 ring-1 ring-rose-100",
      accent: "border-t-4 border-t-rose-500",
    },
  ];

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-5 text-white shadow-lg">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-widest text-indigo-300">
            Business Control Center
          </p>
          <h2 className="mt-0.5 text-xl font-bold">{shop?.name || "NovationBilling"}</h2>
          <p className="mt-0.5 text-xs text-slate-300">
            Real-time GST billing, inventory health, and cashflow overview
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/payment-in">
            <Button size="sm" className="bg-emerald-500 hover:bg-emerald-600 text-white border-0">
              <ArrowDownLeft className="h-3.5 w-3.5" /> Payment In
            </Button>
          </Link>
          <Link to="/payment-out">
            <Button size="sm" className="bg-white/10 hover:bg-white/20 text-white border border-white/15">
              <ArrowUpRight className="h-3.5 w-3.5" /> Payment Out
            </Button>
          </Link>
          <Link to="/create-invoice">
            <Button size="sm">
              <ShoppingCart className="h-3.5 w-3.5" /> Create Invoice
            </Button>
          </Link>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k, idx) => {
          const Icon = k.icon;
          return (
            <motion.div
              key={k.label}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: idx * 0.05 }}
            >
              <Card className={`p-5 ${k.accent} hover:shadow-md transition-shadow`}>
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-xs font-semibold text-slate-500">{k.label}</p>
                    <p className="mt-2 text-2xl font-extrabold tracking-tight text-slate-900">
                      {k.value}
                    </p>
                    <p className="mt-1 text-xs text-slate-400">{k.sub}</p>
                  </div>
                  <div className={`rounded-xl p-2.5 ${k.color}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                </div>
              </Card>
            </motion.div>
          );
        })}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-800">14-Day Sales Trend</h3>
            <Badge variant="info">Last 14 Days</Badge>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.salesTrend}>
                <defs>
                  <linearGradient id="salesGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#4f46e5" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v: any) => formatINR(Number(v))} />
                <Area
                  type="monotone"
                  dataKey="amount"
                  stroke="#4f46e5"
                  strokeWidth={2.5}
                  fill="url(#salesGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <h3 className="mb-4 text-sm font-bold text-slate-800">Sales by Category</h3>
          <div className="h-64">
            {data.salesByCategory.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-slate-400">
                No category sales this month yet
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data.salesByCategory}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={48}
                    outerRadius={84}
                    paddingAngle={3}
                  >
                    {data.salesByCategory.map((_: any, index: number) => (
                      <Cell key={index} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v: any) => formatINR(Number(v))} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
      </div>

      {/* Low Stock & Recent Invoices */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              <h3 className="text-sm font-bold text-slate-800">
                Low Stock Alerts ({data.kpis.lowStockCount})
              </h3>
            </div>
            <Link
              to="/inventory"
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
            >
              Manage <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {data.lowStockItems.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">All items are well-stocked</p>
            ) : (
              data.lowStockItems.map((it: any) => (
                <div key={it.id} className="flex items-center justify-between py-2.5 text-sm">
                  <div>
                    <p className="font-semibold text-slate-800">{it.name}</p>
                    <p className="text-xs text-slate-400">
                      SKU: {it.sku} • Min: {it.minStock} {it.baseUnit}
                    </p>
                  </div>
                  <Badge variant="danger">
                    {it.currentStock} {it.baseUnit} left
                  </Badge>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-800">Recent Invoices</h3>
            <Link
              to="/invoices"
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline"
            >
              View All <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {data.recentInvoices.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">No invoices created yet</p>
            ) : (
              data.recentInvoices.map((inv: any) => (
                <div key={inv.id} className="flex items-center justify-between py-2.5 text-sm">
                  <div>
                    <p className="font-semibold text-slate-800">{inv.invoiceNumber}</p>
                    <p className="text-xs text-slate-400">
                      {inv.customerName} • {formatDate(inv.invoiceDate)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold text-slate-900">{formatINR(inv.totalAmount)}</p>
                    <Badge
                      variant={
                        inv.status === "PAID"
                          ? "success"
                          : inv.status === "CANCELLED"
                            ? "danger"
                            : "warning"
                      }
                    >
                      {inv.status}
                    </Badge>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}

import React, { useEffect, useMemo, useState } from "react";
import {
  Building2,
  Users,
  FileText,
  IndianRupee,
  ShieldCheck,
  Activity,
  KeyRound,
  Search,
  Power,
  RefreshCw,
} from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { formatDateTime, formatINR } from "@/lib/format";
import { Button, Input, PasswordInput, Card, Badge, Dialog, DataTable } from "@/components/ui";

export function AdminPanelPage() {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === "SUPER_ADMIN";

  const [tab, setTab] = useState<"FIRMS" | "USERS" | "AUDIT" | "HEALTH">("FIRMS");
  const [overview, setOverview] = useState<any>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [health, setHealth] = useState<any>(null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(false);

  const [resetTarget, setResetTarget] = useState<any | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [resetMsg, setResetMsg] = useState("");
  const [resetErr, setResetErr] = useState("");

  const loadAll = async () => {
    if (!isSuperAdmin) return;
    setLoading(true);
    try {
      const [ov, us, au, hl] = await Promise.all([
        api("/platform-admin/overview"),
        api<{ users: any[] }>("/platform-admin/users"),
        api<{ logs: any[] }>("/platform-admin/audit-logs"),
        api("/platform-admin/health"),
      ]);
      setOverview(ov);
      setUsers(us.users || []);
      setLogs(au.logs || []);
      setHealth(hl);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [isSuperAdmin]);

  const filteredFirms = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = overview?.firms || [];
    if (!q) return list;
    return list.filter(
      (f: any) =>
        f.name?.toLowerCase().includes(q) ||
        f.gstin?.toLowerCase().includes(q) ||
        f.city?.toLowerCase().includes(q) ||
        f.email?.toLowerCase().includes(q)
    );
  }, [overview, search]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.name?.toLowerCase().includes(q) ||
        u.email?.toLowerCase().includes(q) ||
        u.firmName?.toLowerCase().includes(q)
    );
  }, [users, search]);

  if (!isSuperAdmin) {
    return (
      <Card className="p-8 text-center space-y-2">
        <ShieldCheck className="mx-auto h-10 w-10 text-rose-500" />
        <h2 className="text-base font-bold text-slate-900">Super Admin Access Required</h2>
        <p className="text-xs text-slate-500">
          This Platform Admin Panel is restricted to Super Administrator accounts.
        </p>
      </Card>
    );
  }

  const toggleFirmStatus = async (firm: any) => {
    const activate = Boolean(firm.isSuspended);
    const label = activate ? "activate" : "suspend";
    if (!window.confirm(`Are you sure you want to ${label} "${firm.name}"?`)) return;
    await api(`/platform-admin/firms/${firm.id}/status`, {
      method: "PUT",
      body: JSON.stringify({ active: activate }),
    });
    await loadAll();
  };

  const toggleUserStatus = async (u: any) => {
    await api(`/platform-admin/users/${u.id}/toggle`, { method: "PUT" });
    await loadAll();
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setResetErr("");
    setResetMsg("");
    try {
      const res = await api<{ message: string }>(
        `/platform-admin/users/${resetTarget.id}/reset-password`,
        {
          method: "PUT",
          body: JSON.stringify({ newPassword }),
        }
      );
      setResetMsg(res.message);
      setTimeout(() => {
        setResetTarget(null);
        setNewPassword("");
        setResetMsg("");
      }, 1000);
    } catch (err: any) {
      setResetErr(err?.message || "Failed to reset password");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Platform Admin Panel</h2>
          <p className="text-xs text-slate-500">
            Manage all registered firms, staff accounts, audit logs, and system health.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={loadAll} disabled={loading}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
        </Button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
            <Building2 className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs text-slate-500">Registered Firms</p>
            <p className="text-xl font-bold text-slate-900">{overview?.kpis?.totalFirms ?? 0}</p>
          </div>
        </Card>
        <Card className="p-4 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
            <Users className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs text-slate-500">Active / Total Users</p>
            <p className="text-xl font-bold text-slate-900">
              {overview?.kpis?.activeUsers ?? 0} / {overview?.kpis?.totalUsers ?? 0}
            </p>
          </div>
        </Card>
        <Card className="p-4 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
            <FileText className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs text-slate-500">Platform Invoices</p>
            <p className="text-xl font-bold text-slate-900">{overview?.kpis?.totalInvoices ?? 0}</p>
          </div>
        </Card>
        <Card className="p-4 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 text-violet-600">
            <IndianRupee className="h-5 w-5" />
          </div>
          <div>
            <p className="text-xs text-slate-500">Total Billing Volume</p>
            <p className="text-xl font-bold text-slate-900">
              {formatINR(overview?.kpis?.totalRevenue ?? 0)}
            </p>
          </div>
        </Card>
      </div>

      {/* Tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "FIRMS", label: `Registered Firms (${overview?.firms?.length ?? 0})` },
              { id: "USERS", label: `All Users (${users.length})` },
              { id: "AUDIT", label: "Platform Audit Logs" },
              { id: "HEALTH", label: "System Health" },
            ] as const
          ).map((t) => (
            <Button
              key={t.id}
              size="sm"
              variant={tab === t.id ? "primary" : "outline"}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </Button>
          ))}
        </div>

        {(tab === "FIRMS" || tab === "USERS") && (
          <div className="relative w-64">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              placeholder={tab === "FIRMS" ? "Search firm, GSTIN, city..." : "Search user or firm..."}
              className="pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        )}
      </div>

      {tab === "FIRMS" && (
        <DataTable
          data={filteredFirms}
          columns={[
            {
              accessorKey: "name",
              header: "Firm",
              cell: ({ row }: any) => (
                <div>
                  <p className="font-semibold text-slate-900">{row.original.name}</p>
                  <p className="text-[11px] text-slate-400">
                    {row.original.gstin || "No GSTIN"} • {row.original.city}, {row.original.state}
                  </p>
                </div>
              ),
            },
            {
              accessorKey: "phone",
              header: "Contact",
              cell: ({ row }: any) => (
                <div className="text-xs">
                  <p>{row.original.phone}</p>
                  <p className="text-[11px] text-slate-400">{row.original.email}</p>
                </div>
              ),
            },
            {
              accessorKey: "userCount",
              header: "Users",
              cell: ({ row }: any) => `${row.original.activeUserCount} / ${row.original.userCount}`,
            },
            { accessorKey: "invoiceCount", header: "Invoices" },
            {
              accessorKey: "totalSales",
              header: "Sales Volume",
              cell: ({ row }: any) => (
                <span className="font-semibold">{formatINR(row.original.totalSales)}</span>
              ),
            },
            {
              accessorKey: "isSuspended",
              header: "Status",
              cell: ({ row }: any) => (
                <Badge variant={row.original.isSuspended ? "danger" : "success"}>
                  {row.original.isSuspended ? "Suspended" : "Active"}
                </Badge>
              ),
            },
            {
              id: "actions",
              header: "Actions",
              cell: ({ row }: any) => (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => toggleFirmStatus(row.original)}
                >
                  <Power className="h-3.5 w-3.5" />
                  {row.original.isSuspended ? "Activate" : "Suspend"}
                </Button>
              ),
            },
          ]}
        />
      )}

      {tab === "USERS" && (
        <DataTable
          data={filteredUsers}
          columns={[
            {
              accessorKey: "name",
              header: "User",
              cell: ({ row }: any) => (
                <div>
                  <p className="font-semibold text-slate-900">{row.original.name}</p>
                  <p className="text-[11px] text-slate-400">{row.original.email}</p>
                </div>
              ),
            },
            { accessorKey: "firmName", header: "Firm" },
            {
              accessorKey: "role",
              header: "Role",
              cell: ({ row }: any) => <Badge variant="info">{row.original.role}</Badge>,
            },
            {
              accessorKey: "isActive",
              header: "Status",
              cell: ({ row }: any) => (
                <Badge variant={row.original.isActive ? "success" : "danger"}>
                  {row.original.isActive ? "Active" : "Disabled"}
                </Badge>
              ),
            },
            {
              id: "actions",
              header: "Actions",
              cell: ({ row }: any) => (
                <div className="flex gap-1.5">
                  {row.original.id !== user?.id && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => toggleUserStatus(row.original)}
                    >
                      {row.original.isActive ? "Disable" : "Enable"}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setResetTarget(row.original);
                      setNewPassword("");
                      setResetErr("");
                      setResetMsg("");
                    }}
                  >
                    <KeyRound className="h-3.5 w-3.5 text-indigo-600" /> Reset Password
                  </Button>
                </div>
              ),
            },
          ]}
        />
      )}

      {tab === "AUDIT" && (
        <DataTable
          data={logs}
          columns={[
            {
              accessorKey: "createdAt",
              header: "Timestamp",
              cell: ({ row }: any) => formatDateTime(row.original.createdAt),
            },
            { accessorKey: "organizationId", header: "Org ID" },
            { accessorKey: "userName", header: "User" },
            {
              accessorKey: "action",
              header: "Action",
              cell: ({ row }: any) => <Badge variant="info">{row.original.action}</Badge>,
            },
            { accessorKey: "entity", header: "Entity" },
            { accessorKey: "details", header: "Details" },
          ]}
        />
      )}

      {tab === "HEALTH" && health && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Card className="p-4 space-y-1">
            <div className="flex items-center gap-2 text-emerald-600 text-xs font-semibold">
              <Activity className="h-4 w-4" /> Database Connection
            </div>
            <p className="text-lg font-bold text-slate-900">Healthy ({health.dbLatencyMs} ms)</p>
            <p className="text-xs text-slate-500">Platform: {health.platform}</p>
          </Card>
          <Card className="p-4 space-y-1">
            <p className="text-xs font-semibold text-slate-500">Runtime</p>
            <p className="text-lg font-bold text-slate-900">Node {health.nodeVersion}</p>
            <p className="text-xs text-slate-500">
              Env: {health.environment} • Uptime: {health.uptimeSeconds}s
            </p>
          </Card>
          <Card className="p-4 space-y-1">
            <p className="text-xs font-semibold text-slate-500">Memory Usage</p>
            <p className="text-lg font-bold text-slate-900">
              {health.heapUsedMb} MB / {health.memoryRssMb} MB RSS
            </p>
          </Card>
        </div>
      )}

      <Dialog
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title={`Reset Password — ${resetTarget?.email || ""}`}
      >
        <form onSubmit={handleResetPassword} className="space-y-3">
          <PasswordInput
            showStrength
            placeholder="New strong password (min 8 chars, A-Z, a-z, 0-9/symbol)"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
          />
          {resetErr && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">{resetErr}</p>
          )}
          {resetMsg && (
            <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700">{resetMsg}</p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setResetTarget(null)}>
              Cancel
            </Button>
            <Button type="submit">Update Password</Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

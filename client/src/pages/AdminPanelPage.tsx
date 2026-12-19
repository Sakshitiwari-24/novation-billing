import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Building2,
  Users,
  IndianRupee,
  ShieldCheck,
  Activity,
  KeyRound,
  Search,
  RefreshCw,
  Plus,
  AlertTriangle,
  CreditCard,
  Layers,
  Eye,
  LogOut,
  Send,
  Download,
  Lock,
  Play,
  Printer,
  Trash2,
} from "lucide-react";
import { jsPDF } from "jspdf";
import { api } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { formatDate, formatDateTime, formatINR, INDIAN_STATES } from "@/lib/format";
import { exportToExcel } from "@/lib/export";
import {
  Button,
  Input,
  PasswordInput,
  Select,
  Card,
  Badge,
  Dialog,
  DataTable,
} from "@/components/ui";

type AdminTab = "DASHBOARD" | "CLIENTS" | "PLANS" | "PAYMENTS" | "USERS" | "AUDIT" | "HEALTH";

function statusBadgeVariant(status?: string): "success" | "info" | "warning" | "danger" | "default" {
  switch (status) {
    case "ACTIVE":
      return "success";
    case "TRIAL":
      return "info";
    case "GRACE":
      return "warning";
    case "EXPIRED":
    case "SUSPENDED":
    case "BLOCKED":
      return "danger";
    default:
      return "default";
  }
}

export function AdminPanelPage() {
  const { user, startSupportSession } = useAuth();
  const navigate = useNavigate();
  const isSuperAdmin = user?.role === "SUPER_ADMIN";

  const [tab, setTab] = useState<AdminTab>("DASHBOARD");
  const [overview, setOverview] = useState<any>(null);
  const [plans, setPlans] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [superLogs, setSuperLogs] = useState<any[]>([]);
  const [health, setHealth] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState("");
  const [errBanner, setErrBanner] = useState("");

  // Client filters & pagination
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [planFilter, setPlanFilter] = useState("");
  const [stateFilter, setStateFilter] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 15;

  // Create Client Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [creatingClient, setCreatingClient] = useState(false);
  const [createdCreds, setCreatedCreds] = useState<{ email: string; tempPassword: string; name: string } | null>(null);
  const [newFirm, setNewFirm] = useState({
    businessName: "",
    ownerName: "",
    mobile: "",
    email: "",
    gstin: "",
    address: "",
    city: "",
    state: "Maharashtra",
    stateCode: "27",
    pincode: "400001",
    planId: "",
    status: "TRIAL" as "TRIAL" | "ACTIVE",
    durationDays: "14",
    notes: "",
  });

  // Client Detail Modal
  const [detailData, setDetailData] = useState<any>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [subAction, setSubAction] = useState({
    action: "RENEW" as "ASSIGN_PLAN" | "RENEW" | "EXTEND" | "UPGRADE_DOWNGRADE" | "CANCEL" | "PAUSE",
    planId: "",
    extendDays: "30",
    graceDays: "7",
    notes: "",
  });
  const [overrideForm, setOverrideForm] = useState({
    customMaxUsers: "",
    customMaxInvoicesPerMonth: "",
    customMaxProducts: "",
    customMaxCustomers: "",
    customExtraDays: "0",
    supportAccessEnabled: true,
    notes: "",
  });
  const [suspendReason, setSuspendReason] = useState("");
  const [deleteConfirmName, setDeleteConfirmName] = useState("");
  const [reminderForm, setReminderForm] = useState({
    channel: "IN_APP" as "IN_APP" | "WHATSAPP" | "EMAIL",
    title: "Subscription Renewal Reminder",
    message: "",
  });

  // Plan Modal
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<any | null>(null);
  const [planForm, setPlanForm] = useState({
    name: "",
    description: "",
    price: "999",
    billingCycle: "MONTHLY",
    durationDays: "30",
    trialDays: "14",
    isActive: true,
    maxUsers: "5",
    maxInvoicesPerMonth: "500",
    maxProducts: "1000",
    maxCustomers: "500",
    featMultiBranch: false,
    featOcrImport: true,
    featGstinFetch: true,
    featExcelImportExport: true,
    featReports: true,
    featApiAccess: false,
  });

  // Record Payment Modal
  const [payModalOpen, setPayModalOpen] = useState(false);
  const [savingPay, setSavingPay] = useState(false);
  const [payForm, setPayForm] = useState({
    organizationId: "",
    planId: "",
    amount: "",
    mode: "UPI",
    referenceNo: "",
    notes: "",
    renewSubscription: true,
    extendDays: "30",
  });

  // Reset Password Modal
  const [resetTarget, setResetTarget] = useState<any | null>(null);
  const [newPassword, setNewPassword] = useState("");

  // 2FA state
  const [totpEnabled, setTotpEnabled] = useState(false);
  const [totpSetup, setTotpSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [totpCode, setTotpCode] = useState("");

  // Audit filter
  const [auditActionFilter, setAuditActionFilter] = useState("");

  const showNotice = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 4500);
  };

  const loadAll = async () => {
    if (!isSuperAdmin) return;
    setLoading(true);
    setErrBanner("");
    try {
      const [ov, pl, py, us, au, hl, tfa] = await Promise.all([
        api("/platform-admin/overview"),
        api<{ plans: any[] }>("/platform-admin/plans"),
        api<{ payments: any[] }>("/platform-admin/payments"),
        api<{ users: any[] }>("/platform-admin/users"),
        api<{ superLogs: any[] }>("/platform-admin/audit-logs"),
        api("/platform-admin/health"),
        api<{ totpEnabled: boolean }>("/platform-admin/2fa/status"),
      ]);
      setOverview(ov);
      setPlans(pl.plans || []);
      setPayments(py.payments || []);
      setUsers(us.users || []);
      setSuperLogs(au.superLogs || []);
      setHealth(hl);
      setTotpEnabled(Boolean(tfa?.totpEnabled));
    } catch (err: any) {
      setErrBanner(err?.message || "Failed to load Super Admin data");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [isSuperAdmin]);

  const openClientDetail = async (orgId: string) => {
    try {
      const data = await api<any>(`/platform-admin/firms/${orgId}`);
      setDetailData(data);
      setSubAction({
        action: "RENEW",
        planId: data.subscription?.planId || "",
        extendDays: String(data.subscription?.plan?.durationDays || 30),
        graceDays: String(data.subscription?.graceDays ?? 7),
        notes: data.subscription?.notes || "",
      });
      setOverrideForm({
        customMaxUsers: data.firm?.customMaxUsers != null ? String(data.firm.customMaxUsers) : "",
        customMaxInvoicesPerMonth:
          data.firm?.customMaxInvoicesPerMonth != null
            ? String(data.firm.customMaxInvoicesPerMonth)
            : "",
        customMaxProducts:
          data.firm?.customMaxProducts != null ? String(data.firm.customMaxProducts) : "",
        customMaxCustomers:
          data.firm?.customMaxCustomers != null ? String(data.firm.customMaxCustomers) : "",
        customExtraDays: String(data.firm?.customExtraDays || 0),
        supportAccessEnabled: data.firm?.supportAccessEnabled ?? true,
        notes: data.firm?.notes || "",
      });
      setReminderForm({
        channel: "IN_APP",
        title: `Renewal Reminder — ${data.firm?.name}`,
        message: `Dear ${data.firm?.ownerName || data.firm?.name}, your ${data.subscription?.plan?.name || ""} subscription expires on ${data.subscription?.expiryDate ? String(data.subscription.expiryDate).slice(0, 10) : "soon"}. Please renew to keep uninterrupted access.`,
      });
      setSuspendReason("");
      setDeleteConfirmName("");
      setDetailOpen(true);
    } catch (err: any) {
      setErrBanner(err?.message || "Failed to load client details");
    }
  };

  const filteredFirms = useMemo<any[]>(() => {
    const q = search.trim().toLowerCase();
    return (overview?.firms || []).filter((f: any) => {
      if (statusFilter && f.status !== statusFilter) return false;
      if (planFilter && f.planId !== planFilter) return false;
      if (stateFilter && f.state !== stateFilter) return false;
      if (!q) return true;
      return (
        f.name?.toLowerCase().includes(q) ||
        f.ownerName?.toLowerCase().includes(q) ||
        f.phone?.toLowerCase().includes(q) ||
        f.email?.toLowerCase().includes(q) ||
        f.gstin?.toLowerCase().includes(q) ||
        f.city?.toLowerCase().includes(q)
      );
    });
  }, [overview, search, statusFilter, planFilter, stateFilter]);

  const pagedFirms = useMemo<any[]>(() => {
    const start = (page - 1) * pageSize;
    return filteredFirms.slice(start, start + pageSize);
  }, [filteredFirms, page]);

  const filteredLogs = useMemo<any[]>(() => {
    const q = auditActionFilter.trim().toLowerCase();
    if (!q) return superLogs;
    return superLogs.filter(
      (l) =>
        l.action?.toLowerCase().includes(q) ||
        l.actorEmail?.toLowerCase().includes(q) ||
        l.targetOrgName?.toLowerCase().includes(q)
    );
  }, [superLogs, auditActionFilter]);

  if (!isSuperAdmin) {
    return (
      <Card className="p-8 text-center">
        <ShieldCheck className="mx-auto mb-3 h-10 w-10 text-rose-500" />
        <h2 className="text-base font-bold text-slate-900">Super Admin Access Only</h2>
        <p className="mt-1 text-xs text-slate-500">
          This area is restricted to the platform Super Admin. Client accounts cannot access it.
        </p>
      </Card>
    );
  }

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingClient(true);
    setErrBanner("");
    try {
      const res = await api<any>("/platform-admin/firms", {
        method: "POST",
        body: JSON.stringify({
          ...newFirm,
          durationDays: newFirm.durationDays ? Number(newFirm.durationDays) : undefined,
        }),
      });
      setCreatedCreds({
        email: res.adminUser.email,
        tempPassword: res.temporaryPassword,
        name: res.firm.name,
      });
      setCreateOpen(false);
      setNewFirm({
        businessName: "",
        ownerName: "",
        mobile: "",
        email: "",
        gstin: "",
        address: "",
        city: "",
        state: "Maharashtra",
        stateCode: "27",
        pincode: "400001",
        planId: "",
        status: "TRIAL",
        durationDays: "14",
        notes: "",
      });
      await loadAll();
      showNotice("Client organization created successfully");
    } catch (err: any) {
      setErrBanner(err?.message || "Failed to create client");
    } finally {
      setCreatingClient(false);
    }
  };

  const handleSaveOverrides = async () => {
    if (!detailData?.firm?.id) return;
    try {
      await api(`/platform-admin/firms/${detailData.firm.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          customMaxUsers: overrideForm.customMaxUsers ? Number(overrideForm.customMaxUsers) : null,
          customMaxInvoicesPerMonth: overrideForm.customMaxInvoicesPerMonth
            ? Number(overrideForm.customMaxInvoicesPerMonth)
            : null,
          customMaxProducts: overrideForm.customMaxProducts
            ? Number(overrideForm.customMaxProducts)
            : null,
          customMaxCustomers: overrideForm.customMaxCustomers
            ? Number(overrideForm.customMaxCustomers)
            : null,
          customExtraDays: Number(overrideForm.customExtraDays || 0),
          supportAccessEnabled: overrideForm.supportAccessEnabled,
          notes: overrideForm.notes || null,
        }),
      });
      showNotice("Custom overrides and notes saved");
      await Promise.all([openClientDetail(detailData.firm.id), loadAll()]);
    } catch (err: any) {
      setErrBanner(err?.message || "Failed to save overrides");
    }
  };

  const handleSubscriptionAction = async () => {
    if (!detailData?.firm?.id) return;
    try {
      await api(`/platform-admin/firms/${detailData.firm.id}/subscription`, {
        method: "POST",
        body: JSON.stringify({
          action: subAction.action,
          planId: subAction.planId || undefined,
          extendDays: subAction.extendDays ? Number(subAction.extendDays) : undefined,
          graceDays: subAction.graceDays ? Number(subAction.graceDays) : undefined,
          notes: subAction.notes || null,
        }),
      });
      showNotice(`Subscription updated (${subAction.action})`);
      await Promise.all([openClientDetail(detailData.firm.id), loadAll()]);
    } catch (err: any) {
      setErrBanner(err?.message || "Subscription update failed");
    }
  };

  const handleStatusChange = async (status: string) => {
    if (!detailData?.firm?.id) return;
    try {
      await api(`/platform-admin/firms/${detailData.firm.id}/status`, {
        method: "POST",
        body: JSON.stringify({ status, reason: suspendReason || undefined }),
      });
      showNotice(`Client status changed to ${status}`);
      await Promise.all([openClientDetail(detailData.firm.id), loadAll()]);
    } catch (err: any) {
      setErrBanner(err?.message || "Status update failed");
    }
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        ...planForm,
        price: Number(planForm.price || 0),
        durationDays: Number(planForm.durationDays || 30),
        trialDays: Number(planForm.trialDays || 0),
        maxUsers: Number(planForm.maxUsers),
        maxInvoicesPerMonth: Number(planForm.maxInvoicesPerMonth),
        maxProducts: Number(planForm.maxProducts),
        maxCustomers: Number(planForm.maxCustomers),
      };
      if (editingPlan) {
        await api(`/platform-admin/plans/${editingPlan.id}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        showNotice("Plan updated");
      } else {
        await api("/platform-admin/plans", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        showNotice("Plan created");
      }
      setPlanModalOpen(false);
      await loadAll();
    } catch (err: any) {
      setErrBanner(err?.message || "Failed to save plan");
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payForm.organizationId || !Number(payForm.amount)) return;
    setSavingPay(true);
    try {
      await api("/platform-admin/payments", {
        method: "POST",
        body: JSON.stringify({
          organizationId: payForm.organizationId,
          planId: payForm.planId || null,
          amount: Number(payForm.amount),
          mode: payForm.mode,
          referenceNo: payForm.referenceNo || null,
          notes: payForm.notes || null,
          renewSubscription: payForm.renewSubscription,
          extendDays: payForm.extendDays ? Number(payForm.extendDays) : undefined,
          idempotencyKey: `subpay-${payForm.organizationId}-${Date.now()}`,
        }),
      });
      setPayModalOpen(false);
      setPayForm({
        organizationId: "",
        planId: "",
        amount: "",
        mode: "UPI",
        referenceNo: "",
        notes: "",
        renewSubscription: true,
        extendDays: "30",
      });
      showNotice("Subscription payment recorded");
      await loadAll();
    } catch (err: any) {
      setErrBanner(err?.message || "Failed to record payment");
    } finally {
      setSavingPay(false);
    }
  };

  const downloadSubscriptionReceiptPdf = (p: any) => {
    const doc = new jsPDF({ unit: "mm", format: "a4" });
    doc.setFontSize(16);
    doc.text("NovationBilling — Subscription Payment Receipt", 15, 20);
    doc.setFontSize(10);
    doc.text(`Receipt No: ${p.receiptNumber}`, 15, 34);
    doc.text(`Payment Date: ${formatDate(p.paymentDate)}`, 15, 41);
    doc.text(`Client Business: ${p.organization?.name || "-"}`, 15, 48);
    if (p.organization?.gstin) doc.text(`Client GSTIN: ${p.organization.gstin}`, 15, 55);
    doc.text(`Plan: ${p.planName}`, 15, 65);
    doc.text(`Payment Mode: ${p.mode}`, 15, 72);
    doc.text(`Reference No: ${p.referenceNo || "-"}`, 15, 79);
    doc.text(
      `Period Covered: ${p.periodStart ? formatDate(p.periodStart) : "-"} to ${p.periodEnd ? formatDate(p.periodEnd) : "-"}`,
      15,
      86
    );
    doc.setFontSize(13);
    doc.text(`Amount Received: INR ${Number(p.amount || 0).toFixed(2)}`, 15, 98);
    if (p.notes) {
      doc.setFontSize(9);
      doc.text(`Notes: ${p.notes}`, 15, 110);
    }
    doc.setFontSize(8);
    doc.text("This is a computer-generated SaaS subscription receipt.", 15, 130);
    doc.save(`Subscription_Receipt_${p.receiptNumber}.pdf`);
  };

  const kpis = overview?.kpis || {};

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-200/70 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 px-5 py-4 text-white shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-300">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-bold">Super Admin Panel & SaaS Subscriptions</h2>
            <p className="text-xs text-indigo-200/80">
              Onboard client businesses, manage plans & limits, track renewals & enforce access
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            className="border-white/20 bg-white/10 text-white hover:bg-white/20"
            onClick={async () => {
              const res = await api<any>("/platform-admin/run-lifecycle-job", { method: "POST" });
              showNotice(
                `Lifecycle job ran: ${res.transitions?.length || 0} transitions, ${res.warningsSent || 0} warnings`
              );
              loadAll();
            }}
          >
            <Play className="h-3.5 w-3.5" /> Run Daily Lifecycle Job
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="border-white/20 bg-white/10 text-white hover:bg-white/20"
            onClick={loadAll}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </Button>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" /> Onboard Client
          </Button>
        </div>
      </div>

      {toast && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          {toast}
        </div>
      )}
      {errBanner && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700">
          {errBanner}
        </div>
      )}

      {createdCreds && (
        <Card className="border-emerald-300 bg-emerald-50 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-bold text-emerald-900">
                Client Created: {createdCreds.name} (Share temporary login credentials securely)
              </p>
              <p className="mt-1 text-emerald-800">
                Email: <strong className="font-mono">{createdCreds.email}</strong> | Temporary Password:{" "}
                <strong className="font-mono">{createdCreds.tempPassword}</strong> (User will be forced to change password on first login)
              </p>
            </div>
            <Button size="sm" variant="outline" onClick={() => setCreatedCreds(null)}>
              Dismiss
            </Button>
          </div>
        </Card>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            { id: "DASHBOARD", label: "Dashboard" },
            { id: "CLIENTS", label: `Clients (${kpis.totalFirms || 0})` },
            { id: "PLANS", label: `Plans & Limits (${plans.length})` },
            { id: "PAYMENTS", label: `Payments (${payments.length})` },
            { id: "USERS", label: `Users & 2FA (${users.length})` },
            { id: "AUDIT", label: "Audit Logs" },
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

      {/* TAB 1: DASHBOARD */}
      {tab === "DASHBOARD" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <Card className="p-4">
              <p className="text-[11px] font-medium text-slate-500">Total Clients</p>
              <p className="mt-1 text-xl font-bold text-slate-900">{kpis.totalFirms || 0}</p>
              <p className="mt-0.5 text-[11px] text-indigo-600">+{kpis.newClientsMonth || 0} this month</p>
            </Card>
            <Card className="p-4">
              <p className="text-[11px] font-medium text-slate-500">Active / Trial</p>
              <p className="mt-1 text-xl font-bold text-emerald-600">
                {kpis.activeCount || 0} / <span className="text-indigo-600">{kpis.trialCount || 0}</span>
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">Grace: {kpis.graceCount || 0}</p>
            </Card>
            <Card className="p-4">
              <p className="text-[11px] font-medium text-slate-500">Expired / Suspended</p>
              <p className="mt-1 text-xl font-bold text-rose-600">
                {kpis.expiredCount || 0} / {(kpis.suspendedCount || 0) + (kpis.blockedCount || 0)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">Archived: {kpis.archivedCount || 0}</p>
            </Card>
            <Card className="p-4">
              <p className="text-[11px] font-medium text-slate-500">Expiring (7 / 15 / 30d)</p>
              <p className="mt-1 text-xl font-bold text-amber-600">
                {kpis.expiring7 || 0} / {kpis.expiring15 || 0} / {kpis.expiring30 || 0}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">Upcoming renewals</p>
            </Card>
            <Card className="p-4">
              <p className="text-[11px] font-medium text-slate-500">SaaS Revenue (Mo / Yr)</p>
              <p className="mt-1 text-lg font-bold text-emerald-700">
                {formatINR(kpis.revenueMonth || 0)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Year: {formatINR(kpis.revenueYear || 0)}
              </p>
            </Card>
          </div>

          <Card className="p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <AlertTriangle className="h-4 w-4 text-amber-500" />
                Needs Attention ({overview?.needsAttention?.length || 0})
              </h3>
            </div>
            {(overview?.needsAttention || []).length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-400">
                All client subscriptions are healthy.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {overview.needsAttention.map((item: any) => (
                  <div
                    key={item.organizationId}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-slate-900">{item.name}</span>
                      <span className="ml-2 text-slate-500">{item.reason}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant={statusBadgeVariant(item.status)}>{item.status}</Badge>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openClientDetail(item.organizationId)}
                      >
                        Manage
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* TAB 2: CLIENTS */}
      {tab === "CLIENTS" && (
        <div className="space-y-3">
          <Card className="p-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
              <div className="relative lg:col-span-2">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <Input
                  className="pl-8"
                  placeholder="Search business, owner, mobile, email, GSTIN..."
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                />
              </div>
              <Select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All Statuses</option>
                <option value="TRIAL">Trial</option>
                <option value="ACTIVE">Active</option>
                <option value="GRACE">Grace Period</option>
                <option value="EXPIRED">Expired (Read-Only)</option>
                <option value="SUSPENDED">Suspended</option>
                <option value="BLOCKED">Blocked</option>
                <option value="ARCHIVED">Archived</option>
              </Select>
              <Select
                value={planFilter}
                onChange={(e) => {
                  setPlanFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All Plans</option>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </Select>
              <Select
                value={stateFilter}
                onChange={(e) => {
                  setStateFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All States</option>
                {INDIAN_STATES.map((s) => (
                  <option key={s.code} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </div>
          </Card>

          <DataTable
            data={pagedFirms}
            columns={[
              {
                accessorKey: "name",
                header: "Business / Owner",
                cell: ({ row }) => (
                  <div>
                    <p className="font-semibold text-slate-900">{row.original.name}</p>
                    <p className="text-[11px] text-slate-500">
                      {row.original.ownerName || "-"} • {row.original.phone}
                    </p>
                  </div>
                ),
              },
              {
                header: "Plan",
                cell: ({ row }) => (
                  <span className="text-xs font-medium text-indigo-700">{row.original.planName}</span>
                ),
              },
              {
                accessorKey: "status",
                header: "Status",
                cell: ({ row }) => (
                  <Badge variant={statusBadgeVariant(row.original.status)}>
                    {row.original.status}
                  </Badge>
                ),
              },
              {
                header: "Expiry",
                cell: ({ row }) => (
                  <div className="text-xs">
                    <p>{row.original.expiryDate ? formatDate(row.original.expiryDate) : "-"}</p>
                    {row.original.daysRemaining != null && (
                      <p className="text-[11px] text-slate-400">
                        {row.original.daysRemaining >= 0
                          ? `${row.original.daysRemaining}d left`
                          : `${Math.abs(row.original.daysRemaining)}d ago`}
                      </p>
                    )}
                  </div>
                ),
              },
              {
                header: "Usage",
                cell: ({ row }) => (
                  <span className="text-[11px] text-slate-600">
                    {row.original.userCount} users • {row.original.invoiceCount} inv •{" "}
                    {row.original.itemCount} items
                  </span>
                ),
              },
              {
                header: "Actions",
                cell: ({ row }) => (
                  <div className="flex gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openClientDetail(row.original.id)}
                    >
                      <Eye className="h-3.5 w-3.5" /> Manage
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setPayForm({
                          ...payForm,
                          organizationId: row.original.id,
                          planId: row.original.planId || "",
                        });
                        setPayModalOpen(true);
                      }}
                    >
                      <CreditCard className="h-3.5 w-3.5 text-emerald-600" /> Pay
                    </Button>
                  </div>
                ),
              },
            ]}
          />

          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>
              Showing {pagedFirms.length} of {filteredFirms.length} clients
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Prev
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={page * pageSize >= filteredFirms.length}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: PLANS */}
      {tab === "PLANS" && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <Button
              size="sm"
              onClick={() => {
                setEditingPlan(null);
                setPlanForm({
                  name: "",
                  description: "",
                  price: "999",
                  billingCycle: "MONTHLY",
                  durationDays: "30",
                  trialDays: "14",
                  isActive: true,
                  maxUsers: "5",
                  maxInvoicesPerMonth: "500",
                  maxProducts: "1000",
                  maxCustomers: "500",
                  featMultiBranch: false,
                  featOcrImport: true,
                  featGstinFetch: true,
                  featExcelImportExport: true,
                  featReports: true,
                  featApiAccess: false,
                });
                setPlanModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" /> Create Plan
            </Button>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            {plans.map((p) => (
              <Card key={p.id} className="p-4 flex flex-col justify-between space-y-3">
                <div>
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-slate-900">{p.name}</h4>
                    <Badge variant={p.isActive ? "success" : "default"}>
                      {p.isActive ? "Active" : "Inactive"}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xl font-bold text-indigo-700">
                    {formatINR(p.price)}{" "}
                    <span className="text-xs font-normal text-slate-500">
                      / {p.billingCycle} ({p.durationDays}d)
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-slate-500">{p.description}</p>
                  <div className="mt-3 space-y-1 border-t border-slate-100 pt-2 text-[11px] text-slate-600">
                    <p>Users: {p.maxUsers < 0 ? "Unlimited" : p.maxUsers}</p>
                    <p>Invoices/mo: {p.maxInvoicesPerMonth < 0 ? "Unlimited" : p.maxInvoicesPerMonth}</p>
                    <p>Products: {p.maxProducts < 0 ? "Unlimited" : p.maxProducts}</p>
                    <p>Customers: {p.maxCustomers < 0 ? "Unlimited" : p.maxCustomers}</p>
                    <p>Trial: {p.trialDays} days • Clients: {p._count?.subscriptions || 0}</p>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setEditingPlan(p);
                    setPlanForm({
                      name: p.name,
                      description: p.description || "",
                      price: String(p.price),
                      billingCycle: p.billingCycle,
                      durationDays: String(p.durationDays),
                      trialDays: String(p.trialDays),
                      isActive: p.isActive,
                      maxUsers: String(p.maxUsers),
                      maxInvoicesPerMonth: String(p.maxInvoicesPerMonth),
                      maxProducts: String(p.maxProducts),
                      maxCustomers: String(p.maxCustomers),
                      featMultiBranch: p.featMultiBranch,
                      featOcrImport: p.featOcrImport,
                      featGstinFetch: p.featGstinFetch,
                      featExcelImportExport: p.featExcelImportExport,
                      featReports: p.featReports,
                      featApiAccess: p.featApiAccess,
                    });
                    setPlanModalOpen(true);
                  }}
                >
                  Edit Plan
                </Button>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: PAYMENTS */}
      {tab === "PAYMENTS" && (
        <div className="space-y-3">
          <div className="flex justify-end gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                exportToExcel(
                  payments.map((p) => ({
                    ReceiptNo: p.receiptNumber,
                    Date: formatDate(p.paymentDate),
                    Client: p.organization?.name || "-",
                    Plan: p.planName,
                    Mode: p.mode,
                    Reference: p.referenceNo || "",
                    Amount: p.amount,
                    PeriodStart: p.periodStart ? formatDate(p.periodStart) : "",
                    PeriodEnd: p.periodEnd ? formatDate(p.periodEnd) : "",
                  })),
                  `SaaS_Subscription_Payments_${new Date().toISOString().slice(0, 10)}`,
                  "Payments"
                );
              }}
            >
              <Download className="h-4 w-4 text-emerald-600" /> Export Excel
            </Button>
            <Button size="sm" onClick={() => setPayModalOpen(true)}>
              <Plus className="h-4 w-4" /> Record Subscription Payment
            </Button>
          </div>
          <DataTable
            data={payments}
            columns={[
              { accessorKey: "receiptNumber", header: "Receipt #" },
              {
                accessorKey: "paymentDate",
                header: "Date",
                cell: ({ row }) => formatDate(row.original.paymentDate),
              },
              {
                header: "Client",
                cell: ({ row }) => row.original.organization?.name || "-",
              },
              { accessorKey: "planName", header: "Plan" },
              { accessorKey: "mode", header: "Mode" },
              { accessorKey: "referenceNo", header: "Reference" },
              {
                accessorKey: "amount",
                header: "Amount",
                cell: ({ row }) => (
                  <span className="font-bold text-emerald-700">{formatINR(row.original.amount)}</span>
                ),
              },
              {
                header: "Receipt PDF",
                cell: ({ row }) => (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => downloadSubscriptionReceiptPdf(row.original)}
                  >
                    <Printer className="h-3.5 w-3.5" /> PDF
                  </Button>
                ),
              },
            ]}
          />
        </div>
      )}

      {/* TAB 5: USERS & 2FA */}
      {tab === "USERS" && (
        <div className="space-y-4">
          <Card className="p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Lock className="h-4 w-4 text-indigo-600" />
                  Super Admin Two-Factor Authentication (TOTP)
                </h3>
                <p className="text-xs text-slate-500">
                  Status: {totpEnabled ? "Enabled (Authenticator required on login)" : "Disabled"}
                </p>
              </div>
              {!totpEnabled ? (
                <Button
                  size="sm"
                  onClick={async () => {
                    const res = await api<{ secret: string; otpauthUrl: string }>(
                      "/platform-admin/2fa/setup",
                      { method: "POST" }
                    );
                    setTotpSetup(res);
                  }}
                >
                  Setup 2FA
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    await api("/platform-admin/2fa/disable", { method: "POST" });
                    setTotpEnabled(false);
                    setTotpSetup(null);
                    showNotice("2FA disabled");
                  }}
                >
                  Disable 2FA
                </Button>
              )}
            </div>
            {totpSetup && !totpEnabled && (
              <div className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 text-xs space-y-2">
                <p className="font-semibold text-slate-800">
                  Add this Secret Key to Google Authenticator / Authy:
                </p>
                <p className="font-mono font-bold text-indigo-800 break-all">{totpSetup.secret}</p>
                <div className="flex items-center gap-2">
                  <Input
                    className="w-44"
                    placeholder="Enter 6-digit code"
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                  />
                  <Button
                    size="sm"
                    onClick={async () => {
                      await api("/platform-admin/2fa/enable", {
                        method: "POST",
                        body: JSON.stringify({ code: totpCode }),
                      });
                      setTotpEnabled(true);
                      setTotpSetup(null);
                      setTotpCode("");
                      showNotice("Super Admin 2FA enabled!");
                    }}
                  >
                    Verify & Enable
                  </Button>
                </div>
              </div>
            )}
          </Card>

          <DataTable
            data={users}
            columns={[
              { accessorKey: "name", header: "Name" },
              { accessorKey: "email", header: "Email" },
              { accessorKey: "firmName", header: "Client Firm" },
              { accessorKey: "role", header: "Role" },
              {
                header: "Status",
                cell: ({ row }) => (
                  <Badge variant={row.original.isActive ? "success" : "danger"}>
                    {row.original.isActive ? "Active" : "Disabled"}
                  </Badge>
                ),
              },
              {
                header: "Actions",
                cell: ({ row }) => (
                  <div className="flex gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        await api(`/platform-admin/users/${row.original.id}/toggle`, {
                          method: "PUT",
                        });
                        loadAll();
                      }}
                    >
                      {row.original.isActive ? "Disable" : "Enable"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setResetTarget(row.original);
                        setNewPassword("");
                      }}
                    >
                      <KeyRound className="h-3.5 w-3.5" /> Reset PW
                    </Button>
                  </div>
                ),
              },
            ]}
          />
        </div>
      )}

      {/* TAB 6: AUDIT LOGS */}
      {tab === "AUDIT" && (
        <div className="space-y-3">
          <Input
            placeholder="Filter Super Admin audit logs by action, actor, or client..."
            value={auditActionFilter}
            onChange={(e) => setAuditActionFilter(e.target.value)}
          />
          <DataTable
            data={filteredLogs}
            columns={[
              {
                accessorKey: "createdAt",
                header: "Time",
                cell: ({ row }) => formatDateTime(row.original.createdAt),
              },
              { accessorKey: "actorEmail", header: "Actor" },
              { accessorKey: "action", header: "Action" },
              { accessorKey: "targetOrgName", header: "Client" },
              { accessorKey: "ipAddress", header: "IP" },
            ]}
          />
        </div>
      )}

      {/* TAB 7: HEALTH */}
      {tab === "HEALTH" && health && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Card className="p-4">
            <p className="text-xs text-slate-500">Database Latency</p>
            <p className="mt-1 text-xl font-bold text-emerald-600">{health.dbLatencyMs} ms</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-slate-500">Memory RSS / Heap</p>
            <p className="mt-1 text-xl font-bold text-slate-900">
              {health.memoryRssMb} MB / {health.heapUsedMb} MB
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-slate-500">Platform / Node</p>
            <p className="mt-1 text-sm font-bold text-indigo-700">
              {health.platform} ({health.nodeVersion})
            </p>
          </Card>
        </div>
      )}

      {/* MODAL: ONBOARD NEW CLIENT */}
      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} title="Onboard New Client" maxWidth="max-w-2xl">
        <form onSubmit={handleCreateClient} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium">Business Name *</label>
              <Input
                value={newFirm.businessName}
                onChange={(e) => setNewFirm({ ...newFirm, businessName: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">Owner / Admin Name *</label>
              <Input
                value={newFirm.ownerName}
                onChange={(e) => setNewFirm({ ...newFirm, ownerName: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">Mobile *</label>
              <Input
                value={newFirm.mobile}
                onChange={(e) => setNewFirm({ ...newFirm, mobile: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">Admin Login Email *</label>
              <Input
                type="email"
                value={newFirm.email}
                onChange={(e) => setNewFirm({ ...newFirm, email: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">GSTIN (Optional)</label>
              <Input
                value={newFirm.gstin}
                onChange={(e) => setNewFirm({ ...newFirm, gstin: e.target.value.toUpperCase() })}
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">State *</label>
              <Select
                value={newFirm.state}
                onChange={(e) => {
                  const found = INDIAN_STATES.find((s) => s.name === e.target.value);
                  setNewFirm({
                    ...newFirm,
                    state: e.target.value,
                    stateCode: found?.code || "27",
                  });
                }}
              >
                {INDIAN_STATES.map((s) => (
                  <option key={s.code} value={s.name}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block font-medium">Business Address *</label>
              <Input
                value={newFirm.address}
                onChange={(e) => setNewFirm({ ...newFirm, address: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">Plan</label>
              <Select
                value={newFirm.planId}
                onChange={(e) => setNewFirm({ ...newFirm, planId: e.target.value })}
              >
                <option value="">Default (Starter)</option>
                {plans.filter((p) => p.isActive).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatINR(p.price)})
                  </option>
                ))}
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block font-medium">Initial Status</label>
                <Select
                  value={newFirm.status}
                  onChange={(e) => setNewFirm({ ...newFirm, status: e.target.value as any })}
                >
                  <option value="TRIAL">Trial</option>
                  <option value="ACTIVE">Active</option>
                </Select>
              </div>
              <div>
                <label className="mb-1 block font-medium">Days</label>
                <Input
                  type="number"
                  min={1}
                  value={newFirm.durationDays}
                  onChange={(e) => setNewFirm({ ...newFirm, durationDays: e.target.value })}
                />
              </div>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={creatingClient}>
              {creatingClient ? "Creating..." : "Create Client & Admin"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* MODAL: CLIENT DETAIL & CONTROLS */}
      <Dialog
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        title={`Client Control — ${detailData?.firm?.name || ""}`}
        maxWidth="max-w-4xl"
      >
        {detailData && (
          <div className="space-y-4 text-xs max-h-[75vh] overflow-y-auto pr-1">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div>
                <p className="text-slate-500">Status</p>
                <Badge variant={statusBadgeVariant(detailData.firm.status)}>
                  {detailData.firm.status}
                </Badge>
              </div>
              <div>
                <p className="text-slate-500">Plan</p>
                <p className="font-bold">{detailData.subscription?.plan?.name}</p>
              </div>
              <div>
                <p className="text-slate-500">Expiry</p>
                <p className="font-bold">
                  {detailData.subscription?.expiryDate
                    ? formatDate(detailData.subscription.expiryDate)
                    : "-"}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Usage</p>
                <p className="font-semibold">
                  {detailData.usage?.users}u / {detailData.usage?.invoices}i /{" "}
                  {detailData.usage?.products}p / {detailData.usage?.customers}c
                </p>
              </div>
            </div>

            {/* Subscription Actions */}
            <div className="rounded-xl border border-slate-200 p-3 space-y-2.5">
              <h4 className="font-bold text-slate-800">Subscription Lifecycle</h4>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                <Select
                  value={subAction.action}
                  onChange={(e) => setSubAction({ ...subAction, action: e.target.value as any })}
                >
                  <option value="RENEW">Renew Plan</option>
                  <option value="EXTEND">Extend by N Days</option>
                  <option value="ASSIGN_PLAN">Assign Plan</option>
                  <option value="UPGRADE_DOWNGRADE">Upgrade / Downgrade</option>
                  <option value="PAUSE">Pause (Suspend)</option>
                  <option value="CANCEL">Cancel (Expire)</option>
                </Select>
                <Select
                  value={subAction.planId}
                  onChange={(e) => setSubAction({ ...subAction, planId: e.target.value })}
                >
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
                <Input
                  type="number"
                  placeholder="Days"
                  value={subAction.extendDays}
                  onChange={(e) => setSubAction({ ...subAction, extendDays: e.target.value })}
                />
                <Button size="sm" onClick={handleSubscriptionAction}>
                  Apply Subscription
                </Button>
              </div>
            </div>

            {/* Custom Overrides */}
            <div className="rounded-xl border border-slate-200 p-3 space-y-2.5">
              <h4 className="font-bold text-slate-800">Custom Overrides & Support Settings</h4>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                <Input
                  type="number"
                  placeholder="Max Users"
                  value={overrideForm.customMaxUsers}
                  onChange={(e) => setOverrideForm({ ...overrideForm, customMaxUsers: e.target.value })}
                />
                <Input
                  type="number"
                  placeholder="Max Inv/mo"
                  value={overrideForm.customMaxInvoicesPerMonth}
                  onChange={(e) =>
                    setOverrideForm({ ...overrideForm, customMaxInvoicesPerMonth: e.target.value })
                  }
                />
                <Input
                  type="number"
                  placeholder="Max Products"
                  value={overrideForm.customMaxProducts}
                  onChange={(e) =>
                    setOverrideForm({ ...overrideForm, customMaxProducts: e.target.value })
                  }
                />
                <Input
                  type="number"
                  placeholder="Max Customers"
                  value={overrideForm.customMaxCustomers}
                  onChange={(e) =>
                    setOverrideForm({ ...overrideForm, customMaxCustomers: e.target.value })
                  }
                />
                <Input
                  type="number"
                  placeholder="Extra Days"
                  value={overrideForm.customExtraDays}
                  onChange={(e) => setOverrideForm({ ...overrideForm, customExtraDays: e.target.value })}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={overrideForm.supportAccessEnabled}
                    onChange={(e) =>
                      setOverrideForm({ ...overrideForm, supportAccessEnabled: e.target.checked })
                    }
                  />
                  Allow Super Admin Read-Only Support Login
                </label>
                <Button size="sm" variant="outline" onClick={handleSaveOverrides}>
                  Save Overrides & Notes
                </Button>
              </div>
            </div>

            {/* Access & Support Controls */}
            <div className="rounded-xl border border-slate-200 p-3 space-y-2.5">
              <h4 className="font-bold text-slate-800">Access, Support & Reminders</h4>
              <div className="flex flex-wrap gap-2">
                <Input
                  className="max-w-xs"
                  placeholder="Suspension / block reason"
                  value={suspendReason}
                  onChange={(e) => setSuspendReason(e.target.value)}
                />
                <Button size="sm" variant="outline" onClick={() => handleStatusChange("ACTIVE")}>
                  Activate
                </Button>
                <Button size="sm" variant="outline" onClick={() => handleStatusChange("SUSPENDED")}>
                  Suspend
                </Button>
                <Button size="sm" variant="outline" onClick={() => handleStatusChange("BLOCKED")}>
                  Block
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    await api(`/platform-admin/firms/${detailData.firm.id}/force-logout`, {
                      method: "POST",
                    });
                    showNotice("All client sessions revoked");
                  }}
                >
                  <LogOut className="h-3.5 w-3.5" /> Force Logout All
                </Button>
                {detailData.firm.supportAccessEnabled && (
                  <Button
                    size="sm"
                    onClick={async () => {
                      const res = await api<{ accessToken: string }>(
                        `/platform-admin/firms/${detailData.firm.id}/impersonate`,
                        { method: "POST" }
                      );
                      await startSupportSession(res.accessToken);
                      setDetailOpen(false);
                      navigate("/");
                    }}
                  >
                    <Eye className="h-3.5 w-3.5" /> Login as Client (Read-Only)
                  </Button>
                )}
              </div>

              <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-2">
                <Input
                  className="flex-1"
                  value={reminderForm.message}
                  onChange={(e) => setReminderForm({ ...reminderForm, message: e.target.value })}
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    await api(`/platform-admin/firms/${detailData.firm.id}/remind`, {
                      method: "POST",
                      body: JSON.stringify(reminderForm),
                    });
                    showNotice("In-app renewal reminder sent");
                  }}
                >
                  <Send className="h-3.5 w-3.5" /> Send In-App Reminder
                </Button>
              </div>
            </div>

            {/* Archive / Delete */}
            <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3 flex flex-wrap items-center justify-between gap-2">
              <Input
                className="max-w-xs"
                placeholder={`Type "${detailData.firm.name}" to confirm archive`}
                value={deleteConfirmName}
                onChange={(e) => setDeleteConfirmName(e.target.value)}
              />
              <Button
                size="sm"
                className="bg-rose-600 text-white hover:bg-rose-700"
                disabled={deleteConfirmName.trim() !== detailData.firm.name.trim()}
                onClick={async () => {
                  await api(`/platform-admin/firms/${detailData.firm.id}`, {
                    method: "DELETE",
                    body: JSON.stringify({ confirmName: deleteConfirmName, hardDelete: false }),
                  });
                  setDetailOpen(false);
                  showNotice("Client archived");
                  loadAll();
                }}
              >
                <Trash2 className="h-3.5 w-3.5" /> Archive Client
              </Button>
            </div>
          </div>
        )}
      </Dialog>

      {/* MODAL: PLAN CRUD */}
      <Dialog
        open={planModalOpen}
        onClose={() => setPlanModalOpen(false)}
        title={editingPlan ? `Edit Plan — ${editingPlan.name}` : "Create Plan"}
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSavePlan} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2.5">
            <Input
              placeholder="Plan Name *"
              value={planForm.name}
              onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })}
              required
            />
            <Input
              type="number"
              placeholder="Price (₹)"
              value={planForm.price}
              onChange={(e) => setPlanForm({ ...planForm, price: e.target.value })}
              required
            />
            <Select
              value={planForm.billingCycle}
              onChange={(e) => setPlanForm({ ...planForm, billingCycle: e.target.value })}
            >
              <option value="MONTHLY">Monthly</option>
              <option value="QUARTERLY">Quarterly</option>
              <option value="YEARLY">Yearly</option>
              <option value="CUSTOM">Custom Days</option>
            </Select>
            <Input
              type="number"
              placeholder="Duration Days"
              value={planForm.durationDays}
              onChange={(e) => setPlanForm({ ...planForm, durationDays: e.target.value })}
            />
            <Input
              type="number"
              placeholder="Max Users (-1 = unlim)"
              value={planForm.maxUsers}
              onChange={(e) => setPlanForm({ ...planForm, maxUsers: e.target.value })}
            />
            <Input
              type="number"
              placeholder="Max Invoices/mo (-1 = unlim)"
              value={planForm.maxInvoicesPerMonth}
              onChange={(e) => setPlanForm({ ...planForm, maxInvoicesPerMonth: e.target.value })}
            />
            <Input
              type="number"
              placeholder="Max Products (-1 = unlim)"
              value={planForm.maxProducts}
              onChange={(e) => setPlanForm({ ...planForm, maxProducts: e.target.value })}
            />
            <Input
              type="number"
              placeholder="Max Customers (-1 = unlim)"
              value={planForm.maxCustomers}
              onChange={(e) => setPlanForm({ ...planForm, maxCustomers: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-2">
            {(
              [
                ["featOcrImport", "OCR Purchase Import"],
                ["featExcelImportExport", "Excel Import/Export"],
                ["featReports", "Reports & GST"],
                ["featGstinFetch", "GSTIN Features"],
                ["featMultiBranch", "Multi-Branch"],
                ["featApiAccess", "API Access"],
              ] as const
            ).map(([k, label]) => (
              <label key={k} className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={(planForm as any)[k]}
                  onChange={(e) => setPlanForm({ ...planForm, [k]: e.target.checked })}
                />
                {label}
              </label>
            ))}
          </div>
          <Button type="submit" className="w-full">
            Save Plan
          </Button>
        </form>
      </Dialog>

      {/* MODAL: RECORD SUBSCRIPTION PAYMENT */}
      <Dialog
        open={payModalOpen}
        onClose={() => setPayModalOpen(false)}
        title="Record Subscription Payment"
      >
        <form onSubmit={handleRecordPayment} className="space-y-3 text-xs">
          <Select
            value={payForm.organizationId}
            onChange={(e) => setPayForm({ ...payForm, organizationId: e.target.value })}
            required
          >
            <option value="">-- Select Client Organization --</option>
            {(overview?.firms || []).map((f: any) => (
              <option key={f.id} value={f.id}>
                {f.name} ({f.status})
              </option>
            ))}
          </Select>
          <div className="grid grid-cols-2 gap-2">
            <Select
              value={payForm.planId}
              onChange={(e) => setPayForm({ ...payForm, planId: e.target.value })}
            >
              <option value="">Current Plan</option>
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({formatINR(p.price)})
                </option>
              ))}
            </Select>
            <Input
              type="number"
              min={1}
              placeholder="Amount (₹) *"
              value={payForm.amount}
              onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })}
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Select
              value={payForm.mode}
              onChange={(e) => setPayForm({ ...payForm, mode: e.target.value })}
            >
              <option value="UPI">UPI</option>
              <option value="BANK">Bank Transfer</option>
              <option value="CASH">Cash</option>
              <option value="CHEQUE">Cheque</option>
              <option value="ONLINE">Online</option>
            </Select>
            <Input
              placeholder="Reference / UTR No."
              value={payForm.referenceNo}
              onChange={(e) => setPayForm({ ...payForm, referenceNo: e.target.value })}
            />
          </div>
          <label className="inline-flex items-center gap-2 font-medium text-slate-700">
            <input
              type="checkbox"
              checked={payForm.renewSubscription}
              onChange={(e) => setPayForm({ ...payForm, renewSubscription: e.target.checked })}
            />
            Renew / Extend Subscription in one step
          </label>
          {payForm.renewSubscription && (
            <Input
              type="number"
              min={1}
              placeholder="Extend by Days"
              value={payForm.extendDays}
              onChange={(e) => setPayForm({ ...payForm, extendDays: e.target.value })}
            />
          )}
          <Button type="submit" className="w-full" disabled={savingPay}>
            {savingPay ? "Recording..." : "Record Payment"}
          </Button>
        </form>
      </Dialog>

      {/* MODAL: RESET PASSWORD */}
      <Dialog
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title={`Reset Password — ${resetTarget?.email}`}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api(`/platform-admin/users/${resetTarget.id}/reset-password`, {
              method: "PUT",
              body: JSON.stringify({ newPassword, mustChangePassword: true }),
            });
            setResetTarget(null);
            showNotice("Temporary password reset (user must change on next login)");
          }}
          className="space-y-3 text-xs"
        >
          <PasswordInput
            placeholder="New temporary password (min 8 chars)"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
          />
          <Button type="submit" className="w-full">
            Reset Password
          </Button>
        </form>
      </Dialog>
    </div>
  );
}

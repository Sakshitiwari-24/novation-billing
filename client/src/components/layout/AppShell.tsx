import React, { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  ShoppingCart,
  FileText,
  Package,
  Truck,
  ClipboardList,
  Wallet,
  BarChart3,
  Settings,
  LogOut,
  Menu,
  X,
  ArrowDownLeft,
  ArrowUpRight,
  Wrench,
  ShieldCheck,
  ArrowLeft,
  Landmark,
  Banknote,
  Receipt,
  Bell,
  AlertTriangle,
} from "lucide-react";
import { api } from "@/lib/api";
import { useAuth, UserRole } from "@/store/auth";
import { cn, Badge, Button, Dialog, PasswordInput } from "@/components/ui";

interface NavItem {
  to: string;
  label: string;
  icon: React.ElementType;
  group: string;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, group: "Overview", roles: ["ADMIN", "MANAGER", "CASHIER", "ACCOUNTANT", "INVENTORY_MANAGER", "AUDITOR"] },
  { to: "/create-invoice", label: "Create Invoice", icon: ShoppingCart, group: "Billing & Stock", roles: ["ADMIN", "MANAGER", "CASHIER"] },
  { to: "/invoices", label: "Invoices & Returns", icon: FileText, group: "Billing & Stock", roles: ["ADMIN", "MANAGER", "CASHIER", "ACCOUNTANT", "AUDITOR"] },
  { to: "/inventory", label: "Inventory", icon: Package, group: "Billing & Stock", roles: ["ADMIN", "MANAGER", "CASHIER", "ACCOUNTANT", "INVENTORY_MANAGER", "AUDITOR"] },
  { to: "/customer-vendors", label: "Customer / Vendors", icon: Truck, group: "Billing & Stock", roles: ["ADMIN", "MANAGER", "CASHIER", "ACCOUNTANT", "INVENTORY_MANAGER"] },
  { to: "/purchases", label: "Purchases & GRN", icon: ClipboardList, group: "Billing & Stock", roles: ["ADMIN", "MANAGER", "ACCOUNTANT", "INVENTORY_MANAGER"] },
  { to: "/payment-in", label: "Payment In", icon: ArrowDownLeft, group: "Finance & Reports", roles: ["ADMIN", "MANAGER", "CASHIER", "ACCOUNTANT"] },
  { to: "/payment-out", label: "Payment Out", icon: ArrowUpRight, group: "Finance & Reports", roles: ["ADMIN", "MANAGER", "ACCOUNTANT"] },
  { to: "/advance", label: "Advance", icon: Banknote, group: "Finance & Reports", roles: ["ADMIN", "MANAGER", "CASHIER", "ACCOUNTANT"] },
  { to: "/expenses", label: "Expenses", icon: Receipt, group: "Finance & Reports", roles: ["ADMIN", "MANAGER", "CASHIER", "ACCOUNTANT"] },
  { to: "/accounts", label: "Cash Book & Day End", icon: Wallet, group: "Finance & Reports", roles: ["ADMIN", "MANAGER", "CASHIER", "ACCOUNTANT"] },
  { to: "/deposits", label: "Deposit List", icon: Landmark, group: "Finance & Reports", roles: ["ADMIN", "MANAGER", "ACCOUNTANT"] },
  { to: "/reports", label: "Reports & GST", icon: BarChart3, group: "Finance & Reports", roles: ["ADMIN", "MANAGER", "ACCOUNTANT", "AUDITOR"] },
  { to: "/settings", label: "Organization Settings", icon: Settings, group: "Administration", roles: ["ADMIN", "MANAGER", "CASHIER", "ACCOUNTANT", "AUDITOR"] },
  { to: "/superadmin", label: "Super Admin Panel", icon: ShieldCheck, group: "Platform", roles: ["SUPER_ADMIN"] },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, shop, subscription, logout, exitSupportSession, refreshMe } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const [notifications, setNotifications] = useState<any[]>([]);
  const [notifOpen, setNotifOpen] = useState(false);
  const [pwForm, setPwForm] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const [pwErr, setPwErr] = useState("");
  const [pwSaving, setPwSaving] = useState(false);

  React.useEffect(() => {
    if (!user || user.role === "SUPER_ADMIN") return;
    api<{ notifications: any[] }>("/auth/notifications")
      .then((res) => setNotifications(res.notifications || []))
      .catch(() => {});
  }, [user?.id, user?.organizationId]);

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const handleForcedPasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwErr("");
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      setPwErr("New password and confirm password do not match.");
      return;
    }
    setPwSaving(true);
    try {
      await api("/auth/change-password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword: pwForm.currentPassword,
          newPassword: pwForm.newPassword,
        }),
      });
      await refreshMe();
      setPwForm({ currentPassword: "", newPassword: "", confirmPassword: "" });
    } catch (err: any) {
      setPwErr(err?.message || "Failed to update password");
    } finally {
      setPwSaving(false);
    }
  };

  const visibleNav = NAV_ITEMS.filter(
    (item) => user && (user.role === "SUPER_ADMIN" || item.roles.includes(user.role))
  );

  const groups = Array.from(new Set(visibleNav.map((n) => n.group)));

  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  const SidebarContent = () => (
    <div className="flex h-full flex-col bg-gradient-to-b from-slate-950 via-slate-900 to-indigo-950 text-slate-200 border-r border-slate-800/80">
      <div className="flex items-center gap-3 border-b border-white/10 px-4 py-4">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-500/30">
          {shop?.logoUrl ? (
            <img src={shop.logoUrl} alt="Logo" className="h-8 w-8 rounded-lg object-contain bg-white p-0.5" />
          ) : (
            <Wrench className="h-5 w-5" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold tracking-tight text-white">
            {shop?.name || "NovationBilling"}
          </p>
          <p className="truncate text-[11px] text-indigo-300/80">
            {shop?.gstin ? `GSTIN: ${shop.gstin}` : "Billing & Inventory"}
          </p>
        </div>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {groups.map((group) => (
          <div key={group} className="space-y-1">
            <p className="px-3 text-[10px] font-bold uppercase tracking-widest text-slate-500">
              {group}
            </p>
            {visibleNav
              .filter((item) => item.group === group)
              .map((item) => {
                const Icon = item.icon;
                const active = location.pathname === item.to;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileOpen(false)}
                    className={cn(
                      "flex items-center gap-3 rounded-xl px-3 py-2 text-[13px] font-medium transition-all",
                      active
                        ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-md shadow-indigo-600/25"
                        : "text-slate-300/90 hover:bg-white/8 hover:text-white"
                    )}
                  >
                    <Icon className={cn("h-4 w-4 shrink-0", active ? "text-white" : "text-slate-400")} />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
          </div>
        ))}
      </nav>

      <div className="border-t border-white/10 bg-black/20 p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-white">{user?.name}</p>
            <p className="truncate text-[11px] text-slate-400">{user?.email}</p>
          </div>
          <Badge className="shrink-0 bg-indigo-500/20 text-indigo-200 border-indigo-400/30">
            {user?.role}
          </Badge>
        </div>
        <button
          onClick={handleLogout}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-white/8 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-rose-600 hover:text-white transition-all cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-100/75">
      <aside className="hidden w-64 shrink-0 lg:block no-print">
        <div className="sticky top-0 h-screen">
          <SidebarContent />
        </div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden no-print">
          <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs" onClick={() => setMobileOpen(false)} />
          <div className="relative z-10 w-64">
            <button
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-3 rounded-lg p-1 text-slate-400 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
            <SidebarContent />
          </div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-15 items-center justify-between border-b border-slate-200/80 bg-white/95 px-4 shadow-2xs backdrop-blur-md lg:px-6 no-print">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileOpen(true)}
              className="rounded-xl p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            {location.pathname !== "/" && (
              <button
                type="button"
                onClick={() => {
                  if (window.history.length > 1) navigate(-1);
                  else navigate("/");
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition-colors hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
                title="Go back to previous page"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Back</span>
              </button>
            )}
            <div>
              <h1 className="text-sm font-bold text-slate-900">
                {NAV_ITEMS.find((n) => n.to === location.pathname)?.label || "NovationBilling"}
              </h1>
              <p className="hidden sm:block text-[11px] text-slate-400">
                {shop?.city ? `${shop.city}, ${shop.state}` : "Multi-Firm GST Billing"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {user?.role !== "SUPER_ADMIN" && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((v) => !v)}
                  className="relative rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50 cursor-pointer"
                  title="Notifications"
                >
                  <Bell className="h-4 w-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-rose-600 text-[10px] font-bold text-white">
                      {unreadCount}
                    </span>
                  )}
                </button>
                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-slate-200 bg-white p-3 shadow-xl z-50">
                    <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-2">
                      <span className="text-xs font-bold text-slate-800">Notifications</span>
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        className="text-[11px] text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        Close
                      </button>
                    </div>
                    <div className="max-h-64 space-y-2 overflow-y-auto">
                      {notifications.length === 0 ? (
                        <p className="py-4 text-center text-xs text-slate-400">No notifications</p>
                      ) : (
                        notifications.map((n) => (
                          <div
                            key={n.id}
                            onClick={async () => {
                              if (!n.isRead) {
                                await api(`/auth/notifications/${n.id}/read`, { method: "POST" }).catch(() => {});
                                setNotifications((prev) =>
                                  prev.map((x) => (x.id === n.id ? { ...x, isRead: true } : x))
                                );
                              }
                            }}
                            className={`rounded-xl border p-2.5 text-xs cursor-pointer ${
                              n.isRead ? "border-slate-100 bg-slate-50/50" : "border-indigo-200 bg-indigo-50/50"
                            }`}
                          >
                            <p className="font-semibold text-slate-800">{n.title}</p>
                            <p className="mt-0.5 text-slate-600">{n.message}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
            {shop?.gstin && (
              <span className="hidden md:inline-flex items-center rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-[11px] font-medium text-slate-600">
                GSTIN: {shop.gstin}
              </span>
            )}
            <Link
              to="/payment-in"
              className="hidden sm:inline-flex items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 transition-colors"
            >
              <ArrowDownLeft className="h-3.5 w-3.5" />
              Payment In
            </Link>
            <Link
              to="/payment-out"
              className="hidden sm:inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50/80 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 transition-colors"
            >
              <ArrowUpRight className="h-3.5 w-3.5" />
              Payment Out
            </Link>
            <Link
              to="/create-invoice"
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm shadow-indigo-500/20 hover:from-indigo-700 hover:to-violet-700 transition-all"
            >
              <ShoppingCart className="h-3.5 w-3.5" />
              Create Invoice
            </Link>
          </div>
        </header>

        {user?.isSupportSession && (
          <div className="flex flex-wrap items-center justify-between gap-2 bg-amber-600 px-4 py-2 text-xs font-semibold text-white no-print">
            <span className="inline-flex items-center gap-2">
              <ShieldCheck className="h-4 w-4" />
              Support session by Super Admin (Read-Only Mode) — Viewing {shop?.name}
            </span>
            <button
              type="button"
              onClick={async () => {
                await exitSupportSession();
                navigate("/superadmin");
              }}
              className="rounded-lg bg-white px-3 py-1 text-xs font-bold text-amber-700 hover:bg-amber-50 cursor-pointer"
            >
              Exit Support Session
            </button>
          </div>
        )}

        {subscription && subscription.isReadOnly && (
          <div className="flex flex-wrap items-center justify-between gap-2 bg-rose-600 px-4 py-2 text-xs font-semibold text-white no-print">
            <span className="inline-flex items-center gap-2">
              <AlertTriangle className="h-4 w-4" />
              Subscription Expired — Your account is in READ-ONLY mode. You can view and export data, but creating or editing records is disabled. Contact support to renew.
            </span>
          </div>
        )}

        {subscription && !subscription.isReadOnly && subscription.status === "GRACE" && (
          <div className="flex flex-wrap items-center justify-between gap-2 bg-amber-500 px-4 py-2 text-xs font-semibold text-white no-print">
            <span className="inline-flex items-center gap-2">
              <AlertTriangle className="h-4 w-4" />
              Grace Period Active — Your {subscription.planName} plan expired. Renew before{" "}
              {new Date(subscription.graceEndDate).toLocaleDateString("en-IN")} to avoid read-only lock.
            </span>
          </div>
        )}

        {subscription &&
          !subscription.isReadOnly &&
          subscription.status !== "GRACE" &&
          subscription.daysRemaining >= 0 &&
          subscription.daysRemaining <= 15 && (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-indigo-600 px-4 py-1.5 text-xs font-medium text-white no-print">
              <span>
                Your {subscription.planName} plan expires in{" "}
                <strong>{subscription.daysRemaining}</strong> day
                {subscription.daysRemaining === 1 ? "" : "s"}. Please renew to avoid interruption.
              </span>
            </div>
          )}

        <main className="flex-1 p-4 lg:p-6">{children}</main>
      </div>

      {/* Forced Password Change on First Login */}
      <Dialog
        open={Boolean(user?.mustChangePassword && !user?.isSupportSession)}
        onClose={() => {}}
        title="Change Temporary Password Required"
      >
        <form onSubmit={handleForcedPasswordChange} className="space-y-3 text-xs">
          <p className="text-slate-600">
            For security, you must change your temporary password before continuing.
          </p>
          {pwErr && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-rose-700">
              {pwErr}
            </div>
          )}
          <div>
            <label className="mb-1 block font-medium">Current Temporary Password *</label>
            <PasswordInput
              value={pwForm.currentPassword}
              onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
              required
            />
          </div>
          <div>
            <label className="mb-1 block font-medium">New Password (min 8 chars, upper, lower, number/symbol) *</label>
            <PasswordInput
              value={pwForm.newPassword}
              onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
              required
            />
          </div>
          <div>
            <label className="mb-1 block font-medium">Confirm New Password *</label>
            <PasswordInput
              value={pwForm.confirmPassword}
              onChange={(e) => setPwForm({ ...pwForm, confirmPassword: e.target.value })}
              required
            />
          </div>
          <Button type="submit" className="w-full" disabled={pwSaving}>
            {pwSaving ? "Updating..." : "Update Password"}
          </Button>
        </form>
      </Dialog>
    </div>
  );
}

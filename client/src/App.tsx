import React, { Suspense, lazy, useEffect, useRef } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "@/store/auth";
import { AppShell } from "@/components/layout/AppShell";
import { api, readApiCache } from "@/lib/api";

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: "" };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || "Unexpected rendering error" };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
          <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-lg space-y-3">
            <h2 className="text-base font-bold text-slate-900">Something went wrong</h2>
            <p className="text-xs text-slate-600">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const LoginPage = lazy(() => import("@/pages/LoginPage").then((m) => ({ default: m.LoginPage })));
const DashboardPage = lazy(() =>
  import("@/pages/DashboardPage").then((m) => ({ default: m.DashboardPage }))
);
const CreateInvoicePage = lazy(() =>
  import("@/pages/CreateInvoicePage").then((m) => ({ default: m.CreateInvoicePage }))
);
const InvoicesPage = lazy(() =>
  import("@/pages/InvoicesPage").then((m) => ({ default: m.InvoicesPage }))
);
const InventoryPage = lazy(() =>
  import("@/pages/InventoryPage").then((m) => ({ default: m.InventoryPage }))
);
const CustomerVendorsPage = lazy(() =>
  import("@/pages/CustomerVendorsPage").then((m) => ({ default: m.CustomerVendorsPage }))
);
const PurchasesPage = lazy(() =>
  import("@/pages/PurchasesPage").then((m) => ({ default: m.PurchasesPage }))
);
const PaymentInOutPage = lazy(() =>
  import("@/pages/PaymentInOutPage").then((m) => ({ default: m.PaymentInOutPage }))
);
const AccountsPage = lazy(() =>
  import("@/pages/AccountsPage").then((m) => ({ default: m.AccountsPage }))
);
const ReportsPage = lazy(() =>
  import("@/pages/ReportsPage").then((m) => ({ default: m.ReportsPage }))
);
const SettingsPage = lazy(() =>
  import("@/pages/SettingsPage").then((m) => ({ default: m.SettingsPage }))
);
const AdminPanelPage = lazy(() =>
  import("@/pages/AdminPanelPage").then((m) => ({ default: m.AdminPanelPage }))
);
const DepositListPage = lazy(() =>
  import("@/pages/DepositListPage").then((m) => ({ default: m.DepositListPage }))
);
const AdvancePage = lazy(() =>
  import("@/pages/AdvancePage").then((m) => ({ default: m.AdvancePage }))
);

function PageLoader() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center text-xs text-slate-500">
      Loading...
    </div>
  );
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const warmedRef = useRef(false);

  useEffect(() => {
    if (!user || warmedRef.current) return;
    warmedRef.current = true;
    const timer = window.setTimeout(() => {
      // Warm up lazy route chunks + core module APIs in background
      import("@/pages/ReportsPage");
      import("@/pages/InvoicesPage");
      import("@/pages/InventoryPage");
      import("@/pages/CustomerVendorsPage");
      import("@/pages/PurchasesPage");
      import("@/pages/PaymentInOutPage");

      const endpoints = [
        "/reports/gst",
        "/reports/sales",
        "/reports/items",
        "/invoices?search=",
        "/inventory/items",
        "/customers?search=",
        "/vendors?search=",
        "/purchases",
      ];
      for (const ep of endpoints) {
        if (!readApiCache(ep)) {
          api(ep).catch(() => {});
        }
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [user]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">
        Loading NovationBilling...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return (
    <AppShell>
      <Suspense fallback={<PageLoader />}>{children}</Suspense>
    </AppShell>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
      <BrowserRouter>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
            <Route path="/create-invoice" element={<ProtectedRoute><CreateInvoicePage /></ProtectedRoute>} />
            <Route path="/pos" element={<Navigate to="/create-invoice" replace />} />
            <Route path="/invoices" element={<ProtectedRoute><InvoicesPage /></ProtectedRoute>} />
            <Route path="/inventory" element={<ProtectedRoute><InventoryPage /></ProtectedRoute>} />
            <Route path="/customer-vendors" element={<ProtectedRoute><CustomerVendorsPage /></ProtectedRoute>} />
            <Route path="/customers" element={<ProtectedRoute><CustomerVendorsPage defaultSection="CUSTOMERS" /></ProtectedRoute>} />
            <Route path="/vendors" element={<ProtectedRoute><CustomerVendorsPage defaultSection="VENDORS" /></ProtectedRoute>} />
            <Route path="/purchases" element={<ProtectedRoute><PurchasesPage /></ProtectedRoute>} />
            <Route path="/payment-in" element={<ProtectedRoute><PaymentInOutPage modeType="IN" /></ProtectedRoute>} />
            <Route path="/payment-out" element={<ProtectedRoute><PaymentInOutPage modeType="OUT" /></ProtectedRoute>} />
            <Route path="/advance" element={<ProtectedRoute><AdvancePage /></ProtectedRoute>} />
            <Route path="/accounts" element={<ProtectedRoute><AccountsPage /></ProtectedRoute>} />
            <Route path="/deposits" element={<ProtectedRoute><DepositListPage /></ProtectedRoute>} />
            <Route path="/reports" element={<ProtectedRoute><ReportsPage /></ProtectedRoute>} />
            <Route path="/settings" element={<ProtectedRoute><SettingsPage /></ProtectedRoute>} />
            <Route path="/admin" element={<ProtectedRoute><AdminPanelPage /></ProtectedRoute>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
    </ErrorBoundary>
  );
}

export default App;

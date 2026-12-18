import React, { Suspense, lazy } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "@/store/auth";
import { AppShell } from "@/components/layout/AppShell";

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

function PageLoader() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center text-xs text-slate-500">
      Loading...
    </div>
  );
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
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
            <Route path="/accounts" element={<ProtectedRoute><AccountsPage /></ProtectedRoute>} />
            <Route path="/reports" element={<ProtectedRoute><ReportsPage /></ProtectedRoute>} />
            <Route path="/settings" element={<ProtectedRoute><SettingsPage /></ProtectedRoute>} />
            <Route path="/admin" element={<ProtectedRoute><AdminPanelPage /></ProtectedRoute>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;

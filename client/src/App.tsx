import React from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "@/store/auth";
import { AppShell } from "@/components/layout/AppShell";
import { LoginPage } from "@/pages/LoginPage";
import { DashboardPage } from "@/pages/DashboardPage";
import { CreateInvoicePage } from "@/pages/CreateInvoicePage";
import { InvoicesPage } from "@/pages/InvoicesPage";
import { InventoryPage } from "@/pages/InventoryPage";
import { CustomerVendorsPage } from "@/pages/CustomerVendorsPage";
import { PurchasesPage } from "@/pages/PurchasesPage";
import { PaymentInOutPage } from "@/pages/PaymentInOutPage";
import { AccountsPage } from "@/pages/AccountsPage";
import { ReportsPage } from "@/pages/ReportsPage";
import { SettingsPage } from "@/pages/SettingsPage";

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
  return <AppShell>{children}</AppShell>;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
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
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;

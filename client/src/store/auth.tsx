import React, { createContext, useContext, useEffect, useState } from "react";
import { api, clearTokens, getAccessToken, setTokens } from "@/lib/api";

export type UserRole =
  | "SUPER_ADMIN"
  | "ADMIN"
  | "MANAGER"
  | "ACCOUNTANT"
  | "CASHIER"
  | "INVENTORY_MANAGER"
  | "AUDITOR";

export interface AuthUser {
  id: string;
  organizationId?: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface ShopProfile {
  id: string;
  name: string;
  logoUrl?: string | null;
  signatureUrl?: string | null;
  upiQrUrl?: string | null;
  address: string;
  city: string;
  state: string;
  stateCode: string;
  pincode: string;
  gstin: string;
  phone: string;
  email: string;
  bankName: string;
  accountNumber: string;
  ifscCode: string;
  branchName: string;
  upiId: string;
  invoiceTerms: string;
  invoicePrefix: string;
  quotationPrefix: string;
  challanPrefix: string;
  proformaPrefix: string;
  creditNotePrefix: string;
  purchasePrefix: string;
  poPrefix: string;
  debitNotePrefix: string;
  receiptPrefix: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  shop: ShopProfile | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  registerFirm: (payload: Record<string, string>) => Promise<void>;
  logout: () => Promise<void>;
  refreshShop: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [shop, setShop] = useState<ShopProfile | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshShop = async () => {
    try {
      const data = await api<{ shop: ShopProfile }>("/admin/shop");
      setShop(data.shop);
    } catch {
      // ignore if not logged in
    }
  };

  useEffect(() => {
    const init = async () => {
      if (getAccessToken()) {
        try {
          const me = await api<{ user: AuthUser }>("/auth/me");
          setUser(me.user);
          await refreshShop();
        } catch {
          clearTokens();
        }
      }
      setLoading(false);
    };
    init();
  }, []);

  const login = async (email: string, password: string) => {
    const data = await api<{
      accessToken: string;
      refreshToken: string;
      user: AuthUser;
    }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setTokens(data.accessToken, data.refreshToken);
    setUser(data.user);
    await refreshShop();
  };

  const registerFirm = async (payload: Record<string, string>) => {
    const data = await api<{
      accessToken: string;
      refreshToken: string;
      user: AuthUser;
      shop: ShopProfile;
    }>("/auth/register-firm", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    setTokens(data.accessToken, data.refreshToken);
    setUser(data.user);
    setShop(data.shop);
  };

  const logout = async () => {
    try {
      await api("/auth/logout", { method: "POST" });
    } catch {
      // ignore
    }
    clearTokens();
    setUser(null);
    setShop(null);
  };

  return (
    <AuthContext.Provider value={{ user, shop, loading, login, registerFirm, logout, refreshShop }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

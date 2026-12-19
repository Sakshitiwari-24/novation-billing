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
  mustChangePassword?: boolean;
  isSupportSession?: boolean;
  isSupportReadOnly?: boolean;
}

export interface EffectiveSubscription {
  organizationId: string;
  organizationName: string;
  status: string;
  suspendedReason?: string | null;
  planId: string;
  planName: string;
  expiryDate: string;
  effectiveExpiryDate: string;
  graceEndDate: string;
  graceDays: number;
  daysRemaining: number;
  isReadOnly: boolean;
  isBlocked: boolean;
  limits: {
    maxUsers: number;
    maxInvoicesPerMonth: number;
    maxProducts: number;
    maxCustomers: number;
  };
  features: {
    multiBranch: boolean;
    ocrImport: boolean;
    gstinFetch: boolean;
    excelImportExport: boolean;
    reports: boolean;
    apiAccess: boolean;
  };
}

export interface ShopProfile {
  id: string;
  name: string;
  legalName?: string | null;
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
  subscription: EffectiveSubscription | null;
  loading: boolean;
  login: (email: string, password: string, totpCode?: string) => Promise<void>;
  registerFirm: (payload: Record<string, string>) => Promise<void>;
  logout: () => Promise<void>;
  refreshShop: () => Promise<void>;
  refreshMe: () => Promise<void>;
  startSupportSession: (supportToken: string) => Promise<void>;
  exitSupportSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readJsonStorage<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const hasToken = Boolean(getAccessToken());
  const cachedUser = hasToken ? readJsonStorage<AuthUser>("nb_user_cache") : null;
  const cachedShop = hasToken ? readJsonStorage<ShopProfile>("nb_shop_cache") : null;

  const [user, setUser] = useState<AuthUser | null>(cachedUser);
  const [shop, setShop] = useState<ShopProfile | null>(cachedShop);
  const [subscription, setSubscription] = useState<EffectiveSubscription | null>(null);
  const [loading, setLoading] = useState(hasToken && !cachedUser);

  const refreshShop = async () => {
    try {
      const data = await api<{ shop: ShopProfile }>("/admin/shop");
      setShop(data.shop);
      localStorage.setItem("nb_shop_cache", JSON.stringify(data.shop));
    } catch {
      // ignore if not logged in
    }
  };

  const refreshMe = async () => {
    const me = await api<{ user: AuthUser; subscription: EffectiveSubscription | null }>("/auth/me");
    setUser(me.user);
    setSubscription(me.subscription || null);
    localStorage.setItem("nb_user_cache", JSON.stringify(me.user));
  };

  useEffect(() => {
    const init = async () => {
      if (getAccessToken()) {
        try {
          await Promise.all([refreshMe(), refreshShop()]);
        } catch {
          clearTokens();
          setUser(null);
          setShop(null);
          setSubscription(null);
        }
      }
      setLoading(false);
    };
    init();
  }, []);

  const login = async (email: string, password: string, totpCode?: string) => {
    const data = await api<{
      accessToken: string;
      refreshToken: string;
      user: AuthUser;
      subscription?: EffectiveSubscription | null;
    }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password, ...(totpCode ? { totpCode } : {}) }),
    });
    setTokens(data.accessToken, data.refreshToken);
    setUser(data.user);
    setSubscription(data.subscription || null);
    localStorage.setItem("nb_user_cache", JSON.stringify(data.user));
    refreshShop();
  };

  const startSupportSession = async (supportToken: string) => {
    const currentAccess = getAccessToken();
    const currentRefresh = localStorage.getItem("nb_refresh_token") || "";
    if (currentAccess) {
      sessionStorage.setItem("nb_super_access", currentAccess);
      sessionStorage.setItem("nb_super_refresh", currentRefresh);
    }
    setTokens(supportToken, currentRefresh);
    await Promise.all([refreshMe(), refreshShop()]);
  };

  const exitSupportSession = async () => {
    const superAccess = sessionStorage.getItem("nb_super_access");
    const superRefresh = sessionStorage.getItem("nb_super_refresh") || "";
    sessionStorage.removeItem("nb_super_access");
    sessionStorage.removeItem("nb_super_refresh");
    if (superAccess) {
      setTokens(superAccess, superRefresh);
      await Promise.all([refreshMe(), refreshShop()]);
    }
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
    localStorage.setItem("nb_user_cache", JSON.stringify(data.user));
    localStorage.setItem("nb_shop_cache", JSON.stringify(data.shop));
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
    <AuthContext.Provider
      value={{
        user,
        shop,
        subscription,
        loading,
        login,
        registerFirm,
        logout,
        refreshShop,
        refreshMe,
        startSupportSession,
        exitSupportSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

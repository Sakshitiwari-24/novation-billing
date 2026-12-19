import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Wrench, Lock, Mail, Building2 } from "lucide-react";
import { useAuth } from "@/store/auth";
import { api } from "@/lib/api";
import { INDIAN_STATES } from "@/lib/format";
import { Button, Input, PasswordInput, Select, Card, Dialog } from "@/components/ui";

export function LoginPage() {
  const { login, registerFirm } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"LOGIN" | "REGISTER">("LOGIN");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const [reg, setReg] = useState({
    firmName: "",
    gstin: "",
    phone: "",
    firmEmail: "",
    address: "",
    city: "",
    state: "",
    stateCode: "",
    pincode: "",
    adminName: "",
    adminEmail: "",
    password: "",
  });

  const [forgotOpen, setForgotOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetPhone, setResetPhone] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [resetMsg, setResetMsg] = useState("");
  const [resetError, setResetError] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [needs2FA, setNeeds2FA] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await login(email, password, needs2FA ? totpCode : undefined);
      navigate("/");
    } catch (err: any) {
      const msg = err.message || "Login failed";
      if (msg.toLowerCase().includes("2fa") || msg.toLowerCase().includes("authenticator")) {
        setNeeds2FA(true);
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterFirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      await registerFirm(reg);
      navigate("/");
    } catch (err: any) {
      setError(err.message || "Firm registration failed");
    } finally {
      setLoading(false);
    }
  };

  const handleGenerateReset = async () => {
    setResetMsg("");
    setResetError("");
    try {
      const res = await api<{ message: string; resetToken?: string }>("/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ email: resetEmail, phone: resetPhone }),
      });
      setResetMsg(res.message);
      if (res.resetToken) setResetToken(res.resetToken);
    } catch (err: any) {
      setResetError(err.message || "Verification failed");
    }
  };

  const handleCompleteReset = async () => {
    setResetError("");
    setResetMsg("");
    try {
      const res = await api<{ message: string }>("/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({ token: resetToken, newPassword }),
      });
      setResetMsg(res.message);
      setTimeout(() => {
        setForgotOpen(false);
        setResetToken("");
        setNewPassword("");
        setResetPhone("");
        setResetMsg("");
      }, 1200);
    } catch (err: any) {
      setResetError(err.message || "Failed to reset password");
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-slate-950 p-4">
      <div className="pointer-events-none absolute -top-40 -left-40 h-96 w-96 rounded-full bg-indigo-600/25 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-40 -right-40 h-96 w-96 rounded-full bg-violet-600/20 blur-3xl" />
      <Card className={`relative z-10 w-full ${mode === "REGISTER" ? "max-w-2xl" : "max-w-md"} p-6 sm:p-8 shadow-2xl border-white/15 bg-white/95 backdrop-blur-md`}>
        <div className="mb-5 flex flex-col items-center text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-lg shadow-indigo-500/30">
            <Wrench className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">NovationBilling</h1>
          <p className="text-xs text-slate-500 mt-1">
            Multi-Firm Hardware &amp; Sanitaryware Billing &amp; Inventory Suite
          </p>
        </div>

        {/* Mode Switch */}
        <div className="mb-5 grid grid-cols-2 rounded-lg bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => {
              setMode("LOGIN");
              setError("");
            }}
            className={`rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              mode === "LOGIN" ? "bg-white text-slate-900 shadow-xs" : "text-slate-500"
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("REGISTER");
              setError("");
            }}
            className={`rounded-md py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              mode === "REGISTER" ? "bg-white text-indigo-700 shadow-xs" : "text-slate-500"
            }`}
          >
            Register Your Firm
          </button>
        </div>

        {error && (
          <div className="mb-4 rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        {mode === "LOGIN" ? (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Email</label>
              <div className="relative">
                <Mail className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <Input
                  type="email"
                  className="pl-9"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Password</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-2.5 z-10 h-4 w-4 text-slate-400" />
                <PasswordInput
                  className="pl-9"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
            </div>

            {needs2FA && (
              <div>
                <label className="mb-1 block text-xs font-medium text-indigo-700">
                  Super Admin 2FA Authenticator Code
                </label>
                <Input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="Enter 6-digit TOTP code"
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  required
                />
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setForgotOpen(true)}
                className="text-xs font-medium text-indigo-600 hover:underline cursor-pointer"
              >
                Forgot Password?
              </button>
            </div>

            <Button type="submit" className="w-full" size="lg" disabled={loading}>
              {loading ? "Signing in..." : "Sign In"}
            </Button>
          </form>
        ) : (
          <form onSubmit={handleRegisterFirm} className="space-y-4 text-xs">
            <div className="rounded-lg bg-indigo-50/70 border border-indigo-100 p-3 flex items-center gap-2 text-indigo-800">
              <Building2 className="h-4 w-4 shrink-0" />
              <span>
                Register your firm and admin account to get your own isolated billing, inventory,
                and GST workspace.
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium text-slate-700">Firm / Shop Name *</label>
                <Input
                  placeholder="e.g. Metro Hardware & Sanitary"
                  value={reg.firmName}
                  onChange={(e) => setReg({ ...reg, firmName: e.target.value })}
                  required
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">GSTIN (Optional)</label>
                <Input
                  placeholder="15-character GSTIN (e.g. 23AABCU9603R1ZM)"
                  maxLength={15}
                  value={reg.gstin}
                  onChange={(e) => setReg({ ...reg, gstin: e.target.value.toUpperCase() })}
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">Business Phone *</label>
                <Input
                  placeholder="+91 98XXXXXXXX"
                  value={reg.phone}
                  onChange={(e) => setReg({ ...reg, phone: e.target.value })}
                  required
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">Business Email</label>
                <Input
                  type="email"
                  placeholder="billing@yourfirm.in"
                  value={reg.firmEmail}
                  onChange={(e) => setReg({ ...reg, firmEmail: e.target.value })}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block font-medium text-slate-700">Shop Address *</label>
                <Input
                  placeholder="Street, Market, Industrial Area"
                  value={reg.address}
                  onChange={(e) => setReg({ ...reg, address: e.target.value })}
                  required
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">City *</label>
                <Input
                  placeholder="City"
                  value={reg.city}
                  onChange={(e) => setReg({ ...reg, city: e.target.value })}
                  required
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block font-medium text-slate-700">State *</label>
                  <Select
                    value={reg.stateCode}
                    onChange={(e) => {
                      const st = INDIAN_STATES.find((s) => s.code === e.target.value);
                      setReg({
                        ...reg,
                        stateCode: e.target.value,
                        state: st?.name || "",
                      });
                    }}
                    required
                  >
                    <option value="">Select State</option>
                    {INDIAN_STATES.map((s) => (
                      <option key={s.code} value={s.code}>
                        {s.name} ({s.code})
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <label className="mb-1 block font-medium text-slate-700">Pincode *</label>
                  <Input
                    placeholder="411001"
                    value={reg.pincode}
                    onChange={(e) => setReg({ ...reg, pincode: e.target.value })}
                    required
                  />
                </div>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block font-medium text-slate-700">Admin Name *</label>
                <Input
                  placeholder="Owner / Admin Name"
                  value={reg.adminName}
                  onChange={(e) => setReg({ ...reg, adminName: e.target.value })}
                  required
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">Admin Login Email *</label>
                <Input
                  type="email"
                  placeholder="admin@yourfirm.in"
                  value={reg.adminEmail}
                  onChange={(e) => setReg({ ...reg, adminEmail: e.target.value })}
                  required
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-slate-700">Password *</label>
                <PasswordInput
                  showStrength
                  placeholder="Min 8 chars, A-Z, a-z, 0-9/symbol"
                  value={reg.password}
                  onChange={(e) => setReg({ ...reg, password: e.target.value })}
                  required
                />
              </div>
            </div>

            <Button type="submit" className="w-full" size="lg" disabled={loading}>
              {loading ? "Creating Firm..." : "Register Firm & Start Operating"}
            </Button>
          </form>
        )}
      </Card>

      <Dialog open={forgotOpen} onClose={() => setForgotOpen(false)} title="Reset Password">
        <div className="space-y-3">
          <p className="text-xs text-slate-600">
            Verify your account email and registered business phone number to reset your password.
          </p>
          <Input
            type="email"
            placeholder="Registered Email Address *"
            value={resetEmail}
            onChange={(e) => setResetEmail(e.target.value)}
          />
          <div className="flex gap-2">
            <Input
              placeholder="Registered Business Phone *"
              value={resetPhone}
              onChange={(e) => setResetPhone(e.target.value)}
            />
            <Button type="button" onClick={handleGenerateReset}>
              Verify
            </Button>
          </div>
          {resetError && (
            <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              {resetError}
            </p>
          )}
          {resetMsg && (
            <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700">
              {resetMsg}
            </p>
          )}
          {resetToken && (
            <div className="space-y-2 border-t border-slate-200 pt-3">
              <label className="block text-xs font-medium text-slate-600">New Password *</label>
              <PasswordInput
                showStrength
                placeholder="Min 8 chars, A-Z, a-z, 0-9/symbol"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
              <Button type="button" className="w-full" onClick={handleCompleteReset}>
                Reset Password
              </Button>
            </div>
          )}
        </div>
      </Dialog>
    </div>
  );
}

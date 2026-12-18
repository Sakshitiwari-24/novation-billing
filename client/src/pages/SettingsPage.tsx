import React, { useEffect, useState } from "react";
import { Plus, ShieldAlert, Upload, Trash2, Building2, Landmark, BarChart3 } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import { api, readApiCache } from "@/lib/api";
import { useAuth } from "@/store/auth";
import { formatDate, formatDateTime, formatINR, INDIAN_STATES } from "@/lib/format";
import { compressImageFile } from "@/lib/imageUpload";
import { Button, Input, PasswordInput, Select, Card, Badge, Dialog, DataTable } from "@/components/ui";

function ImageUploadBox({
  label,
  value,
  onChange,
  disabled,
  hint,
}: {
  label: string;
  value?: string | null;
  onChange: (val: string | null) => void;
  disabled?: boolean;
  hint?: string;
}) {
  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file, 600);
      onChange(dataUrl);
    } catch (err: any) {
      alert(err?.message || "Failed to process image.");
    }
  };

  return (
    <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/70 p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-700">{label}</span>
        {value && !disabled && (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-600 hover:underline cursor-pointer"
          >
            <Trash2 className="h-3 w-3" /> Remove
          </button>
        )}
      </div>

      {value ? (
        <div className="mb-2 flex h-24 items-center justify-center rounded border border-slate-200 bg-white p-2">
          <img src={value} alt={label} className="max-h-20 max-w-full object-contain" />
        </div>
      ) : (
        <div className="mb-2 flex h-24 items-center justify-center rounded border border-slate-200 bg-white text-[11px] text-slate-400">
          No image uploaded
        </div>
      )}

      {!disabled && (
        <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer">
          <Upload className="h-3.5 w-3.5" />
          {value ? "Change Image" : "Upload Image"}
          <input type="file" accept="image/*" className="hidden" onChange={handleFile} />
        </label>
      )}
      {hint && <p className="mt-1.5 text-[10px] text-slate-400">{hint}</p>}
    </div>
  );
}

export function SettingsPage() {
  const { user, shop, refreshShop } = useAuth();
  const [tab, setTab] = useState<"SHOP" | "BANK" | "ACCOUNT_DASHBOARD" | "USERS" | "AUDIT" | "PASSWORD">(
    "SHOP"
  );

  const [shopForm, setShopForm] = useState<any>(shop || {});
  const [shopSaved, setShopSaved] = useState("");

  const [users, setUsers] = useState<any[]>([]);
  const [userModal, setUserModal] = useState(false);
  const [newUser, setNewUser] = useState({
    name: "",
    email: "",
    password: "",
    role: "CASHIER",
  });

  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [accDash, setAccDash] = useState<any>(() => readApiCache("/accounts/dashboard"));
  const [accLoading, setAccLoading] = useState(false);
  const [pwForm, setPwForm] = useState({ currentPassword: "", newPassword: "" });
  const [pwMsg, setPwMsg] = useState("");

  useEffect(() => {
    if (shop) setShopForm(shop);
  }, [shop]);

  useEffect(() => {
    if (tab === "USERS" && user?.role === "ADMIN") {
      api<{ users: any[] }>("/admin/users").then((r) => setUsers(r.users));
    } else if (tab === "AUDIT" && user?.role !== "CASHIER") {
      api<{ logs: any[] }>("/admin/audit-logs").then((r) => setAuditLogs(r.logs));
    } else if (tab === "ACCOUNT_DASHBOARD") {
      const cached = readApiCache("/accounts/dashboard");
      if (cached) setAccDash(cached);
      else setAccLoading(true);
      api("/accounts/dashboard")
        .then((res) => setAccDash(res))
        .finally(() => setAccLoading(false));
    }
  }, [tab, user?.role]);

  const saveShop = async (e: React.FormEvent) => {
    e.preventDefault();
    setShopSaved("");
    await api("/admin/shop", { method: "PUT", body: JSON.stringify(shopForm) });
    await refreshShop();
    setShopSaved("Organization settings saved successfully!");
  };

  const createUser = async (e: React.FormEvent) => {
    e.preventDefault();
    await api("/admin/users", { method: "POST", body: JSON.stringify(newUser) });
    setUserModal(false);
    setNewUser({ name: "", email: "", password: "", role: "CASHIER" });
    const r = await api<{ users: any[] }>("/admin/users");
    setUsers(r.users);
  };

  const toggleUser = async (u: any) => {
    await api(`/admin/users/${u.id}`, {
      method: "PUT",
      body: JSON.stringify({ isActive: !u.isActive }),
    });
    const r = await api<{ users: any[] }>("/admin/users");
    setUsers(r.users);
  };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg("");
    try {
      const res = await api<{ message: string }>("/auth/change-password", {
        method: "POST",
        body: JSON.stringify(pwForm),
      });
      setPwMsg(res.message);
      setPwForm({ currentPassword: "", newPassword: "" });
    } catch (err: any) {
      setPwMsg(err.message);
    }
  };

  const isAdmin = user?.role === "ADMIN";

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Organization Settings</h2>
        <p className="text-xs text-slate-500">
          Manage shop profile, logo, digital signature, bank &amp; UPI QR, customers, users, and audit logs
        </p>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" variant={tab === "SHOP" ? "primary" : "outline"} onClick={() => setTab("SHOP")}>
          <Building2 className="h-3.5 w-3.5" /> Shop Profile &amp; Branding
        </Button>
        <Button size="sm" variant={tab === "BANK" ? "primary" : "outline"} onClick={() => setTab("BANK")}>
          <Landmark className="h-3.5 w-3.5" /> Bank &amp; UPI / QR
        </Button>
        <Button
          size="sm"
          variant={tab === "ACCOUNT_DASHBOARD" ? "primary" : "outline"}
          onClick={() => setTab("ACCOUNT_DASHBOARD")}
        >
          <BarChart3 className="h-3.5 w-3.5" /> Account Dashboard
        </Button>
        {isAdmin && (
          <Button size="sm" variant={tab === "USERS" ? "primary" : "outline"} onClick={() => setTab("USERS")}>
            Users &amp; Roles
          </Button>
        )}
        {user?.role !== "CASHIER" && (
          <Button size="sm" variant={tab === "AUDIT" ? "primary" : "outline"} onClick={() => setTab("AUDIT")}>
            <ShieldAlert className="h-3.5 w-3.5" /> Audit Log
          </Button>
        )}
        <Button
          size="sm"
          variant={tab === "PASSWORD" ? "primary" : "outline"}
          onClick={() => setTab("PASSWORD")}
        >
          Change Password
        </Button>
      </div>

      {tab === "SHOP" && (
        <Card className="p-5 max-w-4xl">
          <form onSubmit={saveShop} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <ImageUploadBox
                label="Shop Profile Logo"
                value={shopForm.logoUrl}
                onChange={(val) => setShopForm({ ...shopForm, logoUrl: val })}
                disabled={!isAdmin}
                hint="Displayed on A4/A5 Tax Invoices and Quotations."
              />
              <ImageUploadBox
                label="Digital Signature (Authorized Signatory)"
                value={shopForm.signatureUrl}
                onChange={(val) => setShopForm({ ...shopForm, signatureUrl: val })}
                disabled={!isAdmin}
                hint="Displayed above Authorized Signatory on printed invoices."
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-medium">Shop / Organization Name</label>
                <Input
                  placeholder="Enter shop / trade name"
                  value={shopForm.name || ""}
                  onChange={(e) => setShopForm({ ...shopForm, name: e.target.value })}
                  disabled={!isAdmin}
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">
                  Legal Name{" "}
                  <span className="font-normal text-slate-400">(Account Holder / Registered Name)</span>
                </label>
                <Input
                  placeholder="Enter legal / account holder name (if different from shop name)"
                  value={shopForm.legalName || ""}
                  onChange={(e) => setShopForm({ ...shopForm, legalName: e.target.value })}
                  disabled={!isAdmin}
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">GSTIN</label>
                <Input
                  value={shopForm.gstin || ""}
                  onChange={(e) => setShopForm({ ...shopForm, gstin: e.target.value.toUpperCase() })}
                  disabled={!isAdmin}
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">Phone</label>
                <Input
                  value={shopForm.phone || ""}
                  onChange={(e) => setShopForm({ ...shopForm, phone: e.target.value })}
                  disabled={!isAdmin}
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">Email</label>
                <Input
                  value={shopForm.email || ""}
                  onChange={(e) => setShopForm({ ...shopForm, email: e.target.value })}
                  disabled={!isAdmin}
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">State</label>
                <Select
                  value={shopForm.stateCode || "27"}
                  disabled={!isAdmin}
                  onChange={(e) => {
                    const st = INDIAN_STATES.find((s) => s.code === e.target.value);
                    setShopForm({
                      ...shopForm,
                      stateCode: e.target.value,
                      state: st?.name || "Maharashtra",
                    });
                  }}
                >
                  {INDIAN_STATES.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="mb-1 block font-medium">Invoice Prefix (e.g. NI or INV)</label>
                <Input
                  value={shopForm.invoicePrefix ?? ""}
                  onChange={(e) => setShopForm({ ...shopForm, invoicePrefix: e.target.value.toUpperCase() })}
                  disabled={!isAdmin}
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">Payment Receipt Prefix (e.g. RCP)</label>
                <Input
                  value={shopForm.receiptPrefix ?? ""}
                  onChange={(e) => setShopForm({ ...shopForm, receiptPrefix: e.target.value.toUpperCase() })}
                  disabled={!isAdmin}
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">Delivery Challan Prefix (e.g. DC)</label>
                <Input
                  value={shopForm.challanPrefix ?? ""}
                  onChange={(e) => setShopForm({ ...shopForm, challanPrefix: e.target.value.toUpperCase() })}
                  disabled={!isAdmin}
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">Credit Note Prefix (e.g. CN)</label>
                <Input
                  value={shopForm.creditNotePrefix ?? ""}
                  onChange={(e) => setShopForm({ ...shopForm, creditNotePrefix: e.target.value.toUpperCase() })}
                  disabled={!isAdmin}
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">Purchase Bill Prefix (e.g. PUR)</label>
                <Input
                  value={shopForm.purchasePrefix ?? ""}
                  onChange={(e) => setShopForm({ ...shopForm, purchasePrefix: e.target.value.toUpperCase() })}
                  disabled={!isAdmin}
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">Purchase Order Prefix (e.g. PO)</label>
                <Input
                  value={shopForm.poPrefix ?? ""}
                  onChange={(e) => setShopForm({ ...shopForm, poPrefix: e.target.value.toUpperCase() })}
                  disabled={!isAdmin}
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">Debit Note Prefix (e.g. DN)</label>
                <Input
                  value={shopForm.debitNotePrefix ?? ""}
                  onChange={(e) => setShopForm({ ...shopForm, debitNotePrefix: e.target.value.toUpperCase() })}
                  disabled={!isAdmin}
                />
              </div>
              <div>
                <label className="mb-1 block font-medium">Quotation Prefix (e.g. QUO)</label>
                <Input
                  value={shopForm.quotationPrefix ?? ""}
                  onChange={(e) => setShopForm({ ...shopForm, quotationPrefix: e.target.value.toUpperCase() })}
                  disabled={!isAdmin}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block font-medium">Address</label>
                <Input
                  value={shopForm.address || ""}
                  onChange={(e) => setShopForm({ ...shopForm, address: e.target.value })}
                  disabled={!isAdmin}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block font-medium">Default Invoice Terms &amp; Conditions</label>
                <textarea
                  rows={3}
                  disabled={!isAdmin}
                  value={shopForm.invoiceTerms || ""}
                  onChange={(e) => setShopForm({ ...shopForm, invoiceTerms: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none disabled:bg-slate-100"
                />
              </div>
            </div>
            {shopSaved && <p className="text-emerald-600 font-medium">{shopSaved}</p>}
            {isAdmin && <Button type="submit">Save Shop Profile</Button>}
          </form>
        </Card>
      )}

      {tab === "BANK" && (
        <Card className="p-5 max-w-4xl">
          <form onSubmit={saveShop} className="space-y-4 text-xs">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-3">
                <div>
                  <label className="mb-1 block font-medium">Bank Name</label>
                  <Input
                    value={shopForm.bankName || ""}
                    onChange={(e) => setShopForm({ ...shopForm, bankName: e.target.value })}
                    disabled={!isAdmin}
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium">Branch Name</label>
                  <Input
                    value={shopForm.branchName || ""}
                    onChange={(e) => setShopForm({ ...shopForm, branchName: e.target.value })}
                    disabled={!isAdmin}
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium">Account Number</label>
                  <Input
                    value={shopForm.accountNumber || ""}
                    onChange={(e) => setShopForm({ ...shopForm, accountNumber: e.target.value })}
                    disabled={!isAdmin}
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium">IFSC Code</label>
                  <Input
                    value={shopForm.ifscCode || ""}
                    onChange={(e) => setShopForm({ ...shopForm, ifscCode: e.target.value.toUpperCase() })}
                    disabled={!isAdmin}
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium">UPI ID (VPA)</label>
                  <Input
                    placeholder="e.g. business@hdfcbank"
                    value={shopForm.upiId || ""}
                    onChange={(e) => setShopForm({ ...shopForm, upiId: e.target.value })}
                    disabled={!isAdmin}
                  />
                </div>
              </div>

              <div className="space-y-3">
                <ImageUploadBox
                  label="Upload Custom UPI / QR Code Image"
                  value={shopForm.upiQrUrl}
                  onChange={(val) => setShopForm({ ...shopForm, upiQrUrl: val })}
                  disabled={!isAdmin}
                  hint="If not uploaded, a dynamic UPI QR code is auto-generated from your UPI ID on every invoice."
                />
                {!shopForm.upiQrUrl && shopForm.upiId && (
                  <div className="flex flex-col items-center rounded-lg border border-slate-200 bg-white p-3">
                    <p className="mb-2 text-[11px] font-semibold text-slate-600">
                      Auto-Generated UPI QR Preview
                    </p>
                    <QRCodeSVG
                      value={`upi://pay?pa=${encodeURIComponent(shopForm.upiId)}&pn=${encodeURIComponent(shopForm.name || "NovationBilling")}&cu=INR`}
                      size={96}
                    />
                    <p className="mt-1 text-[11px] text-slate-500">{shopForm.upiId}</p>
                  </div>
                )}
              </div>
            </div>

            {shopSaved && <p className="text-emerald-600 font-medium">{shopSaved}</p>}
            {isAdmin && <Button type="submit">Save Bank &amp; UPI Details</Button>}
          </form>
        </Card>
      )}

      {tab === "ACCOUNT_DASHBOARD" && (
        <div className="space-y-4">
          {accLoading && !accDash ? (
            <Card className="p-6 text-center text-xs text-slate-500">
              Loading Account Dashboard...
            </Card>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <Card className="p-4">
                  <p className="text-xs text-slate-500">Cash Balance</p>
                  <p className="mt-1 text-lg font-bold text-slate-900">
                    {formatINR(accDash?.summary?.cashBalance || 0)}
                  </p>
                </Card>
                <Card className="p-4">
                  <p className="text-xs text-slate-500">Bank / UPI Balance</p>
                  <p className="mt-1 text-lg font-bold text-indigo-700">
                    {formatINR(accDash?.summary?.bankBalance || 0)}
                  </p>
                </Card>
                <Card className="p-4">
                  <p className="text-xs text-slate-500">Customer Receivables</p>
                  <p className="mt-1 text-lg font-bold text-emerald-700">
                    {formatINR(accDash?.summary?.totalReceivables || 0)}
                  </p>
                </Card>
                <Card className="p-4">
                  <p className="text-xs text-slate-500">Vendor Payables</p>
                  <p className="mt-1 text-lg font-bold text-rose-600">
                    {formatINR(accDash?.summary?.totalPayables || 0)}
                  </p>
                </Card>
                <Card className="p-4">
                  <p className="text-xs text-slate-500">7-Month Expenses</p>
                  <p className="mt-1 text-lg font-bold text-amber-700">
                    {formatINR(accDash?.summary?.totalExpenses || 0)}
                  </p>
                </Card>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                <Card className="p-4 lg:col-span-6">
                  <h3 className="mb-3 text-sm font-bold text-slate-800">
                    Purchase, Sales &amp; Expense Bar Chart
                  </h3>
                  <div className="h-72 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={accDash?.monthlySeries || []}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip formatter={(val: any) => formatINR(Number(val || 0))} />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Bar dataKey="purchase" name="Purchase" fill="#e11d48" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="sales" name="Sales" fill="#0891b2" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="expense" name="Expense" fill="#16a34a" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </Card>

                <Card className="p-4 lg:col-span-6">
                  <h3 className="mb-3 text-sm font-bold uppercase tracking-wide text-slate-800">
                    Recent Sales Invoices
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500">
                        <tr>
                          <th className="py-2 pr-2">Sl.No</th>
                          <th className="py-2 pr-2">Date</th>
                          <th className="py-2 pr-2">Invoice ID</th>
                          <th className="py-2 pr-2">Customer</th>
                          <th className="py-2 pr-2 text-right">Total</th>
                          <th className="py-2 pr-2">Status</th>
                          <th className="py-2">Created by</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(accDash?.recentInvoices || []).map((inv: any, idx: number) => (
                          <tr key={inv.id}>
                            <td className="py-2 pr-2 text-slate-500">{idx + 1}</td>
                            <td className="py-2 pr-2 whitespace-nowrap">{formatDate(inv.invoiceDate)}</td>
                            <td className="py-2 pr-2 font-semibold text-slate-900">{inv.invoiceNumber}</td>
                            <td className="py-2 pr-2">{inv.customerName}</td>
                            <td className="py-2 pr-2 text-right font-medium">{formatINR(inv.totalAmount)}</td>
                            <td className="py-2 pr-2">
                              <Badge
                                variant={
                                  inv.status === "PAID"
                                    ? "success"
                                    : inv.status === "PARTIAL"
                                      ? "info"
                                      : "warning"
                                }
                              >
                                {inv.status}
                              </Badge>
                            </td>
                            <td className="py-2 text-slate-600">{inv.createdBy?.name || "Admin"}</td>
                          </tr>
                        ))}
                        {(!accDash?.recentInvoices || accDash.recentInvoices.length === 0) && (
                          <tr>
                            <td colSpan={7} className="py-6 text-center text-slate-400">
                              No sales invoices yet.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </Card>
              </div>
            </>
          )}
        </div>
      )}

      {tab === "USERS" && isAdmin && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <Button size="sm" onClick={() => setUserModal(true)}>
              <Plus className="h-4 w-4" /> Create User
            </Button>
          </div>
          <DataTable
            data={users}
            columns={[
              { accessorKey: "name", header: "Name" },
              { accessorKey: "email", header: "Email" },
              {
                accessorKey: "role",
                header: "Role",
                cell: ({ row }) => <Badge variant="info">{row.original.role}</Badge>,
              },
              {
                accessorKey: "isActive",
                header: "Status",
                cell: ({ row }) => (
                  <Badge variant={row.original.isActive ? "success" : "danger"}>
                    {row.original.isActive ? "Active" : "Disabled"}
                  </Badge>
                ),
              },
              {
                id: "actions",
                header: "Actions",
                cell: ({ row }) => (
                  <Button size="sm" variant="outline" onClick={() => toggleUser(row.original)}>
                    {row.original.isActive ? "Disable" : "Enable"}
                  </Button>
                ),
              },
            ]}
          />
          <Dialog open={userModal} onClose={() => setUserModal(false)} title="New Staff User">
            <form onSubmit={createUser} className="space-y-3 text-xs">
              <Input
                placeholder="Full Name *"
                value={newUser.name}
                onChange={(e) => setNewUser({ ...newUser, name: e.target.value })}
                required
              />
              <Input
                type="email"
                placeholder="Email *"
                value={newUser.email}
                onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
                required
              />
              <PasswordInput
                showStrength
                placeholder="Password (min 8 chars, A-Z, a-z, 0-9/symbol) *"
                value={newUser.password}
                onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                required
              />
              <Select
                value={newUser.role}
                onChange={(e) => setNewUser({ ...newUser, role: e.target.value })}
              >
                <option value="CASHIER">Cashier (Billing &amp; Receipts)</option>
                <option value="MANAGER">Manager (Sales, Purchase, Reports)</option>
                <option value="ACCOUNTANT">Accountant (Read-Only Reports &amp; Accounts)</option>
                <option value="ADMIN">Admin (Full Access)</option>
              </Select>
              <Button type="submit" className="w-full">
                Create User
              </Button>
            </form>
          </Dialog>
        </div>
      )}

      {tab === "AUDIT" && (
        <DataTable
          data={auditLogs}
          columns={[
            { accessorKey: "createdAt", header: "Timestamp", cell: ({ row }) => formatDateTime(row.original.createdAt) },
            { accessorKey: "userName", header: "User" },
            {
              accessorKey: "action",
              header: "Action",
              cell: ({ row }) => <Badge variant="warning">{row.original.action}</Badge>,
            },
            { accessorKey: "entity", header: "Entity" },
            {
              accessorKey: "details",
              header: "Details",
              cell: ({ row }) => (
                <span className="text-[11px] font-mono text-slate-500">
                  {row.original.details || "-"}
                </span>
              ),
            },
          ]}
        />
      )}

      {tab === "PASSWORD" && (
        <Card className="p-5 max-w-md">
          <form onSubmit={changePassword} className="space-y-3 text-xs">
            <PasswordInput
              placeholder="Current Password"
              value={pwForm.currentPassword}
              onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
              required
            />
            <PasswordInput
              showStrength
              placeholder="New Password (min 8 chars, A-Z, a-z, 0-9/symbol)"
              value={pwForm.newPassword}
              onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
              required
            />
            {pwMsg && <p className="font-medium text-indigo-700">{pwMsg}</p>}
            <Button type="submit">Update Password</Button>
          </form>
        </Card>
      )}
    </div>
  );
}

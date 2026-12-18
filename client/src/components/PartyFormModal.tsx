import React, { useEffect, useState } from "react";
import { X, Save, ClipboardList, Info, ImagePlus, Trash2, Truck } from "lucide-react";
import { api } from "@/lib/api";
import { INDIAN_STATES } from "@/lib/format";
import { compressImageFile } from "@/lib/imageUpload";
import { Input, Select } from "@/components/ui";
import {
  EMPTY_TRANSPORT_DETAILS,
  extractTransportDetails,
  TransportDetailsData,
  TransportDetailsSection,
} from "@/components/TransportDetailsSection";

export type CompanyTypeOption = "CUSTOMER" | "VENDOR" | "BOTH";

interface PartyFormModalProps {
  open: boolean;
  onClose: () => void;
  defaultCompanyType: CompanyTypeOption;
  editingRecord?: any | null;
  onSaved: (createdCustomer?: any) => void;
}

export function PartyFormModal({
  open,
  onClose,
  defaultCompanyType,
  editingRecord,
  onSaved,
}: PartyFormModalProps) {
  const [companyType, setCompanyType] = useState<CompanyTypeOption | "">("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    gstin: "",
    name: "",
    contactPerson: "",
    phone: "",
    email: "",
    registrationType: "Unregistered",
    pan: "",
    address1: "",
    address2: "",
    landmark: "",
    city: "",
    country: "India",
    state: "",
    stateCode: "",
    pincode: "",
    customerType: "",
    imageUrl: null as string | null,
    creditLimit: 0,
    openingBalance: 0,
  });
  const [transport, setTransport] = useState<TransportDetailsData>({ ...EMPTY_TRANSPORT_DETAILS });

  useEffect(() => {
    if (!open) return;
    setError("");
    setCompanyType(editingRecord ? defaultCompanyType : "");
    if (editingRecord) {
      const parts = String(editingRecord.address || "").split("\n");
      setForm({
        gstin: editingRecord.gstin || "",
        name: editingRecord.name || "",
        contactPerson: editingRecord.contactPerson || "",
        phone: editingRecord.phone || "",
        email: editingRecord.email || "",
        registrationType: editingRecord.registrationType || "",
        pan: editingRecord.pan || "",
        address1: parts[0] || "",
        address2: parts[1] || "",
        landmark: editingRecord.landmark || "",
        city: editingRecord.city || "",
        country: editingRecord.country || "",
        state: editingRecord.state || "",
        stateCode: editingRecord.stateCode || "",
        pincode: editingRecord.pincode || "",
        customerType: editingRecord.customerType || "",
        imageUrl: editingRecord.imageUrl || null,
        creditLimit: editingRecord.creditLimit || 0,
        openingBalance: editingRecord.openingBalance || 0,
      });
      setTransport(extractTransportDetails(editingRecord));
    } else {
      setForm({
        gstin: "",
        name: "",
        contactPerson: "",
        phone: "",
        email: "",
        registrationType: "",
        pan: "",
        address1: "",
        address2: "",
        landmark: "",
        city: "",
        country: "",
        state: "",
        stateCode: "",
        pincode: "",
        customerType: "",
        imageUrl: null,
        creditLimit: 0,
        openingBalance: 0,
      });
      setTransport({ ...EMPTY_TRANSPORT_DETAILS });
    }
  }, [open, editingRecord, defaultCompanyType]);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 600);
      setForm((prev) => ({ ...prev, imageUrl: compressed }));
    } catch (err: any) {
      setError(err?.message || "Failed to upload image.");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRecord && !companyType) {
      setError("Please select a Company Type.");
      return;
    }
    if (!form.stateCode) {
      setError("Please select a State.");
      return;
    }
    setError("");
    setSaving(true);
    try {
      const combinedAddress = [form.address1.trim(), form.address2.trim()]
        .filter(Boolean)
        .join("\n");

      const common = {
        name: form.name,
        contactPerson: form.contactPerson,
        phone: form.phone,
        email: form.email,
        registrationType: form.registrationType || "Unregistered",
        pan: form.pan,
        address: combinedAddress,
        landmark: form.landmark,
        city: form.city,
        country: form.country || "India",
        state: form.state,
        stateCode: form.stateCode,
        pincode: form.pincode,
        gstin: form.gstin,
        imageUrl: form.imageUrl || null,
        openingBalance: Number(form.openingBalance || 0),
        transportDelivery: transport.transportDelivery || null,
        transportName: transport.transportName.trim() || null,
        transportPerson: transport.transportPerson.trim() || null,
        transportPhone: transport.transportPhone.trim() || null,
        transportId: transport.transportId.trim() || null,
        vehicleNumber: transport.vehicleNumber.trim() || null,
        transportDocNo: transport.transportDocNo.trim() || null,
        transportDocDate: transport.transportDocDate || null,
        ewayDistance: transport.ewayDistance ? Number(transport.ewayDistance) : null,
      };

      let savedCustomer: any = null;

      if (editingRecord) {
        if (defaultCompanyType === "VENDOR") {
          await api(`/vendors/${editingRecord.id}`, {
            method: "PUT",
            body: JSON.stringify(common),
          });
        } else {
          const r = await api<{ customer: any }>(`/customers/${editingRecord.id}`, {
            method: "PUT",
            body: JSON.stringify({
              ...common,
              customerType: form.customerType || "RETAIL",
              creditLimit: Number(form.creditLimit || 0),
            }),
          });
          savedCustomer = r.customer;
        }
      } else {
        if (companyType === "CUSTOMER" || companyType === "BOTH") {
          const r = await api<{ customer: any }>("/customers", {
            method: "POST",
            body: JSON.stringify({
              ...common,
              customerType: form.customerType || "RETAIL",
              creditLimit: Number(form.creditLimit || 0),
            }),
          });
          savedCustomer = r.customer;
        }
        if (companyType === "VENDOR" || companyType === "BOTH") {
          await api("/vendors", {
            method: "POST",
            body: JSON.stringify(common),
          });
        }
      }

      onSaved(savedCustomer);
      onClose();
    } catch (err: any) {
      setError(err.message || "Failed to save details");
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-xs no-print">
      <form
        onSubmit={handleSubmit}
        className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl"
      >
        {/* Top Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 className="text-base font-bold text-slate-900">
            {editingRecord ? "Edit Customer / Vendor" : "Add Customer / Vendor"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5 text-sm">
          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}

          {/* Section 1: Customer / Vendor Detail */}
          <div className="space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-200 pb-2 text-sm font-semibold text-slate-800">
              <ClipboardList className="h-4 w-4 text-slate-600" />
              <span>Customer / Vendor Detail</span>
            </div>

            {!editingRecord && (
              <div className="grid grid-cols-12 items-center gap-3">
                <label className="col-span-4 text-xs font-medium text-slate-700">
                  Company Type
                </label>
                <div className="col-span-8 flex flex-wrap items-center gap-5">
                  {(
                    [
                      { id: "CUSTOMER", label: "Customer" },
                      { id: "VENDOR", label: "Vendor" },
                      { id: "BOTH", label: "Customer / Vendor" },
                    ] as const
                  ).map((opt) => (
                    <label
                      key={opt.id}
                      className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer"
                    >
                      <input
                        type="radio"
                        name="companyType"
                        checked={companyType === opt.id}
                        onChange={() => setCompanyType(opt.id)}
                        className="h-4 w-4 accent-emerald-600 cursor-pointer"
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-12 items-center gap-3">
              <label className="col-span-4 text-xs font-medium text-slate-700">
                GSTIN (Optional)
              </label>
              <div className="col-span-8">
                <Input
                  placeholder="GSTIN (Optional)"
                  maxLength={15}
                  value={form.gstin}
                  onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
                />
              </div>
            </div>

            <div className="grid grid-cols-12 items-center gap-3">
              <label className="col-span-4 text-xs font-medium text-slate-700">
                Company Name <span className="text-rose-500">*</span>
              </label>
              <div className="col-span-8">
                <Input
                  placeholder="Company / Firm Name"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-12 items-center gap-3">
              <label className="col-span-4 text-xs font-medium text-slate-700">
                Contact Person
              </label>
              <div className="col-span-8">
                <Input
                  placeholder="Contact Person Name"
                  value={form.contactPerson}
                  onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
                />
              </div>
            </div>

            <div className="grid grid-cols-12 items-center gap-3">
              <label className="col-span-4 text-xs font-medium text-slate-700">
                Contact No <span className="text-rose-500">*</span>
              </label>
              <div className="col-span-8 relative flex items-center">
                <Input
                  placeholder="Phone / Mobile Number"
                  className="pr-9"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  required
                />
                <Info className="absolute right-3 h-4 w-4 text-slate-500" />
              </div>
            </div>

            <div className="grid grid-cols-12 items-center gap-3">
              <label className="col-span-4 text-xs font-medium text-slate-700">Email</label>
              <div className="col-span-8 relative flex items-center">
                <Input
                  type="email"
                  placeholder="Email Address"
                  className="pr-9"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
                <Info className="absolute right-3 h-4 w-4 text-slate-500" />
              </div>
            </div>

            <div className="grid grid-cols-12 items-center gap-3">
              <label className="col-span-4 text-xs font-medium text-slate-700">
                Registration Type
              </label>
              <div className="col-span-8">
                <Select
                  value={form.registrationType}
                  onChange={(e) => setForm({ ...form, registrationType: e.target.value })}
                >
                  <option value="">-- Select Registration Type --</option>
                  <option value="Unregistered">Unregistered</option>
                  <option value="Regular">Regular</option>
                  <option value="Composition">Composition</option>
                  <option value="SEZ">SEZ</option>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-12 items-center gap-3">
              <label className="col-span-4 text-xs font-medium text-slate-700">PAN</label>
              <div className="col-span-8">
                <Input
                  placeholder="10-character PAN"
                  maxLength={10}
                  value={form.pan}
                  onChange={(e) => setForm({ ...form, pan: e.target.value.toUpperCase() })}
                />
              </div>
            </div>
          </div>

          {/* Section 2: Billing Address */}
          <div className="space-y-4 pt-2">
            <div className="flex items-center gap-2 border-b border-slate-200 pb-2 text-sm font-semibold text-slate-800">
              <ClipboardList className="h-4 w-4 text-slate-600" />
              <span>Billing Address</span>
            </div>

            <div className="grid grid-cols-12 items-start gap-3">
              <label className="col-span-4 pt-2 text-xs font-medium text-slate-700">
                Address
              </label>
              <div className="col-span-8 space-y-2.5">
                <Input
                  placeholder="Address Line 1"
                  value={form.address1}
                  onChange={(e) => setForm({ ...form, address1: e.target.value })}
                />
                <Input
                  placeholder="Address Line 2"
                  value={form.address2}
                  onChange={(e) => setForm({ ...form, address2: e.target.value })}
                />
              </div>
            </div>

            <div className="grid grid-cols-12 items-center gap-3">
              <label className="col-span-4 text-xs font-medium text-slate-700">Landmark</label>
              <div className="col-span-8">
                <Input
                  placeholder="Landmark"
                  value={form.landmark}
                  onChange={(e) => setForm({ ...form, landmark: e.target.value })}
                />
              </div>
            </div>

            <div className="grid grid-cols-12 items-center gap-3">
              <label className="col-span-4 text-xs font-medium text-slate-700">
                City <span className="text-rose-500">*</span>
              </label>
              <div className="col-span-8">
                <Input
                  placeholder="City"
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-12 items-center gap-3">
              <label className="col-span-4 text-xs font-medium text-slate-700">
                Country <span className="text-rose-500">*</span>
              </label>
              <div className="col-span-8">
                <Select
                  value={form.country}
                  onChange={(e) => setForm({ ...form, country: e.target.value })}
                  required
                >
                  <option value="">Select Country</option>
                  <option value="India">India</option>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-12 items-center gap-3">
              <label className="col-span-4 text-xs font-medium text-slate-700">
                State <span className="text-rose-500">*</span>
              </label>
              <div className="col-span-8">
                <Select
                  value={form.stateCode}
                  onChange={(e) => {
                    const st = INDIAN_STATES.find((s) => s.code === e.target.value);
                    setForm({
                      ...form,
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
            </div>

            <div className="grid grid-cols-12 items-center gap-3">
              <label className="col-span-4 text-xs font-medium text-slate-700">Pincode</label>
              <div className="col-span-8">
                <Input
                  placeholder="6-digit Pincode"
                  maxLength={6}
                  value={form.pincode}
                  onChange={(e) => setForm({ ...form, pincode: e.target.value })}
                />
              </div>
            </div>

            {(companyType === "CUSTOMER" || companyType === "BOTH") && (
              <div className="grid grid-cols-12 items-center gap-3">
                <label className="col-span-4 text-xs font-medium text-slate-700">
                  Customer Type
                </label>
                <div className="col-span-8">
                  <Select
                    value={form.customerType}
                    onChange={(e) => setForm({ ...form, customerType: e.target.value })}
                  >
                    <option value="">-- Select Customer Type --</option>
                    <option value="RETAIL">Retail</option>
                    <option value="CONTRACTOR">Contractor</option>
                    <option value="WHOLESALE">Wholesale</option>
                  </Select>
                </div>
              </div>
            )}

            {/* Additional Details -> Image Upload */}
            <div className="pt-2 space-y-3">
              <div className="flex items-center gap-2 border-b border-slate-200 pb-2 text-sm font-semibold text-slate-800">
                <ClipboardList className="h-4 w-4 text-slate-600" />
                <span>Additional Details</span>
              </div>
              <div className="grid grid-cols-12 items-start gap-3">
                <label className="col-span-4 pt-2 text-xs font-medium text-slate-700">
                  Images / Logo
                </label>
                <div className="col-span-8">
                  {form.imageUrl ? (
                    <div className="relative h-28 w-28 overflow-hidden rounded-xl border border-slate-200 bg-white p-1">
                      <img
                        src={form.imageUrl}
                        alt="Uploaded"
                        className="h-full w-full rounded-lg object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, imageUrl: null })}
                        className="absolute right-1.5 top-1.5 rounded-full bg-rose-600 p-1 text-white shadow hover:bg-rose-700 cursor-pointer"
                        title="Remove Image"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ) : (
                    <label className="flex h-28 w-28 flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 text-slate-500 hover:border-indigo-400 hover:bg-indigo-50/40 transition-colors cursor-pointer">
                      <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-200/70 text-slate-500">
                        <ImagePlus className="h-4 w-4" />
                      </div>
                      <span className="text-[11px] font-medium">Click To Upload</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={handleImageUpload}
                      />
                    </label>
                  )}
                </div>
              </div>
            </div>

            {/* Transport Details (for E-Way Bill) */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs">
              <div className="mb-3 flex items-center gap-2 border-b border-slate-100 pb-2">
                <Truck className="h-4 w-4 text-indigo-600" />
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Transport Details (E-Way Bill)
                </h4>
              </div>
              <TransportDetailsSection value={transport} onChange={setTransport} />
            </div>
          </div>
        </div>

        {/* Sticky Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-6 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-300 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" /> Close
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-600 disabled:opacity-50 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" /> {saving ? "Saving..." : "Save"}
          </button>
        </div>
      </form>
    </div>
  );
}

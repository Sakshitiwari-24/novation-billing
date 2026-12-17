import React, { useEffect, useState } from "react";
import { Plus, Search, SlidersHorizontal, Barcode, Edit2, AlertTriangle, ImagePlus, Trash2, Upload, Download } from "lucide-react";
import * as XLSX from "xlsx";
import { api } from "@/lib/api";
import { formatINR } from "@/lib/format";
import { compressImageFile } from "@/lib/imageUpload";
import { exportToExcel } from "@/lib/export";
import { Button, Input, Select, Badge, Dialog, DataTable, Card } from "@/components/ui";
import { BarcodePrintModal } from "@/components/print/BarcodePrintModal";
import type { ColumnDef } from "@tanstack/react-table";

const UNITS = ["pcs", "kg", "meter", "feet", "box", "bag", "litre", "set"];

export function InventoryPage() {
  const [tab, setTab] = useState<"ALL" | "LOW" | "DEAD" | "VALUATION">("ALL");
  const [items, setItems] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [brands, setBrands] = useState<any[]>([]);
  const [valuation, setValuation] = useState<{
    totalPurchaseValue: number;
    totalSellingValue: number;
  }>({ totalPurchaseValue: 0, totalSellingValue: 0 });
  const [search, setSearch] = useState("");

  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<any | null>(null);
  const [form, setForm] = useState<any>({
    name: "",
    barcode: "",
    categoryId: "",
    brandId: "",
    hsnCode: "",
    baseUnit: "pcs",
    gstRate: 18,
    purchasePrice: 0,
    sellingPrice: 0,
    wholesalePrice: 0,
    mrp: 0,
    minStock: 5,
    currentStock: 0,
    rackLocation: "",
    imageUrl: null as string | null,
    units: [],
  });

  // Quick-add Category & Brand inline states
  const [addingCat, setAddingCat] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [addingBrand, setAddingBrand] = useState(false);
  const [newBrandName, setNewBrandName] = useState("");

  const [adjustItem, setAdjustItem] = useState<any | null>(null);
  const [adjustForm, setAdjustForm] = useState({
    type: "ADJUSTMENT_IN",
    quantity: 1,
    reason: "",
  });

  const [barcodeItem, setBarcodeItem] = useState<any | null>(null);
  const [importing, setImporting] = useState(false);

  const handleExportInventory = () => {
    const rows = items.map((it) => ({
      Name: it.name,
      Barcode: it.barcode || "",
      Category: it.category?.name || "",
      Brand: it.brand?.name || "",
      "HSN Code": it.hsnCode || "",
      Unit: it.baseUnit || "pcs",
      "GST %": it.gstRate ?? 18,
      "Purchase Price": it.purchasePrice ?? 0,
      "Selling Price": it.sellingPrice ?? 0,
      "Wholesale Price": it.wholesalePrice ?? 0,
      MRP: it.mrp ?? 0,
      "Min Stock": it.minStock ?? 0,
      "Current Stock": it.currentStock ?? 0,
      "Rack Location": it.rackLocation || "",
    }));
    exportToExcel(rows, `Inventory_Items_${new Date().toISOString().slice(0, 10)}`, "Inventory");
  };

  const handleImportInventory = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImporting(true);
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet);
      const mapped = rawRows
        .map((r) => {
          const get = (...keys: string[]) => {
            for (const k of keys) {
              const found = Object.keys(r).find(
                (rk) => rk.trim().toLowerCase() === k.toLowerCase()
              );
              if (found && r[found] !== undefined && r[found] !== null && String(r[found]).trim() !== "") {
                return r[found];
              }
            }
            return undefined;
          };
          const name = String(get("Name", "Product Name", "Item Name", "Item") || "").trim();
          if (!name) return null;
          return {
            name,
            barcode: String(get("Barcode", "Barcode No", "Barcode No.") || "").trim() || null,
            categoryName: String(get("Category", "Category Name") || "").trim(),
            brandName: String(get("Brand", "Brand Name") || "").trim(),
            hsnCode: String(get("HSN Code", "HSN", "HSN/SAC") || "").trim(),
            baseUnit: String(get("Unit", "Base Unit", "UOM") || "pcs").trim(),
            gstRate: Math.min(28, Math.max(0, Number(get("GST %", "GST", "Tax %", "gstRate") ?? 18) || 0)),
            purchasePrice: Math.max(0, Number(get("Purchase Price", "Purchase Rate", "Cost") ?? 0) || 0),
            sellingPrice: Math.max(0, Number(get("Selling Price", "Sale Price", "Rate", "Price") ?? 0) || 0),
            wholesalePrice: Math.max(0, Number(get("Wholesale Price", "Wholesale") ?? 0) || 0),
            mrp: Math.max(0, Number(get("MRP") ?? 0) || 0),
            minStock: Math.max(0, Number(get("Min Stock", "Min Level") ?? 5) || 0),
            currentStock: Math.max(0, Number(get("Current Stock", "Stock", "Opening Stock", "Qty") ?? 0) || 0),
            rackLocation: String(get("Rack Location", "Rack", "Location") || "").trim(),
          };
        })
        .filter(Boolean);

      if (mapped.length === 0) {
        alert("No valid items found in the uploaded file. Ensure a 'Name' column is present.");
        return;
      }
      const res = await api<{ importedCount: number }>("/inventory/items/import", {
        method: "POST",
        body: JSON.stringify({ items: mapped }),
      });
      await load();
      alert(`Successfully imported ${res.importedCount} inventory item(s).`);
    } catch (err: any) {
      alert(err?.message || "Failed to import inventory items.");
    } finally {
      setImporting(false);
    }
  };

  const load = async () => {
    const [catRes, brRes] = await Promise.all([
      api<{ categories: any[] }>("/inventory/categories"),
      api<{ brands: any[] }>("/inventory/brands"),
    ]);
    setCategories(catRes.categories);
    setBrands(brRes.brands);

    if (tab === "ALL") {
      const res = await api<{ items: any[] }>(
        `/inventory/items?search=${encodeURIComponent(search)}`
      );
      setItems(res.items);
    } else if (tab === "LOW") {
      const res = await api<{ items: any[] }>("/inventory/alerts/low-stock");
      setItems(res.items);
    } else if (tab === "DEAD") {
      const res = await api<{ items: any[] }>("/inventory/alerts/dead-stock?days=60");
      setItems(res.items);
    } else {
      const res = await api<any>("/inventory/valuation");
      setItems(res.items);
      setValuation({
        totalPurchaseValue: res.totalPurchaseValue,
        totalSellingValue: res.totalSellingValue,
      });
    }
  };

  useEffect(() => {
    load();
  }, [tab]);

  const openCreate = () => {
    setEditingItem(null);
    setAddingCat(false);
    setAddingBrand(false);
    setForm({
      name: "",
      barcode: "",
      categoryId: "",
      brandId: "",
      hsnCode: "",
      baseUnit: "",
      gstRate: "",
      purchasePrice: "",
      sellingPrice: "",
      wholesalePrice: "",
      mrp: "",
      minStock: "",
      currentStock: "",
      rackLocation: "",
      imageUrl: null,
      units: [],
    });
    setItemModalOpen(true);
  };

  const openEdit = (it: any) => {
    setEditingItem(it);
    setAddingCat(false);
    setAddingBrand(false);
    setForm({
      name: it.name,
      barcode: it.barcode || "",
      categoryId: it.categoryId || "",
      brandId: it.brandId || "",
      hsnCode: it.hsnCode || "",
      baseUnit: it.baseUnit,
      gstRate: it.gstRate,
      purchasePrice: it.purchasePrice,
      sellingPrice: it.sellingPrice,
      wholesalePrice: it.wholesalePrice,
      mrp: it.mrp,
      minStock: it.minStock,
      currentStock: it.currentStock,
      rackLocation: it.rackLocation || "",
      imageUrl: it.imageUrl || null,
      units: it.units || [],
    });
    setItemModalOpen(true);
  };

  const handleQuickAddCategory = async () => {
    if (!newCatName.trim()) return;
    const res = await api<{ category: any }>("/inventory/categories", {
      method: "POST",
      body: JSON.stringify({ name: newCatName.trim() }),
    });
    setCategories((prev) => [...prev, res.category].sort((a, b) => a.name.localeCompare(b.name)));
    setForm((prev: any) => ({ ...prev, categoryId: res.category.id }));
    setNewCatName("");
    setAddingCat(false);
  };

  const handleQuickAddBrand = async () => {
    if (!newBrandName.trim()) return;
    const res = await api<{ brand: any }>("/inventory/brands", {
      method: "POST",
      body: JSON.stringify({ name: newBrandName.trim() }),
    });
    setBrands((prev) => [...prev, res.brand].sort((a, b) => a.name.localeCompare(b.name)));
    setForm((prev: any) => ({ ...prev, brandId: res.brand.id }));
    setNewBrandName("");
    setAddingBrand(false);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      ...form,
      baseUnit: form.baseUnit || "pcs",
      gstRate: Number(form.gstRate || 0),
      purchasePrice: Number(form.purchasePrice || 0),
      sellingPrice: Number(form.sellingPrice || 0),
      wholesalePrice: Number(form.wholesalePrice || 0),
      mrp: Number(form.mrp || 0),
      minStock: Number(form.minStock || 0),
      currentStock: Number(form.currentStock || 0),
      units: (form.units || []).map((u: any) => ({
        unitName: u.unitName,
        conversionFactor: Number(u.conversionFactor),
        sellingPrice: u.sellingPrice ? Number(u.sellingPrice) : null,
      })),
    };
    if (editingItem) {
      await api(`/inventory/items/${editingItem.id}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
    } else {
      await api("/inventory/items", { method: "POST", body: JSON.stringify(payload) });
    }
    setItemModalOpen(false);
    load();
  };

  const handleAdjustStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustItem) return;
    await api(`/inventory/items/${adjustItem.id}/adjust`, {
      method: "POST",
      body: JSON.stringify({
        ...adjustForm,
        quantity: Number(adjustForm.quantity),
      }),
    });
    setAdjustItem(null);
    setAdjustForm({ type: "ADJUSTMENT_IN", quantity: 1, reason: "" });
    load();
  };

  const handleProductImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 600);
      setForm((prev: any) => ({ ...prev, imageUrl: compressed }));
    } catch (err: any) {
      alert(err?.message || "Failed to upload product image.");
    }
  };

  const exclGst = (incl: number, rate: number) => {
    const val = Number(incl || 0);
    return val / (1 + Number(rate || 0) / 100);
  };

  const columns: ColumnDef<any>[] = [
    {
      accessorKey: "name",
      header: "Item Name",
      cell: ({ row }) => (
        <div className="flex items-center gap-2.5">
          {row.original.imageUrl ? (
            <img
              src={row.original.imageUrl}
              alt={row.original.name}
              className="h-9 w-9 rounded-lg border border-slate-200 object-cover shrink-0"
            />
          ) : (
            <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-[10px] text-slate-400 shrink-0">
              No Img
            </div>
          )}
          <div>
            <p className="font-semibold text-slate-900">{row.original.name}</p>
            <p className="text-[11px] text-slate-400">
              {row.original.hsnCode ? `HSN ${row.original.hsnCode}` : "No HSN"}
              {row.original.rackLocation ? ` • Rack ${row.original.rackLocation}` : ""}
            </p>
          </div>
        </div>
      ),
    },
    {
      accessorKey: "category.name",
      header: "Category / Brand",
      cell: ({ row }) => (
        <div className="text-xs">
          <p>{row.original.category?.name || "-"}</p>
          <p className="text-slate-400">{row.original.brand?.name || "-"}</p>
        </div>
      ),
    },
    {
      accessorKey: "purchasePrice",
      header: "Buy / Sell (Incl. GST)",
      cell: ({ row }) => (
        <div className="text-xs">
          <p className="text-slate-500">Buy: {formatINR(row.original.purchasePrice)}</p>
          <p className="font-semibold text-slate-900">
            Sell: {formatINR(row.original.sellingPrice)}
          </p>
        </div>
      ),
    },
    {
      accessorKey: "gstRate",
      header: "GST",
      cell: ({ row }) => `${row.original.gstRate}%`,
    },
    {
      accessorKey: "currentStock",
      header: "Stock",
      cell: ({ row }) => {
        const low = row.original.currentStock <= row.original.minStock;
        return (
          <Badge variant={low ? "danger" : "success"}>
            {row.original.currentStock} {row.original.baseUnit}
          </Badge>
        );
      },
    },
    {
      id: "actions",
      header: "Actions",
      cell: ({ row }) => (
        <div className="flex items-center gap-1">
          <Button size="sm" variant="outline" onClick={() => openEdit(row.original)} title="Edit">
            <Edit2 className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setAdjustItem(row.original)}
            title="Adjust Stock"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-amber-600" />
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setBarcodeItem(row.original)}
            title="Print Barcode"
          >
            <Barcode className="h-3.5 w-3.5 text-indigo-600" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "ALL", label: "All Items" },
              { id: "LOW", label: "Low Stock" },
              { id: "DEAD", label: "Dead Stock (60d)" },
              { id: "VALUATION", label: "Stock Valuation" },
            ] as const
          ).map((t) => (
            <Button
              key={t.id}
              size="sm"
              variant={tab === t.id ? "primary" : "outline"}
              onClick={() => setTab(t.id)}
            >
              {t.id === "LOW" && <AlertTriangle className="h-3.5 w-3.5" />}
              {t.label}
            </Button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {tab === "ALL" && (
            <div className="relative w-60">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <Input
                placeholder="Search item or barcode..."
                className="pl-9"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && load()}
              />
            </div>
          )}
          <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer shadow-xs">
            <Upload className="h-3.5 w-3.5 text-indigo-600" />
            {importing ? "Importing..." : "Import"}
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              disabled={importing}
              onChange={handleImportInventory}
            />
          </label>
          <Button type="button" variant="outline" onClick={handleExportInventory}>
            <Download className="h-3.5 w-3.5 text-emerald-600" /> Export
          </Button>
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" /> Add Item
          </Button>
        </div>
      </div>

      {tab === "VALUATION" && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Card className="p-4">
            <p className="text-xs text-slate-500">Total Stock Value (Purchase Cost)</p>
            <p className="text-xl font-bold text-slate-900">
              {formatINR(valuation.totalPurchaseValue)}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-slate-500">Potential Retail Value (Selling Price)</p>
            <p className="text-xl font-bold text-emerald-700">
              {formatINR(valuation.totalSellingValue)}
            </p>
          </Card>
        </div>
      )}

      <DataTable data={items} columns={columns} />

      {/* Add / Edit Item Dialog */}
      <Dialog
        open={itemModalOpen}
        onClose={() => setItemModalOpen(false)}
        title={editingItem ? "Edit Item" : "New Inventory Item"}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSaveItem} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block font-medium">Item Name *</label>
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">Barcode</label>
              <Input
                value={form.barcode}
                onChange={(e) => setForm({ ...form, barcode: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">HSN Code</label>
              <Input
                value={form.hsnCode}
                onChange={(e) => setForm({ ...form, hsnCode: e.target.value })}
              />
            </div>

            {/* Category with + Button */}
            <div>
              <label className="mb-1 block font-medium">Category</label>
              <div className="flex gap-1.5">
                <Select
                  value={form.categoryId}
                  onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
                >
                  <option value="">Select Category</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setAddingCat(!addingCat)}
                  title="Add New Category"
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
              {addingCat && (
                <div className="mt-1.5 flex gap-1.5">
                  <Input
                    placeholder="New category name..."
                    value={newCatName}
                    onChange={(e) => setNewCatName(e.target.value)}
                  />
                  <Button type="button" size="sm" onClick={handleQuickAddCategory}>
                    Add
                  </Button>
                </div>
              )}
            </div>

            {/* Brand with + Button */}
            <div>
              <label className="mb-1 block font-medium">Brand</label>
              <div className="flex gap-1.5">
                <Select
                  value={form.brandId}
                  onChange={(e) => setForm({ ...form, brandId: e.target.value })}
                >
                  <option value="">Select Brand</option>
                  {brands.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </Select>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setAddingBrand(!addingBrand)}
                  title="Add New Brand"
                >
                  <Plus className="h-4 w-4" />
                </Button>
              </div>
              {addingBrand && (
                <div className="mt-1.5 flex gap-1.5">
                  <Input
                    placeholder="New brand name..."
                    value={newBrandName}
                    onChange={(e) => setNewBrandName(e.target.value)}
                  />
                  <Button type="button" size="sm" onClick={handleQuickAddBrand}>
                    Add
                  </Button>
                </div>
              )}
            </div>

            <div>
              <label className="mb-1 block font-medium">Base Unit</label>
              <Select
                value={form.baseUnit}
                onChange={(e) => setForm({ ...form, baseUnit: e.target.value })}
                required
              >
                <option value="">-- Select Unit --</option>
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label className="mb-1 block font-medium">GST %</label>
              <Select
                value={form.gstRate}
                onChange={(e) => setForm({ ...form, gstRate: e.target.value })}
                required
              >
                <option value="">-- Select GST % --</option>
                {[0, 5, 12, 18, 28].map((r) => (
                  <option key={r} value={r}>
                    {r}%
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <label className="mb-1 block font-medium">Purchase Price (Incl. GST ₹)</label>
              <Input
                type="number"
                step="any"
                value={form.purchasePrice}
                onChange={(e) => setForm({ ...form, purchasePrice: e.target.value })}
              />
              <p className="mt-0.5 text-[10px] text-slate-400">
                Excl. GST: {formatINR(exclGst(form.purchasePrice, form.gstRate))} (+{form.gstRate}% GST)
              </p>
            </div>

            <div>
              <label className="mb-1 block font-medium">Selling Price (Incl. GST ₹)</label>
              <Input
                type="number"
                step="any"
                value={form.sellingPrice}
                onChange={(e) => setForm({ ...form, sellingPrice: e.target.value })}
              />
              <p className="mt-0.5 text-[10px] text-slate-400">
                Excl. GST: {formatINR(exclGst(form.sellingPrice, form.gstRate))} (+{form.gstRate}% GST)
              </p>
            </div>

            <div>
              <label className="mb-1 block font-medium">Wholesale Price (Incl. GST ₹)</label>
              <Input
                type="number"
                step="any"
                value={form.wholesalePrice}
                onChange={(e) => setForm({ ...form, wholesalePrice: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">MRP (₹)</label>
              <Input
                type="number"
                step="any"
                value={form.mrp}
                onChange={(e) => setForm({ ...form, mrp: e.target.value })}
              />
            </div>
            <div>
              <label className="mb-1 block font-medium">Min Stock Alert</label>
              <Input
                type="number"
                value={form.minStock}
                onChange={(e) => setForm({ ...form, minStock: e.target.value })}
              />
            </div>
            {!editingItem && (
              <div>
                <label className="mb-1 block font-medium">Opening Stock</label>
                <Input
                  type="number"
                  value={form.currentStock}
                  onChange={(e) => setForm({ ...form, currentStock: e.target.value })}
                />
              </div>
            )}
            <div>
              <label className="mb-1 block font-medium">Rack / Location</label>
              <Input
                value={form.rackLocation}
                onChange={(e) => setForm({ ...form, rackLocation: e.target.value })}
              />
            </div>

            {/* Product Image Upload matching screenshot */}
            <div className="sm:col-span-2 border-t border-slate-200 pt-3">
              <div className="flex items-start gap-6">
                <span className="w-28 pt-1 font-medium text-slate-700">Product Images</span>
                <div className="flex items-center gap-3">
                  {form.imageUrl ? (
                    <div className="relative h-28 w-28 overflow-hidden rounded-xl border border-slate-200 bg-white p-1">
                      <img
                        src={form.imageUrl}
                        alt="Product"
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
                        onChange={handleProductImageUpload}
                      />
                    </label>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Alternate Units */}
          <div className="border-t border-slate-200 pt-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-semibold text-slate-700">
                Alternate Units (e.g. 1 box = 12 {form.baseUnit})
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setForm({
                    ...form,
                    units: [
                      ...(form.units || []),
                      { unitName: "box", conversionFactor: 10, sellingPrice: "" },
                    ],
                  })
                }
              >
                + Add Unit
              </Button>
            </div>
            {(form.units || []).map((u: any, idx: number) => (
              <div key={idx} className="mb-2 grid grid-cols-3 gap-2">
                <Input
                  placeholder="Unit (e.g. box)"
                  value={u.unitName}
                  onChange={(e) => {
                    const copy = [...form.units];
                    copy[idx].unitName = e.target.value;
                    setForm({ ...form, units: copy });
                  }}
                />
                <Input
                  type="number"
                  placeholder="Factor (e.g. 12)"
                  value={u.conversionFactor}
                  onChange={(e) => {
                    const copy = [...form.units];
                    copy[idx].conversionFactor = e.target.value;
                    setForm({ ...form, units: copy });
                  }}
                />
                <Input
                  type="number"
                  placeholder="Unit Price (₹)"
                  value={u.sellingPrice || ""}
                  onChange={(e) => {
                    const copy = [...form.units];
                    copy[idx].sellingPrice = e.target.value;
                    setForm({ ...form, units: copy });
                  }}
                />
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setItemModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Item</Button>
          </div>
        </form>
      </Dialog>

      {/* Stock Adjustment Dialog */}
      <Dialog
        open={Boolean(adjustItem)}
        onClose={() => setAdjustItem(null)}
        title={`Adjust Stock — ${adjustItem?.name}`}
      >
        <form onSubmit={handleAdjustStock} className="space-y-3 text-sm">
          <p className="text-xs text-slate-500">
            Current Stock: {adjustItem?.currentStock} {adjustItem?.baseUnit}
          </p>
          <Select
            value={adjustForm.type}
            onChange={(e) => setAdjustForm({ ...adjustForm, type: e.target.value })}
          >
            <option value="ADJUSTMENT_IN">Stock In (+ Add)</option>
            <option value="ADJUSTMENT_OUT">Stock Out (- Deduct / Damage)</option>
          </Select>
          <Input
            type="number"
            min={0.1}
            step="any"
            placeholder="Quantity"
            value={adjustForm.quantity}
            onChange={(e) => setAdjustForm({ ...adjustForm, quantity: Number(e.target.value) })}
            required
          />
          <Input
            placeholder="Reason (e.g., Physical recount, Damaged in transit) *"
            value={adjustForm.reason}
            onChange={(e) => setAdjustForm({ ...adjustForm, reason: e.target.value })}
            required
          />
          <Button type="submit" className="w-full">
            Confirm Adjustment
          </Button>
        </form>
      </Dialog>

      <BarcodePrintModal item={barcodeItem} onClose={() => setBarcodeItem(null)} />
    </div>
  );
}

import React, { useState } from "react";
import { Plus, Trash2, MoreVertical } from "lucide-react";
import { formatINR } from "@/lib/format";

export interface ProductItemRow {
  key: string;
  itemId: string;
  itemName: string;
  itemNote: string;
  barcode: string;
  hsnCode: string;
  quantity: number;
  unitName: string;
  conversionFactor: number;
  rate: number;
  discountValue: number;
  gstRate: number;
  newSellingPrice?: string;
  availableUnits: { unitName: string; conversionFactor: number; sellingPrice?: number | null }[];
}

export function createEmptyProductRow(): ProductItemRow {
  return {
    key: `${Date.now()}-${Math.random()}`,
    itemId: "",
    itemName: "",
    itemNote: "",
    barcode: "",
    hsnCode: "",
    quantity: 0,
    unitName: "",
    conversionFactor: 1,
    rate: 0,
    discountValue: 0,
    gstRate: 0,
    newSellingPrice: "",
    availableUnits: [],
  };
}

export function computeProductRows(rows: ProductItemRow[], discountMode: "RS" | "PCT") {
  return rows.map((r) => {
    const gross = r.quantity * r.rate;
    const discAmt =
      discountMode === "PCT"
        ? (gross * Math.min(100, Math.max(0, r.discountValue))) / 100
        : Math.min(gross, Math.max(0, r.discountValue));
    const taxable = gross - discAmt;
    const taxAmt = (taxable * r.gstRate) / 100;
    const total = taxable + taxAmt;
    return { ...r, gross, discAmt, taxable, taxAmt, total };
  });
}

export function ProductItemsTable({
  items,
  rows,
  setRows,
  discountMode,
  setDiscountMode,
  isInterState,
  priceMode = "SELL",
  customerType,
}: {
  items: any[];
  rows: ProductItemRow[];
  setRows: React.Dispatch<React.SetStateAction<ProductItemRow[]>>;
  discountMode: "RS" | "PCT";
  setDiscountMode: (m: "RS" | "PCT") => void;
  isInterState: boolean;
  priceMode?: "SELL" | "BUY";
  customerType?: string;
}) {
  const [activeSearchRow, setActiveSearchRow] = useState<number | null>(null);
  const computedRows = computeProductRows(rows, discountMode);

  const totalQty = computedRows.reduce((s, r) => s + (r.itemId ? r.quantity : 0), 0);
  const totalPrice = computedRows.reduce((s, r) => s + r.gross, 0);
  const totalDisc = computedRows.reduce((s, r) => s + r.discAmt, 0);
  const totalTax = computedRows.reduce((s, r) => s + r.taxAmt, 0);
  const totalVal = computedRows.reduce((s, r) => s + r.total, 0);

  const selectProduct = (rowIdx: number, product: any) => {
    const rate =
      priceMode === "BUY"
        ? product.purchasePrice
        : customerType === "WHOLESALE" && product.wholesalePrice > 0
          ? product.wholesalePrice
          : product.sellingPrice;

    const availableUnits = [
      { unitName: product.baseUnit, conversionFactor: 1, sellingPrice: rate },
      ...(product.units || []).map((u: any) => ({
        unitName: u.unitName,
        conversionFactor: u.conversionFactor,
        sellingPrice:
          priceMode === "BUY"
            ? product.purchasePrice * u.conversionFactor
            : u.sellingPrice || rate * u.conversionFactor,
      })),
    ];

    setRows((prev) =>
      prev.map((r, i) =>
        i === rowIdx
          ? {
              ...r,
              itemId: product.id,
              itemName: product.name,
              barcode: product.barcode || product.sku,
              hsnCode: product.hsnCode || "",
              quantity: r.quantity > 0 ? r.quantity : 1,
              unitName: product.baseUnit || "pcs",
              conversionFactor: 1,
              rate,
              gstRate: Number(product.gstRate) || 0,
              availableUnits,
            }
          : r
      )
    );
    setActiveSearchRow(null);
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-xs">
      {/* Header matching screenshot */}
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
        <h3 className="text-sm font-semibold text-slate-800">Product Items</h3>
        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-600 font-medium">Discount :</span>
          <div className="inline-flex rounded-full border border-slate-300 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setDiscountMode("RS")}
              className={`rounded-full px-3 py-0.5 text-xs font-semibold transition-colors cursor-pointer ${
                discountMode === "RS" ? "bg-emerald-500 text-white" : "text-slate-600"
              }`}
            >
              Rs
            </button>
            <button
              type="button"
              onClick={() => setDiscountMode("PCT")}
              className={`rounded-full px-3 py-0.5 text-xs font-semibold transition-colors cursor-pointer ${
                discountMode === "PCT" ? "bg-emerald-500 text-white" : "text-slate-600"
              }`}
            >
              %
            </button>
          </div>
          <span className="rounded border border-slate-200 p-1 text-slate-400">
            <MoreVertical className="h-3.5 w-3.5" />
          </span>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
              <th className="border-r border-slate-200 px-3 py-2.5 w-10 text-center">SR.</th>
              <th className="border-r border-slate-200 px-3 py-2.5 min-w-[230px]">
                PRODUCT / OTHER CHARGES
              </th>
              <th className="border-r border-slate-200 px-2 py-2.5 w-32 text-center">BARCODE NO.</th>
              <th className="border-r border-slate-200 px-2 py-2.5 w-20 text-center">QTY.</th>
              <th className="border-r border-slate-200 px-2 py-2.5 w-24 text-center">UOM</th>
              <th className="border-r border-slate-200 px-2 py-2.5 w-28 text-center">PRICE (RS)</th>
              <th className="border-r border-slate-200 px-2 py-2.5 w-24 text-center">DISCOUNT</th>
              <th className="border-r border-slate-200 px-2 py-2.5 w-28 text-center">
                {isInterState ? "IGST" : "CGST+SGST"}
              </th>
              <th className="px-3 py-2.5 w-36 text-center">TOTAL</th>
            </tr>
          </thead>
          <tbody>
            {computedRows.map((row, idx) => {
              const suggestions =
                activeSearchRow === idx
                  ? items
                      .filter(
                        (it) =>
                          !row.itemName ||
                          it.name.toLowerCase().includes(row.itemName.toLowerCase()) ||
                          it.sku.toLowerCase().includes(row.itemName.toLowerCase())
                      )
                      .slice(0, 8)
                  : [];

              return (
                <tr key={row.key} className="border-b border-slate-200 align-top">
                  <td className="border-r border-slate-200 bg-slate-50/50 px-3 py-2.5 text-center font-medium text-slate-600">
                    {idx + 1}
                  </td>
                  <td className="border-r border-slate-200 p-0 relative">
                    <input
                      type="text"
                      placeholder="Enter Product name"
                      value={row.itemName}
                      onFocus={() => setActiveSearchRow(idx)}
                      onChange={(e) => {
                        const val = e.target.value;
                        setRows((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, itemName: val } : r))
                        );
                        setActiveSearchRow(idx);
                      }}
                      className="w-full border-b border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none"
                    />
                    {suggestions.length > 0 && (
                      <div className="absolute left-0 right-0 top-9 z-40 max-h-52 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xl">
                        {suggestions.map((it) => (
                          <button
                            key={it.id}
                            type="button"
                            onClick={() => selectProduct(idx, it)}
                            className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-indigo-50 cursor-pointer border-b border-slate-100 last:border-0"
                          >
                            <div className="flex items-center gap-2">
                              {it.imageUrl && (
                                <img
                                  src={it.imageUrl}
                                  alt={it.name}
                                  className="h-7 w-7 rounded border border-slate-200 object-cover shrink-0"
                                />
                              )}
                              <div>
                                <p className="font-semibold text-slate-800">{it.name}</p>
                                <p className="text-[10px] text-slate-400">
                                  {it.sku} • Stock: {it.currentStock} {it.baseUnit}
                                </p>
                              </div>
                            </div>
                            <span className="font-bold text-indigo-700">
                              {formatINR(priceMode === "BUY" ? it.purchasePrice : it.sellingPrice)}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                    <textarea
                      rows={2}
                      placeholder="Item Note..."
                      value={row.itemNote}
                      onChange={(e) => {
                        const val = e.target.value;
                        setRows((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, itemNote: val } : r))
                        );
                      }}
                      className="block w-full bg-amber-50/90 px-3 py-1.5 text-xs text-slate-700 placeholder:text-slate-400 focus:outline-none"
                    />
                  </td>
                  <td className="border-r border-slate-200 p-0">
                    <input
                      type="text"
                      placeholder="Barcode No."
                      value={row.barcode}
                      onChange={(e) => {
                        const val = e.target.value;
                        setRows((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, barcode: val } : r))
                        );
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && row.barcode.trim()) {
                          e.preventDefault();
                          const match = items.find(
                            (it) =>
                              it.barcode?.toLowerCase() === row.barcode.trim().toLowerCase() ||
                              it.sku.toLowerCase() === row.barcode.trim().toLowerCase()
                          );
                          if (match) selectProduct(idx, match);
                        }
                      }}
                      className="w-full px-2.5 py-2 text-center text-xs text-slate-700 placeholder:text-slate-400 focus:outline-none"
                    />
                  </td>
                  <td className="border-r border-slate-200 p-0">
                    <input
                      type="number"
                      min={0.01}
                      step="any"
                      placeholder="Qty."
                      value={row.quantity || ""}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => {
                        const raw = Number(e.target.value);
                        const val = Number.isFinite(raw) ? Math.max(0, raw) : 0;
                        setRows((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, quantity: val } : r))
                        );
                      }}
                      className="w-full px-2 py-2 text-center text-xs text-slate-800 focus:outline-none"
                    />
                  </td>
                  <td className="border-r border-slate-200 p-0">
                    <select
                      value={row.unitName}
                      onChange={(e) => {
                        const u = row.availableUnits.find((x) => x.unitName === e.target.value);
                        if (!u) return;
                        setRows((prev) =>
                          prev.map((r, i) =>
                            i === idx
                              ? {
                                  ...r,
                                  unitName: u.unitName,
                                  conversionFactor: u.conversionFactor,
                                  rate: u.sellingPrice ?? r.rate,
                                }
                              : r
                          )
                        );
                      }}
                      className="w-full bg-white px-2 py-2 text-center text-xs text-slate-700 focus:outline-none"
                    >
                      {row.availableUnits.map((u) => (
                        <option key={u.unitName} value={u.unitName}>
                          {u.unitName}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="border-r border-slate-200 p-0">
                    <input
                      type="number"
                      min={0}
                      step="any"
                      placeholder="Price"
                      value={row.rate || ""}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => {
                        const raw = Number(e.target.value);
                        const val = Number.isFinite(raw) ? Math.max(0, raw) : 0;
                        setRows((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, rate: val } : r))
                        );
                      }}
                      className="w-full px-2 py-2 text-center text-xs text-slate-800 focus:outline-none"
                    />
                  </td>
                  <td className="border-r border-slate-200 p-0">
                    <input
                      type="number"
                      min={0}
                      step="any"
                      placeholder="0"
                      value={row.discountValue || ""}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => {
                        const raw = Number(e.target.value);
                        const val = Number.isFinite(raw) ? Math.max(0, raw) : 0;
                        setRows((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, discountValue: val } : r))
                        );
                      }}
                      className="w-full px-2 py-2 text-center text-xs text-slate-800 focus:outline-none"
                    />
                  </td>
                  <td className="border-r border-slate-200 p-0">
                    <select
                      value={row.gstRate}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setRows((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, gstRate: val } : r))
                        );
                      }}
                      className="w-full border-b border-slate-200 bg-white px-2 py-2 text-center text-xs text-slate-700 focus:outline-none"
                    >
                      {[0, 5, 12, 18, 28].map((g) => (
                        <option key={g} value={g}>
                          {g}%
                        </option>
                      ))}
                    </select>
                    <div className="bg-slate-100 px-2 py-1 text-center text-[11px] font-medium text-slate-600">
                      {row.taxAmt.toFixed(2)}
                    </div>
                  </td>
                  <td className="px-2.5 py-2">
                    <div className="flex items-center justify-end gap-1.5">
                      <span className="font-semibold text-slate-800">
                        {row.total.toFixed(2)}
                      </span>
                      {idx === computedRows.length - 1 && (
                        <button
                          type="button"
                          onClick={() => setRows((prev) => [...prev, createEmptyProductRow()])}
                          className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-white hover:bg-emerald-600 cursor-pointer"
                          title="Add Row"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {computedRows.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-slate-400 hover:text-rose-600 cursor-pointer"
                          title="Remove Row"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}

            {/* Yellow Total Inv. Val Footer */}
            <tr className="bg-amber-100 font-bold text-slate-900">
              <td colSpan={3} className="px-3 py-2.5 text-center">
                Total Inv. Val
              </td>
              <td className="px-2 py-2.5 text-center">{totalQty}</td>
              <td className="px-2 py-2.5"></td>
              <td className="px-2 py-2.5 text-center">{totalPrice.toFixed(2)}</td>
              <td className="px-2 py-2.5 text-center">{totalDisc.toFixed(2)}</td>
              <td className="px-2 py-2.5 text-center">{totalTax.toFixed(2)}</td>
              <td className="px-3 py-2.5 text-right">{totalVal.toFixed(2)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

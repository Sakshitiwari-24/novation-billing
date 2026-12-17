import React, { useEffect, useRef, useState } from "react";
import JsBarcode from "jsbarcode";
import { Printer, X } from "lucide-react";
import { Button, Input } from "@/components/ui";
import { formatINR } from "@/lib/format";

export function BarcodePrintModal({
  item,
  onClose,
}: {
  item: { name: string; sku: string; barcode?: string | null; sellingPrice: number; mrp: number } | null;
  onClose: () => void;
}) {
  const [copies, setCopies] = useState(6);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const codeValue = item?.barcode || item?.sku || "000000";

  useEffect(() => {
    if (item && svgRef.current) {
      try {
        JsBarcode(svgRef.current, codeValue, {
          format: "CODE128",
          width: 1.5,
          height: 36,
          displayValue: true,
          fontSize: 11,
          margin: 2,
        });
      } catch {
        // fallback if invalid chars
      }
    }
  }, [item, codeValue]);

  if (!item) return null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-slate-900/60 overflow-y-auto p-4">
      <div className="mx-auto mb-4 flex w-full max-w-3xl items-center justify-between rounded-xl bg-white p-3 shadow-lg no-print">
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold text-slate-800">Barcode Labels: {item.name}</span>
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-500">Copies:</span>
            <Input
              type="number"
              min={1}
              max={48}
              value={copies}
              onChange={(e) => setCopies(Math.max(1, Number(e.target.value)))}
              className="w-20 h-8"
            />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" /> Print Labels
          </Button>
          <Button size="sm" variant="ghost" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Hidden template SVG to clone or render */}
      <svg ref={svgRef} className="hidden" />

      <div className="mx-auto w-full max-w-3xl rounded-xl bg-white p-6 shadow-xl">
        <div className="grid grid-cols-3 gap-3">
          {Array.from({ length: copies }).map((_, idx) => (
            <BarcodeLabel key={idx} item={item} codeValue={codeValue} />
          ))}
        </div>
      </div>
    </div>
  );
}

function BarcodeLabel({
  item,
  codeValue,
}: {
  item: { name: string; sellingPrice: number; mrp: number };
  codeValue: string;
}) {
  const ref = useRef<SVGSVGElement | null>(null);
  useEffect(() => {
    if (ref.current) {
      JsBarcode(ref.current, codeValue, {
        format: "CODE128",
        width: 1.4,
        height: 34,
        displayValue: true,
        fontSize: 10,
        margin: 2,
      });
    }
  }, [codeValue]);

  return (
    <div className="flex flex-col items-center justify-center rounded border border-dashed border-slate-300 p-2 text-center">
      <p className="line-clamp-1 text-[11px] font-bold text-slate-900">{item.name}</p>
      <svg ref={ref} className="my-0.5 max-w-full" />
      <p className="text-[11px] font-semibold text-slate-800">
        Price: {formatINR(item.sellingPrice)}{" "}
        {item.mrp > item.sellingPrice && (
          <span className="text-[10px] text-slate-500 line-through">MRP {item.mrp}</span>
        )}
      </p>
    </div>
  );
}

import React, { useRef, useState } from "react";
import {
  Camera,
  FileText,
  Loader2,
  RotateCcw,
  RotateCw,
  ScanLine,
  Trash2,
  Upload,
} from "lucide-react";
import { api } from "@/lib/api";
import { Button, Dialog } from "@/components/ui";

export interface OcrExtractionResult {
  provider: string;
  extracted: {
    vendor: {
      name: string | null;
      gstin: string | null;
      address: string | null;
      state: string | null;
      mobile: string | null;
      pan: string | null;
    };
    header: {
      billNumber: string | null;
      billDate: string | null;
      dueDate: string | null;
      placeOfSupply: string | null;
      reverseCharge: boolean | null;
    };
    items: any[];
    totals: {
      subtotal: number | null;
      totalDiscount: number | null;
      taxableAmount: number | null;
      cgst: number | null;
      sgst: number | null;
      igst: number | null;
      cess: number | null;
      otherCharges: number | null;
      roundOff: number | null;
      grandTotal: number | null;
      paymentStatus: string | null;
      paidAmount: number | null;
    };
  };
  matchedVendor: {
    id: string;
    name: string;
    reason: string;
    confidence: "HIGH" | "MEDIUM";
  } | null;
  matchedItems: Array<{
    name: string | null;
    hsnCode: string | null;
    quantity: number | null;
    unit: string | null;
    rate: number | null;
    discountPct: number | null;
    discountAmount: number | null;
    gstRate: number | null;
    taxableAmount: number | null;
    cgst: number | null;
    sgst: number | null;
    igst: number | null;
    cess: number | null;
    lineTotal: number | null;
    matchedItemId: string | null;
    matchedItemName: string | null;
    matchReason: string | null;
    confidence: "HIGH" | "MEDIUM" | "LOW" | "NONE";
  }>;
}

interface QueuedFile {
  id: string;
  file: File;
  previewUrl: string;
  isPdf: boolean;
  rotation: number; // 0, 90, 180, 270
}

interface PurchaseOcrModalProps {
  open: boolean;
  onClose: () => void;
  onExtracted: (result: OcrExtractionResult) => void;
}

const ACCEPTED_EXT = /\.(jpe?g|png|webp|heic|heif|pdf)$/i;
const MAX_TOTAL_BYTES = 10 * 1024 * 1024;

async function fileToBase64WithRotation(qf: QueuedFile): Promise<{ base64: string; mimeType: string; name: string }> {
  if (qf.isPdf || qf.rotation % 360 === 0) {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(qf.file);
    });
    const base64 = dataUrl.split(",")[1] || "";
    const mimeType = qf.isPdf
      ? "application/pdf"
      : qf.file.type || "image/jpeg";
    return { base64, mimeType, name: qf.file.name };
  }

  // Rotate image using offscreen canvas
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = reject;
    i.src = qf.previewUrl;
  });

  const rad = ((qf.rotation % 360) * Math.PI) / 180;
  const swap = Math.abs(qf.rotation % 180) === 90;
  const canvas = document.createElement("canvas");
  canvas.width = swap ? img.height : img.width;
  canvas.height = swap ? img.width : img.height;
  const ctx = canvas.getContext("2d")!;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(rad);
  ctx.drawImage(img, -img.width / 2, -img.height / 2);

  const outMime = qf.file.type === "image/png" ? "image/png" : "image/jpeg";
  const dataUrl = canvas.toDataURL(outMime, 0.92);
  return {
    base64: dataUrl.split(",")[1] || "",
    mimeType: outMime,
    name: qf.file.name,
  };
}

export function PurchaseOcrModal({ open, onClose, onExtracted }: PurchaseOcrModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<QueuedFile[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [statusText, setStatusText] = useState("Reading your bill...");
  const [error, setError] = useState("");

  const resetAndClose = () => {
    files.forEach((f) => URL.revokeObjectURL(f.previewUrl));
    setFiles([]);
    setActiveIdx(0);
    setError("");
    setLoading(false);
    onClose();
  };

  const addFiles = (incoming: FileList | null) => {
    if (!incoming) return;
    setError("");
    const next = [...files];
    for (const f of Array.from(incoming)) {
      if (next.length >= 5) {
        setError("Maximum 5 pages/images allowed per bill.");
        break;
      }
      if (!ACCEPTED_EXT.test(f.name) && !f.type.startsWith("image/") && f.type !== "application/pdf") {
        setError(`Unsupported file "${f.name}". Use JPG, PNG, WEBP, HEIC, or PDF.`);
        continue;
      }
      const currentBytes = next.reduce((s, x) => s + x.file.size, 0);
      if (currentBytes + f.size > MAX_TOTAL_BYTES) {
        setError("Total file size exceeds the 10 MB limit.");
        break;
      }
      next.push({
        id: `${Date.now()}_${Math.random().toString(36).slice(2)}`,
        file: f,
        previewUrl: URL.createObjectURL(f),
        isPdf: f.type === "application/pdf" || /\.pdf$/i.test(f.name),
        rotation: 0,
      });
    }
    setFiles(next);
    if (next.length > 0 && activeIdx >= next.length) setActiveIdx(0);
  };

  const rotateActive = (delta: number) => {
    setFiles((prev) =>
      prev.map((f, i) =>
        i === activeIdx && !f.isPdf ? { ...f, rotation: (f.rotation + delta + 360) % 360 } : f
      )
    );
  };

  const removeFile = (idx: number) => {
    setFiles((prev) => {
      const copy = [...prev];
      const [removed] = copy.splice(idx, 1);
      if (removed) URL.revokeObjectURL(removed.previewUrl);
      if (activeIdx >= copy.length) setActiveIdx(Math.max(0, copy.length - 1));
      return copy;
    });
  };

  const handleExtract = async () => {
    if (files.length === 0) {
      setError("Please upload at least one bill image or PDF.");
      return;
    }
    setError("");
    setLoading(true);
    setStatusText("Reading your bill...");

    try {
      const prepared = await Promise.all(files.map(fileToBase64WithRotation));
      const res = await api<any>("/purchases/ocr-extract", {
        method: "POST",
        body: JSON.stringify({ files: prepared }),
      });

      if (res.needsClientOcr) {
        const imageFiles = files.filter((f) => !f.isPdf);
        if (imageFiles.length === 0) {
          throw new Error(
            "PDF extraction requires a Vision AI API key (GEMINI_API_KEY / OPENAI_API_KEY) on the server, or upload a JPG/PNG photo of the bill."
          );
        }
        setStatusText("Running built-in OCR on bill image...");
        const { createWorker } = await import("tesseract.js");
        const worker = await createWorker("eng");
        let combinedText = "";
        try {
          for (let i = 0; i < prepared.length; i++) {
            if (prepared[i].mimeType === "application/pdf") continue;
            setStatusText(`Reading page ${i + 1} of ${prepared.length}...`);
            const dataUri = `data:${prepared[i].mimeType};base64,${prepared[i].base64}`;
            const { data } = await worker.recognize(dataUri);
            combinedText += `\n${data.text || ""}`;
          }
        } finally {
          await worker.terminate();
        }

        if (!combinedText.trim()) {
          throw new Error("Could not read text from the image. Please upload a clearer, brighter photo.");
        }

        const parsedRes = await api<OcrExtractionResult>("/purchases/ocr-extract", {
          method: "POST",
          body: JSON.stringify({ files: [], fallbackText: combinedText }),
        });
        onExtracted(parsedRes);
        resetAndClose();
        return;
      }

      onExtracted(res as OcrExtractionResult);
      resetAndClose();
    } catch (err: any) {
      setError(err?.message || "Failed to extract bill details. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const activeFile = files[activeIdx];

  return (
    <Dialog
      open={open}
      onClose={resetAndClose}
      title="Create Purchase Bill from Image"
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        {/* Tips */}
        <div className="flex items-center gap-2 rounded-xl border border-indigo-100 bg-indigo-50/70 px-3.5 py-2.5 text-xs text-indigo-800">
          <ScanLine className="h-4 w-4 shrink-0 text-indigo-600" />
          <span>Use a clear, well-lit, flat photo. Include the full bill (vendor GSTIN, items, and totals).</span>
        </div>

        {/* Hidden Inputs */}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".jpg,.jpeg,.png,.webp,.heic,.heif,.pdf,image/*,application/pdf"
          className="hidden"
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = "";
          }}
        />

        {/* Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            addFiles(e.dataTransfer.files);
          }}
          className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${
            dragging
              ? "border-indigo-500 bg-indigo-50/60"
              : "border-slate-300 bg-slate-50/70 hover:border-slate-400"
          }`}
        >
          <Upload className="mb-2 h-7 w-7 text-slate-400" />
          <p className="text-sm font-medium text-slate-700">
            Drag &amp; drop vendor bill image or PDF here
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            JPG, PNG, WEBP, HEIC, or PDF • Max 10 MB total (up to 5 pages)
          </p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => fileInputRef.current?.click()}
              disabled={loading}
            >
              <Upload className="h-3.5 w-3.5" /> Choose File
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => cameraInputRef.current?.click()}
              disabled={loading}
            >
              <Camera className="h-3.5 w-3.5" /> Take Photo
            </Button>
          </div>
        </div>

        {/* Preview & Rotate */}
        {files.length > 0 && activeFile && (
          <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {files.map((f, idx) => (
                  <div
                    key={f.id}
                    className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs cursor-pointer ${
                      idx === activeIdx
                        ? "border-indigo-500 bg-indigo-50 text-indigo-700 font-semibold"
                        : "border-slate-200 bg-slate-50 text-slate-600"
                    }`}
                    onClick={() => setActiveIdx(idx)}
                  >
                    <span className="max-w-[140px] truncate">{f.file.name}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeFile(idx);
                      }}
                      className="text-slate-400 hover:text-rose-600"
                      aria-label="Remove file"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
              {!activeFile.isPdf && (
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => rotateActive(-90)}
                    disabled={loading}
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Rotate Left
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => rotateActive(90)}
                    disabled={loading}
                  >
                    <RotateCw className="h-3.5 w-3.5" /> Rotate Right
                  </Button>
                </div>
              )}
            </div>

            <div className="flex max-h-72 items-center justify-center overflow-hidden rounded-lg border border-slate-100 bg-slate-900/5 p-2">
              {activeFile.isPdf ? (
                <div className="flex flex-col items-center gap-2 py-8 text-slate-600">
                  <FileText className="h-10 w-10 text-rose-500" />
                  <p className="text-xs font-medium">{activeFile.file.name}</p>
                  <p className="text-[11px] text-slate-400">
                    {(activeFile.file.size / 1024).toFixed(0)} KB PDF Document
                  </p>
                </div>
              ) : (
                <img
                  src={activeFile.previewUrl}
                  alt={activeFile.file.name}
                  className="max-h-64 object-contain transition-transform duration-200"
                  style={{ transform: `rotate(${activeFile.rotation}deg)` }}
                />
              )}
            </div>
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
          <Button type="button" variant="outline" onClick={resetAndClose} disabled={loading}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleExtract}
            disabled={loading || files.length === 0}
          >
            {loading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> {statusText}
              </>
            ) : (
              <>
                <ScanLine className="h-4 w-4" /> Extract Details
              </>
            )}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

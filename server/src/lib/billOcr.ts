import { z } from "zod";
import type { PrismaClient } from "@prisma/client";

export const extractedItemSchema = z.object({
  name: z.string().nullable().default(""),
  hsnCode: z.string().nullable().default(null),
  quantity: z.number().nullable().default(null),
  unit: z.string().nullable().default(null),
  rate: z.number().nullable().default(null),
  discountPct: z.number().nullable().default(null),
  discountAmount: z.number().nullable().default(null),
  gstRate: z.number().nullable().default(null),
  taxableAmount: z.number().nullable().default(null),
  cgst: z.number().nullable().default(null),
  sgst: z.number().nullable().default(null),
  igst: z.number().nullable().default(null),
  cess: z.number().nullable().default(null),
  lineTotal: z.number().nullable().default(null),
});

export const extractedBillSchema = z.object({
  vendor: z.object({
    name: z.string().nullable().default(null),
    gstin: z.string().nullable().default(null),
    address: z.string().nullable().default(null),
    state: z.string().nullable().default(null),
    mobile: z.string().nullable().default(null),
    pan: z.string().nullable().default(null),
  }),
  header: z.object({
    billNumber: z.string().nullable().default(null),
    billDate: z.string().nullable().default(null),
    dueDate: z.string().nullable().default(null),
    placeOfSupply: z.string().nullable().default(null),
    reverseCharge: z.boolean().nullable().default(null),
  }),
  items: z.array(extractedItemSchema).default([]),
  totals: z.object({
    subtotal: z.number().nullable().default(null),
    totalDiscount: z.number().nullable().default(null),
    taxableAmount: z.number().nullable().default(null),
    cgst: z.number().nullable().default(null),
    sgst: z.number().nullable().default(null),
    igst: z.number().nullable().default(null),
    cess: z.number().nullable().default(null),
    otherCharges: z.number().nullable().default(null),
    roundOff: z.number().nullable().default(null),
    grandTotal: z.number().nullable().default(null),
    paymentStatus: z.string().nullable().default(null),
    paidAmount: z.number().nullable().default(null),
  }),
});

export type ExtractedBill = z.infer<typeof extractedBillSchema>;

export interface OcrFileInput {
  base64: string;
  mimeType: string;
  name?: string;
}

export function validateMagicBytes(base64: string, mimeType: string): boolean {
  try {
    const buf = Buffer.from(base64.slice(0, 64), "base64");
    if (buf.length < 4) return false;
    if (mimeType === "image/jpeg" || mimeType === "image/jpg") {
      return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    }
    if (mimeType === "image/png") {
      return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    }
    if (mimeType === "image/webp") {
      return (
        buf.length >= 12 &&
        buf.subarray(0, 4).toString("ascii") === "RIFF" &&
        buf.subarray(8, 12).toString("ascii") === "WEBP"
      );
    }
    if (mimeType === "application/pdf") {
      return buf.subarray(0, 4).toString("ascii") === "%PDF";
    }
    if (mimeType === "image/heic" || mimeType === "image/heif") {
      return buf.length >= 12 && buf.subarray(4, 8).toString("ascii") === "ftyp";
    }
    return false;
  } catch {
    return false;
  }
}

function sanitizeStr(val: string | null | undefined): string | null {
  if (val == null) return null;
  const cleaned = val
    .replace(/<[^>]*>/g, "")
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "")
    .trim();
  return cleaned.length > 0 ? cleaned : null;
}

export function sanitizeExtractedBill(bill: ExtractedBill): ExtractedBill {
  return {
    vendor: {
      name: sanitizeStr(bill.vendor.name),
      gstin: sanitizeStr(bill.vendor.gstin)?.toUpperCase() || null,
      address: sanitizeStr(bill.vendor.address),
      state: sanitizeStr(bill.vendor.state),
      mobile: sanitizeStr(bill.vendor.mobile),
      pan: sanitizeStr(bill.vendor.pan)?.toUpperCase() || null,
    },
    header: {
      billNumber: sanitizeStr(bill.header.billNumber),
      billDate: sanitizeStr(bill.header.billDate),
      dueDate: sanitizeStr(bill.header.dueDate),
      placeOfSupply: sanitizeStr(bill.header.placeOfSupply),
      reverseCharge: bill.header.reverseCharge,
    },
    items: bill.items.map((it) => ({
      ...it,
      name: sanitizeStr(it.name) || "",
      hsnCode: sanitizeStr(it.hsnCode),
      unit: sanitizeStr(it.unit),
    })),
    totals: {
      ...bill.totals,
      paymentStatus: sanitizeStr(bill.totals.paymentStatus),
    },
  };
}

const EXTRACTION_PROMPT = `You are an expert Indian GST Purchase Invoice / Bill data extractor.
Extract structured data from the attached vendor bill/invoice image(s) or PDF.
CRITICAL RULES:
- Return ONLY valid JSON matching the exact schema below.
- Do NOT invent or guess any missing values. If a field is not clearly visible, return null (or [] for empty items).
- Dates must be formatted as YYYY-MM-DD if visible, otherwise null.
- GSTIN is 15 alphanumeric characters (uppercase). PAN is 10 alphanumeric characters (uppercase).
- Numbers must be numeric values (not strings with currency symbols).

JSON Schema:
{
  "vendor": {
    "name": string | null,
    "gstin": string | null,
    "address": string | null,
    "state": string | null,
    "mobile": string | null,
    "pan": string | null
  },
  "header": {
    "billNumber": string | null,
    "billDate": string | null,
    "dueDate": string | null,
    "placeOfSupply": string | null,
    "reverseCharge": boolean | null
  },
  "items": [
    {
      "name": string | null,
      "hsnCode": string | null,
      "quantity": number | null,
      "unit": string | null,
      "rate": number | null,
      "discountPct": number | null,
      "discountAmount": number | null,
      "gstRate": number | null,
      "taxableAmount": number | null,
      "cgst": number | null,
      "sgst": number | null,
      "igst": number | null,
      "cess": number | null,
      "lineTotal": number | null
    }
  ],
  "totals": {
    "subtotal": number | null,
    "totalDiscount": number | null,
    "taxableAmount": number | null,
    "cgst": number | null,
    "sgst": number | null,
    "igst": number | null,
    "cess": number | null,
    "otherCharges": number | null,
    "roundOff": number | null,
    "grandTotal": number | null,
    "paymentStatus": string | null,
    "paidAmount": number | null
  }
}`;

function extractJsonObject(raw: string): unknown {
  const cleaned = raw
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) {
    return JSON.parse(cleaned.slice(start, end + 1));
  }
  return JSON.parse(cleaned);
}

async function extractWithGemini(files: OcrFileInput[], apiKey: string): Promise<ExtractedBill> {
  const parts: any[] = [{ text: EXTRACTION_PROMPT }];
  for (const f of files) {
    parts.push({
      inlineData: {
        mimeType: f.mimeType,
        data: f.base64,
      },
    });
  }
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: "application/json",
      },
    }),
  });
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Gemini Vision error (${resp.status}): ${errText.slice(0, 200)}`);
  }
  const data = (await resp.json()) as any;
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
  return extractedBillSchema.parse(extractJsonObject(text));
}

async function extractWithOpenAI(files: OcrFileInput[], apiKey: string): Promise<ExtractedBill> {
  const imageFiles = files.filter((f) => f.mimeType.startsWith("image/"));
  if (imageFiles.length === 0) {
    throw new Error("OpenAI Vision fallback requires image files (JPG/PNG/WEBP).");
  }
  const content: any[] = [{ type: "text", text: EXTRACTION_PROMPT }];
  for (const f of imageFiles) {
    content.push({
      type: "image_url",
      image_url: { url: `data:${f.mimeType};base64,${f.base64}` },
    });
  }
  const resp = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      temperature: 0.1,
      response_format: { type: "json_object" },
      messages: [{ role: "user", content }],
    }),
  });
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`OpenAI Vision error (${resp.status}): ${errText.slice(0, 200)}`);
  }
  const data = (await resp.json()) as any;
  const text = data?.choices?.[0]?.message?.content || "{}";
  return extractedBillSchema.parse(extractJsonObject(text));
}

async function extractWithAnthropic(files: OcrFileInput[], apiKey: string): Promise<ExtractedBill> {
  const content: any[] = [];
  for (const f of files) {
    if (f.mimeType === "application/pdf") {
      content.push({
        type: "document",
        source: { type: "base64", media_type: "application/pdf", data: f.base64 },
      });
    } else if (f.mimeType.startsWith("image/")) {
      content.push({
        type: "image",
        source: { type: "base64", media_type: f.mimeType, data: f.base64 },
      });
    }
  }
  content.push({ type: "text", text: EXTRACTION_PROMPT });

  const resp = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-3-5-haiku-latest",
      max_tokens: 4096,
      temperature: 0.1,
      messages: [{ role: "user", content }],
    }),
  });
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Anthropic Vision error (${resp.status}): ${errText.slice(0, 200)}`);
  }
  const data = (await resp.json()) as any;
  const text = data?.content?.[0]?.text || "{}";
  return extractedBillSchema.parse(extractJsonObject(text));
}

function normalizeDateCandidate(raw: string): string | null {
  const clean = raw.trim();
  const dmy = clean.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, "0");
    const month = dmy[2].padStart(2, "0");
    const yr = dmy[3].length === 2 ? `20${dmy[3]}` : dmy[3];
    if (Number(month) >= 1 && Number(month) <= 12 && Number(day) >= 1 && Number(day) <= 31) {
      return `${yr}-${month}-${day}`;
    }
  }
  const ymd = clean.match(/^(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})$/);
  if (ymd) {
    return `${ymd[1]}-${ymd[2].padStart(2, "0")}-${ymd[3].padStart(2, "0")}`;
  }
  return null;
}

export function parseIndianGstBillText(rawText: string): ExtractedBill {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const gstinMatch = rawText.toUpperCase().match(/\b[0-3][0-9][A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/);
  const gstin = gstinMatch ? gstinMatch[0] : null;
  const pan = gstin ? gstin.slice(2, 12) : (rawText.toUpperCase().match(/\b[A-Z]{5}[0-9]{4}[A-Z]\b/)?.[0] || null);
  const mobileMatch = rawText.match(/(?:\+91[\s\-]?)?([6-9][0-9]{9})\b/);
  const mobile = mobileMatch ? mobileMatch[1] : null;

  const billNoMatch = rawText.match(
    /(?:invoice|bill|inv)[ \t]*(?:no\.?|number|#)[ \t]*[:\-]?[ \t]*([A-Z0-9\-\/]{2,25})/i
  );
  const billNumber = billNoMatch ? billNoMatch[1].trim() : null;

  const dateMatch = rawText.match(/(?:date|dated)[ \t]*[:\-]?[ \t]*(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4}|\d{4}[\/\-\.]\d{1,2}[\/\-\.]\d{1,2})/i);
  const billDate = dateMatch ? normalizeDateCandidate(dateMatch[1]) : null;

  const dueMatch = rawText.match(/due[ \t]*date[ \t]*[:\-]?[ \t]*(\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4}|\d{4}[\/\-\.]\d{1,2}[\/\-\.]\d{1,2})/i);
  const dueDate = dueMatch ? normalizeDateCandidate(dueMatch[1]) : null;

  const numAfter = (regex: RegExp): number | null => {
    const m = rawText.match(regex);
    if (!m) return null;
    const n = Number(m[1].replace(/,/g, ""));
    return Number.isFinite(n) ? n : null;
  };

  const grandTotal = numAfter(/(?:grand[ \t]*total|net[ \t]*amount|invoice[ \t]*total|total[ \t]*amount)[ \t]*[:\-₹Rs.\s]*([0-9,]+\.?\d{0,2})/i);
  const cgst = numAfter(/cgst(?:[ \t]*@?[ \t]*\d+(?:\.\d+)?%)?[ \t]*[:\-₹Rs.]+[ \t]*([0-9,]+\.?\d{0,2})/i);
  const sgst = numAfter(/sgst(?:[ \t]*@?[ \t]*\d+(?:\.\d+)?%)?[ \t]*[:\-₹Rs.]+[ \t]*([0-9,]+\.?\d{0,2})/i);
  const igst = numAfter(/igst(?:[ \t]*@?[ \t]*\d+(?:\.\d+)?%)?[ \t]*[:\-₹Rs.]+[ \t]*([0-9,]+\.?\d{0,2})/i);
  const taxableAmount = numAfter(/(?:taxable[ \t]*(?:value|amount)|sub[ \t]*total)[ \t]*[:\-₹Rs.]+[ \t]*([0-9,]+\.?\d{0,2})/i);

  // Heuristic vendor name: first non-generic line in top 5 lines
  const vendorName =
    lines
      .slice(0, 6)
      .find(
        (l) =>
          l.length >= 3 &&
          !/^(tax\s*invoice|invoice|bill\s*of\s*supply|gstin|date|original|duplicate)/i.test(l)
      ) || null;

  // Heuristic line item extraction: lines containing HSN (4-8 digits) or trailing qty + rate + amount
  const items: ExtractedBill["items"] = [];
  for (const line of lines) {
    if (/(?:total|cgst|sgst|igst|gstin|invoice|amount\s*in\s*words|bank|ifsc|account)/i.test(line)) {
      continue;
    }
    const rowMatch = line.match(
      /^(?:\d+\s+)?([A-Za-z0-9\s\-\/\(\)\.]{3,50}?)\s+(?:(\d{4,8})\s+)?(\d+(?:\.\d+)?)\s*(?:pcs|nos|kg|mtr|ft|box|bag|ltr|set|unit)?\s+(\d+(?:,\d+)*(?:\.\d+)?)\s+(?:(\d{1,2})%?\s+)?(\d+(?:,\d+)*(?:\.\d+)?)$/i
    );
    if (rowMatch) {
      const qty = Number(rowMatch[3]);
      const rate = Number(rowMatch[4].replace(/,/g, ""));
      const gstRate = rowMatch[5] ? Number(rowMatch[5]) : null;
      const total = Number(rowMatch[6].replace(/,/g, ""));
      if (qty > 0 && rate >= 0 && total > 0) {
        items.push({
          name: rowMatch[1].trim(),
          hsnCode: rowMatch[2] || null,
          quantity: qty,
          unit: "pcs",
          rate,
          discountPct: null,
          discountAmount: null,
          gstRate,
          taxableAmount: null,
          cgst: null,
          sgst: null,
          igst: null,
          cess: null,
          lineTotal: total,
        });
      }
    }
  }

  return extractedBillSchema.parse({
    vendor: {
      name: vendorName,
      gstin,
      address: null,
      state: null,
      mobile,
      pan,
    },
    header: {
      billNumber,
      billDate,
      dueDate,
      placeOfSupply: null,
      reverseCharge: null,
    },
    items,
    totals: {
      subtotal: taxableAmount,
      totalDiscount: null,
      taxableAmount,
      cgst,
      sgst,
      igst,
      cess: null,
      otherCharges: null,
      roundOff: null,
      grandTotal,
      paymentStatus: null,
      paidAmount: null,
    },
  });
}

export function hasVisionAiConfigured(): boolean {
  return Boolean(
    process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY
  );
}

export async function runBillExtraction(
  files: OcrFileInput[],
  fallbackText?: string
): Promise<{ provider: string; extracted: ExtractedBill } | { needsClientOcr: true }> {
  if (process.env.GEMINI_API_KEY) {
    return {
      provider: "gemini-vision",
      extracted: sanitizeExtractedBill(await extractWithGemini(files, process.env.GEMINI_API_KEY)),
    };
  }
  if (process.env.OPENAI_API_KEY) {
    return {
      provider: "openai-vision",
      extracted: sanitizeExtractedBill(await extractWithOpenAI(files, process.env.OPENAI_API_KEY)),
    };
  }
  if (process.env.ANTHROPIC_API_KEY) {
    return {
      provider: "anthropic-vision",
      extracted: sanitizeExtractedBill(await extractWithAnthropic(files, process.env.ANTHROPIC_API_KEY)),
    };
  }
  if (fallbackText && fallbackText.trim().length > 0) {
    return {
      provider: "tesseract-rule-parser",
      extracted: sanitizeExtractedBill(parseIndianGstBillText(fallbackText)),
    };
  }
  return { needsClientOcr: true };
}

function tokenSimilarity(a: string, b: string): number {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 1);
  const ta = new Set(norm(a));
  const tb = new Set(norm(b));
  if (ta.size === 0 || tb.size === 0) return 0;
  let overlap = 0;
  for (const t of ta) {
    if (tb.has(t)) overlap++;
  }
  return overlap / Math.max(ta.size, tb.size);
}

export async function matchExtractedBillToOrg(
  prisma: PrismaClient,
  orgId: string,
  extracted: ExtractedBill
) {
  const [vendors, items] = await Promise.all([
    prisma.vendor.findMany({ where: { organizationId: orgId } }),
    prisma.item.findMany({ where: { organizationId: orgId, isActive: true } }),
  ]);

  // 1. Vendor matching: GSTIN -> Mobile -> Name
  let matchedVendor: { id: string; name: string; reason: string; confidence: "HIGH" | "MEDIUM" } | null = null;
  const extGstin = extracted.vendor.gstin?.trim().toUpperCase();
  const extPhone = extracted.vendor.mobile?.replace(/\D/g, "").slice(-10);
  const extName = extracted.vendor.name?.trim() || "";

  if (extGstin) {
    const byGstin = vendors.find((v) => v.gstin?.trim().toUpperCase() === extGstin);
    if (byGstin) {
      matchedVendor = { id: byGstin.id, name: byGstin.name, reason: "GSTIN match", confidence: "HIGH" };
    }
  }
  if (!matchedVendor && extPhone && extPhone.length >= 10) {
    const byPhone = vendors.find((v) => v.phone?.replace(/\D/g, "").slice(-10) === extPhone);
    if (byPhone) {
      matchedVendor = { id: byPhone.id, name: byPhone.name, reason: "Mobile match", confidence: "HIGH" };
    }
  }
  if (!matchedVendor && extName) {
    let best: { v: (typeof vendors)[number]; score: number } | null = null;
    for (const v of vendors) {
      const score =
        v.name.toLowerCase() === extName.toLowerCase() ? 1 : tokenSimilarity(extName, v.name);
      if (score >= 0.5 && (!best || score > best.score)) {
        best = { v, score };
      }
    }
    if (best) {
      matchedVendor = {
        id: best.v.id,
        name: best.v.name,
        reason: best.score >= 0.85 ? "Exact name match" : "Similar name match",
        confidence: best.score >= 0.85 ? "HIGH" : "MEDIUM",
      };
    }
  }

  // 2. Product matching: HSN + Name similarity
  const matchedItems = extracted.items.map((line) => {
    const lineName = line.name?.trim() || "";
    const lineHsn = line.hsnCode?.trim() || "";
    let best: { item: (typeof items)[number]; score: number; reason: string } | null = null;

    for (const it of items) {
      let score = lineName ? tokenSimilarity(lineName, it.name) : 0;
      const hsnMatch = Boolean(lineHsn && it.hsnCode && it.hsnCode.trim() === lineHsn);
      if (hsnMatch) score += 0.25;
      if (lineName && it.name.toLowerCase() === lineName.toLowerCase()) score = 1.25;
      if (score >= 0.45 && (!best || score > best.score)) {
        best = {
          item: it,
          score,
          reason: hsnMatch ? "HSN + Name match" : "Name similarity",
        };
      }
    }

    const confidence: "HIGH" | "MEDIUM" | "LOW" | "NONE" = !best
      ? "NONE"
      : best.score >= 0.85
        ? "HIGH"
        : best.score >= 0.6
          ? "MEDIUM"
          : "LOW";

    return {
      ...line,
      matchedItemId: best ? best.item.id : null,
      matchedItemName: best ? best.item.name : null,
      matchReason: best ? best.reason : null,
      confidence,
    };
  });

  // 3. Duplicate bill check
  let duplicateWarning: { purchaseId: string; purchaseNumber: string; reason: string } | null = null;
  if (matchedVendor) {
    const billNo = extracted.header.billNumber?.trim();
    if (billNo) {
      const dupByNo = await prisma.purchase.findFirst({
        where: {
          organizationId: orgId,
          vendorId: matchedVendor.id,
          vendorBillNo: billNo,
          status: { not: "CANCELLED" },
        },
        select: { id: true, purchaseNumber: true },
      });
      if (dupByNo) {
        duplicateWarning = {
          purchaseId: dupByNo.id,
          purchaseNumber: dupByNo.purchaseNumber,
          reason: `Vendor bill #${billNo} already exists (${dupByNo.purchaseNumber}).`,
        };
      }
    }
    if (!duplicateWarning && extracted.totals.grandTotal && extracted.header.billDate) {
      const d = new Date(extracted.header.billDate);
      if (!Number.isNaN(d.getTime())) {
        const start = new Date(d);
        start.setHours(0, 0, 0, 0);
        const end = new Date(d);
        end.setHours(23, 59, 59, 999);
        const dupByAmt = await prisma.purchase.findFirst({
          where: {
            organizationId: orgId,
            vendorId: matchedVendor.id,
            totalAmount: extracted.totals.grandTotal,
            purchaseDate: { gte: start, lte: end },
            status: { not: "CANCELLED" },
          },
          select: { id: true, purchaseNumber: true },
        });
        if (dupByAmt) {
          duplicateWarning = {
            purchaseId: dupByAmt.id,
            purchaseNumber: dupByAmt.purchaseNumber,
            reason: `A bill for the same vendor, date, and amount (${extracted.totals.grandTotal}) already exists (${dupByAmt.purchaseNumber}).`,
          };
        }
      }
    }
  }

  return { matchedVendor, matchedItems, duplicateWarning };
}

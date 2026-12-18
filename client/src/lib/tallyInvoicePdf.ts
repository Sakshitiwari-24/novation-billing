/// <reference types="vite/client" />
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { amountInWords, formatDate } from "./format";
import type { ShopProfile } from "../store/auth";
import type { PrintableInvoice } from "../components/print/InvoicePrintModal";

export type InvoiceCopyLabel =
  | "Original for Recipient"
  | "Duplicate for Transporter"
  | "Triplicate for Supplier";

let cachedRegularBase64: string | null = null;
let cachedBoldBase64: string | null = null;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function loadFontsForPdf(doc: jsPDF): Promise<string> {
  try {
    if (!cachedRegularBase64 || !cachedBoldBase64) {
      if (typeof window !== "undefined" && typeof fetch === "function") {
        const [{ default: regUrl }, { default: boldUrl }] = await Promise.all([
          import("dejavu-fonts-ttf/ttf/DejaVuSans.ttf?url"),
          import("dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf?url"),
        ]);
        const [regBuf, boldBuf] = await Promise.all([
          fetch(regUrl).then((r) => r.arrayBuffer()),
          fetch(boldUrl).then((r) => r.arrayBuffer()),
        ]);
        cachedRegularBase64 = arrayBufferToBase64(regBuf);
        cachedBoldBase64 = arrayBufferToBase64(boldBuf);
      } else {
        const fsMod = "node:fs";
        const pathMod = "node:path";
        const fs: any = await import(/* @vite-ignore */ fsMod);
        const path: any = await import(/* @vite-ignore */ pathMod);
        const cwd = (globalThis as any).process?.cwd?.() || ".";
        const regPath = path.resolve(cwd, "node_modules/dejavu-fonts-ttf/ttf/DejaVuSans.ttf");
        const boldPath = path.resolve(cwd, "node_modules/dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf");
        const regAlt = path.resolve(cwd, "client/node_modules/dejavu-fonts-ttf/ttf/DejaVuSans.ttf");
        const boldAlt = path.resolve(cwd, "client/node_modules/dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf");
        const rFile = fs.existsSync(regPath) ? regPath : regAlt;
        const bFile = fs.existsSync(boldPath) ? boldPath : boldAlt;
        cachedRegularBase64 = fs.readFileSync(rFile).toString("base64");
        cachedBoldBase64 = fs.readFileSync(bFile).toString("base64");
      }
    }

    if (cachedRegularBase64 && cachedBoldBase64) {
      doc.addFileToVFS("DejaVuSans.ttf", cachedRegularBase64);
      doc.addFont("DejaVuSans.ttf", "DejaVuSans", "normal");
      doc.addFileToVFS("DejaVuSans-Bold.ttf", cachedBoldBase64);
      doc.addFont("DejaVuSans-Bold.ttf", "DejaVuSans", "bold");
      return "DejaVuSans";
    }
    return "helvetica";
  } catch {
    return "helvetica";
  }
}

export function sanitizeInvoiceFilename(invoiceNumber: string, invoiceDate: string): string {
  const safeNo = (invoiceNumber || "INV").replace(/[\\/:*?"<>|]+/g, "-").trim();
  const d = new Date(invoiceDate || Date.now());
  const datePart = isNaN(d.getTime())
    ? new Date().toISOString().slice(0, 10)
    : d.toISOString().slice(0, 10);
  return `Invoice_${safeNo}_${datePart}.pdf`;
}

function fmtNum(n: number): string {
  return Number(n || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatINRPlain(n: number, useRupeeSymbol: boolean): string {
  return `${useRupeeSymbol ? "₹" : "Rs."} ${fmtNum(n)}`;
}

function amountInWordsWithPaise(amount: number): string {
  const whole = Math.floor(Math.abs(amount));
  const paise = Math.round((Math.abs(amount) - whole) * 100);
  const base = amountInWords(whole);
  if (paise > 0) {
    return base.replace(/ Only$/, ` and ${paise}/100 Paise Only`);
  }
  return base;
}

const UT_CODES = new Set(["04", "07", "25", "26", "31", "34", "35", "38"]);

interface PdfImageData {
  dataUrl: string;
  format: "PNG" | "JPEG";
  width: number;
  height: number;
}

async function loadImageForPdf(url?: string | null): Promise<PdfImageData | null> {
  if (!url || typeof window === "undefined") return null;
  const src = url.trim();
  if (!src) return null;

  return new Promise((resolve) => {
    const img = new Image();
    if (!src.startsWith("data:")) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve(null);
          return;
        }
        // Rasterize via canvas so PNG/JPEG/WEBP/SVG all become reliable PNGs for jsPDF
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL("image/png");
        resolve({ dataUrl, format: "PNG", width: w, height: h });
      } catch {
        // Fallback if canvas is tainted by CORS on an external URL
        if (src.startsWith("data:image/jpeg") || src.startsWith("data:image/jpg")) {
          resolve({ dataUrl: src, format: "JPEG", width: 200, height: 200 });
        } else if (src.startsWith("data:image/png")) {
          resolve({ dataUrl: src, format: "PNG", width: 200, height: 200 });
        } else {
          resolve(null);
        }
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function fitInsideBox(imgW: number, imgH: number, maxW: number, maxH: number) {
  const ratio = Math.min(maxW / imgW, maxH / imgH);
  return {
    w: imgW * ratio,
    h: imgH * ratio,
  };
}

export interface TallyPdfOptions {
  copyLabel?: InvoiceCopyLabel;
}

export async function buildTallyInvoicePdf(
  invoice: PrintableInvoice,
  shop: ShopProfile,
  options: TallyPdfOptions = {}
): Promise<{ doc: jsPDF; fileName: string }> {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const [fontFamily, logoImg, sigImg] = await Promise.all([
    loadFontsForPdf(doc),
    loadImageForPdf(shop.logoUrl),
    loadImageForPdf(shop.signatureUrl),
  ]);
  const hasRupee = fontFamily === "DejaVuSans";

  const margin = 10;
  const pageWidth = 210;
  const pageHeight = 297;
  const contentWidth = pageWidth - margin * 2; // 190mm
  const copyLabel = options.copyLabel || "Original for Recipient";

  const docTitle =
    invoice.invoiceType === "BILL_OF_SUPPLY"
      ? "Bill of Supply"
      : invoice.invoiceType === "CHALLAN"
        ? "Delivery Challan"
        : invoice.invoiceType === "QUOTATION"
          ? "Quotation / Estimate"
          : invoice.invoiceType === "CREDIT_NOTE"
            ? "Credit Note"
            : "Tax Invoice";

  doc.setDrawColor(40, 40, 40);
  doc.setTextColor(0, 0, 0);
  doc.setLineWidth(0.2);

  // 1. Title & Copy Label
  doc.setFont(fontFamily, "bold");
  doc.setFontSize(12);
  doc.text(docTitle, pageWidth / 2, margin + 4, { align: "center" });

  doc.setFont(fontFamily, "normal");
  doc.setFontSize(8);
  doc.text(`(${copyLabel})`, pageWidth - margin, margin + 4, { align: "right" });

  let y = margin + 7;

  // 2. Seller + Invoice Metadata Grid
  const customFieldsList: { label: string; value: string }[] = (() => {
    try {
      const parsed = invoice.customFields ? JSON.parse(invoice.customFields) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  })();

  const sellerLines = [
    shop.name,
    [shop.address, shop.city, shop.state, shop.pincode].filter(Boolean).join(", "),
    shop.gstin ? `GSTIN/UIN: ${shop.gstin}` : "",
    `State Name: ${shop.state || "-"}, Code: ${shop.stateCode || "-"}`,
    `Contact: ${shop.phone || "-"}${shop.email ? ` | ${shop.email}` : ""}`,
  ]
    .filter(Boolean)
    .join("\n");

  const metaPairs: [string, string][] = [
    ["Invoice No.", invoice.invoiceNumber],
    ["Dated", formatDate(invoice.invoiceDate)],
    ["Delivery Note", invoice.invoiceType === "CHALLAN" ? invoice.invoiceNumber : "-"],
    ["Mode/Terms of Payment", invoice.status || "-"],
    ["Buyer's Order No.", invoice.poNumber || "-"],
    ["Order Dated", invoice.poDate ? formatDate(invoice.poDate) : "-"],
    ...customFieldsList.map((cf): [string, string] => [cf.label, cf.value]),
  ];

  const metaText = metaPairs.map(([k, v]) => `${k}: ${v}`).join("\n");

  // 3. Buyer & Consignee blocks
  const buyerAddr = [
    invoice.customer?.address,
    invoice.customer?.city,
    invoice.customerState,
    invoice.customer?.pincode,
  ]
    .filter(Boolean)
    .join(", ");

  const buyerStateCode = invoice.customerStateCode || shop.stateCode || "-";
  const buyerBlock = [
    invoice.customerName,
    buyerAddr,
    invoice.customerGstin ? `GSTIN/UIN: ${invoice.customerGstin}` : "GSTIN/UIN: Unregistered",
    `State Name: ${invoice.customerState || "-"}, Code: ${buyerStateCode}`,
    invoice.customerPhone ? `Contact: ${invoice.customerPhone}` : "",
    `Place of Supply: ${invoice.customerState || "-"} (${buyerStateCode})`,
  ]
    .filter(Boolean)
    .join("\n");

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: "grid",
    styles: {
      font: fontFamily,
      fontSize: 8.5,
      textColor: [0, 0, 0],
      lineColor: [40, 40, 40],
      lineWidth: 0.2,
      cellPadding: 2.2,
      overflow: "linebreak",
    },
    body: [
      [
        {
          content: sellerLines,
          styles: {
            fontStyle: "normal",
            minCellHeight: logoImg ? 20 : undefined,
            cellPadding: logoImg
              ? { top: 2.4, right: 2.2, bottom: 2.2, left: 20.5 }
              : 2.2,
          },
        },
        { content: metaText, styles: { fontStyle: "normal" } },
      ],
      [
        { content: `Consignee (Ship to)\n${buyerBlock}` },
        { content: `Buyer (Bill to)\n${buyerBlock}` },
      ],
    ],
    columnStyles: {
      0: { cellWidth: contentWidth * 0.52 },
      1: { cellWidth: contentWidth * 0.48 },
    },
    didDrawCell: (data) => {
      if (
        logoImg &&
        data.section === "body" &&
        data.row.index === 0 &&
        data.column.index === 0
      ) {
        const boxSize = 15.5;
        const { w, h } = fitInsideBox(logoImg.width, logoImg.height, boxSize, boxSize);
        const x = data.cell.x + 2.5 + (boxSize - w) / 2;
        const yPos = data.cell.y + 2.2 + (boxSize - h) / 2;
        doc.addImage(logoImg.dataUrl, logoImg.format, x, yPos, w, h);
      }
    },
  });

  y = (doc as any).lastAutoTable.finalY + 2;

  // 4. Items Table (Repeating header across pages, never splits a row)
  const itemRows = invoice.items.map((it, idx) => {
    const desc = it.itemNote ? `${it.itemName}\n(${it.itemNote})` : it.itemName;
    return [
      String(idx + 1),
      desc,
      it.hsnCode || "-",
      fmtNum(it.quantity),
      fmtNum(it.rate),
      it.unitName,
      fmtNum(it.discountAmount || 0),
      fmtNum(it.taxableAmount),
    ];
  });

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin, bottom: 16 },
    theme: "grid",
    showHead: "everyPage",
    rowPageBreak: "avoid",
    styles: {
      font: fontFamily,
      fontSize: 8,
      textColor: [0, 0, 0],
      lineColor: [40, 40, 40],
      lineWidth: 0.2,
      cellPadding: 1.8,
      overflow: "linebreak",
    },
    headStyles: {
      fillColor: [242, 242, 242],
      textColor: [0, 0, 0],
      fontStyle: "bold",
      halign: "center",
    },
    head: [["Sl\nNo", "Description of Goods", "HSN/SAC", "Quantity", "Rate", "Unit", "Discount", "Amount"]],
    body: itemRows,
    columnStyles: {
      0: { cellWidth: 10, halign: "center" },
      1: { cellWidth: 66, halign: "left" },
      2: { cellWidth: 18, halign: "center" },
      3: { cellWidth: 18, halign: "right" },
      4: { cellWidth: 20, halign: "right" },
      5: { cellWidth: 14, halign: "center" },
      6: { cellWidth: 18, halign: "right" },
      7: { cellWidth: 26, halign: "right" },
    },
  });

  y = (doc as any).lastAutoTable.finalY;

  // 5. Tax Summary Totals + Amount in Words + HSN Table + Footer
  // Ensure totals & signature block do not get awkwardly orphaned/cropped
  const estimatedSummaryHeight = 95;
  if (y + estimatedSummaryHeight > pageHeight - 14) {
    doc.addPage();
    y = margin;
  }

  const isUT = UT_CODES.has(shop.stateCode || "");
  const secondTaxLabel = isUT ? "UTGST" : "SGST";

  const taxRows: any[] = [
    ["Taxable Value", fmtNum(invoice.taxableAmount)],
  ];
  if (invoice.isInterState) {
    taxRows.push(["IGST", fmtNum(invoice.igstAmount)]);
  } else {
    taxRows.push(["CGST", fmtNum(invoice.cgstAmount)]);
    taxRows.push([secondTaxLabel, fmtNum(invoice.sgstAmount)]);
  }
  if (invoice.additionalChargeAmount && invoice.additionalChargeAmount !== 0) {
    taxRows.push([
      invoice.additionalChargeName || "Additional Charge",
      fmtNum(invoice.additionalChargeAmount),
    ]);
  }
  taxRows.push(["Round Off", fmtNum(invoice.roundOff)]);
  taxRows.push([
    { content: "Grand Total", styles: { fontStyle: "bold", fontSize: 9.5 } },
    {
      content: formatINRPlain(invoice.totalAmount, hasRupee),
      styles: { fontStyle: "bold", fontSize: 9.5 },
    },
  ]);

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: "grid",
    rowPageBreak: "avoid",
    styles: {
      font: fontFamily,
      fontSize: 8.5,
      textColor: [0, 0, 0],
      lineColor: [40, 40, 40],
      lineWidth: 0.2,
      cellPadding: 1.8,
    },
    body: taxRows,
    columnStyles: {
      0: { cellWidth: contentWidth - 36, halign: "right", fontStyle: "bold" },
      1: { cellWidth: 36, halign: "right" },
    },
  });

  y = (doc as any).lastAutoTable.finalY + 2;

  // 6. Total Amount in Words
  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: "grid",
    styles: {
      font: fontFamily,
      fontSize: 8.5,
      textColor: [0, 0, 0],
      lineColor: [40, 40, 40],
      lineWidth: 0.2,
      cellPadding: 2,
    },
    body: [
      [
        {
          content: `Amount Chargeable (in words)\n${amountInWordsWithPaise(invoice.totalAmount)}`,
          styles: { fontStyle: "bold" },
        },
        { content: "E. & O.E", styles: { halign: "right", valign: "bottom" } },
      ],
    ],
    columnStyles: {
      0: { cellWidth: contentWidth - 24 },
      1: { cellWidth: 24 },
    },
  });

  y = (doc as any).lastAutoTable.finalY + 2;

  // 7. HSN/SAC Tax Summary
  const hsnMap = new Map<
    string,
    {
      hsn: string;
      gstRate: number;
      taxable: number;
      cgst: number;
      sgst: number;
      igst: number;
      totalTax: number;
    }
  >();

  for (const it of invoice.items) {
    const hsn = it.hsnCode || "N/A";
    const key = `${hsn}-${it.gstRate}`;
    const prev = hsnMap.get(key) || {
      hsn,
      gstRate: it.gstRate,
      taxable: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
      totalTax: 0,
    };
    prev.taxable += it.taxableAmount;
    prev.cgst += it.cgstAmount;
    prev.sgst += it.sgstAmount;
    prev.igst += it.igstAmount;
    prev.totalTax += it.cgstAmount + it.sgstAmount + it.igstAmount;
    hsnMap.set(key, prev);
  }

  const totalTaxAll = invoice.cgstAmount + invoice.sgstAmount + invoice.igstAmount;

  const hsnHead = invoice.isInterState
    ? [["HSN/SAC", "Taxable Value", "IGST Rate", "IGST Amount", "Total Tax Amount"]]
    : [
        [
          "HSN/SAC",
          "Taxable Value",
          "CGST Rate",
          "CGST Amt",
          `${secondTaxLabel} Rate`,
          `${secondTaxLabel} Amt`,
          "Total Tax",
        ],
      ];

  const hsnBody = Array.from(hsnMap.values()).map((h) =>
    invoice.isInterState
      ? [h.hsn, fmtNum(h.taxable), `${h.gstRate}%`, fmtNum(h.igst), fmtNum(h.totalTax)]
      : [
          h.hsn,
          fmtNum(h.taxable),
          `${h.gstRate / 2}%`,
          fmtNum(h.cgst),
          `${h.gstRate / 2}%`,
          fmtNum(h.sgst),
          fmtNum(h.totalTax),
        ]
  );

  hsnBody.push(
    invoice.isInterState
      ? ["Total", fmtNum(invoice.taxableAmount), "", fmtNum(invoice.igstAmount), fmtNum(totalTaxAll)]
      : [
          "Total",
          fmtNum(invoice.taxableAmount),
          "",
          fmtNum(invoice.cgstAmount),
          "",
          fmtNum(invoice.sgstAmount),
          fmtNum(totalTaxAll),
        ]
  );

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: "grid",
    rowPageBreak: "avoid",
    styles: {
      font: fontFamily,
      fontSize: 7.8,
      textColor: [0, 0, 0],
      lineColor: [40, 40, 40],
      lineWidth: 0.2,
      cellPadding: 1.5,
      halign: "right",
    },
    headStyles: {
      fillColor: [242, 242, 242],
      textColor: [0, 0, 0],
      fontStyle: "bold",
      halign: "center",
    },
    head: hsnHead,
    body: hsnBody,
    columnStyles: { 0: { halign: "center" } },
  });

  y = (doc as any).lastAutoTable.finalY + 2;

  // Tax Amount in words + Reverse Charge + Bank Details + Declaration + Signature
  const bankDetails = [
    "Company's Bank Details",
    shop.legalName ? `A/c Holder's Name: ${shop.legalName}` : "",
    `Bank Name: ${shop.bankName || "-"}`,
    `A/c No.: ${shop.accountNumber || "-"}`,
    `Branch & IFS Code: ${shop.branchName || "-"} / ${shop.ifscCode || "-"}`,
    shop.upiId ? `UPI ID: ${shop.upiId}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const declarationText =
    "Declaration:\nWe declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.";

  const footerTopText = [
    `Tax Amount (in words): ${amountInWordsWithPaise(totalTaxAll)}`,
    `Tax is payable on reverse charge: ${invoice.reverseCharge ? "Yes" : "No"}`,
  ].join("\n");

  // Keep footer block intact on same page
  if (y + 42 > pageHeight - 14) {
    doc.addPage();
    y = margin;
  }

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    theme: "grid",
    rowPageBreak: "avoid",
    styles: {
      font: fontFamily,
      fontSize: 8,
      textColor: [0, 0, 0],
      lineColor: [40, 40, 40],
      lineWidth: 0.2,
      cellPadding: 2.2,
    },
    body: [
      [{ content: footerTopText, colSpan: 2 }],
      [
        { content: `${declarationText}\n\n${bankDetails}` },
        sigImg
          ? {
              content: "",
              styles: {
                halign: "right",
                valign: "bottom",
                fontStyle: "bold",
                minCellHeight: 30,
              },
            }
          : {
              content: `for ${shop.name}\n\n\n\nAuthorised Signatory`,
              styles: { halign: "right", valign: "bottom", fontStyle: "bold" },
            },
      ],
    ],
    columnStyles: {
      0: { cellWidth: contentWidth * 0.6 },
      1: { cellWidth: contentWidth * 0.4 },
    },
    didDrawCell: (data) => {
      if (
        sigImg &&
        data.section === "body" &&
        data.row.index === 1 &&
        data.column.index === 1
      ) {
        const rightX = data.cell.x + data.cell.width - 2.5;
        doc.setFont(fontFamily, "bold");
        doc.setFontSize(8);
        doc.text(`for ${shop.name}`, rightX, data.cell.y + 4.5, { align: "right" });

        const maxW = Math.min(38, data.cell.width - 6);
        const maxH = Math.max(12, data.cell.height - 14);
        const { w, h } = fitInsideBox(sigImg.width, sigImg.height, maxW, maxH);
        const imgX = rightX - w;
        const imgY = data.cell.y + 6.5 + (maxH - h) / 2;
        doc.addImage(sigImg.dataUrl, sigImg.format, imgX, imgY, w, h);

        doc.text("Authorised Signatory", rightX, data.cell.y + data.cell.height - 2.5, {
          align: "right",
        });
      }
    },
  });

  y = (doc as any).lastAutoTable.finalY + 3;

  // Render IRN / Signed QR ONLY if real e-invoicing data exists on the invoice
  if (invoice.irn) {
    doc.setFont(fontFamily, "normal");
    doc.setFontSize(7.5);
    doc.text(`IRN: ${invoice.irn}`, margin, y);
    y += 4;
  }

  doc.setFont(fontFamily, "normal");
  doc.setFontSize(8);
  doc.text("This is a Computer Generated Invoice", pageWidth / 2, Math.min(y + 2, pageHeight - 12), {
    align: "center",
  });

  // Page X of Y on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont(fontFamily, "normal");
    doc.setFontSize(8);
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - margin, pageHeight - 6, { align: "right" });
  }

  const fileName = sanitizeInvoiceFilename(invoice.invoiceNumber, invoice.invoiceDate);
  return { doc, fileName };
}

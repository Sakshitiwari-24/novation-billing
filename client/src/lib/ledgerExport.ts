import ExcelJS from "exceljs";
import type { ShopProfile } from "@/store/auth";
import { formatDate, formatINR } from "@/lib/format";

export interface LedgerPartyInfo {
  name: string;
  gstin?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  phone?: string | null;
}

export interface LedgerRow {
  date: string;
  type: string;
  ref: string;
  debit?: number;
  credit?: number;
  runningBalance: number;
  notes?: string | null;
}

export interface LedgerPrintExportInput {
  shop: ShopProfile | null | undefined;
  party: LedgerPartyInfo;
  rows: LedgerRow[];
  closingBalance: number;
  isPayable?: boolean;
}

function safeCell(val: unknown): string {
  const s = String(val ?? "");
  if (/^[=+\-@\t\r]/.test(s)) return `'${s}`;
  return s;
}

function getDateSpan(rows: LedgerRow[]): { fromStr: string; toStr: string } {
  const today = formatDate(new Date().toISOString());
  if (!rows.length) return { fromStr: today, toStr: today };
  const sorted = [...rows]
    .map((r) => new Date(r.date).getTime())
    .filter((t) => !Number.isNaN(t))
    .sort((a, b) => a - b);
  if (!sorted.length) return { fromStr: today, toStr: today };
  return {
    fromStr: formatDate(new Date(sorted[0]).toISOString()),
    toStr: formatDate(new Date(sorted[sorted.length - 1]).toISOString()),
  };
}

function computeTotals(rows: LedgerRow[]) {
  let totalDebit = 0;
  let totalCredit = 0;
  for (const r of rows) {
    totalDebit += Number(r.debit || 0);
    totalCredit += Number(r.credit || 0);
  }
  return {
    totalDebit: Math.round(totalDebit * 100) / 100,
    totalCredit: Math.round(totalCredit * 100) / 100,
  };
}

export async function exportLedgerAccountExcel(input: LedgerPrintExportInput) {
  const { shop, party, rows, closingBalance } = input;
  const { fromStr, toStr } = getDateSpan(rows);
  const { totalDebit, totalCredit } = computeTotals(rows);

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Ledger Account");

  ws.columns = [
    { width: 14 }, // A: Date
    { width: 28 }, // B: Particulars
    { width: 14 }, // C: Vch Type
    { width: 18 }, // D: Invoice No
    { width: 15 }, // E: Debit
    { width: 15 }, // F: Credit
    { width: 16 }, // G: Balance
  ];

  // Header block: Company (Left) vs Party (Right)
  ws.mergeCells("A1:C1");
  ws.getCell("A1").value = safeCell(shop?.name || "Company");
  ws.getCell("A1").font = { bold: true, size: 12 };

  ws.mergeCells("D1:G1");
  ws.getCell("D1").value = safeCell(party.name);
  ws.getCell("D1").font = { bold: true, size: 12 };
  ws.getCell("D1").alignment = { horizontal: "right" };

  ws.mergeCells("A2:C2");
  ws.getCell("A2").value = safeCell(shop?.gstin ? `GSTIN: ${shop.gstin}` : "");
  ws.mergeCells("D2:G2");
  ws.getCell("D2").value = safeCell(party.gstin ? `GSTIN: ${party.gstin}` : "");
  ws.getCell("D2").alignment = { horizontal: "right" };

  ws.mergeCells("A3:C3");
  ws.getCell("A3").value = safeCell(shop?.address || "");
  ws.mergeCells("D3:G3");
  ws.getCell("D3").value = safeCell(party.address || "");
  ws.getCell("D3").alignment = { horizontal: "right" };

  ws.mergeCells("A4:C4");
  ws.getCell("A4").value = safeCell([shop?.city, shop?.state].filter(Boolean).join(", "));
  ws.mergeCells("D4:G4");
  ws.getCell("D4").value = safeCell([party.city, party.state].filter(Boolean).join(", "));
  ws.getCell("D4").alignment = { horizontal: "right" };

  // Title block
  ws.mergeCells("B6:F6");
  ws.getCell("B6").value = "Ledger Account";
  ws.getCell("B6").font = { bold: true, size: 13 };
  ws.getCell("B6").alignment = { horizontal: "center" };

  ws.mergeCells("B7:F7");
  ws.getCell("B7").value = `${fromStr} to ${toStr}`;
  ws.getCell("B7").font = { size: 10, color: { argb: "FF475569" } };
  ws.getCell("B7").alignment = { horizontal: "center" };

  // Table header (Row 9)
  const headerRow = ws.getRow(9);
  headerRow.values = ["Date", "Particulars", "Vch Type", "Invoice No", "Debit", "Credit", "Balance"];
  headerRow.eachCell((cell, colNumber) => {
    cell.font = { bold: true, size: 10 };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
    cell.border = {
      top: { style: "medium", color: { argb: "FF0F172A" } },
      bottom: { style: "medium", color: { argb: "FF0F172A" } },
    };
    cell.alignment = { horizontal: colNumber >= 5 ? "right" : "left", vertical: "middle" };
  });

  // Data rows
  rows.forEach((r) => {
    const particulars = r.notes || (r.type === "OPENING" ? "Opening Balance" : r.type);
    const row = ws.addRow([
      formatDate(r.date),
      safeCell(particulars),
      safeCell(r.type),
      safeCell(r.ref),
      Number(r.debit || 0),
      Number(r.credit || 0),
      Number(r.runningBalance || 0),
    ]);
    for (let c = 5; c <= 7; c++) {
      const cell = row.getCell(c);
      cell.numFmt = "#,##0.00";
      cell.alignment = { horizontal: "right" };
    }
  });

  // Document count / Totals row
  const docTotalRow = ws.addRow([
    "",
    `${rows.length} Document${rows.length === 1 ? "" : "s"}`,
    "",
    "",
    totalDebit,
    totalCredit,
    "",
  ]);
  docTotalRow.eachCell((cell, colNumber) => {
    cell.font = { bold: true, size: 10 };
    cell.border = { top: { style: "thin", color: { argb: "FF0F172A" } } };
    if (colNumber >= 5) {
      cell.numFmt = "#,##0.00";
      cell.alignment = { horizontal: "right" };
    }
  });

  // Closing Balance row
  const closingRow = ws.addRow([
    "",
    "",
    "",
    "Closing Bal.",
    totalDebit,
    totalCredit,
    Number(closingBalance || 0),
  ]);
  closingRow.eachCell((cell, colNumber) => {
    cell.font = { bold: true, size: 10 };
    cell.border = {
      top: { style: "thin", color: { argb: "FF94A3B8" } },
      bottom: { style: "medium", color: { argb: "FF0F172A" } },
    };
    if (colNumber >= 5) {
      cell.numFmt = "#,##0.00";
      cell.alignment = { horizontal: "right" };
    }
  });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  const safeName = party.name.replace(/[^a-zA-Z0-9_-]+/g, "_");
  a.download = `Ledger_${safeName}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}

export function printLedgerAccount(input: LedgerPrintExportInput) {
  const { shop, party, rows, closingBalance } = input;
  const { fromStr, toStr } = getDateSpan(rows);
  const { totalDebit, totalCredit } = computeTotals(rows);

  const w = window.open("", "_blank", "width=900,height=720");
  if (!w) return;

  const esc = (v: unknown) =>
    String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

  const rowsHtml = rows
    .map((r) => {
      const particulars = r.notes || (r.type === "OPENING" ? "Opening Balance" : r.type);
      return `<tr>
        <td>${esc(formatDate(r.date))}</td>
        <td>${esc(particulars)}</td>
        <td>${esc(r.type)}</td>
        <td>${esc(r.ref)}</td>
        <td class="num">${Number(r.debit || 0).toFixed(2)}</td>
        <td class="num">${Number(r.credit || 0).toFixed(2)}</td>
        <td class="num"><strong>${esc(formatINR(r.runningBalance))}</strong></td>
      </tr>`;
    })
    .join("");

  w.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Ledger Account - ${esc(party.name)}</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    body { font-family: Arial, Helvetica, sans-serif; color: #111827; margin: 0; padding: 14px; font-size: 11px; }
    .top-grid { display: flex; justify-content: space-between; gap: 24px; margin-bottom: 14px; }
    .party-block { max-width: 48%; line-height: 1.45; }
    .party-block.right { text-align: right; }
    .party-title { font-size: 13px; font-weight: 700; margin-bottom: 2px; }
    .center-title { text-align: center; margin: 10px 0 12px; }
    .center-title h1 { margin: 0; font-size: 14px; font-weight: 700; }
    .center-title .dates { margin-top: 4px; font-size: 11px; color: #374151; }
    table { width: 100%; border-collapse: collapse; }
    th, td { padding: 5px 6px; text-align: left; font-size: 11px; }
    thead tr { border-top: 1.5px solid #000; border-bottom: 1.5px solid #000; }
    th { font-weight: 700; }
    .num { text-align: right; }
    .total-row { border-top: 1.5px solid #000; font-weight: 600; }
    .closing-row { border-top: 1px solid #9ca3af; border-bottom: 1.5px solid #000; font-weight: 700; }
    @media print { body { padding: 0; } }
  </style>
</head>
<body>
  <div class="top-grid">
    <div class="party-block">
      <div class="party-title">${esc(shop?.name || "Company")}</div>
      ${shop?.gstin ? `<div>${esc(shop.gstin)}</div>` : ""}
      ${shop?.address ? `<div>${esc(shop.address)}</div>` : ""}
      <div>${esc([shop?.city, shop?.state].filter(Boolean).join(", "))}</div>
    </div>
    <div class="party-block right">
      <div class="party-title">${esc(party.name)}</div>
      ${party.gstin ? `<div>${esc(party.gstin)}</div>` : ""}
      ${party.address ? `<div>${esc(party.address)}</div>` : ""}
      <div>${esc([party.city, party.state].filter(Boolean).join(", "))}</div>
    </div>
  </div>

  <div class="center-title">
    <h1>Ledger Account</h1>
    <div class="dates">${esc(fromStr)} &nbsp;to&nbsp; ${esc(toStr)}</div>
  </div>

  <table>
    <thead>
      <tr>
        <th>Date</th>
        <th>Particulars</th>
        <th>Vch Type</th>
        <th>Invoice No</th>
        <th class="num">Debit</th>
        <th class="num">Credit</th>
        <th class="num">Balance</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
      <tr class="total-row">
        <td></td>
        <td>${rows.length} Document${rows.length === 1 ? "" : "s"}</td>
        <td></td>
        <td></td>
        <td class="num">${totalDebit.toFixed(2)}</td>
        <td class="num">${totalCredit.toFixed(2)}</td>
        <td></td>
      </tr>
      <tr class="closing-row">
        <td></td>
        <td></td>
        <td></td>
        <td>Closing Bal.</td>
        <td class="num">${totalDebit.toFixed(2)}</td>
        <td class="num">${totalCredit.toFixed(2)}</td>
        <td class="num">${esc(formatINR(closingBalance))}</td>
      </tr>
    </tbody>
  </table>

  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`);
  w.document.close();
}

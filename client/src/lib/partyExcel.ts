import ExcelJS from "exceljs";
import * as XLSX from "xlsx";
import { sanitizeSpreadsheetCell } from "./export";

export type PartyImportKind = "CUSTOMER" | "VENDOR";

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function getPartyColumns(kind: PartyImportKind) {
  const nameHeader = kind === "CUSTOMER" ? "Customer Name" : "Vendor Name";
  return [
    { key: "name", header: nameHeader, required: true, width: 28 },
    { key: "contactPerson", header: "Contact Person", required: false, width: 22 },
    { key: "phone", header: "Mobile Number", required: false, width: 16 },
    { key: "alternateMobile", header: "Alternate Mobile", required: false, width: 16 },
    { key: "email", header: "Email", required: false, width: 24 },
    { key: "gstin", header: "GSTIN", required: false, width: 18 },
    { key: "pan", header: "PAN", required: false, width: 14 },
    { key: "registrationType", header: "Registration Type", required: false, width: 18 },
    { key: "address", header: "Billing Address", required: false, width: 30 },
    { key: "landmark", header: "Landmark", required: false, width: 20 },
    { key: "city", header: "City", required: false, width: 16 },
    { key: "state", header: "State", required: false, width: 18 },
    { key: "country", header: "Country", required: false, width: 14 },
    { key: "pincode", header: "Pincode", required: false, width: 12 },
    { key: "creditLimit", header: "Credit Limit", required: false, width: 14 },
    { key: "openingBalance", header: "Opening Balance", required: false, width: 16 },
    { key: "openingBalanceType", header: "Opening Balance Type", required: false, width: 22 },
    { key: "creditPeriod", header: "Credit Period", required: false, width: 14 },
    { key: "notes", header: "Notes", required: false, width: 24 },
  ] as const;
}

function triggerDownload(buffer: ArrayBuffer, fileName: string) {
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

function stylePartyHeaderRow(sheet: ExcelJS.Worksheet, cols: ReturnType<typeof getPartyColumns>) {
  const headerRow = sheet.getRow(1);
  headerRow.height = 26;
  cols.forEach((col, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.font = {
      bold: true,
      size: 11,
      color: { argb: col.required ? "FF991B1B" : "FF1E293B" },
    };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: col.required ? "FFFEE2E2" : "FFE2E8F0" },
    };
    cell.alignment = { vertical: "middle", horizontal: "left" };
    cell.border = {
      top: { style: "thin", color: { argb: "FFCBD5E1" } },
      bottom: { style: "medium", color: { argb: "FF94A3B8" } },
      left: { style: "thin", color: { argb: "FFCBD5E1" } },
      right: { style: "thin", color: { argb: "FFCBD5E1" } },
    };
  });
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  sheet.autoFilter = "A1:S1";
}

export async function downloadSamplePartyTemplate(kind: PartyImportKind) {
  const cols = getPartyColumns(kind);
  const wb = new ExcelJS.Workbook();
  wb.creator = "NovationBilling";
  wb.created = new Date();

  const sheet = wb.addWorksheet(kind === "CUSTOMER" ? "Customers" : "Vendors");
  sheet.columns = cols.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  stylePartyHeaderRow(sheet, cols);

  const sampleRow = sheet.addRow({
    name: kind === "CUSTOMER" ? "Apex Hardware & Builders" : "Astral Pipes Distributors",
    contactPerson: "Ramesh Verma",
    phone: "9876543210",
    alternateMobile: "",
    email: "accounts@example.in",
    gstin: "27AABCU9603R1ZM",
    pan: "AABCU9603R",
    registrationType: "Regular",
    address: "Plot 14, Industrial Estate",
    landmark: "Near Main Gate",
    city: "Pune",
    state: "Maharashtra",
    country: "India",
    pincode: "411001",
    creditLimit: 100000,
    openingBalance: 0,
    openingBalanceType: kind === "CUSTOMER" ? "Receivable" : "Payable",
    creditPeriod: 30,
    notes: "Sample record",
  });
  sampleRow.height = 20;

  const instr = wb.addWorksheet("Instructions");
  instr.columns = [
    { header: "Field Name", key: "field", width: 24 },
    { header: "Requirement", key: "req", width: 14 },
    { header: "Acceptable Format & Notes", key: "notes", width: 68 },
  ];
  const h = instr.getRow(1);
  h.height = 24;
  h.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF334155" } };
  });
  instr.views = [{ state: "frozen", ySplit: 1 }];
  instr.addRow([cols[0].header, "Required", "Company or party name (minimum 2 characters)."]);
  instr.addRow(["Mobile Number", "Optional", "10-digit mobile number."]);
  instr.addRow(["Email", "Optional", "Valid email address."]);
  instr.addRow(["GSTIN", "Optional", "15-character Indian GSTIN (e.g. 27AABCU9603R1ZM)."]);
  instr.addRow(["PAN", "Optional", "10-character PAN (e.g. AABCU9603R)."]);
  instr.addRow([
    "Opening Balance Type",
    "Optional",
    kind === "CUSTOMER" ? "Receivable or Advance" : "Payable or Advance",
  ]);

  const buf = await wb.xlsx.writeBuffer();
  triggerDownload(
    buf as ArrayBuffer,
    kind === "CUSTOMER" ? "sample_import_customers.xlsx" : "sample_import_vendors.xlsx"
  );
}

export async function exportPartiesToExcel(kind: PartyImportKind, records: any[]) {
  const cols = getPartyColumns(kind);
  const wb = new ExcelJS.Workbook();
  wb.creator = "NovationBilling";
  wb.created = new Date();

  const sheet = wb.addWorksheet(kind === "CUSTOMER" ? "Customers" : "Vendors");
  const exportCols = [
    ...cols.map((c) => ({ header: c.header, key: c.key, width: c.width })),
    { header: "Current Outstanding Balance", key: "currentBalance", width: 24 },
    { header: "Account Status", key: "accountStatus", width: 16 },
    { header: "Created Date", key: "createdDate", width: 15 },
  ];
  sheet.columns = exportCols;
  stylePartyHeaderRow(sheet, cols);
  for (let colIdx = 20; colIdx <= 22; colIdx++) {
    const cell = sheet.getRow(1).getCell(colIdx);
    cell.font = { bold: true, size: 11, color: { argb: "FF1E293B" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
    cell.alignment = { vertical: "middle", horizontal: "left" };
    cell.border = {
      top: { style: "thin", color: { argb: "FFCBD5E1" } },
      bottom: { style: "medium", color: { argb: "FF94A3B8" } },
      left: { style: "thin", color: { argb: "FFCBD5E1" } },
      right: { style: "thin", color: { argb: "FFCBD5E1" } },
    };
  }
  sheet.autoFilter = "A1:V1";

  const INR_FMT = '"₹"#,##0.00';

  for (const r of records) {
    const ob = Number(r.openingBalance ?? 0);
    const obType =
      ob < 0 ? "Advance" : kind === "CUSTOMER" ? "Receivable" : "Payable";
    const row = sheet.addRow({
      name: sanitizeSpreadsheetCell(r.name || ""),
      contactPerson: sanitizeSpreadsheetCell(r.contactPerson || ""),
      phone: sanitizeSpreadsheetCell(r.phone || ""),
      alternateMobile: "",
      email: sanitizeSpreadsheetCell(r.email || ""),
      gstin: sanitizeSpreadsheetCell(r.gstin || ""),
      pan: sanitizeSpreadsheetCell(r.pan || ""),
      registrationType: sanitizeSpreadsheetCell(r.registrationType || "Unregistered"),
      address: sanitizeSpreadsheetCell(r.address || ""),
      landmark: sanitizeSpreadsheetCell(r.landmark || ""),
      city: sanitizeSpreadsheetCell(r.city || ""),
      state: sanitizeSpreadsheetCell(r.state || ""),
      country: sanitizeSpreadsheetCell(r.country || "India"),
      pincode: sanitizeSpreadsheetCell(r.pincode || ""),
      creditLimit: Number(r.creditLimit ?? 0),
      openingBalance: Math.abs(ob),
      openingBalanceType: obType,
      creditPeriod: "",
      notes: "",
      currentBalance: Number(r.currentBalance ?? 0),
      accountStatus: r.isActive === false ? "Inactive" : "Active",
      createdDate: r.createdAt ? new Date(r.createdAt).toISOString().slice(0, 10) : "",
    });
    row.getCell(15).numFmt = INR_FMT;
    row.getCell(16).numFmt = INR_FMT;
    row.getCell(20).numFmt = INR_FMT;
  }

  const dateStr = new Date().toISOString().slice(0, 10);
  const buf = await wb.xlsx.writeBuffer();
  triggerDownload(
    buf as ArrayBuffer,
    kind === "CUSTOMER"
      ? `customers_export_${dateStr}.xlsx`
      : `vendors_export_${dateStr}.xlsx`
  );
}

export interface ValidatedPartyRow {
  rowNumber: number;
  status: "VALID" | "INVALID" | "DUPLICATE";
  errors: string[];
  data: {
    name: string;
    contactPerson: string;
    phone: string;
    alternateMobile: string;
    email: string;
    gstin: string;
    pan: string;
    registrationType: string;
    address: string;
    landmark: string;
    city: string;
    state: string;
    country: string;
    pincode: string;
    creditLimit: number;
    openingBalance: number;
    openingBalanceType: string;
    creditPeriod: number | null;
    notes: string;
  };
}

export async function parseAndValidatePartiesExcel(
  file: File,
  kind: PartyImportKind,
  existingRecords: any[]
): Promise<{
  rows: ValidatedPartyRow[];
  summary: { totalRows: number; validRows: number; invalidRows: number; duplicateRows: number };
}> {
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (!ext || !["xlsx", "xls"].includes(ext)) {
    throw new Error("Please upload a valid Excel file (.xlsx or .xls).");
  }
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array" });
  if (!wb.SheetNames.length) throw new Error("Workbook contains no sheets.");

  const matrix = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], {
    header: 1,
    defval: "",
  });
  if (matrix.length < 2) throw new Error("The uploaded Excel sheet has no rows.");

  const headerRow = (matrix[0] as unknown[]).map((h) => String(h ?? "").trim().toLowerCase());
  const colIdx = new Map<string, number>();
  headerRow.forEach((h, i) => {
    if (h) colIdx.set(h, i);
  });

  const getCell = (row: unknown[], ...names: string[]): string => {
    for (const n of names) {
      const idx = colIdx.get(n.toLowerCase());
      if (idx !== undefined) return String(row[idx] ?? "").trim();
    }
    return "";
  };

  const existingNames = new Set(existingRecords.map((r) => String(r.name || "").trim().toLowerCase()));
  const existingPhones = new Set(
    existingRecords
      .filter((r) => r.phone)
      .map((r) => String(r.phone).replace(/\D/g, "").slice(-10))
  );
  const existingGstins = new Set(
    existingRecords.filter((r) => r.gstin).map((r) => String(r.gstin).trim().toUpperCase())
  );

  const seenNames = new Set<string>();
  const seenPhones = new Set<string>();
  const seenGstins = new Set<string>();

  const rows: ValidatedPartyRow[] = [];

  for (let i = 1; i < matrix.length; i++) {
    const raw = matrix[i] as unknown[];
    if (!raw.some((c) => String(c ?? "").trim() !== "")) continue;

    const errors: string[] = [];
    const name = getCell(raw, "Customer Name", "Vendor Name", "Name", "Company Name");
    if (!name) errors.push(`${kind === "CUSTOMER" ? "Customer" : "Vendor"} Name is required`);
    else if (name.length < 2) errors.push("Name must be at least 2 characters");

    const phone = getCell(raw, "Mobile Number", "Mobile", "Phone", "Contact No");
    const phoneDigits = phone.replace(/\D/g, "");
    if (phone && phoneDigits.length < 6) errors.push("Mobile Number must have at least 6 digits");

    const email = getCell(raw, "Email");
    if (email && !EMAIL_REGEX.test(email)) errors.push("Invalid email format");

    const gstin = getCell(raw, "GSTIN").toUpperCase();
    if (gstin && !GSTIN_REGEX.test(gstin)) errors.push("Invalid 15-character GSTIN format");

    const pan = getCell(raw, "PAN").toUpperCase();
    if (pan && !PAN_REGEX.test(pan)) errors.push("Invalid 10-character PAN format");

    const rawCreditLimit = getCell(raw, "Credit Limit");
    const creditLimit = rawCreditLimit === "" ? 0 : Number(rawCreditLimit);
    if (!Number.isFinite(creditLimit) || creditLimit < 0) errors.push("Credit Limit must be >= 0");

    const rawOpening = getCell(raw, "Opening Balance");
    const openingBalance = rawOpening === "" ? 0 : Number(rawOpening);
    if (!Number.isFinite(openingBalance)) errors.push("Opening Balance must be a valid number");

    const defaultObType = kind === "CUSTOMER" ? "Receivable" : "Payable";
    const rawObType = getCell(raw, "Opening Balance Type") || defaultObType;
    const validObTypes = kind === "CUSTOMER" ? ["Receivable", "Advance"] : ["Payable", "Advance"];
    const openingBalanceType =
      validObTypes.find((t) => t.toLowerCase() === rawObType.toLowerCase()) || "";
    if (!openingBalanceType) {
      errors.push(`Opening Balance Type must be ${validObTypes.join(" or ")}`);
    }

    const rawCreditPeriod = getCell(raw, "Credit Period");
    const creditPeriod = rawCreditPeriod === "" ? null : Number(rawCreditPeriod);
    if (creditPeriod !== null && (!Number.isFinite(creditPeriod) || creditPeriod < 0)) {
      errors.push("Credit Period must be >= 0");
    }

    let isDuplicate = false;
    const nameKey = name.toLowerCase();
    const last10 = phoneDigits.slice(-10);
    if (name && (existingNames.has(nameKey) || seenNames.has(nameKey))) {
      isDuplicate = true;
      errors.push(`Duplicate name "${name}"`);
    } else if (last10.length >= 6 && (existingPhones.has(last10) || seenPhones.has(last10))) {
      isDuplicate = true;
      errors.push(`Duplicate mobile "${phone}"`);
    } else if (gstin && (existingGstins.has(gstin) || seenGstins.has(gstin))) {
      isDuplicate = true;
      errors.push(`Duplicate GSTIN "${gstin}"`);
    }

    if (name && !isDuplicate) seenNames.add(nameKey);
    if (last10.length >= 6 && !isDuplicate) seenPhones.add(last10);
    if (gstin && !isDuplicate) seenGstins.add(gstin);

    const status: ValidatedPartyRow["status"] = isDuplicate
      ? "DUPLICATE"
      : errors.length > 0
        ? "INVALID"
        : "VALID";

    rows.push({
      rowNumber: i + 1,
      status,
      errors,
      data: {
        name,
        contactPerson: getCell(raw, "Contact Person"),
        phone,
        alternateMobile: getCell(raw, "Alternate Mobile"),
        email,
        gstin,
        pan,
        registrationType: getCell(raw, "Registration Type") || "Unregistered",
        address: getCell(raw, "Billing Address", "Address"),
        landmark: getCell(raw, "Landmark"),
        city: getCell(raw, "City"),
        state: getCell(raw, "State") || "Maharashtra",
        country: getCell(raw, "Country") || "India",
        pincode: getCell(raw, "Pincode"),
        creditLimit: Number.isFinite(creditLimit) ? creditLimit : 0,
        openingBalance: Number.isFinite(openingBalance) ? openingBalance : 0,
        openingBalanceType: openingBalanceType || defaultObType,
        creditPeriod,
        notes: getCell(raw, "Notes"),
      },
    });
  }

  return {
    rows,
    summary: {
      totalRows: rows.length,
      validRows: rows.filter((r) => r.status === "VALID").length,
      invalidRows: rows.filter((r) => r.status === "INVALID").length,
      duplicateRows: rows.filter((r) => r.status === "DUPLICATE").length,
    },
  };
}

export async function downloadPartyErrorReport(rows: ValidatedPartyRow[], kind: PartyImportKind) {
  const errRows = rows.filter((r) => r.status !== "VALID");
  const wb = new ExcelJS.Workbook();
  const sheet = wb.addWorksheet("Import Errors");
  sheet.columns = [
    { header: "Row #", key: "rowNumber", width: 10 },
    { header: "Status", key: "status", width: 14 },
    { header: "Name", key: "name", width: 28 },
    { header: "Mobile", key: "phone", width: 16 },
    { header: "GSTIN", key: "gstin", width: 18 },
    { header: "Errors", key: "errors", width: 55 },
  ];
  sheet.getRow(1).eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF991B1B" } };
  });
  sheet.views = [{ state: "frozen", ySplit: 1 }];
  for (const r of errRows) {
    sheet.addRow({
      rowNumber: r.rowNumber,
      status: r.status,
      name: sanitizeSpreadsheetCell(r.data.name),
      phone: sanitizeSpreadsheetCell(r.data.phone),
      gstin: sanitizeSpreadsheetCell(r.data.gstin),
      errors: sanitizeSpreadsheetCell(r.errors.join("; ")),
    });
  }
  const buf = await wb.xlsx.writeBuffer();
  triggerDownload(
    buf as ArrayBuffer,
    `${kind.toLowerCase()}_import_errors_${new Date().toISOString().slice(0, 10)}.xlsx`
  );
}

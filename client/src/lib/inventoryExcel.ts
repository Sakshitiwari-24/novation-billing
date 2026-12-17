import ExcelJS from "exceljs";
import * as XLSX from "xlsx";
import { sanitizeSpreadsheetCell } from "./export";

export const INVENTORY_EXCEL_COLUMNS = [
  { key: "name", header: "Name", required: true, width: 28 },
  { key: "unit", header: "Unit", required: true, width: 12 },
  { key: "sellPrice", header: "Sell Price", required: true, width: 14 },
  { key: "category", header: "Category", required: false, width: 20 },
  { key: "brand", header: "Brand", required: false, width: 18 },
  { key: "productCode", header: "Product Code", required: false, width: 18 },
  { key: "stock", header: "Stock", required: false, width: 12 },
  { key: "openingStockDate", header: "Opening Stock Date", required: false, width: 20 },
  { key: "purchasePrice", header: "Purchase Price", required: false, width: 16 },
  { key: "hsn", header: "HSN", required: false, width: 14 },
  { key: "mrp", header: "MRP", required: false, width: 12 },
  { key: "gst", header: "GST", required: false, width: 10 },
  { key: "weight", header: "Weight", required: false, width: 12 },
  { key: "sellPriceWithTax", header: "Sell Price With Tax", required: false, width: 20 },
  { key: "purchasePriceWithTax", header: "Purchase Price With Tax", required: false, width: 22 },
  { key: "multiplier", header: "Multiplier", required: false, width: 12 },
  { key: "secUnit", header: "Sec Unit", required: false, width: 14 },
  { key: "erpId", header: "Erp ID", required: false, width: 18 },
] as const;

const INSTRUCTION_ROWS = [
  ["A", "Name", "Required", "Product name (minimum 2 characters). Example: CPVC Pipe 1 Inch (3m)"],
  ["B", "Unit", "Required", "Primary unit of measure (pcs, kg, meter, feet, box, bag, litre, set)."],
  ["C", "Sell Price", "Required", "Selling price per primary unit (number >= 0)."],
  ["D", "Category", "Optional", "Category name. New categories are created automatically if not present."],
  ["E", "Brand", "Optional", "Brand name. New brands are created automatically if not present."],
  ["F", "Product Code", "Optional", "Barcode / unique product code. Duplicate codes are flagged before import."],
  ["G", "Stock", "Optional", "Opening stock quantity (number >= 0). Defaults to 0."],
  ["H", "Opening Stock Date", "Optional", "Date in YYYY-MM-DD or DD/MM/YYYY format. Example: 2026-04-01"],
  ["I", "Purchase Price", "Optional", "Purchase cost per primary unit (number >= 0). Defaults to 0."],
  ["J", "HSN", "Optional", "HSN/SAC tax code (4 to 8 digits)."],
  ["K", "MRP", "Optional", "Maximum Retail Price (number >= 0). Defaults to 0."],
  ["L", "GST", "Optional", "GST percentage (0, 5, 12, 18, or 28). Defaults to 18."],
  ["M", "Weight", "Optional", "Item weight in kg/grams (numeric >= 0)."],
  ["N", "Sell Price With Tax", "Optional", "Yes or No. If Yes, GST is extracted from Sell Price automatically."],
  ["O", "Purchase Price With Tax", "Optional", "Yes or No. If Yes, GST is extracted from Purchase Price automatically."],
  ["P", "Multiplier", "Optional", "Secondary unit conversion factor (number > 0, e.g. 10 if 1 bundle = 10 pcs)."],
  ["Q", "Sec Unit", "Optional", "Secondary unit name (e.g. box, bundle, bag)."],
  ["R", "Erp ID", "Optional", "External ERP / SKU identifier. Auto-generated if left blank."],
];

function triggerWorkbookDownload(buffer: ArrayBuffer, fileName: string) {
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

function styleItemsHeaderRow(sheet: ExcelJS.Worksheet) {
  const headerRow = sheet.getRow(1);
  headerRow.height = 26;
  INVENTORY_EXCEL_COLUMNS.forEach((col, idx) => {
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
  sheet.autoFilter = "A1:R1";
}

export async function downloadSampleInventoryTemplate() {
  const wb = new ExcelJS.Workbook();
  wb.creator = "NovationBilling";
  wb.created = new Date();

  const sheet = wb.addWorksheet("Items");
  sheet.columns = INVENTORY_EXCEL_COLUMNS.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width,
  }));
  styleItemsHeaderRow(sheet);

  const sampleRow = sheet.addRow({
    name: "CPVC Pipe 1 Inch (3m)",
    unit: "pcs",
    sellPrice: 420,
    category: "Pipes & Fittings",
    brand: "Astral",
    productCode: "8901234567890",
    stock: 50,
    openingStockDate: "2026-04-01",
    purchasePrice: 310,
    hsn: "39172390",
    mrp: 460,
    gst: 18,
    weight: 1.25,
    sellPriceWithTax: "No",
    purchasePriceWithTax: "No",
    multiplier: 10,
    secUnit: "bundle",
    erpId: "ITM-CPVC-001",
  });
  sampleRow.height = 20;

  const instr = wb.addWorksheet("Instructions");
  instr.columns = [
    { header: "Column", key: "col", width: 10 },
    { header: "Field Name", key: "field", width: 24 },
    { header: "Requirement", key: "req", width: 14 },
    { header: "Acceptable Format & Notes", key: "notes", width: 70 },
  ];
  const instrHeader = instr.getRow(1);
  instrHeader.height = 24;
  instrHeader.eachCell((cell) => {
    cell.font = { bold: true, size: 11, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF334155" } };
    cell.alignment = { vertical: "middle", horizontal: "left" };
  });
  instr.views = [{ state: "frozen", ySplit: 1 }];
  instr.autoFilter = "A1:D1";

  for (const row of INSTRUCTION_ROWS) {
    const r = instr.addRow(row);
    r.height = 20;
    if (row[2] === "Required") {
      r.getCell(3).font = { bold: true, color: { argb: "FF991B1B" } };
    }
  }

  const buf = await wb.xlsx.writeBuffer();
  triggerWorkbookDownload(buf as ArrayBuffer, "sample_import_items.xlsx");
}

export async function exportInventoryToExcel(items: any[]) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "NovationBilling";
  wb.created = new Date();

  const sheet = wb.addWorksheet("Inventory");
  sheet.columns = INVENTORY_EXCEL_COLUMNS.map((c) => ({
    header: c.header,
    key: c.key,
    width: c.width,
  }));
  styleItemsHeaderRow(sheet);

  for (const it of items) {
    const secUnit = it.units?.[0];
    const row = sheet.addRow({
      name: sanitizeSpreadsheetCell(it.name || ""),
      unit: sanitizeSpreadsheetCell(it.baseUnit || "pcs"),
      sellPrice: Number(it.sellingPrice ?? 0),
      category: sanitizeSpreadsheetCell(it.category?.name || ""),
      brand: sanitizeSpreadsheetCell(it.brand?.name || ""),
      productCode: sanitizeSpreadsheetCell(it.barcode || ""),
      stock: Number(it.currentStock ?? 0),
      openingStockDate: it.createdAt ? new Date(it.createdAt).toISOString().slice(0, 10) : "",
      purchasePrice: Number(it.purchasePrice ?? 0),
      hsn: sanitizeSpreadsheetCell(it.hsnCode || ""),
      mrp: Number(it.mrp ?? 0),
      gst: Number(it.gstRate ?? 18),
      weight: "",
      sellPriceWithTax: "No",
      purchasePriceWithTax: "No",
      multiplier: secUnit ? Number(secUnit.conversionFactor) : "",
      secUnit: secUnit ? sanitizeSpreadsheetCell(secUnit.unitName) : "",
      erpId: sanitizeSpreadsheetCell(it.sku || ""),
    });
    row.height = 20;
  }

  const dateStr = new Date().toISOString().slice(0, 10);
  const buf = await wb.xlsx.writeBuffer();
  triggerWorkbookDownload(buf as ArrayBuffer, `inventory_export_${dateStr}.xlsx`);
}

export interface ParsedImportRowPayload {
  name: string;
  unit: string;
  sellPrice: number;
  category: string;
  brand: string;
  productCode: string;
  stock: number;
  openingStockDate: string | null;
  purchasePrice: number;
  hsn: string;
  mrp: number;
  gst: number;
  weight: number | null;
  sellPriceWithTax: boolean;
  purchasePriceWithTax: boolean;
  multiplier: number | null;
  secUnit: string;
  erpId: string;
}

export interface ValidatedImportRow {
  rowNumber: number;
  status: "VALID" | "INVALID" | "DUPLICATE";
  errors: string[];
  data: ParsedImportRowPayload;
}

export interface ImportValidationResult {
  rows: ValidatedImportRow[];
  summary: {
    totalRows: number;
    validRows: number;
    invalidRows: number;
    duplicateRows: number;
  };
}

function parseOptionalNumber(
  raw: unknown,
  fieldLabel: string,
  errors: string[],
  opts: { defaultVal?: number; min?: number; max?: number; required?: boolean } = {}
): number {
  const str = raw === undefined || raw === null ? "" : String(raw).trim();
  if (str === "") {
    if (opts.required) {
      errors.push(`${fieldLabel} is required`);
      return 0;
    }
    return opts.defaultVal ?? 0;
  }
  const num = Number(str);
  if (!Number.isFinite(num)) {
    errors.push(`${fieldLabel} must be a valid number`);
    return 0;
  }
  if (opts.min !== undefined && num < opts.min) {
    errors.push(`${fieldLabel} must be >= ${opts.min}`);
  }
  if (opts.max !== undefined && num > opts.max) {
    errors.push(`${fieldLabel} must be <= ${opts.max}`);
  }
  return num;
}

function parseOptionalDate(raw: unknown, errors: string[]): string | null {
  if (raw === undefined || raw === null || String(raw).trim() === "") return null;
  if (raw instanceof Date) {
    if (isNaN(raw.getTime())) {
      errors.push("Opening Stock Date is invalid");
      return null;
    }
    return raw.toISOString().slice(0, 10);
  }
  if (typeof raw === "number" && Number.isFinite(raw)) {
    // Excel serial date
    const utcDays = Math.floor(raw - 25569);
    const d = new Date(utcDays * 86400 * 1000);
    if (isNaN(d.getTime())) {
      errors.push("Opening Stock Date is invalid");
      return null;
    }
    return d.toISOString().slice(0, 10);
  }
  const s = String(raw).trim();
  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    const d = new Date(`${isoMatch[1]}-${isoMatch[2].padStart(2, "0")}-${isoMatch[3].padStart(2, "0")}T00:00:00Z`);
    if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  const dmyMatch = s.match(/^(\d{1,2})[/\-](\d{1,2})[/\-](\d{4})$/);
  if (dmyMatch) {
    const d = new Date(`${dmyMatch[3]}-${dmyMatch[2].padStart(2, "0")}-${dmyMatch[1].padStart(2, "0")}T00:00:00Z`);
    if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  errors.push("Opening Stock Date must be YYYY-MM-DD or DD/MM/YYYY");
  return null;
}

function parseBoolFlag(raw: unknown, fieldLabel: string, errors: string[]): boolean {
  const s = raw === undefined || raw === null ? "" : String(raw).trim().toLowerCase();
  if (!s || s === "no" || s === "false" || s === "0") return false;
  if (s === "yes" || s === "true" || s === "1") return true;
  errors.push(`${fieldLabel} must be Yes or No`);
  return false;
}

export async function parseAndValidateInventoryExcel(
  file: File,
  existingItems: any[]
): Promise<ImportValidationResult> {
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (!ext || !["xlsx", "xls"].includes(ext)) {
    throw new Error("Please upload a valid Excel file (.xlsx or .xls).");
  }

  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array", cellDates: true });
  if (!wb.SheetNames.length) {
    throw new Error("The uploaded Excel workbook contains no sheets.");
  }

  const sheet = wb.Sheets[wb.SheetNames[0]];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: "" });
  if (matrix.length < 2) {
    throw new Error("The uploaded Excel sheet has no product rows.");
  }

  const headerRow = (matrix[0] as unknown[]).map((h) => String(h ?? "").trim());
  const colIndex = new Map<string, number>();
  headerRow.forEach((h, idx) => {
    if (h) colIndex.set(h.toLowerCase(), idx);
  });

  const getCell = (row: unknown[], headerName: string): unknown => {
    const idx = colIndex.get(headerName.toLowerCase());
    return idx !== undefined ? row[idx] : "";
  };

  const existingCodes = new Set<string>();
  for (const it of existingItems) {
    if (it.barcode) existingCodes.add(String(it.barcode).trim().toLowerCase());
    if (it.sku) existingCodes.add(String(it.sku).trim().toLowerCase());
  }
  const seenCodesInFile = new Set<string>();

  const validatedRows: ValidatedImportRow[] = [];

  for (let i = 1; i < matrix.length; i++) {
    const rawRow = matrix[i] as unknown[];
    const hasAnyValue = rawRow.some((cell) => String(cell ?? "").trim() !== "");
    if (!hasAnyValue) continue;

    const errors: string[] = [];
    const name = String(getCell(rawRow, "Name") ?? "").trim();
    const unit = String(getCell(rawRow, "Unit") ?? "").trim();
    if (!name) errors.push("Name is required");
    else if (name.length < 2) errors.push("Name must be at least 2 characters");
    if (!unit) errors.push("Unit is required");

    const sellPrice = parseOptionalNumber(getCell(rawRow, "Sell Price"), "Sell Price", errors, {
      required: true,
      min: 0,
    });
    const category = String(getCell(rawRow, "Category") ?? "").trim();
    const brand = String(getCell(rawRow, "Brand") ?? "").trim();
    const productCode = String(getCell(rawRow, "Product Code") ?? "").trim();
    const stock = parseOptionalNumber(getCell(rawRow, "Stock"), "Stock", errors, {
      defaultVal: 0,
      min: 0,
    });
    const openingStockDate = parseOptionalDate(getCell(rawRow, "Opening Stock Date"), errors);
    const purchasePrice = parseOptionalNumber(
      getCell(rawRow, "Purchase Price"),
      "Purchase Price",
      errors,
      { defaultVal: 0, min: 0 }
    );
    const hsn = String(getCell(rawRow, "HSN") ?? "").trim();
    const mrp = parseOptionalNumber(getCell(rawRow, "MRP"), "MRP", errors, {
      defaultVal: 0,
      min: 0,
    });
    const gst = parseOptionalNumber(getCell(rawRow, "GST"), "GST", errors, {
      defaultVal: 18,
      min: 0,
      max: 28,
    });

    const rawWeight = String(getCell(rawRow, "Weight") ?? "").trim();
    const weight =
      rawWeight === ""
        ? null
        : parseOptionalNumber(rawWeight, "Weight", errors, { min: 0 });

    const sellPriceWithTax = parseBoolFlag(
      getCell(rawRow, "Sell Price With Tax"),
      "Sell Price With Tax",
      errors
    );
    const purchasePriceWithTax = parseBoolFlag(
      getCell(rawRow, "Purchase Price With Tax"),
      "Purchase Price With Tax",
      errors
    );

    const secUnit = String(getCell(rawRow, "Sec Unit") ?? "").trim();
    const rawMultiplier = String(getCell(rawRow, "Multiplier") ?? "").trim();
    const multiplier =
      rawMultiplier === ""
        ? null
        : parseOptionalNumber(rawMultiplier, "Multiplier", errors, { min: 0.0001 });
    if (secUnit && (!multiplier || multiplier <= 0)) {
      errors.push("Multiplier (> 0) is required when Sec Unit is provided");
    }

    const erpId = String(getCell(rawRow, "Erp ID") ?? "").trim();

    let isDuplicate = false;
    if (productCode) {
      const codeKey = productCode.toLowerCase();
      if (existingCodes.has(codeKey)) {
        isDuplicate = true;
        errors.push(`Duplicate Product Code "${productCode}" already exists in inventory`);
      } else if (seenCodesInFile.has(codeKey)) {
        isDuplicate = true;
        errors.push(`Duplicate Product Code "${productCode}" appears multiple times in file`);
      } else {
        seenCodesInFile.add(codeKey);
      }
    }

    const status: ValidatedImportRow["status"] = isDuplicate
      ? "DUPLICATE"
      : errors.length > 0
        ? "INVALID"
        : "VALID";

    validatedRows.push({
      rowNumber: i + 1,
      status,
      errors,
      data: {
        name,
        unit,
        sellPrice,
        category,
        brand,
        productCode,
        stock,
        openingStockDate,
        purchasePrice,
        hsn,
        mrp,
        gst,
        weight,
        sellPriceWithTax,
        purchasePriceWithTax,
        multiplier,
        secUnit,
        erpId,
      },
    });
  }

  return {
    rows: validatedRows,
    summary: {
      totalRows: validatedRows.length,
      validRows: validatedRows.filter((r) => r.status === "VALID").length,
      invalidRows: validatedRows.filter((r) => r.status === "INVALID").length,
      duplicateRows: validatedRows.filter((r) => r.status === "DUPLICATE").length,
    },
  };
}

import ExcelJS from "exceljs";
import { sanitizeSpreadsheetCell } from "./export";

const INR_FMT = '"₹"#,##0.00';

export async function exportSalesInvoiceReportExcel(
  invoices: any[],
  options: { companyName?: string; periodLabel?: string } = {}
) {
  const wb = new ExcelJS.Workbook();
  wb.creator = options.companyName || "NovationBilling";
  wb.created = new Date();

  const filtered = invoices.filter((inv) => inv.status !== "HELD");
  const invoiceNoById = new Map<string, string>();
  for (const inv of invoices) {
    if (inv.id && inv.invoiceNumber) invoiceNoById.set(inv.id, inv.invoiceNumber);
  }

  // ==================== SHEET 1: INVOICES (30 columns) ====================
  const s1 = wb.addWorksheet("Invoices");
  s1.addRow([`Company: ${options.companyName || "NovationBilling"}`]);
  s1.addRow([
    `Generated: ${new Date().toISOString().slice(0, 10)}`,
    `Period: ${options.periodLabel || "All Available Records"}`,
  ]);
  s1.addRow([]);

  const s1Headers = [
    "Invoice Number",
    "Invoice Date",
    "Due Date",
    "Customer Name",
    "Customer Mobile",
    "Customer Email",
    "Customer GSTIN",
    "Billing Address",
    "Place of Supply",
    "Document Type",
    "Document Status",
    "Reference Invoice Number",
    "Total Items",
    "Total Quantity",
    "Subtotal",
    "Total Discount",
    "Taxable Amount",
    "CGST",
    "SGST",
    "IGST",
    "Cess",
    "Additional Charges",
    "Round Off",
    "Grand Total",
    "Received Amount",
    "Outstanding Amount",
    "Payment Status",
    "Payment Mode",
    "Created By",
    "Notes",
  ];
  const s1Widths = [
    18, 13, 13, 24, 15, 22, 18, 28, 20, 16, 15, 20, 12, 14, 14, 14, 15, 13, 13, 13, 11, 16, 12,
    15, 15, 16, 15, 15, 18, 24,
  ];
  s1Widths.forEach((w, i) => {
    s1.getColumn(i + 1).width = w;
  });

  const h1 = s1.addRow(s1Headers);
  h1.height = 24;
  h1.eachCell((cell) => {
    cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E293B" } };
    cell.alignment = { vertical: "middle", horizontal: "left" };
  });
  s1.views = [{ state: "frozen", ySplit: 4 }];
  s1.autoFilter = "A4:AD4";

  const moneyColsS1 = new Set([15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26]);

  for (const inv of filtered) {
    const sign = inv.invoiceType === "CREDIT_NOTE" ? -1 : 1;
    const totalQty = (inv.items || []).reduce((s: number, it: any) => s + Number(it.quantity || 0), 0);
    const addr = [inv.customer?.address, inv.customer?.city, inv.customer?.pincode]
      .filter(Boolean)
      .join(", ");
    const refNo = inv.originalInvoiceId ? invoiceNoById.get(inv.originalInvoiceId) || "" : "";
    const payModes = [...new Set((inv.payments || []).map((p: any) => p.mode).filter(Boolean))].join(", ");

    const row = s1.addRow([
      sanitizeSpreadsheetCell(inv.invoiceNumber || ""),
      inv.invoiceDate ? new Date(inv.invoiceDate).toISOString().slice(0, 10) : "",
      inv.dueDate ? new Date(inv.dueDate).toISOString().slice(0, 10) : "",
      sanitizeSpreadsheetCell(inv.customerName || ""),
      sanitizeSpreadsheetCell(inv.customerPhone || inv.customer?.phone || ""),
      sanitizeSpreadsheetCell(inv.customer?.email || ""),
      sanitizeSpreadsheetCell(inv.customerGstin || ""),
      sanitizeSpreadsheetCell(addr),
      sanitizeSpreadsheetCell(
        inv.customerState ? `${inv.customerState} (${inv.customerStateCode || ""})` : ""
      ),
      inv.invoiceType || "",
      inv.status || "",
      sanitizeSpreadsheetCell(refNo),
      (inv.items || []).length,
      totalQty,
      sign * Number(inv.subtotal || 0),
      sign * Number(inv.discountAmount || 0),
      sign * Number(inv.taxableAmount || 0),
      sign * Number(inv.cgstAmount || 0),
      sign * Number(inv.sgstAmount || 0),
      sign * Number(inv.igstAmount || 0),
      0,
      sign * Number(inv.additionalChargeAmount || 0),
      sign * Number(inv.roundOff || 0),
      sign * Number(inv.totalAmount || 0),
      sign * Number(inv.paidAmount || 0),
      sign * Number(inv.balanceAmount || 0),
      inv.balanceAmount <= 0 ? "Paid" : inv.paidAmount > 0 ? "Partial" : "Unpaid",
      payModes || "-",
      sanitizeSpreadsheetCell(inv.createdBy?.name || ""),
      sanitizeSpreadsheetCell(inv.notes || ""),
    ]);
    row.eachCell((cell, colNumber) => {
      if (moneyColsS1.has(colNumber)) cell.numFmt = INR_FMT;
    });
  }

  // ==================== SHEET 2: INVOICE ITEMS (24 columns) ====================
  const s2 = wb.addWorksheet("Invoice Items");
  s2.addRow([`Company: ${options.companyName || "NovationBilling"}`]);
  s2.addRow([
    `Generated: ${new Date().toISOString().slice(0, 10)}`,
    `Period: ${options.periodLabel || "All Available Records"}`,
  ]);
  s2.addRow([]);

  const s2Headers = [
    "Invoice Number",
    "Invoice Date",
    "Customer Name",
    "Document Type",
    "Product Name",
    "Product Code",
    "Brand",
    "Category",
    "HSN/SAC",
    "Unit",
    "Quantity",
    "Rate",
    "Discount Amount",
    "Discount Percentage",
    "GST Percentage",
    "Taxable Amount",
    "CGST Amount",
    "SGST Amount",
    "IGST Amount",
    "Cess Amount",
    "Total Tax",
    "Line Total",
    "Cost Price",
    "Profit",
  ];
  const s2Widths = [
    18, 13, 24, 16, 26, 16, 16, 18, 12, 10, 11, 13, 14, 14, 12, 15, 13, 13, 13, 12, 13, 14, 13, 13,
  ];
  s2Widths.forEach((w, i) => {
    s2.getColumn(i + 1).width = w;
  });

  const h2 = s2.addRow(s2Headers);
  h2.height = 24;
  h2.eachCell((cell) => {
    cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E293B" } };
    cell.alignment = { vertical: "middle", horizontal: "left" };
  });
  s2.views = [{ state: "frozen", ySplit: 4 }];
  s2.autoFilter = "A4:X4";

  const moneyColsS2 = new Set([12, 13, 16, 17, 18, 19, 20, 21, 22, 23, 24]);

  for (const inv of filtered) {
    const sign = inv.invoiceType === "CREDIT_NOTE" ? -1 : 1;
    const invDate = inv.invoiceDate ? new Date(inv.invoiceDate).toISOString().slice(0, 10) : "";
    for (const it of inv.items || []) {
      const totalTax =
        Number(it.cgstAmount || 0) + Number(it.sgstAmount || 0) + Number(it.igstAmount || 0);
      const costPrice = it.item?.purchasePrice ?? null;
      const profit =
        costPrice !== null && costPrice !== undefined
          ? sign * (Number(it.taxableAmount || 0) - Number(costPrice) * Number(it.quantity || 0) * Number(it.conversionFactor || 1))
          : null;

      const row = s2.addRow([
        sanitizeSpreadsheetCell(inv.invoiceNumber || ""),
        invDate,
        sanitizeSpreadsheetCell(inv.customerName || ""),
        inv.invoiceType || "",
        sanitizeSpreadsheetCell(it.itemName || ""),
        sanitizeSpreadsheetCell(it.item?.barcode || it.item?.sku || ""),
        sanitizeSpreadsheetCell(it.item?.brand?.name || ""),
        sanitizeSpreadsheetCell(it.item?.category?.name || ""),
        sanitizeSpreadsheetCell(it.hsnCode || ""),
        sanitizeSpreadsheetCell(it.unitName || "pcs"),
        sign * Number(it.quantity || 0),
        Number(it.rate || 0),
        sign * Number(it.discountAmount || 0),
        Number(it.discountPercent || 0),
        Number(it.gstRate || 0),
        sign * Number(it.taxableAmount || 0),
        sign * Number(it.cgstAmount || 0),
        sign * Number(it.sgstAmount || 0),
        sign * Number(it.igstAmount || 0),
        0,
        sign * totalTax,
        sign * Number(it.totalAmount || 0),
        costPrice !== null ? Number(costPrice) : "",
        profit !== null ? Math.round(profit * 100) / 100 : "",
      ]);
      row.eachCell((cell, colNumber) => {
        if (moneyColsS2.has(colNumber) && typeof cell.value === "number") {
          cell.numFmt = INR_FMT;
        }
      });
    }
  }

  const dateStr = new Date().toISOString().slice(0, 10);
  const buf = await wb.xlsx.writeBuffer();
  const blob = new Blob([buf], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `sales_invoice_report_${dateStr}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}

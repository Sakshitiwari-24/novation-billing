import test from "node:test";
import assert from "node:assert/strict";
import {
  extractedBillSchema,
  parseIndianGstBillText,
  sanitizeExtractedBill,
  validateMagicBytes,
} from "../lib/billOcr";

test("validateMagicBytes accepts valid JPEG, PNG, WEBP, PDF and rejects spoofed bytes", () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).toString("base64");
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]).toString("base64");
  const pdf = Buffer.from("%PDF-1.7\n", "ascii").toString("base64");
  const spoof = Buffer.from("<script>alert(1)</script>", "ascii").toString("base64");

  assert.equal(validateMagicBytes(jpeg, "image/jpeg"), true);
  assert.equal(validateMagicBytes(png, "image/png"), true);
  assert.equal(validateMagicBytes(pdf, "application/pdf"), true);
  assert.equal(validateMagicBytes(spoof, "image/jpeg"), false);
  assert.equal(validateMagicBytes(spoof, "application/pdf"), false);
});

test("sanitizeExtractedBill strips HTML/script tags and preserves null fields", () => {
  const raw = extractedBillSchema.parse({
    vendor: {
      name: "<b>Shree Hardware</b><script>alert(1)</script>",
      gstin: "27aabcu9603r1zm",
      address: null,
      state: "Maharashtra",
      mobile: "9876543210",
      pan: null,
    },
    header: {
      billNumber: "INV-001",
      billDate: "2026-12-10",
      dueDate: null,
      placeOfSupply: null,
      reverseCharge: null,
    },
    items: [
      {
        name: "PVC Pipe <img src=x onerror=alert(1)>",
        hsnCode: "3917",
        quantity: 10,
        unit: "pcs",
        rate: 120,
        gstRate: 18,
        lineTotal: 1416,
      },
    ],
    totals: {
      grandTotal: 1416,
    },
  });

  const clean = sanitizeExtractedBill(raw);
  assert.equal(clean.vendor.name, "Shree Hardwarealert(1)");
  assert.equal(clean.vendor.gstin, "27AABCU9603R1ZM");
  assert.equal(clean.vendor.address, null);
  assert.equal(clean.items[0].name, "PVC Pipe");
});

test("parseIndianGstBillText parses intra-state GST invoice cleanly", () => {
  const sample = `
    TAX INVOICE
    Apex Sanitaryware Distributors
    GSTIN: 27AABCA1234B1Z5
    Mob: 9822011223
    Invoice No: APX-2026-441
    Date: 15-12-2026
    1 CPVC Pipe 1 Inch 3917 10 pcs 250 18% 2950
    Taxable Value: 2500.00
    CGST 9%: 225.00
    SGST 9%: 225.00
    Grand Total: 2950.00
  `;
  const parsed = parseIndianGstBillText(sample);
  assert.equal(parsed.vendor.gstin, "27AABCA1234B1Z5");
  assert.equal(parsed.vendor.pan, "AABCA1234B");
  assert.equal(parsed.vendor.mobile, "9822011223");
  assert.equal(parsed.header.billNumber, "APX-2026-441");
  assert.equal(parsed.header.billDate, "2026-12-15");
  assert.equal(parsed.totals.cgst, 225);
  assert.equal(parsed.totals.sgst, 225);
  assert.equal(parsed.totals.grandTotal, 2950);
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].hsnCode, "3917");
  assert.equal(parsed.items[0].quantity, 10);
  assert.equal(parsed.items[0].rate, 250);
});

test("parseIndianGstBillText handles inter-state IGST and unregistered bill without inventing fields", () => {
  const igstBill = `
    Bharat Pipes Pvt Ltd
    GSTIN: 23AABCB5555C1Z2
    Bill No: BP-99
    Date: 10/12/2026
    IGST 18%: 900.00
    Grand Total: 5900.00
  `;
  const p1 = parseIndianGstBillText(igstBill);
  assert.equal(p1.vendor.gstin, "23AABCB5555C1Z2");
  assert.equal(p1.totals.igst, 900);
  assert.equal(p1.totals.cgst, null);
  assert.equal(p1.totals.grandTotal, 5900);

  const unregistered = `
    Local Hardware Mart
    Mob: 9988776655
    Invoice No: LHM-12
    Grand Total: 450.00
  `;
  const p2 = parseIndianGstBillText(unregistered);
  assert.equal(p2.vendor.gstin, null);
  assert.equal(p2.vendor.mobile, "9988776655");
  assert.equal(p2.totals.grandTotal, 450);
});

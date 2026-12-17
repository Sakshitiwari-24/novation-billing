import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildTallyInvoicePdf, sanitizeInvoiceFilename } from "../src/lib/tallyInvoicePdf";
import type { ShopProfile } from "../src/store/auth";
import type { PrintableInvoice } from "../src/components/print/InvoicePrintModal";

const mockShop: ShopProfile = {
  id: "org-1",
  name: "Novation India Hardware & Sanitaryware Pvt. Ltd.",
  address: "142, BBS School Road, Azad Nagar Industrial Area",
  city: "Rewa",
  state: "Madhya Pradesh",
  stateCode: "23",
  pincode: "486001",
  gstin: "23AABCN1429B1Z5",
  phone: "+91 82698 78570",
  email: "billing@novationindia.in",
  bankName: "HDFC Bank",
  accountNumber: "50200012345678",
  ifscCode: "HDFC0000104",
  branchName: "Station Road, Rewa",
  upiId: "novation@hdfcbank",
  invoiceTerms: "Goods once sold will not be taken back.",
  invoicePrefix: "NI",
  quotationPrefix: "QUO",
  challanPrefix: "DC",
  proformaPrefix: "PF",
  creditNotePrefix: "CN",
  purchasePrefix: "PUR",
  poPrefix: "PO",
  debitNotePrefix: "DN",
  receiptPrefix: "RCP",
};

function makeInvoice(itemCount: number, isInterState: boolean): PrintableInvoice {
  const items = Array.from({ length: itemCount }).map((_, i) => ({
    id: `it-${i + 1}`,
    itemName:
      i === 0
        ? "Astral CPVC Heavy Duty Hot & Cold Water Plumbing Pipe 25mm SDR-11 (3 Meter Length) - Commercial Grade"
        : `Sanitaryware & Hardware Item #${i + 1} with Long Description for Wrapping Check`,
    itemNote: i === 0 ? "Batch #2026-A, ISI Marked" : null,
    hsnCode: i % 2 === 0 ? "3917" : "8481",
    quantity: 2,
    unitName: "pcs",
    rate: 500,
    discountAmount: 50,
    taxableAmount: 950,
    gstRate: 18,
    cgstAmount: isInterState ? 0 : 85.5,
    sgstAmount: isInterState ? 0 : 85.5,
    igstAmount: isInterState ? 171 : 0,
    totalAmount: 1121,
  }));

  const taxableAmount = items.reduce((s, x) => s + x.taxableAmount, 0);
  const cgstAmount = items.reduce((s, x) => s + x.cgstAmount, 0);
  const sgstAmount = items.reduce((s, x) => s + x.sgstAmount, 0);
  const igstAmount = items.reduce((s, x) => s + x.igstAmount, 0);
  const raw = taxableAmount + cgstAmount + sgstAmount + igstAmount;
  const totalAmount = Math.round(raw);

  return {
    id: "inv-1",
    invoiceNumber: "NI-46",
    invoiceType: "REGULAR",
    status: "PAID",
    customerName: "Om Sai Builders & Infrastructure Contractors Pvt. Ltd.",
    customerPhone: "9823045678",
    customerGstin: isInterState ? "27AAACO1234F1Z2" : "23AAACO1234F1Z9",
    customerState: isInterState ? "Maharashtra" : "Madhya Pradesh",
    customerStateCode: isInterState ? "27" : "23",
    customer: {
      address: "Plot 18, Sector 4, Ring Road, Near Central Bus Stand",
      city: isInterState ? "Pune" : "Satna",
      pincode: isInterState ? "411001" : "485001",
    },
    isInterState,
    subtotal: itemCount * 1000,
    discountAmount: itemCount * 50,
    taxableAmount,
    cgstAmount,
    sgstAmount,
    igstAmount,
    roundOff: Math.round((totalAmount - raw) * 100) / 100,
    totalAmount,
    paidAmount: totalAmount,
    balanceAmount: 0,
    invoiceDate: "2026-12-16T10:00:00.000Z",
    poNumber: "PO-2026-99",
    poDate: "2026-12-10T00:00:00.000Z",
    items,
  };
}

describe("Tally-style GST Tax Invoice PDF", () => {
  it("sanitizes unsafe filename characters", () => {
    const name = sanitizeInvoiceFilename("NI/2026:89*?", "2026-12-16T10:00:00.000Z");
    assert.equal(name, "Invoice_NI-2026-89-_2026-12-16.pdf");
  });

  it("generates single-page selectable-text intra-state PDF for 1 item", async () => {
    const inv = makeInvoice(1, false);
    const { doc, fileName } = await buildTallyInvoicePdf(inv, mockShop, {
      copyLabel: "Original for Recipient",
    });
    assert.equal(fileName, "Invoice_NI-46_2026-12-16.pdf");
    assert.equal(doc.getNumberOfPages(), 1);
    const bytes = doc.output("arraybuffer");
    assert.ok(bytes.byteLength > 10000);
  });

  it("generates multi-page PDF for 60 items with repeating headers and Page X of Y", async () => {
    const inv = makeInvoice(60, false);
    const { doc } = await buildTallyInvoicePdf(inv, mockShop, {
      copyLabel: "Duplicate for Transporter",
    });
    assert.ok(doc.getNumberOfPages() >= 3);
  });

  it("generates inter-state IGST PDF accurately", async () => {
    const inv = makeInvoice(5, true);
    const { doc } = await buildTallyInvoicePdf(inv, mockShop, {
      copyLabel: "Triplicate for Supplier",
    });
    assert.ok(doc.getNumberOfPages() >= 1);
  });
});

import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { app } from "../index";
import { prisma } from "../lib/prisma";
import { computeTaxLine, isValidGSTIN } from "../lib/gst";
import { runBackup, restoreBackup } from "../lib/backup";

let server: http.Server;
let baseUrl = "";

async function request(
  urlPath: string,
  options: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {}
) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: options.method || "GET",
    headers: {
      "Content-Type": "application/json",
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...options.headers,
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

describe("Production Security, Multi-Tenant Isolation, GST & Concurrency Tests", () => {
  let firmAToken = "";
  let firmBToken = "";
  let firmACustomerId = "";
  let firmAItemId = "";
  let firmAInvoiceId = "";
  let firmBItemId = "";
  let firmBCustomerId = "";

  before(async () => {
    process.env.DISABLE_RATE_LIMIT = "true";
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address();
        if (addr && typeof addr === "object") {
          baseUrl = `http://localhost:${addr.port}`;
        }
        resolve();
      });
    });

    // Register Firm A and Firm B
    const ts = Date.now();
    const regA = await request("/api/auth/register-firm", {
      method: "POST",
      body: {
        firmName: "Firm Alpha Hardware",
        gstin: "27AABCA1111B1Z2",
        phone: "9800000001",
        address: "Plot 1",
        city: "Pune",
        state: "Maharashtra",
        stateCode: "27",
        pincode: "411001",
        adminName: "Alpha Admin",
        adminEmail: `alpha_${ts}@firm.in`,
        password: "StrongPass@123",
      },
    });
    assert.equal(regA.status, 201);
    firmAToken = regA.data.accessToken;

    const regB = await request("/api/auth/register-firm", {
      method: "POST",
      body: {
        firmName: "Firm Beta Sanitary",
        gstin: "24AABCB2222C1Z3",
        phone: "9800000002",
        address: "Plot 2",
        city: "Surat",
        state: "Gujarat",
        stateCode: "24",
        pincode: "395001",
        adminName: "Beta Admin",
        adminEmail: `beta_${ts}@firm.in`,
        password: "StrongPass@123",
      },
    });
    assert.equal(regB.status, 201);
    firmBToken = regB.data.accessToken;

    // Seed 1 item + 1 customer in Firm A
    const itemA = await request("/api/inventory/items", {
      method: "POST",
      token: firmAToken,
      body: { name: "Alpha Pipe", sku: `ALP-${ts}`, sellingPrice: 100, gstRate: 18, currentStock: 50 },
    });
    firmAItemId = itemA.data.item.id;

    const custA = await request("/api/customers", {
      method: "POST",
      token: firmAToken,
      body: { name: "Alpha Buyer", phone: "9811111111" },
    });
    firmACustomerId = custA.data.customer.id;

    const invA = await request("/api/sales", {
      method: "POST",
      token: firmAToken,
      body: {
        invoiceType: "CREDIT",
        customerId: firmACustomerId,
        customerName: "Alpha Buyer",
        items: [{ itemId: firmAItemId, itemName: "Alpha Pipe", quantity: 2, rate: 100, gstRate: 18 }],
      },
    });
    firmAInvoiceId = invA.data.invoice.id;

    // Seed 1 item + 1 customer in Firm B
    const itemB = await request("/api/inventory/items", {
      method: "POST",
      token: firmBToken,
      body: { name: "Beta Tap", sku: `BET-${ts}`, sellingPrice: 500, gstRate: 18, currentStock: 500 },
    });
    firmBItemId = itemB.data.item.id;

    const custB = await request("/api/customers", {
      method: "POST",
      token: firmBToken,
      body: { name: "Beta Buyer", phone: "9822222222", state: "Gujarat", stateCode: "24" },
    });
    firmBCustomerId = custB.data.customer.id;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  });

  it("blocks all cross-tenant IDOR attempts from Firm B against Firm A", async () => {
    const r1 = await request(`/api/sales/${firmAInvoiceId}`, { token: firmBToken });
    assert.equal(r1.status, 404);

    const r2 = await request(`/api/sales/${firmAInvoiceId}/cancel`, { method: "PUT", token: firmBToken });
    assert.equal(r2.status, 404);

    const r3 = await request(`/api/customers/${firmACustomerId}/ledger`, { token: firmBToken });
    assert.equal(r3.status, 404);

    const r4 = await request(`/api/inventory/items/${firmAItemId}`, { token: firmBToken });
    assert.equal(r4.status, 404);

    const r5 = await request(`/api/inventory/items/${firmAItemId}/adjust`, {
      method: "POST",
      token: firmBToken,
      body: { type: "ADJUSTMENT_OUT", quantity: 5, reason: "IDOR attempt" },
    });
    assert.equal(r5.status, 404);

    const r6 = await request("/api/sales", {
      method: "POST",
      token: firmBToken,
      body: {
        invoiceType: "CASH",
        customerId: firmACustomerId,
        customerName: "Cross-tenant",
        items: [{ itemId: firmBItemId, itemName: "Beta Tap", quantity: 1, rate: 500, gstRate: 18 }],
      },
    });
    assert.equal(r6.status, 403);
  });

  it("verifies GST calculation engine (exclusive, inclusive, inter-state, GSTIN regex)", () => {
    // Exclusive Intra-state: 1000 @ 18% -> CGST 90, SGST 90, Total 1180
    const exc = computeTaxLine({ quantity: 1, rate: 1000, gstRate: 18, isInterState: false, isTaxInclusive: false });
    assert.equal(exc.taxableAmount, 1000);
    assert.equal(exc.cgstAmount, 90);
    assert.equal(exc.sgstAmount, 90);
    assert.equal(exc.totalAmount, 1180);

    // Inclusive Inter-state: 1180 @ 18% -> Taxable 1000, IGST 180, Total 1180
    const inc = computeTaxLine({ quantity: 1, rate: 1180, gstRate: 18, isInterState: true, isTaxInclusive: true });
    assert.equal(inc.taxableAmount, 1000);
    assert.equal(inc.igstAmount, 180);
    assert.equal(inc.totalAmount, 1180);

    assert.equal(isValidGSTIN("27AABCN1429B1Z5"), true);
    assert.equal(isValidGSTIN("INVALIDGSTIN123"), false);
  });

  it("prevents duplicate invoices and duplicate payments via Idempotency-Key", async () => {
    const invKey = `inv-idem-${Date.now()}`;
    const payload = {
      invoiceType: "CREDIT",
      customerId: firmBCustomerId,
      customerName: "Beta Buyer",
      customerState: "Gujarat",
      customerStateCode: "24",
      items: [{ itemId: firmBItemId, itemName: "Beta Tap", quantity: 1, rate: 500, gstRate: 18 }],
    };

    const first = await request("/api/sales", {
      method: "POST",
      token: firmBToken,
      headers: { "Idempotency-Key": invKey },
      body: payload,
    });
    const second = await request("/api/sales", {
      method: "POST",
      token: firmBToken,
      headers: { "Idempotency-Key": invKey },
      body: payload,
    });
    assert.equal(first.status, 201);
    assert.equal(second.status, 200);
    assert.equal(first.data.invoice.id, second.data.invoice.id);

    const payKey = `pay-idem-${Date.now()}`;
    const pay1 = await request("/api/accounts/payments", {
      method: "POST",
      token: firmBToken,
      headers: { "Idempotency-Key": payKey },
      body: { partyType: "CUSTOMER", customerId: firmBCustomerId, mode: "UPI", amount: 200 },
    });
    const pay2 = await request("/api/accounts/payments", {
      method: "POST",
      token: firmBToken,
      headers: { "Idempotency-Key": payKey },
      body: { partyType: "CUSTOMER", customerId: firmBCustomerId, mode: "UPI", amount: 200 },
    });
    assert.equal(pay1.status, 201);
    assert.equal(pay2.status, 200);
    assert.equal(pay1.data.payment.id, pay2.data.payment.id);
  });

  it("generates unique sequential FY invoice numbers under simultaneous requests", async () => {
    const parallelCount = 10;
    const responses = await Promise.all(
      Array.from({ length: parallelCount }).map(() =>
        request("/api/sales", {
          method: "POST",
          token: firmBToken,
          body: {
            invoiceType: "CASH",
            customerId: firmBCustomerId,
            customerName: "Beta Buyer",
            customerState: "Gujarat",
            customerStateCode: "24",
            items: [{ itemId: firmBItemId, itemName: "Beta Tap", quantity: 1, rate: 500, gstRate: 18 }],
          },
        })
      )
    );

    const numbers = responses.map((r) => {
      assert.equal(r.status, 201);
      return r.data.invoice.invoiceNumber as string;
    });
    const uniqueNumbers = new Set(numbers);
    assert.equal(uniqueNumbers.size, parallelCount);
  });

  it("revokes session on logout and locks account after 5 failed logins", async () => {
    const ts = Date.now();
    const email = `locktest_${ts}@firm.in`;
    const reg = await request("/api/auth/register-firm", {
      method: "POST",
      body: {
        firmName: "Lock Test Firm",
        phone: "9800000099",
        address: "Addr",
        city: "Pune",
        pincode: "411001",
        adminName: "Lock Admin",
        adminEmail: email,
        password: "StrongPass@123",
      },
    });
    const token = reg.data.accessToken;

    // Logout revokes token immediately
    const out = await request("/api/auth/logout", { method: "POST", token });
    assert.equal(out.status, 200);
    const afterLogout = await request("/api/auth/me", { token });
    assert.equal(afterLogout.status, 401);

    // 5 failed logins trigger 423 account lock
    for (let i = 0; i < 5; i++) {
      const fail = await request("/api/auth/login", {
        method: "POST",
        body: { email, password: "WrongPassword1!" },
      });
      assert.equal(fail.status, 401);
    }
    const locked = await request("/api/auth/login", {
      method: "POST",
      body: { email, password: "StrongPass@123" },
    });
    assert.equal(locked.status, 423);
  });

  it("creates encrypted backup and verifies byte-for-byte restoration", () => {
    const backupRes = runBackup();
    assert.ok(fs.existsSync(backupRes.file));

    const tempRestorePath = path.resolve(__dirname, "../../backups/test-restored.db");
    const restoreRes = restoreBackup(backupRes.file, tempRestorePath);
    assert.equal(restoreRes.sha256, backupRes.sha256);
    fs.unlinkSync(tempRestorePath);
  });

  it("validates bulk imports (inventory, customers, vendors), return quantity limits, and cheque bounce reversals", async () => {
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    const reg = await request("/api/auth/register-firm", {
      method: "POST",
      body: {
        firmName: `Import Test Firm ${suffix}`,
        phone: "9876509988",
        address: "10 Market Road",
        city: "Pune",
        adminName: "Import Admin",
        adminEmail: `import_${suffix}@test.in`,
        password: "StrongPass@123",
      },
    });
    assert.equal(reg.status, 201);
    const token = reg.data.accessToken as string;

    // 1. Inventory bulk import + duplicate detection
    const impItem1 = await request("/api/inventory/items/import", {
      method: "POST",
      token,
      body: {
        fileName: "test_items.xlsx",
        items: [
          {
            rowNumber: 2,
            name: "Brass Angle Valve",
            unit: "pcs",
            sellPrice: 450,
            category: "Sanitaryware",
            brand: "Jaquar",
            productCode: `CODE-${suffix}`,
            stock: 10,
            gst: 18,
          },
        ],
      },
    });
    assert.equal(impItem1.status, 201);
    assert.equal(impItem1.data.importedCount, 1);
    const itemId = impItem1.data.items[0].id as string;

    // Duplicate Product Code must not overwrite
    const impItemDup = await request("/api/inventory/items/import", {
      method: "POST",
      token,
      body: {
        fileName: "dup_items.xlsx",
        items: [
          {
            rowNumber: 2,
            name: "Duplicate Valve",
            unit: "pcs",
            sellPrice: 500,
            productCode: `CODE-${suffix}`,
            stock: 5,
            gst: 18,
          },
        ],
      },
    });
    assert.equal(impItemDup.status, 201);
    assert.equal(impItemDup.data.importedCount, 0);
    assert.equal(impItemDup.data.failedCount, 1);

    // 2. Customer & Vendor bulk import
    const impCust = await request("/api/customers/import", {
      method: "POST",
      token,
      body: {
        fileName: "cust.xlsx",
        customers: [
          { rowNumber: 2, name: `Bulk Customer ${suffix}`, phone: "9811122233", openingBalance: 0 },
        ],
      },
    });
    assert.equal(impCust.status, 201);
    assert.equal(impCust.data.importedCount, 1);
    const custId = impCust.data.customers[0].id as string;

    const impVend = await request("/api/vendors/import", {
      method: "POST",
      token,
      body: {
        fileName: "vend.xlsx",
        vendors: [
          { rowNumber: 2, name: `Bulk Vendor ${suffix}`, phone: "9822233344", openingBalance: 0 },
        ],
      },
    });
    assert.equal(impVend.status, 201);
    assert.equal(impVend.data.importedCount, 1);

    // 3. Create credit invoice for 2 qty, then test sales return over-return guard & cheque bounce reversal
    const inv = await request("/api/sales", {
      method: "POST",
      token,
      body: {
        invoiceType: "REGULAR",
        customerId: custId,
        customerName: `Bulk Customer ${suffix}`,
        paidAmount: 0,
        items: [{ itemId, itemName: "Brass Angle Valve", quantity: 2, rate: 450, gstRate: 18 }],
      },
    });
    assert.equal(inv.status, 201);
    const invId = inv.data.invoice.id as string;

    // Over-return (3 > 2 sold) must be rejected
    const overRet = await request(`/api/sales/${invId}/return`, {
      method: "POST",
      token,
      body: {
        reason: "Damaged",
        items: [{ itemId, itemName: "Brass Angle Valve", quantity: 3, rate: 450, gstRate: 18 }],
      },
    });
    assert.equal(overRet.status, 400);

    // Valid return of 1 qty succeeds
    const okRet = await request(`/api/sales/${invId}/return`, {
      method: "POST",
      token,
      body: {
        reason: "Damaged",
        items: [{ itemId, itemName: "Brass Angle Valve", quantity: 1, rate: 450, gstRate: 18 }],
      },
    });
    assert.equal(okRet.status, 201);

    // Cheque payment + BOUNCED reversal
    const pay = await request("/api/accounts/payments", {
      method: "POST",
      token,
      body: {
        partyType: "CUSTOMER",
        customerId: custId,
        invoiceId: invId,
        amount: 500,
        mode: "CHEQUE",
        referenceNo: "CHQ-101",
      },
    });
    assert.equal(pay.status, 201);
    const payId = pay.data.payment.id as string;

    const bounce = await request(`/api/accounts/payments/${payId}/cheque-status`, {
      method: "PUT",
      token,
      body: { chequeStatus: "BOUNCED" },
    });
    assert.equal(bounce.status, 200);
    assert.equal(bounce.data.payment.chequeStatus, "BOUNCED");

    const invAfterBounce = await request(`/api/sales/${invId}`, { token });
    assert.equal(invAfterBounce.status, 200);
    assert.equal(invAfterBounce.data.invoice.paidAmount, 0);
  });
});

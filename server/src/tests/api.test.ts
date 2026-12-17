import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { app } from "../index";
import { prisma } from "../lib/prisma";

let server: http.Server;
let baseUrl = "";

async function request(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {}
) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || "GET",
    headers: {
      "Content-Type": "application/json",
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

describe("NovationBilling API Integration Tests", () => {
  let adminToken = "";
  let cashierToken = "";
  let accountantToken = "";

  before(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address();
        if (addr && typeof addr === "object") {
          baseUrl = `http://localhost:${addr.port}`;
        }
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  });

  it("GET /api/health returns ok", async () => {
    const res = await request("/api/health");
    assert.equal(res.status, 200);
    assert.equal(res.data.ok, true);
  });

  it("authenticates Admin, Cashier, and Accountant and enforces RBAC", async () => {
    const admin = await request("/api/auth/login", {
      method: "POST",
      body: { email: "admin@novationbilling.in", password: "Password@123" },
    });
    assert.equal(admin.status, 200);
    assert.ok(admin.data.accessToken);
    adminToken = admin.data.accessToken;

    const cashier = await request("/api/auth/login", {
      method: "POST",
      body: { email: "cashier@novationbilling.in", password: "Password@123" },
    });
    assert.equal(cashier.status, 200);
    cashierToken = cashier.data.accessToken;

    const accountant = await request("/api/auth/login", {
      method: "POST",
      body: { email: "accountant@novationbilling.in", password: "Password@123" },
    });
    assert.equal(accountant.status, 200);
    accountantToken = accountant.data.accessToken;

    // Cashier cannot list users
    const denied = await request("/api/admin/users", { token: cashierToken });
    assert.equal(denied.status, 403);

    // Accountant can read reports
    const rep = await request("/api/reports/dashboard", { token: accountantToken });
    assert.equal(rep.status, 200);
  });

  it("handles inventory listing, stock adjustment, and audit log", async () => {
    const inv = await request("/api/inventory/items", { token: adminToken });
    assert.equal(inv.status, 200);
    assert.ok(inv.data.items.length >= 10);

    const item = inv.data.items[0];
    const origStock = item.currentStock;

    const adj = await request(`/api/inventory/items/${item.id}/adjust`, {
      method: "POST",
      token: adminToken,
      body: { type: "ADJUSTMENT_IN", quantity: 5, reason: "Test recount" },
    });
    assert.equal(adj.status, 200);
    assert.equal(adj.data.item.currentStock, origStock + 5);

    // Revert adjustment
    await request(`/api/inventory/items/${item.id}/adjust`, {
      method: "POST",
      token: adminToken,
      body: { type: "ADJUSTMENT_OUT", quantity: 5, reason: "Revert test recount" },
    });

    const logs = await request("/api/admin/audit-logs?entity=ITEM", { token: adminToken });
    assert.equal(logs.status, 200);
    assert.ok(logs.data.logs.some((l: { action: string }) => l.action === "ADJUST_STOCK"));
  });

  it("creates intra-state and inter-state invoices, deducts stock, and processes returns", async () => {
    const itemsRes = await request("/api/inventory/items?search=Astral", { token: cashierToken });
    const pipe = itemsRes.data.items[0];
    const startStock = pipe.currentStock;

    const custRes = await request("/api/customers", { token: cashierToken });
    const mhCustomer = custRes.data.customers.find(
      (c: { stateCode: string }) => c.stateCode === "27"
    );
    const gjCustomer = custRes.data.customers.find(
      (c: { stateCode: string }) => c.stateCode === "24"
    );

    // 1. Intra-state CREDIT invoice using alternate unit (1 bundle = 10 pcs)
    const sale1 = await request("/api/sales", {
      method: "POST",
      token: cashierToken,
      body: {
        invoiceType: "CREDIT",
        customerId: mhCustomer.id,
        customerName: mhCustomer.name,
        customerState: mhCustomer.state,
        customerStateCode: mhCustomer.stateCode,
        paidAmount: 0,
        items: [
          {
            itemId: pipe.id,
            itemName: pipe.name,
            hsnCode: pipe.hsnCode,
            quantity: 1,
            unitName: "bundle",
            conversionFactor: 10,
            rate: 2950,
            gstRate: 18,
          },
        ],
      },
    });
    assert.equal(sale1.status, 201);
    assert.equal(sale1.data.invoice.isInterState, false);
    assert.ok(sale1.data.invoice.cgstAmount > 0);
    assert.ok(sale1.data.invoice.sgstAmount > 0);
    assert.equal(sale1.data.invoice.igstAmount, 0);

    // Check stock deducted by 10 pcs
    const afterSale1 = await request(`/api/inventory/items/${pipe.id}`, { token: cashierToken });
    assert.equal(afterSale1.data.item.currentStock, startStock - 10);

    // 2. Inter-state CASH invoice (IGST only)
    const sale2 = await request("/api/sales", {
      method: "POST",
      token: cashierToken,
      body: {
        invoiceType: "CASH",
        customerId: gjCustomer.id,
        customerName: gjCustomer.name,
        customerState: gjCustomer.state,
        customerStateCode: gjCustomer.stateCode,
        customerGstin: gjCustomer.gstin,
        items: [
          {
            itemId: pipe.id,
            itemName: pipe.name,
            hsnCode: pipe.hsnCode,
            quantity: 2,
            unitName: "pcs",
            conversionFactor: 1,
            rate: 310,
            gstRate: 18,
          },
        ],
      },
    });
    assert.equal(sale2.status, 201);
    assert.equal(sale2.data.invoice.isInterState, true);
    assert.equal(sale2.data.invoice.cgstAmount, 0);
    assert.ok(sale2.data.invoice.igstAmount > 0);

    // 3. Sales Return against sale1 (return 2 pcs)
    const ret = await request(`/api/sales/${sale1.data.invoice.id}/return`, {
      method: "POST",
      token: cashierToken,
      body: {
        reason: "Damaged piece",
        items: [
          {
            itemId: pipe.id,
            itemName: pipe.name,
            hsnCode: pipe.hsnCode,
            quantity: 2,
            unitName: "pcs",
            conversionFactor: 1,
            rate: 295,
            gstRate: 18,
          },
        ],
      },
    });
    assert.equal(ret.status, 201);
    assert.equal(ret.data.creditNote.invoiceType, "CREDIT_NOTE");

    // 4. Customer payment auto-adjusts oldest invoice
    const pay = await request("/api/accounts/payments", {
      method: "POST",
      token: cashierToken,
      body: {
        partyType: "CUSTOMER",
        customerId: mhCustomer.id,
        mode: "UPI",
        amount: 1000,
        referenceNo: "UPI-TEST-123",
      },
    });
    assert.equal(pay.status, 201);
    assert.ok(pay.data.payment.receiptNumber.startsWith("RCP-"));
  });

  it("creates Purchase Bill, updates stock, and generates GST/P&L reports", async () => {
    const vendors = await request("/api/vendors", { token: adminToken });
    const vendor = vendors.data.vendors[0];
    const items = await request("/api/inventory/items", { token: adminToken });
    const item = items.data.items[1];
    const beforeStock = item.currentStock;

    const pur = await request("/api/purchases", {
      method: "POST",
      token: adminToken,
      body: {
        purchaseType: "BILL",
        vendorId: vendor.id,
        vendorBillNo: "AST-9901",
        paidAmount: 0,
        items: [
          {
            itemId: item.id,
            itemName: item.name,
            hsnCode: item.hsnCode,
            quantity: 10,
            unitName: item.baseUnit,
            conversionFactor: 1,
            rate: item.purchasePrice,
            gstRate: item.gstRate,
          },
        ],
      },
    });
    assert.equal(pur.status, 201);

    const afterItem = await request(`/api/inventory/items/${item.id}`, { token: adminToken });
    assert.equal(afterItem.data.item.currentStock, beforeStock + 10);

    const gstReport = await request("/api/reports/gst", { token: accountantToken });
    assert.equal(gstReport.status, 200);
    assert.ok(gstReport.data.gstr1.outputTax > 0);
    assert.ok(gstReport.data.itc.inputTaxCredit > 0);

    const plReport = await request("/api/reports/profit-loss", { token: accountantToken });
    assert.equal(plReport.status, 200);
    assert.ok(plReport.data.summary.totalRevenue > 0);
  });

  it("registers a new buyer firm with completely isolated data", async () => {
    const uniqueEmail = `buyer_${Date.now()}@testfirm.in`;
    const reg = await request("/api/auth/register-firm", {
      method: "POST",
      body: {
        firmName: "Apex Sanitary & Pipes",
        gstin: "27AABCA1111B1Z2",
        phone: "9811199222",
        firmEmail: uniqueEmail,
        address: "10, Market Yard",
        city: "Nashik",
        state: "Maharashtra",
        stateCode: "27",
        pincode: "422001",
        adminName: "Rohan Mehta",
        adminEmail: uniqueEmail,
        password: "Password@123",
      },
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.data.shop.name, "Apex Sanitary & Pipes");
    assert.equal(reg.data.user.role, "ADMIN");

    const buyerToken = reg.data.accessToken;
    // New firm starts with 0 items and 0 customers (isolated from default firm)
    const items = await request("/api/inventory/items", { token: buyerToken });
    assert.equal(items.status, 200);
    assert.equal(items.data.items.length, 0);

    const custs = await request("/api/customers", { token: buyerToken });
    assert.equal(custs.status, 200);
    assert.equal(custs.data.customers.length, 0);
  });
});

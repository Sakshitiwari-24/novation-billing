import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth, requireRoles } from "../middleware/auth";
import { checkPlanLimit, enforceSubscriptionAccess } from "../middleware/subscription";
import { validateBody } from "../middleware/validate";
import { logAudit } from "../lib/audit";
import { isValidGSTIN } from "../lib/gst";

const router = Router();
router.use(requireAuth, enforceSubscriptionAccess);

const customerSchema = z.object({
  name: z.string().min(2),
  contactPerson: z.string().optional().default(""),
  phone: z.string().min(6),
  email: z.string().email().optional().or(z.literal("")),
  registrationType: z.string().optional().default("Unregistered"),
  pan: z.string().optional().default(""),
  address: z.string().optional().default(""),
  landmark: z.string().optional().default(""),
  city: z.string().optional().default(""),
  country: z.string().optional().default("India"),
  state: z.string().optional().default("Maharashtra"),
  stateCode: z.string().optional().default("27"),
  pincode: z.string().optional().default(""),
  gstin: z
    .string()
    .optional()
    .default("")
    .refine((v) => isValidGSTIN(v), "Invalid 15-character GSTIN format"),
  imageUrl: z.string().optional().nullable(),
  customerType: z.enum(["RETAIL", "CONTRACTOR", "WHOLESALE"]).default("RETAIL"),
  creditLimit: z.number().min(0).default(0),
  openingBalance: z.number().default(0),
  transportDelivery: z.string().optional().nullable(),
  transportName: z.string().optional().nullable(),
  transportPerson: z.string().optional().nullable(),
  transportPhone: z.string().optional().nullable(),
  transportId: z.string().optional().nullable(),
  vehicleNumber: z.string().optional().nullable(),
  transportDocNo: z.string().optional().nullable(),
  transportDocDate: z.string().optional().nullable(),
  ewayDistance: z.number().min(0).optional().nullable(),
});

router.get("/", requireAuth, async (req, res) => {
  const search = req.query.search ? String(req.query.search).trim() : "";
  const type = req.query.type ? String(req.query.type) : "";

  const customers = await prisma.customer.findMany({
    where: {
      organizationId: req.user!.organizationId,
      isActive: true,
      ...(type ? { customerType: type } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search } },
              { contactPerson: { contains: search } },
              { phone: { contains: search } },
              { email: { contains: search } },
              { gstin: { contains: search } },
              { pan: { contains: search } },
              { city: { contains: search } },
              { state: { contains: search } },
            ],
          }
        : {}),
    },
    orderBy: { name: "asc" },
  });
  res.json({ customers });
});

router.post(
  "/",
  requireAuth,
  requireRoles("ADMIN", "MANAGER", "CASHIER"),
  checkPlanLimit("customers"),
  validateBody(customerSchema),
  async (req, res) => {
    const data = req.body;
    const customer = await prisma.customer.create({
      data: {
        ...data,
        organizationId: req.user!.organizationId,
        email: data.email || null,
        currentBalance: data.openingBalance,
        transportDocDate: data.transportDocDate ? new Date(data.transportDocDate) : null,
      },
    });
    await logAudit({
      organizationId: req.user!.organizationId,
      userId: req.user!.id,
      userName: req.user!.name,
      action: "CREATE",
      entity: "CUSTOMER",
      entityId: customer.id,
      details: { name: customer.name, phone: customer.phone },
    });
    res.status(201).json({ customer });
  }
);

router.put(
  "/:id",
  requireAuth,
  requireRoles("ADMIN", "MANAGER"),
  validateBody(customerSchema.partial()),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const orgId = req.user!.organizationId;
    const existing = await prisma.customer.findFirst({ where: { id, organizationId: orgId } });
    if (!existing) {
      res.status(404).json({ error: "Customer not found" });
      return;
    }
    const data = req.body;
    const customer = await prisma.customer.update({
      where: { id },
      data: {
        ...data,
        email: data.email === "" ? null : data.email,
        ...(data.transportDocDate !== undefined
          ? { transportDocDate: data.transportDocDate ? new Date(data.transportDocDate) : null }
          : {}),
      },
    });
    await logAudit({
      organizationId: orgId,
      userId: req.user!.id,
      userName: req.user!.name,
      action: "UPDATE",
      entity: "CUSTOMER",
      entityId: customer.id,
      correlationId: req.correlationId,
      details: { name: customer.name },
    });
    res.json({ customer });
  }
);

router.delete(
  "/:id",
  requireAuth,
  requireRoles("ADMIN", "MANAGER"),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const orgId = req.user!.organizationId;
    const existing = await prisma.customer.findFirst({ where: { id, organizationId: orgId } });
    if (!existing) {
      res.status(404).json({ error: "Customer not found" });
      return;
    }
    const customer = await prisma.customer.update({
      where: { id },
      data: { isActive: false },
    });
    await logAudit({
      organizationId: orgId,
      userId: req.user!.id,
      userName: req.user!.name,
      action: "DELETE",
      entity: "CUSTOMER",
      entityId: customer.id,
      correlationId: req.correlationId,
      details: { name: customer.name },
    });
    res.json({ ok: true });
  }
);

router.get("/:id/ledger", requireAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  const orgId = req.user!.organizationId;
  const customer = await prisma.customer.findFirst({ where: { id, organizationId: orgId } });
  if (!customer) {
    res.status(404).json({ error: "Customer not found" });
    return;
  }

  const invoices = await prisma.invoice.findMany({
    where: {
      organizationId: orgId,
      customerId: id,
      status: { notIn: ["CANCELLED", "HELD"] },
      invoiceType: { in: ["REGULAR", "BILL_OF_SUPPLY", "CASH", "CREDIT", "CREDIT_NOTE"] },
    },
    orderBy: { invoiceDate: "asc" },
  });

  const payments = await prisma.payment.findMany({
    where: { organizationId: orgId, customerId: id, partyType: "CUSTOMER" },
    orderBy: { paymentDate: "asc" },
  });

  type LedgerRow = {
    date: Date;
    type: string;
    ref: string;
    debit: number;
    credit: number;
    notes?: string | null;
    runningBalance: number;
  };

  const events: Omit<LedgerRow, "runningBalance">[] = [];
  if (customer.openingBalance !== 0) {
    events.push({
      date: customer.createdAt,
      type: "OPENING",
      ref: "OPENING",
      debit: customer.openingBalance > 0 ? customer.openingBalance : 0,
      credit: customer.openingBalance < 0 ? Math.abs(customer.openingBalance) : 0,
      notes: "Opening Balance",
    });
  }

  for (const inv of invoices) {
    if (inv.invoiceType === "CREDIT_NOTE") {
      events.push({
        date: inv.invoiceDate,
        type: "CREDIT_NOTE",
        ref: inv.invoiceNumber,
        debit: 0,
        credit: inv.totalAmount,
        notes: inv.notes || "Sales Return",
      });
    } else {
      events.push({
        date: inv.invoiceDate,
        type: inv.invoiceType,
        ref: inv.invoiceNumber,
        debit: inv.totalAmount,
        credit: 0,
        notes: inv.notes,
      });
    }
  }

  for (const p of payments) {
    events.push({
      date: p.paymentDate,
      type: `PAYMENT (${p.mode})`,
      ref: p.receiptNumber,
      debit: 0,
      credit: p.amount,
      notes: p.notes || p.referenceNo,
    });
  }

  events.sort((a, b) => a.date.getTime() - b.date.getTime());

  let running = 0;
  const ledger: LedgerRow[] = events.map((ev) => {
    running = Math.round((running + ev.debit - ev.credit) * 100) / 100;
    return { ...ev, runningBalance: running };
  });

  res.json({ customer, ledger, closingBalance: running });
});

router.get("/reports/aging", requireAuth, async (req, res) => {
  const customers = await prisma.customer.findMany({
    where: {
      organizationId: req.user!.organizationId,
      isActive: true,
      currentBalance: { gt: 0 },
    },
    include: {
      invoices: {
        where: {
          status: { in: ["ISSUED", "PARTIAL"] },
          invoiceType: { in: ["CREDIT", "CASH"] },
          balanceAmount: { gt: 0 },
        },
      },
    },
    orderBy: { currentBalance: "desc" },
  });

  const now = Date.now();
  const aging = customers.map((c) => {
    let bucket0_30 = 0;
    let bucket31_60 = 0;
    let bucket60Plus = 0;
    let invoiceDueTotal = 0;

    for (const inv of c.invoices) {
      const days = Math.floor((now - inv.invoiceDate.getTime()) / (1000 * 60 * 60 * 24));
      invoiceDueTotal += inv.balanceAmount;
      if (days <= 30) bucket0_30 += inv.balanceAmount;
      else if (days <= 60) bucket31_60 += inv.balanceAmount;
      else bucket60Plus += inv.balanceAmount;
    }

    // If customer has opening balance not tied to invoices, put remainder in 60+
    const unallocated = Math.max(0, c.currentBalance - invoiceDueTotal);
    bucket60Plus += unallocated;

    return {
      customerId: c.id,
      name: c.name,
      phone: c.phone,
      customerType: c.customerType,
      totalDue: Math.round(c.currentBalance * 100) / 100,
      bucket0_30: Math.round(bucket0_30 * 100) / 100,
      bucket31_60: Math.round(bucket31_60 * 100) / 100,
      bucket60Plus: Math.round(bucket60Plus * 100) / 100,
    };
  });

  res.json({ aging });
});

const importCustomerRowSchema = z.object({
  rowNumber: z.number().int().positive().optional(),
  name: z.string().trim().min(2),
  contactPerson: z.string().trim().optional().default(""),
  phone: z.string().trim().optional().default(""),
  alternateMobile: z.string().trim().optional().default(""),
  email: z.string().trim().email().optional().or(z.literal("")),
  gstin: z
    .string()
    .trim()
    .optional()
    .default("")
    .refine((v) => isValidGSTIN(v), "Invalid 15-character GSTIN format"),
  pan: z.string().trim().optional().default(""),
  registrationType: z.string().trim().optional().default("Unregistered"),
  address: z.string().trim().optional().default(""),
  landmark: z.string().trim().optional().default(""),
  city: z.string().trim().optional().default(""),
  state: z.string().trim().optional().default("Maharashtra"),
  country: z.string().trim().optional().default("India"),
  pincode: z.string().trim().optional().default(""),
  creditLimit: z.number().min(0).default(0),
  openingBalance: z.number().default(0),
  openingBalanceType: z.enum(["Receivable", "Advance"]).default("Receivable"),
  creditPeriod: z.number().min(0).optional().nullable(),
  notes: z.string().trim().optional().default(""),
});

router.post(
  "/import",
  requireAuth,
  requireRoles("ADMIN", "MANAGER", "CASHIER"),
  validateBody(
    z.object({
      fileName: z.string().optional().default("customers.xlsx"),
      customers: z.array(importCustomerRowSchema).min(1).max(1000),
    })
  ),
  async (req, res) => {
    const orgId = req.user!.organizationId;
    const fileName = String(req.body.fileName || "customers.xlsx");
    const rows = req.body.customers as z.infer<typeof importCustomerRowSchema>[];

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.customer.findMany({
        where: { organizationId: orgId, isActive: true },
        select: { name: true, phone: true, gstin: true },
      });
      const existingNames = new Set(existing.map((c) => c.name.trim().toLowerCase()));
      const existingPhones = new Set(existing.filter((c) => c.phone).map((c) => c.phone.replace(/\D/g, "").slice(-10)));
      const existingGstins = new Set(existing.filter((c) => c.gstin).map((c) => c.gstin!.trim().toUpperCase()));

      const imported: any[] = [];
      const failed: { rowNumber?: number; name: string; reason: string }[] = [];

      for (const r of rows) {
        const nameKey = r.name.toLowerCase();
        const phoneDigits = r.phone ? r.phone.replace(/\D/g, "").slice(-10) : "";
        const gstinKey = r.gstin ? r.gstin.toUpperCase() : "";

        if (existingNames.has(nameKey)) {
          failed.push({ rowNumber: r.rowNumber, name: r.name, reason: `Customer "${r.name}" already exists` });
          continue;
        }
        if (phoneDigits && existingPhones.has(phoneDigits)) {
          failed.push({ rowNumber: r.rowNumber, name: r.name, reason: `Mobile "${r.phone}" already exists` });
          continue;
        }
        if (gstinKey && existingGstins.has(gstinKey)) {
          failed.push({ rowNumber: r.rowNumber, name: r.name, reason: `GSTIN "${gstinKey}" already exists` });
          continue;
        }

        const signedOpening =
          r.openingBalanceType === "Advance" ? -Math.abs(r.openingBalance) : Math.abs(r.openingBalance);

        const created = await tx.customer.create({
          data: {
            organizationId: orgId,
            name: r.name,
            contactPerson: r.contactPerson,
            phone: r.phone || "",
            email: r.email || "",
            gstin: gstinKey,
            pan: r.pan.toUpperCase(),
            registrationType: r.registrationType || "Unregistered",
            address: r.address,
            landmark: r.landmark,
            city: r.city,
            state: r.state || "Maharashtra",
            country: r.country || "India",
            pincode: r.pincode,
            creditLimit: r.creditLimit,
            openingBalance: signedOpening,
            currentBalance: signedOpening,
          },
        });

        existingNames.add(nameKey);
        if (phoneDigits) existingPhones.add(phoneDigits);
        if (gstinKey) existingGstins.add(gstinKey);
        imported.push(created);
      }

      return { imported, failed };
    });

    await logAudit({
      organizationId: orgId,
      userId: req.user!.id,
      userName: req.user!.name,
      action: "IMPORT",
      entity: "CUSTOMER",
      correlationId: req.correlationId,
      details: {
        fileName,
        totalSubmitted: rows.length,
        importedCount: result.imported.length,
        failedCount: result.failed.length,
      },
    });

    res.status(201).json({
      importedCount: result.imported.length,
      failedCount: result.failed.length,
      failedRecords: result.failed,
      customers: result.imported,
    });
  }
);

export default router;

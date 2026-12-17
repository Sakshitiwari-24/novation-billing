import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth, requireRoles } from "../middleware/auth";
import { validateBody } from "../middleware/validate";
import { logAudit } from "../lib/audit";
import { isValidGSTIN } from "../lib/gst";

const router = Router();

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
              { phone: { contains: search } },
              { gstin: { contains: search } },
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
  validateBody(customerSchema),
  async (req, res) => {
    const data = req.body;
    const customer = await prisma.customer.create({
      data: {
        ...data,
        organizationId: req.user!.organizationId,
        email: data.email || null,
        currentBalance: data.openingBalance,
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
      invoiceType: { in: ["CASH", "CREDIT", "CREDIT_NOTE"] },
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

export default router;

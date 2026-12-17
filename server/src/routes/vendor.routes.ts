import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth, requireRoles } from "../middleware/auth";
import { validateBody } from "../middleware/validate";
import { logAudit } from "../lib/audit";
import { isValidGSTIN } from "../lib/gst";

const router = Router();

const vendorSchema = z.object({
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
  bankName: z.string().optional().default(""),
  accountNumber: z.string().optional().default(""),
  ifscCode: z.string().optional().default(""),
  openingBalance: z.number().default(0),
});

router.get("/", requireAuth, async (req, res) => {
  const search = req.query.search ? String(req.query.search).trim() : "";
  const vendors = await prisma.vendor.findMany({
    where: {
      organizationId: req.user!.organizationId,
      isActive: true,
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
  res.json({ vendors });
});

router.post(
  "/",
  requireAuth,
  requireRoles("ADMIN", "MANAGER"),
  validateBody(vendorSchema),
  async (req, res) => {
    const data = req.body;
    const vendor = await prisma.vendor.create({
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
      entity: "VENDOR",
      entityId: vendor.id,
      details: { name: vendor.name },
    });
    res.status(201).json({ vendor });
  }
);

router.put(
  "/:id",
  requireAuth,
  requireRoles("ADMIN", "MANAGER"),
  validateBody(vendorSchema.partial()),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const orgId = req.user!.organizationId;
    const existing = await prisma.vendor.findFirst({ where: { id, organizationId: orgId } });
    if (!existing) {
      res.status(404).json({ error: "Vendor not found" });
      return;
    }
    const data = req.body;
    const vendor = await prisma.vendor.update({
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
      entity: "VENDOR",
      entityId: vendor.id,
      correlationId: req.correlationId,
      details: { name: vendor.name },
    });
    res.json({ vendor });
  }
);

router.delete(
  "/:id",
  requireAuth,
  requireRoles("ADMIN", "MANAGER"),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const orgId = req.user!.organizationId;
    const existing = await prisma.vendor.findFirst({ where: { id, organizationId: orgId } });
    if (!existing) {
      res.status(404).json({ error: "Vendor not found" });
      return;
    }
    const vendor = await prisma.vendor.update({
      where: { id },
      data: { isActive: false },
    });
    await logAudit({
      organizationId: orgId,
      userId: req.user!.id,
      userName: req.user!.name,
      action: "DELETE",
      entity: "VENDOR",
      entityId: vendor.id,
      correlationId: req.correlationId,
      details: { name: vendor.name },
    });
    res.json({ ok: true });
  }
);

router.get("/:id/ledger", requireAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  const orgId = req.user!.organizationId;
  const vendor = await prisma.vendor.findFirst({ where: { id, organizationId: orgId } });
  if (!vendor) {
    res.status(404).json({ error: "Vendor not found" });
    return;
  }

  const purchases = await prisma.purchase.findMany({
    where: {
      organizationId: orgId,
      vendorId: id,
      status: { not: "CANCELLED" },
      purchaseType: { in: ["BILL", "GRN", "DEBIT_NOTE"] },
    },
    orderBy: { purchaseDate: "asc" },
  });

  const payments = await prisma.payment.findMany({
    where: { organizationId: orgId, vendorId: id, partyType: "VENDOR" },
    orderBy: { paymentDate: "asc" },
  });

  type LedgerRow = {
    date: Date;
    type: string;
    ref: string;
    credit: number; // Payable increases on purchase
    debit: number;  // Payable decreases on payment / debit note
    notes?: string | null;
    runningBalance: number;
  };

  const events: Omit<LedgerRow, "runningBalance">[] = [];
  if (vendor.openingBalance !== 0) {
    events.push({
      date: vendor.createdAt,
      type: "OPENING",
      ref: "OPENING",
      credit: vendor.openingBalance > 0 ? vendor.openingBalance : 0,
      debit: vendor.openingBalance < 0 ? Math.abs(vendor.openingBalance) : 0,
      notes: "Opening Payable",
    });
  }

  for (const p of purchases) {
    if (p.purchaseType === "DEBIT_NOTE") {
      events.push({
        date: p.purchaseDate,
        type: "DEBIT_NOTE",
        ref: p.purchaseNumber,
        credit: 0,
        debit: p.totalAmount,
        notes: p.notes || "Purchase Return",
      });
    } else {
      events.push({
        date: p.purchaseDate,
        type: p.purchaseType,
        ref: p.purchaseNumber,
        credit: p.totalAmount,
        debit: 0,
        notes: p.vendorBillNo ? `Bill: ${p.vendorBillNo}` : p.notes,
      });
    }
  }

  for (const pay of payments) {
    events.push({
      date: pay.paymentDate,
      type: `PAYMENT (${pay.mode})`,
      ref: pay.receiptNumber,
      credit: 0,
      debit: pay.amount,
      notes: pay.notes || pay.referenceNo,
    });
  }

  events.sort((a, b) => a.date.getTime() - b.date.getTime());

  let running = 0;
  const ledger: LedgerRow[] = events.map((ev) => {
    running = Math.round((running + ev.credit - ev.debit) * 100) / 100;
    return { ...ev, runningBalance: running };
  });

  res.json({ vendor, ledger, closingPayable: running });
});

export default router;

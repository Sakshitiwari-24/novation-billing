import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth, requireRoles } from "../middleware/auth";
import { enforceSubscriptionAccess } from "../middleware/subscription";
import { validateBody } from "../middleware/validate";
import { logAudit } from "../lib/audit";
import { isValidGSTIN } from "../lib/gst";

const router = Router();
router.use(requireAuth, enforceSubscriptionAccess);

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
  const vendors = await prisma.vendor.findMany({
    where: {
      organizationId: req.user!.organizationId,
      isActive: true,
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
        transportDocDate: data.transportDocDate ? new Date(data.transportDocDate) : null,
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

const importVendorRowSchema = z.object({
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
  openingBalanceType: z.enum(["Payable", "Advance"]).default("Payable"),
  creditPeriod: z.number().min(0).optional().nullable(),
  notes: z.string().trim().optional().default(""),
});

router.post(
  "/import",
  requireAuth,
  requireRoles("ADMIN", "MANAGER", "INVENTORY_MANAGER"),
  validateBody(
    z.object({
      fileName: z.string().optional().default("vendors.xlsx"),
      vendors: z.array(importVendorRowSchema).min(1).max(1000),
    })
  ),
  async (req, res) => {
    const orgId = req.user!.organizationId;
    const fileName = String(req.body.fileName || "vendors.xlsx");
    const rows = req.body.vendors as z.infer<typeof importVendorRowSchema>[];

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.vendor.findMany({
        where: { organizationId: orgId, isActive: true },
        select: { name: true, phone: true, gstin: true },
      });
      const existingNames = new Set(existing.map((v) => v.name.trim().toLowerCase()));
      const existingPhones = new Set(existing.filter((v) => v.phone).map((v) => v.phone.replace(/\D/g, "").slice(-10)));
      const existingGstins = new Set(existing.filter((v) => v.gstin).map((v) => v.gstin!.trim().toUpperCase()));

      const imported: any[] = [];
      const failed: { rowNumber?: number; name: string; reason: string }[] = [];

      for (const r of rows) {
        const nameKey = r.name.toLowerCase();
        const phoneDigits = r.phone ? r.phone.replace(/\D/g, "").slice(-10) : "";
        const gstinKey = r.gstin ? r.gstin.toUpperCase() : "";

        if (existingNames.has(nameKey)) {
          failed.push({ rowNumber: r.rowNumber, name: r.name, reason: `Vendor "${r.name}" already exists` });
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

        const created = await tx.vendor.create({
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
      entity: "VENDOR",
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
      vendors: result.imported,
    });
  }
);

export default router;

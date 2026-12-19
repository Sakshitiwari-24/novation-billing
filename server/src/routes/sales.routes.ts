import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth, requireRoles } from "../middleware/auth";
import { checkPlanLimit, enforceSubscriptionAccess } from "../middleware/subscription";
import { validateBody } from "../middleware/validate";
import { logAudit } from "../lib/audit";
import { cleanPrefix, nextDocumentNumber, peekNextDocumentNumber, syncSequenceAtLeast } from "../lib/numbering";
import { computeTaxLine, isValidGSTIN, round2 } from "../lib/gst";
import { withRetry } from "../lib/retry";

const router = Router();
router.use(requireAuth, enforceSubscriptionAccess);

const lineSchema = z.object({
  itemId: z.string(),
  variantId: z.string().optional().nullable(),
  itemName: z.string(),
  itemNote: z.string().optional().nullable(),
  hsnCode: z.string().optional().nullable(),
  quantity: z.number().positive(),
  unitName: z
    .string()
    .optional()
    .nullable()
    .transform((v) => (v && v.trim() ? v.trim() : "pcs")),
  conversionFactor: z.number().positive().default(1),
  rate: z.number().min(0),
  discountPercent: z.number().min(0).max(100).default(0),
  discountAmount: z.number().min(0).default(0),
  gstRate: z.number().min(0).max(28),
});

const createInvoiceSchema = z.object({
  invoiceType: z
    .enum(["REGULAR", "BILL_OF_SUPPLY", "CASH", "CREDIT", "QUOTATION", "CHALLAN", "PROFORMA"])
    .default("REGULAR"),
  customInvoiceNumber: z.string().optional().nullable(),
  invoiceTitle: z.string().optional().nullable(),
  isHeld: z.boolean().default(false),
  customerId: z.string().optional().nullable(),
  customerName: z.string().trim().min(1).default("Walk-in Customer"),
  customerPhone: z.string().optional().nullable(),
  customerGstin: z
    .string()
    .optional()
    .nullable()
    .refine((v) => isValidGSTIN(v), "Invalid 15-character GSTIN format"),
  customerState: z
    .string()
    .optional()
    .nullable()
    .transform((v) => (v && v.trim() ? v.trim() : "Maharashtra")),
  customerStateCode: z
    .string()
    .optional()
    .nullable()
    .transform((v) => (v && v.trim() ? v.trim() : "27")),
  isTaxInclusive: z.boolean().default(false),
  idempotencyKey: z.string().optional().nullable(),
  paidAmount: z.number().min(0).default(0),
  adjustAdvanceAmount: z.number().min(0).default(0),
  paymentMode: z.enum(["CASH", "UPI", "CARD", "BANK_TRANSFER", "CHEQUE"]).default("CASH"),
  paymentRef: z.string().optional().nullable(),
  additionalChargeName: z.string().optional().nullable(),
  additionalChargeAmount: z.number().default(0),
  termsTitle: z.string().optional().nullable(),
  termsDetail: z.string().optional().nullable(),
  invoiceDate: z.string().optional().nullable(),
  poNumber: z.string().optional().nullable(),
  poDate: z.string().optional().nullable(),
  customFields: z
    .array(z.object({ label: z.string(), value: z.string() }))
    .optional()
    .nullable(),
  notes: z.string().optional().nullable(),
  dueDate: z.string().optional().nullable(),
  transportDelivery: z.string().optional().nullable(),
  transportName: z.string().optional().nullable(),
  transportPerson: z.string().optional().nullable(),
  transportPhone: z.string().optional().nullable(),
  transportId: z.string().optional().nullable(),
  vehicleNumber: z.string().optional().nullable(),
  transportDocNo: z.string().optional().nullable(),
  transportDocDate: z.string().optional().nullable(),
  ewayDistance: z.number().min(0).optional().nullable(),
  items: z.array(lineSchema).min(1),
});

function prefixForType(
  shop: {
    invoicePrefix: string;
    quotationPrefix: string;
    challanPrefix: string;
    proformaPrefix: string;
    creditNotePrefix: string;
  },
  type: string
) {
  switch (type) {
    case "QUOTATION":
      return shop.quotationPrefix;
    case "CHALLAN":
      return shop.challanPrefix;
    case "PROFORMA":
      return shop.proformaPrefix;
    case "CREDIT_NOTE":
      return shop.creditNotePrefix;
    default:
      return shop.invoicePrefix;
  }
}

router.get("/", requireAuth, async (req, res) => {
  const { invoiceType, status, customerId, search, from, to } = req.query;
  const where: Record<string, unknown> = { organizationId: req.user!.organizationId };
  if (invoiceType) where.invoiceType = String(invoiceType);
  if (status) where.status = String(status);
  if (customerId) where.customerId = String(customerId);
  if (search) {
    where.OR = [
      { invoiceNumber: { contains: String(search) } },
      { customerName: { contains: String(search) } },
      { customerPhone: { contains: String(search) } },
      { customerGstin: { contains: String(search) } },
      { items: { some: { itemName: { contains: String(search) } } } },
    ];
  }
  if (from || to) {
    where.invoiceDate = {
      ...(from ? { gte: new Date(String(from)) } : {}),
      ...(to ? { lte: new Date(String(to) + "T23:59:59.999Z") } : {}),
    };
  }

  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(5000, Math.max(1, Number(req.query.limit || 50)));
  const forExport = req.query.forExport === "1";

  const [invoices, total] = await Promise.all([
    prisma.invoice.findMany({
      where,
      include: {
        customer: true,
        createdBy: { select: { id: true, name: true } },
        ...(forExport ? { payments: { select: { mode: true } } } : {}),
        items: forExport
          ? {
              include: {
                item: {
                  select: {
                    barcode: true,
                    sku: true,
                    purchasePrice: true,
                    category: { select: { name: true } },
                    brand: { select: { name: true } },
                  },
                },
              },
            }
          : true,
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.invoice.count({ where }),
  ]);

  res.json({ invoices, pagination: { page, limit, total } });
});

router.post("/export-log", requireAuth, async (req, res) => {
  await logAudit({
    organizationId: req.user!.organizationId,
    userId: req.user!.id,
    userName: req.user!.name,
    action: "EXPORT",
    entity: "INVOICE",
    correlationId: req.correlationId,
    details: req.body || {},
  });
  res.json({ ok: true });
});

router.get("/next-number", requireAuth, async (req, res) => {
  const orgId = req.user!.organizationId;
  const type = String(req.query.invoiceType || "REGULAR");
  const shop =
    (await prisma.shopProfile.findUnique({ where: { id: orgId } })) ||
    (await prisma.shopProfile.create({ data: { id: orgId } }));
  const prefix = prefixForType(shop, type);
  const nextNumber = await peekNextDocumentNumber(prisma, prefix, orgId);
  res.json({ nextNumber, prefix: cleanPrefix(prefix) });
});

router.get("/:id", requireAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  const invoice = await prisma.invoice.findFirst({
    where: { id, organizationId: req.user!.organizationId },
    include: {
      customer: true,
      items: true,
      payments: true,
      createdBy: { select: { id: true, name: true } },
    },
  });
  if (!invoice) {
    res.status(404).json({ error: "Invoice not found" });
    return;
  }
  res.json({ invoice });
});

router.post(
  "/",
  requireAuth,
  requireRoles("ADMIN", "MANAGER", "CASHIER"),
  checkPlanLimit("invoices"),
  validateBody(createInvoiceSchema),
  async (req, res) => {
    const body = req.body as z.infer<typeof createInvoiceSchema>;
    const orgId = req.user!.organizationId;
    const idemKey =
      body.idempotencyKey ||
      (typeof req.headers["idempotency-key"] === "string" ? req.headers["idempotency-key"] : null);

    if (idemKey) {
      const existingByKey = await prisma.invoice.findFirst({
        where: { organizationId: orgId, idempotencyKey: idemKey },
        include: { items: true, customer: true },
      });
      if (existingByKey) {
        res.status(200).json({ invoice: existingByKey, idempotentReplay: true });
        return;
      }
    }

    let selectedCustomer: { id: string; currentBalance: number } | null = null;
    if (body.customerId) {
      const cust = await prisma.customer.findFirst({
        where: { id: body.customerId, organizationId: orgId },
        select: { id: true, currentBalance: true },
      });
      if (!cust) {
        res.status(403).json({ error: "Customer does not belong to your organization" });
        return;
      }
      selectedCustomer = cust;
    }

    const itemIds = [...new Set(body.items.map((l) => l.itemId))];
    const orgItems = await prisma.item.findMany({
      where: { id: { in: itemIds }, organizationId: orgId },
      select: { id: true },
    });
    if (orgItems.length !== itemIds.length) {
      res.status(403).json({ error: "One or more items do not belong to your organization" });
      return;
    }

    const shop =
      (await prisma.shopProfile.findUnique({ where: { id: orgId } })) ||
      (await prisma.shopProfile.create({ data: { id: orgId } }));

    const isInterState = body.customerStateCode !== shop.stateCode;
    let subtotal = 0;
    let discountAmount = 0;
    let taxableAmount = 0;
    let cgstAmount = 0;
    let sgstAmount = 0;
    let igstAmount = 0;
    let rawTotal = 0;

    const isBillOfSupply = body.invoiceType === "BILL_OF_SUPPLY";
    const computedItems = body.items.map((line) => {
      const effectiveGstRate = isBillOfSupply ? 0 : line.gstRate;
      const calc = computeTaxLine({
        quantity: line.quantity,
        rate: line.rate,
        discountPercent: line.discountPercent,
        discountAmount: line.discountAmount,
        gstRate: effectiveGstRate,
        isInterState,
        isTaxInclusive: body.isTaxInclusive,
      });
      subtotal += calc.grossAmount;
      discountAmount += calc.discountAmount;
      taxableAmount += calc.taxableAmount;
      cgstAmount += calc.cgstAmount;
      sgstAmount += calc.sgstAmount;
      igstAmount += calc.igstAmount;
      rawTotal += calc.totalAmount;
      return {
        itemId: line.itemId,
        variantId: line.variantId || null,
        itemName: line.itemName,
        itemNote: line.itemNote || null,
        hsnCode: line.hsnCode || null,
        quantity: line.quantity,
        unitName: line.unitName,
        conversionFactor: line.conversionFactor,
        rate: line.rate,
        discountPercent: line.discountPercent,
        discountAmount: calc.discountAmount,
        taxableAmount: calc.taxableAmount,
        gstRate: effectiveGstRate,
        cgstAmount: calc.cgstAmount,
        sgstAmount: calc.sgstAmount,
        igstAmount: calc.igstAmount,
        totalAmount: calc.totalAmount,
      };
    });

    const extraCharge = round2(body.additionalChargeAmount || 0);
    const totalWithExtra = rawTotal + extraCharge;
    const totalAmount = Math.round(totalWithExtra);
    const roundOff = round2(totalAmount - totalWithExtra);

    const affectsStock =
      !body.isHeld &&
      (body.invoiceType === "REGULAR" ||
        body.invoiceType === "BILL_OF_SUPPLY" ||
        body.invoiceType === "CASH" ||
        body.invoiceType === "CREDIT");

    const advancePayments =
      body.customerId && !body.isHeld && affectsStock
        ? await prisma.payment.findMany({
            where: {
              organizationId: orgId,
              customerId: body.customerId,
              partyType: "CUSTOMER",
              direction: "IN",
              invoiceId: null,
              approvalStatus: { not: "REJECTED" },
            },
            orderBy: { paymentDate: "asc" },
            select: { id: true, amount: true, adjustedAmount: true },
          })
        : [];

    const advanceFromPayments = round2(
      advancePayments.reduce((s, p) => s + Math.max(0, p.amount - (p.adjustedAmount || 0)), 0)
    );
    const negativeBalCredit =
      selectedCustomer && selectedCustomer.currentBalance < 0
        ? round2(Math.abs(selectedCustomer.currentBalance))
        : 0;
    const availableAdvance = round2(Math.max(advanceFromPayments, negativeBalCredit));

    if (
      !body.isHeld &&
      affectsStock &&
      body.adjustAdvanceAmount > 0 &&
      body.adjustAdvanceAmount > availableAdvance + 0.01
    ) {
      res.status(400).json({
        error: `Requested advance adjustment (₹${body.adjustAdvanceAmount}) exceeds available customer advance (₹${availableAdvance})`,
      });
      return;
    }

    const advanceAdjusted =
      !body.isHeld && affectsStock && body.adjustAdvanceAmount > 0
        ? round2(Math.min(body.adjustAdvanceAmount, availableAdvance, totalAmount))
        : 0;

    const cashPaidAmount = body.isHeld
      ? 0
      : body.invoiceType === "CASH"
        ? Math.min(body.paidAmount || totalAmount, Math.max(0, totalAmount - advanceAdjusted))
        : Math.min(body.paidAmount ?? 0, Math.max(0, totalAmount - advanceAdjusted));

    const paidAmount = round2(Math.min(totalAmount, cashPaidAmount + advanceAdjusted));
    const balanceAmount = round2(totalAmount - paidAmount);
    const status = body.isHeld
      ? "HELD"
      : body.invoiceType === "QUOTATION" ||
          body.invoiceType === "CHALLAN" ||
          body.invoiceType === "PROFORMA"
        ? "ISSUED"
        : balanceAmount <= 0
          ? "PAID"
          : paidAmount > 0
            ? "PARTIAL"
            : "UNPAID";

    const prefix = body.isHeld ? "HOLD" : prefixForType(shop, body.invoiceType);
    const cleaned = cleanPrefix(prefix);
    let customNo = body.customInvoiceNumber?.trim() || "";
    if (customNo) {
      // If user enters only digits (e.g. "5" or "89"), prepend the shop prefix (e.g. "NI-05", "NI-89")
      if (/^\d+$/.test(customNo)) {
        customNo = `${cleaned}-${customNo.padStart(2, "0")}`;
      }
      const dup = await prisma.invoice.findFirst({
        where: { organizationId: orgId, invoiceNumber: customNo },
      });
      if (dup) {
        res.status(409).json({ error: `Invoice number "${customNo}" already exists` });
        return;
      }
    }

    const invoice = await withRetry(() =>
      prisma.$transaction(async (tx) => {
        const invoiceNumber = customNo || (await nextDocumentNumber(tx, prefix, orgId));
        if (customNo) {
          const escapedPrefix = cleaned.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          const match = invoiceNumber.match(new RegExp(`^${escapedPrefix}-(\\d+)$`));
          if (match) {
            await syncSequenceAtLeast(tx, prefix, orgId, parseInt(match[1], 10));
          }
        }

        const created = await tx.invoice.create({
          data: {
            organizationId: orgId,
            invoiceNumber,
            invoiceTitle: body.invoiceTitle || null,
            idempotencyKey: idemKey || null,
            invoiceType: body.invoiceType,
            status,
            isTaxInclusive: body.isTaxInclusive,
          customerId: body.customerId || null,
          customerName: body.customerName,
          customerPhone: body.customerPhone || null,
          customerGstin: body.customerGstin || null,
          customerState: body.customerState,
          customerStateCode: body.customerStateCode,
          isInterState,
          subtotal: round2(subtotal),
          discountAmount: round2(discountAmount),
          taxableAmount: round2(taxableAmount),
          cgstAmount: round2(cgstAmount),
          sgstAmount: round2(sgstAmount),
          igstAmount: round2(igstAmount),
          roundOff,
          additionalChargeName: body.additionalChargeName || null,
          additionalChargeAmount: extraCharge,
          totalAmount,
          paidAmount,
          balanceAmount,
          termsTitle: body.termsTitle || null,
          termsDetail: body.termsDetail || null,
          poNumber: body.poNumber || null,
          poDate: body.poDate ? new Date(body.poDate) : null,
          customFields: body.customFields?.length ? JSON.stringify(body.customFields) : null,
          notes:
            advanceAdjusted > 0
              ? [body.notes, `Advance Adjusted: ₹${advanceAdjusted.toFixed(2)}`]
                  .filter(Boolean)
                  .join(" | ")
              : body.notes || null,
          transportDelivery: body.transportDelivery || null,
          transportName: body.transportName || null,
          transportPerson: body.transportPerson || null,
          transportPhone: body.transportPhone || null,
          transportId: body.transportId || null,
          vehicleNumber: body.vehicleNumber || null,
          transportDocNo: body.transportDocNo || null,
          transportDocDate: body.transportDocDate ? new Date(body.transportDocDate) : null,
          ewayDistance: body.ewayDistance ?? null,
          invoiceDate: body.invoiceDate ? new Date(body.invoiceDate) : new Date(),
          dueDate: body.dueDate ? new Date(body.dueDate) : null,
          createdById: req.user!.id,
          items: { create: computedItems },
        },
        include: { items: true, customer: true },
      });

      if (affectsStock) {
        for (const line of computedItems) {
          const baseQty = line.quantity * line.conversionFactor;
          await tx.item.update({
            where: { id: line.itemId },
            data: { currentStock: { decrement: baseQty } },
          });
          if (line.variantId) {
            await tx.itemVariant.update({
              where: { id: line.variantId },
              data: { currentStock: { decrement: baseQty } },
            });
          }
          await tx.stockMovement.create({
            data: {
              organizationId: req.user!.organizationId,
              itemId: line.itemId,
              variantId: line.variantId,
              type: "SALE",
              quantity: -baseQty,
              unitName: line.unitName,
              referenceType: "INVOICE",
              referenceId: created.id,
              reason: `Sale ${created.invoiceNumber}`,
              createdById: req.user!.id,
            },
          });
        }

        const customerBalInc = round2(balanceAmount + advanceAdjusted);
        if (body.customerId && customerBalInc > 0) {
          await tx.customer.update({
            where: { id: body.customerId },
            data: { currentBalance: { increment: customerBalInc } },
          });
        }

        if (advanceAdjusted > 0 && advancePayments.length > 0) {
          let remAdv = advanceAdjusted;
          for (const ap of advancePayments) {
            if (remAdv <= 0) break;
            const avail = round2(Math.max(0, ap.amount - (ap.adjustedAmount || 0)));
            if (avail <= 0) continue;
            const useAmt = round2(Math.min(remAdv, avail));
            await tx.payment.update({
              where: { id: ap.id },
              data: { adjustedAmount: { increment: useAmt } },
            });
            remAdv = round2(remAdv - useAmt);
          }
        }

        if (cashPaidAmount > 0) {
          const receiptNumber = await nextDocumentNumber(tx, shop.receiptPrefix, orgId);
          await tx.payment.create({
            data: {
              organizationId: orgId,
              receiptNumber,
              partyType: "CUSTOMER",
              customerId: body.customerId || null,
              invoiceId: created.id,
              direction: "IN",
              mode: body.paymentMode,
              amount: cashPaidAmount,
              referenceNo: body.paymentRef || null,
              notes: `Payment for ${created.invoiceNumber}`,
              createdById: req.user!.id,
            },
          });
        }
      }

      return created;
    }, { timeout: 15000 })
    );

    await logAudit({
      organizationId: orgId,
      userId: req.user!.id,
      userName: req.user!.name,
      action: "CREATE",
      entity: "INVOICE",
      entityId: invoice.id,
      details: {
        invoiceNumber: invoice.invoiceNumber,
        type: invoice.invoiceType,
        totalAmount: invoice.totalAmount,
        status: invoice.status,
      },
    });

    res.status(201).json({ invoice });
  }
);

// Resume held bill or convert quotation/proforma to CASH/CREDIT invoice
router.post(
  "/:id/convert",
  requireAuth,
  requireRoles("ADMIN", "MANAGER", "CASHIER"),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const { invoiceType = "CASH", paidAmount = 0, paymentMode = "CASH" } = req.body as {
      invoiceType?: "CASH" | "CREDIT";
      paidAmount?: number;
      paymentMode?: "CASH" | "UPI" | "CARD" | "BANK_TRANSFER" | "CHEQUE";
    };

    const existing = await prisma.invoice.findFirst({
      where: { id, organizationId: req.user!.organizationId },
      include: { items: true },
    });
    if (!existing) {
      res.status(404).json({ error: "Invoice not found" });
      return;
    }
    if (
      existing.status !== "HELD" &&
      existing.invoiceType !== "QUOTATION" &&
      existing.invoiceType !== "PROFORMA"
    ) {
      res.status(400).json({ error: "Only held bills, quotations, or proformas can be converted" });
      return;
    }

    const orgId = req.user!.organizationId;
    const shop = await prisma.shopProfile.findUniqueOrThrow({ where: { id: orgId } });
    const actualPaid =
      invoiceType === "CASH"
        ? Math.min(paidAmount || existing.totalAmount, existing.totalAmount)
        : Math.min(paidAmount || 0, existing.totalAmount);
    const balance = round2(existing.totalAmount - actualPaid);
    const status = balance <= 0 ? "PAID" : actualPaid > 0 ? "PARTIAL" : "UNPAID";

    const updated = await prisma.$transaction(async (tx) => {
      const invoiceNumber = await nextDocumentNumber(tx, shop.invoicePrefix, orgId);
      const inv = await tx.invoice.update({
        where: { id },
        data: {
          invoiceNumber,
          invoiceType,
          status,
          paidAmount: actualPaid,
          balanceAmount: balance,
          invoiceDate: new Date(),
        },
        include: { items: true, customer: true },
      });

      for (const line of existing.items) {
        const baseQty = line.quantity * line.conversionFactor;
        await tx.item.update({
          where: { id: line.itemId },
          data: { currentStock: { decrement: baseQty } },
        });
        await tx.stockMovement.create({
          data: {
            itemId: line.itemId,
            variantId: line.variantId,
            type: "SALE",
            quantity: -baseQty,
            unitName: line.unitName,
            referenceType: "INVOICE",
            referenceId: inv.id,
            reason: `Sale ${inv.invoiceNumber}`,
            createdById: req.user!.id,
          },
        });
      }

      if (inv.customerId && balance > 0) {
        await tx.customer.update({
          where: { id: inv.customerId },
          data: { currentBalance: { increment: balance } },
        });
      }

      if (actualPaid > 0) {
        const receiptNumber = await nextDocumentNumber(tx, shop.receiptPrefix, orgId);
        await tx.payment.create({
          data: {
            organizationId: orgId,
            receiptNumber,
            partyType: "CUSTOMER",
            customerId: inv.customerId,
            invoiceId: inv.id,
            direction: "IN",
            mode: paymentMode,
            amount: actualPaid,
            notes: `Payment for ${inv.invoiceNumber}`,
            createdById: req.user!.id,
          },
        });
      }

      return inv;
    });

    await logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      action: "UPDATE",
      entity: "INVOICE",
      entityId: updated.id,
      details: { convertedFrom: existing.invoiceNumber, to: updated.invoiceNumber },
    });

    res.json({ invoice: updated });
  }
);

// Edit existing invoice (reverses old stock/balance and applies updated items/totals)
router.put(
  "/:id",
  requireAuth,
  requireRoles("ADMIN", "MANAGER", "CASHIER"),
  validateBody(createInvoiceSchema),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const orgId = req.user!.organizationId;
    const body = req.body as z.infer<typeof createInvoiceSchema>;

    const existing = await prisma.invoice.findFirst({
      where: { id, organizationId: orgId },
      include: { items: true },
    });
    if (!existing) {
      res.status(404).json({ error: "Invoice not found" });
      return;
    }
    if (existing.status === "CANCELLED") {
      res.status(400).json({ error: "Cancelled invoices cannot be edited" });
      return;
    }

    let selectedCustomer: { id: string; currentBalance: number } | null = null;
    if (body.customerId) {
      const cust = await prisma.customer.findFirst({
        where: { id: body.customerId, organizationId: orgId },
        select: { id: true, currentBalance: true },
      });
      if (!cust) {
        res.status(403).json({ error: "Customer does not belong to your organization" });
        return;
      }
      selectedCustomer = cust;
    }

    const itemIds = [...new Set(body.items.map((l) => l.itemId))];
    const orgItems = await prisma.item.findMany({
      where: { id: { in: itemIds }, organizationId: orgId },
      select: { id: true },
    });
    if (orgItems.length !== itemIds.length) {
      res.status(403).json({ error: "One or more items do not belong to your organization" });
      return;
    }

    const shop =
      (await prisma.shopProfile.findUnique({ where: { id: orgId } })) ||
      (await prisma.shopProfile.create({ data: { id: orgId } }));

    const isInterState = body.customerStateCode !== shop.stateCode;
    const isBillOfSupply = body.invoiceType === "BILL_OF_SUPPLY";
    let subtotal = 0;
    let discountAmount = 0;
    let taxableAmount = 0;
    let cgstAmount = 0;
    let sgstAmount = 0;
    let igstAmount = 0;
    let rawTotal = 0;

    const computedItems = body.items.map((line) => {
      const effectiveGstRate = isBillOfSupply ? 0 : line.gstRate;
      const calc = computeTaxLine({
        quantity: line.quantity,
        rate: line.rate,
        discountPercent: line.discountPercent,
        discountAmount: line.discountAmount,
        gstRate: effectiveGstRate,
        isInterState,
        isTaxInclusive: body.isTaxInclusive,
      });
      subtotal += calc.grossAmount;
      discountAmount += calc.discountAmount;
      taxableAmount += calc.taxableAmount;
      cgstAmount += calc.cgstAmount;
      sgstAmount += calc.sgstAmount;
      igstAmount += calc.igstAmount;
      rawTotal += calc.totalAmount;
      return {
        itemId: line.itemId,
        variantId: line.variantId || null,
        itemName: line.itemName,
        itemNote: line.itemNote || null,
        hsnCode: line.hsnCode || null,
        quantity: line.quantity,
        unitName: line.unitName,
        conversionFactor: line.conversionFactor,
        rate: line.rate,
        discountPercent: line.discountPercent,
        discountAmount: calc.discountAmount,
        taxableAmount: calc.taxableAmount,
        gstRate: effectiveGstRate,
        cgstAmount: calc.cgstAmount,
        sgstAmount: calc.sgstAmount,
        igstAmount: calc.igstAmount,
        totalAmount: calc.totalAmount,
      };
    });

    const extraCharge = round2(body.additionalChargeAmount || 0);
    const totalWithExtra = rawTotal + extraCharge;
    const totalAmount = Math.round(totalWithExtra);
    const roundOff = round2(totalAmount - totalWithExtra);

    const oldHadStock =
      existing.status !== "HELD" &&
      ["REGULAR", "BILL_OF_SUPPLY", "CASH", "CREDIT"].includes(existing.invoiceType);
    const newAffectsStock =
      !body.isHeld &&
      ["REGULAR", "BILL_OF_SUPPLY", "CASH", "CREDIT"].includes(body.invoiceType);

    const paidAmount = body.isHeld ? 0 : Math.min(body.paidAmount ?? totalAmount, totalAmount);
    const balanceAmount = round2(totalAmount - paidAmount);
    const status = body.isHeld
      ? "HELD"
      : ["QUOTATION", "CHALLAN", "PROFORMA"].includes(body.invoiceType)
        ? "ISSUED"
        : balanceAmount <= 0
          ? "PAID"
          : paidAmount > 0
            ? "PARTIAL"
            : "UNPAID";

    const cleanedPrefix = cleanPrefix(prefixForType(shop, body.invoiceType));
    let nextNo = existing.invoiceNumber;
    const customNo = body.customInvoiceNumber?.trim();
    if (customNo) {
      nextNo = /^\d+$/.test(customNo) ? `${cleanedPrefix}-${customNo}` : customNo;
      if (nextNo !== existing.invoiceNumber) {
        const dup = await prisma.invoice.findFirst({
          where: { organizationId: orgId, invoiceNumber: nextNo, id: { not: id } },
        });
        if (dup) {
          res.status(409).json({ error: `Invoice number "${nextNo}" already exists` });
          return;
        }
      }
    }

    const updated = await withRetry(() =>
      prisma.$transaction(
        async (tx) => {
          if (oldHadStock) {
            for (const line of existing.items) {
              const baseQty = line.quantity * line.conversionFactor;
              await tx.item.update({
                where: { id: line.itemId },
                data: { currentStock: { increment: baseQty } },
              });
            }
            if (existing.customerId && existing.balanceAmount > 0) {
              await tx.customer.update({
                where: { id: existing.customerId },
                data: { currentBalance: { decrement: existing.balanceAmount } },
              });
            }
          }

          await tx.invoiceItem.deleteMany({ where: { invoiceId: id } });

          const inv = await tx.invoice.update({
            where: { id },
            data: {
              invoiceNumber: nextNo,
              invoiceTitle: body.invoiceTitle || null,
              invoiceType: body.invoiceType,
              status,
              isTaxInclusive: body.isTaxInclusive,
              customerId: body.customerId || null,
              customerName: body.customerName,
              customerPhone: body.customerPhone || null,
              customerGstin: body.customerGstin || null,
              customerState: body.customerState,
              customerStateCode: body.customerStateCode,
              isInterState,
              subtotal: round2(subtotal),
              discountAmount: round2(discountAmount),
              taxableAmount: round2(taxableAmount),
              cgstAmount: round2(cgstAmount),
              sgstAmount: round2(sgstAmount),
              igstAmount: round2(igstAmount),
              roundOff,
              additionalChargeName: body.additionalChargeName || null,
              additionalChargeAmount: extraCharge,
              totalAmount,
              paidAmount,
              balanceAmount,
              termsTitle: body.termsTitle || null,
              termsDetail: body.termsDetail || null,
              poNumber: body.poNumber || null,
              poDate: body.poDate ? new Date(body.poDate) : null,
              customFields: body.customFields?.length ? JSON.stringify(body.customFields) : null,
              notes: body.notes || null,
              invoiceDate: body.invoiceDate ? new Date(body.invoiceDate) : existing.invoiceDate,
              dueDate: body.dueDate ? new Date(body.dueDate) : null,
              items: { create: computedItems },
            },
            include: { items: true, customer: true },
          });

          if (newAffectsStock) {
            for (const line of computedItems) {
              const baseQty = line.quantity * line.conversionFactor;
              await tx.item.update({
                where: { id: line.itemId },
                data: { currentStock: { decrement: baseQty } },
              });
            }
            if (body.customerId && balanceAmount > 0) {
              await tx.customer.update({
                where: { id: body.customerId },
                data: { currentBalance: { increment: balanceAmount } },
              });
            }
          }

          return inv;
        },
        { timeout: 15000 }
      )
    );

    await logAudit({
      organizationId: orgId,
      userId: req.user!.id,
      userName: req.user!.name,
      action: "UPDATE",
      entity: "INVOICE",
      entityId: updated.id,
      correlationId: req.correlationId,
      details: {
        invoiceNumber: updated.invoiceNumber,
        oldTotal: existing.totalAmount,
        newTotal: updated.totalAmount,
      },
    });

    res.json({ invoice: updated });
  }
);

// Cancel invoice (Admin / Manager)
router.put(
  "/:id/cancel",
  requireAuth,
  requireRoles("ADMIN", "MANAGER"),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const { reason } = req.body as { reason?: string };

    const existing = await prisma.invoice.findFirst({
      where: { id, organizationId: req.user!.organizationId },
      include: { items: true },
    });
    if (!existing) {
      res.status(404).json({ error: "Invoice not found" });
      return;
    }
    if (existing.status === "CANCELLED") {
      res.status(400).json({ error: "Invoice is already cancelled" });
      return;
    }

    const hadStockDeducted =
      existing.status !== "HELD" &&
      (existing.invoiceType === "CASH" || existing.invoiceType === "CREDIT");

    const cancelled = await prisma.$transaction(async (tx) => {
      const inv = await tx.invoice.update({
        where: { id },
        data: {
          status: "CANCELLED",
          notes: reason ? `${existing.notes || ""} [Cancelled: ${reason}]`.trim() : existing.notes,
        },
      });

      if (hadStockDeducted) {
        for (const line of existing.items) {
          const baseQty = line.quantity * line.conversionFactor;
          await tx.item.update({
            where: { id: line.itemId },
            data: { currentStock: { increment: baseQty } },
          });
          await tx.stockMovement.create({
            data: {
              organizationId: req.user!.organizationId,
              itemId: line.itemId,
              variantId: line.variantId,
              type: "ADJUSTMENT_IN",
              quantity: baseQty,
              unitName: line.unitName,
              referenceType: "INVOICE_CANCEL",
              referenceId: existing.id,
              reason: `Cancelled ${existing.invoiceNumber}`,
              createdById: req.user!.id,
            },
          });
        }

        if (existing.customerId && existing.balanceAmount > 0) {
          await tx.customer.update({
            where: { id: existing.customerId },
            data: { currentBalance: { decrement: existing.balanceAmount } },
          });
        }
      }

      return inv;
    });

    await logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      action: "CANCEL",
      entity: "INVOICE",
      entityId: cancelled.id,
      details: { invoiceNumber: cancelled.invoiceNumber, reason },
    });

    res.json({ invoice: cancelled });
  }
);

// Sales Return / Credit Note
const returnSchema = z.object({
  reason: z.string().optional().default("Sales Return"),
  items: z
    .array(
      z.object({
        itemId: z.string(),
        variantId: z.string().optional().nullable(),
        quantity: z.number().positive(),
        unitName: z
    .string()
    .optional()
    .nullable()
    .transform((v) => (v && v.trim() ? v.trim() : "pcs")),
        conversionFactor: z.number().positive().default(1),
        rate: z.number().min(0),
        gstRate: z.number().min(0).max(28),
        itemName: z.string(),
        hsnCode: z.string().optional().nullable(),
      })
    )
    .min(1),
});

router.post(
  "/:id/return",
  requireAuth,
  requireRoles("ADMIN", "MANAGER", "CASHIER"),
  validateBody(returnSchema),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const { reason, items } = req.body as z.infer<typeof returnSchema>;
    const orgId = req.user!.organizationId;
    const original = await prisma.invoice.findFirst({
      where: { id, organizationId: orgId },
      include: { items: true },
    });
    if (!original) {
      res.status(404).json({ error: "Original invoice not found" });
      return;
    }
    if (original.status === "CANCELLED" || original.status === "HELD" || original.invoiceType === "CREDIT_NOTE") {
      res.status(400).json({ error: "Cannot process sales return for cancelled, held, or credit note documents" });
      return;
    }

    // Track already returned quantities per itemId on this invoice
    const previousReturns = await prisma.invoice.findMany({
      where: { organizationId: orgId, originalInvoiceId: original.id, status: { not: "CANCELLED" } },
      include: { items: true },
    });
    const soldMap = new Map<string, number>();
    for (const origItem of original.items) {
      soldMap.set(origItem.itemId, (soldMap.get(origItem.itemId) || 0) + origItem.quantity * origItem.conversionFactor);
    }
    const returnedMap = new Map<string, number>();
    for (const prev of previousReturns) {
      for (const prevItem of prev.items) {
        returnedMap.set(prevItem.itemId, (returnedMap.get(prevItem.itemId) || 0) + prevItem.quantity * prevItem.conversionFactor);
      }
    }
    for (const line of items) {
      const soldQty = soldMap.get(line.itemId) || 0;
      const alreadyReturned = returnedMap.get(line.itemId) || 0;
      const requestedBase = line.quantity * line.conversionFactor;
      if (soldQty <= 0) {
        res.status(400).json({ error: `Item "${line.itemName}" was not part of the original invoice` });
        return;
      }
      if (alreadyReturned + requestedBase > soldQty + 1e-6) {
        res.status(400).json({
          error: `Return quantity for "${line.itemName}" exceeds remaining returnable quantity`,
        });
        return;
      }
      returnedMap.set(line.itemId, alreadyReturned + requestedBase);
    }

    const shop = await prisma.shopProfile.findUniqueOrThrow({ where: { id: orgId } });
    let taxableAmount = 0;
    let cgstAmount = 0;
    let sgstAmount = 0;
    let igstAmount = 0;
    let rawTotal = 0;

    const returnLines = items.map((line) => {
      const calc = computeTaxLine({
        quantity: line.quantity,
        rate: line.rate,
        gstRate: line.gstRate,
        isInterState: original.isInterState,
      });
      taxableAmount += calc.taxableAmount;
      cgstAmount += calc.cgstAmount;
      sgstAmount += calc.sgstAmount;
      igstAmount += calc.igstAmount;
      rawTotal += calc.totalAmount;
      return {
        itemId: line.itemId,
        variantId: line.variantId || null,
        itemName: line.itemName,
        hsnCode: line.hsnCode || null,
        quantity: line.quantity,
        unitName: line.unitName,
        conversionFactor: line.conversionFactor,
        rate: line.rate,
        taxableAmount: calc.taxableAmount,
        gstRate: line.gstRate,
        cgstAmount: calc.cgstAmount,
        sgstAmount: calc.sgstAmount,
        igstAmount: calc.igstAmount,
        totalAmount: calc.totalAmount,
      };
    });

    const totalAmount = Math.round(rawTotal);

    const creditNote = await prisma.$transaction(async (tx) => {
      const invoiceNumber = await nextDocumentNumber(tx, shop.creditNotePrefix, orgId);
      const cn = await tx.invoice.create({
        data: {
          organizationId: orgId,
          invoiceNumber,
          invoiceType: "CREDIT_NOTE",
          status: "PAID",
          customerId: original.customerId,
          customerName: original.customerName,
          customerPhone: original.customerPhone,
          customerGstin: original.customerGstin,
          customerState: original.customerState,
          customerStateCode: original.customerStateCode,
          isInterState: original.isInterState,
          subtotal: round2(taxableAmount),
          taxableAmount: round2(taxableAmount),
          cgstAmount: round2(cgstAmount),
          sgstAmount: round2(sgstAmount),
          igstAmount: round2(igstAmount),
          roundOff: round2(totalAmount - rawTotal),
          totalAmount,
          paidAmount: totalAmount,
          balanceAmount: 0,
          originalInvoiceId: original.id,
          notes: `Return against ${original.invoiceNumber}: ${reason}`,
          createdById: req.user!.id,
          items: { create: returnLines },
        },
        include: { items: true },
      });

      for (const line of returnLines) {
        const baseQty = line.quantity * line.conversionFactor;
        await tx.item.update({
          where: { id: line.itemId },
          data: { currentStock: { increment: baseQty } },
        });
        await tx.stockMovement.create({
          data: {
            organizationId: orgId,
            itemId: line.itemId,
            variantId: line.variantId,
            type: "SALE_RETURN",
            quantity: baseQty,
            unitName: line.unitName,
            referenceType: "CREDIT_NOTE",
            referenceId: cn.id,
            reason: `Return ${cn.invoiceNumber}`,
            createdById: req.user!.id,
          },
        });
      }

      if (original.customerId) {
        await tx.customer.update({
          where: { id: original.customerId },
          data: { currentBalance: { decrement: totalAmount } },
        });
      }

      return cn;
    });

    await logAudit({
      organizationId: orgId,
      userId: req.user!.id,
      userName: req.user!.name,
      action: "CREATE",
      entity: "INVOICE",
      entityId: creditNote.id,
      details: {
        creditNote: creditNote.invoiceNumber,
        original: original.invoiceNumber,
        amount: totalAmount,
      },
    });

    res.status(201).json({ creditNote });
  }
);

// Convert an Invoice into a Delivery Challan (without double-deducting stock)
router.post(
  "/:id/to-challan",
  requireAuth,
  requireRoles("ADMIN", "MANAGER", "CASHIER"),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const orgId = req.user!.organizationId;
    const original = await prisma.invoice.findFirst({
      where: { id, organizationId: orgId },
      include: { items: true },
    });
    if (!original) {
      res.status(404).json({ error: "Invoice not found" });
      return;
    }

    const shop = await prisma.shopProfile.findUniqueOrThrow({ where: { id: orgId } });
    const challan = await withRetry(() =>
      prisma.$transaction(async (tx) => {
        const challanNo = await nextDocumentNumber(tx, shop.challanPrefix, orgId);
        return tx.invoice.create({
          data: {
            organizationId: orgId,
            invoiceNumber: challanNo,
            invoiceTitle: original.invoiceTitle || `Delivery Challan for ${original.invoiceNumber}`,
            invoiceType: "CHALLAN",
            status: "ISSUED",
            customerId: original.customerId,
            customerName: original.customerName,
            customerPhone: original.customerPhone,
            customerGstin: original.customerGstin,
            customerState: original.customerState,
            customerStateCode: original.customerStateCode,
            isInterState: original.isInterState,
            subtotal: original.subtotal,
            discountAmount: original.discountAmount,
            taxableAmount: original.taxableAmount,
            cgstAmount: original.cgstAmount,
            sgstAmount: original.sgstAmount,
            igstAmount: original.igstAmount,
            roundOff: original.roundOff,
            additionalChargeName: original.additionalChargeName,
            additionalChargeAmount: original.additionalChargeAmount,
            totalAmount: original.totalAmount,
            paidAmount: original.paidAmount,
            balanceAmount: 0,
            originalInvoiceId: original.id,
            notes: `Converted from ${original.invoiceNumber}`,
            createdById: req.user!.id,
            items: {
              create: original.items.map((it) => ({
                itemId: it.itemId,
                variantId: it.variantId,
                itemName: it.itemName,
                itemNote: it.itemNote,
                hsnCode: it.hsnCode,
                quantity: it.quantity,
                unitName: it.unitName,
                conversionFactor: it.conversionFactor,
                rate: it.rate,
                discountPercent: it.discountPercent,
                discountAmount: it.discountAmount,
                taxableAmount: it.taxableAmount,
                gstRate: it.gstRate,
                cgstAmount: it.cgstAmount,
                sgstAmount: it.sgstAmount,
                igstAmount: it.igstAmount,
                totalAmount: it.totalAmount,
              })),
            },
          },
          include: { items: true, customer: true },
        });
      })
    );

    await logAudit({
      organizationId: orgId,
      userId: req.user!.id,
      userName: req.user!.name,
      action: "CREATE",
      entity: "INVOICE",
      entityId: challan.id,
      correlationId: req.correlationId,
      details: { challanNumber: challan.invoiceNumber, fromInvoice: original.invoiceNumber },
    });

    res.status(201).json({ challan });
  }
);

const transportEwbSchema = z.object({
  transportDelivery: z.string().optional().nullable(),
  transportName: z.string().optional().nullable(),
  transportPerson: z.string().optional().nullable(),
  transportPhone: z.string().optional().nullable(),
  transportId: z.string().optional().nullable(),
  vehicleNumber: z.string().optional().nullable(),
  transportDocNo: z.string().optional().nullable(),
  transportDocDate: z.string().optional().nullable(),
  ewayDistance: z.number().min(0).optional().nullable(),
  ewayBillNumber: z.string().optional().nullable(),
  ewayBillDate: z.string().optional().nullable(),
  irn: z.string().optional().nullable(),
  ackNo: z.string().optional().nullable(),
  ackDate: z.string().optional().nullable(),
});

router.patch(
  "/:id/transport-ewb",
  requireAuth,
  requireRoles("ADMIN", "MANAGER", "CASHIER"),
  validateBody(transportEwbSchema),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const orgId = req.user!.organizationId;
    const existing = await prisma.invoice.findFirst({
      where: { id, organizationId: orgId },
    });
    if (!existing) {
      res.status(404).json({ error: "Invoice not found" });
      return;
    }

    const b = req.body as z.infer<typeof transportEwbSchema>;
    const updated = await prisma.invoice.update({
      where: { id },
      data: {
        transportDelivery: b.transportDelivery ?? existing.transportDelivery,
        transportName: b.transportName ?? existing.transportName,
        transportPerson: b.transportPerson ?? existing.transportPerson,
        transportPhone: b.transportPhone ?? existing.transportPhone,
        transportId: b.transportId ?? existing.transportId,
        vehicleNumber: b.vehicleNumber ?? existing.vehicleNumber,
        transportDocNo: b.transportDocNo ?? existing.transportDocNo,
        transportDocDate:
          b.transportDocDate !== undefined
            ? b.transportDocDate
              ? new Date(b.transportDocDate)
              : null
            : existing.transportDocDate,
        ewayDistance: b.ewayDistance !== undefined ? b.ewayDistance : existing.ewayDistance,
        ewayBillNumber: b.ewayBillNumber !== undefined ? b.ewayBillNumber || null : existing.ewayBillNumber,
        ewayBillDate:
          b.ewayBillDate !== undefined
            ? b.ewayBillDate
              ? new Date(b.ewayBillDate)
              : null
            : existing.ewayBillDate,
        irn: b.irn !== undefined ? b.irn || null : existing.irn,
        ackNo: b.ackNo !== undefined ? b.ackNo || null : existing.ackNo,
        ackDate:
          b.ackDate !== undefined
            ? b.ackDate
              ? new Date(b.ackDate)
              : null
            : existing.ackDate,
      },
      include: { items: true, customer: true },
    });

    await logAudit({
      organizationId: orgId,
      userId: req.user!.id,
      userName: req.user!.name,
      action: "UPDATE",
      entity: "INVOICE_EWB_TRANSPORT",
      entityId: id,
      details: {
        invoiceNumber: updated.invoiceNumber,
        ewayBillNumber: updated.ewayBillNumber,
        irn: updated.irn,
      },
    });

    res.json({ invoice: updated });
  }
);

function formatGstDateDDMMYYYY(d: Date | string | null | undefined): string {
  const dt = d ? new Date(d) : new Date();
  const dd = String(dt.getDate()).padStart(2, "0");
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const yyyy = dt.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function mapTransportModeCode(delivery?: string | null): string {
  const val = (delivery || "").toLowerCase();
  if (val.includes("rail")) return "2";
  if (val.includes("air")) return "3";
  if (val.includes("ship")) return "4";
  return "1"; // Road
}

router.get("/:id/ewb-json", requireAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  const orgId = req.user!.organizationId;
  const [invoice, shop] = await Promise.all([
    prisma.invoice.findFirst({
      where: { id, organizationId: orgId },
      include: { items: true, customer: true },
    }),
    prisma.shopProfile.findUnique({ where: { id: orgId } }),
  ]);

  if (!invoice) {
    res.status(404).json({ error: "Invoice not found" });
    return;
  }

  const fromPin = parseInt(String(shop?.pincode || "0").replace(/\D/g, ""), 10) || 400001;
  const toPin = parseInt(String(invoice.customer?.pincode || "0").replace(/\D/g, ""), 10) || fromPin;
  const fromState = parseInt(String(shop?.stateCode || "27"), 10) || 27;
  const toState = parseInt(String(invoice.customerStateCode || fromState), 10) || fromState;

  const docType =
    invoice.invoiceType === "CHALLAN"
      ? "CHL"
      : invoice.invoiceType === "BILL_OF_SUPPLY"
        ? "BIL"
        : "INV";

  const ewbPayload = {
    version: "1.0.0823",
    billLists: [
      {
        userGstin: shop?.gstin || "",
        supplyType: "O",
        subSupplyType: 1,
        docType,
        docNo: invoice.invoiceNumber,
        docDate: formatGstDateDDMMYYYY(invoice.invoiceDate),
        fromGstin: shop?.gstin || "URP",
        fromTrdName: shop?.legalName || shop?.name || "",
        fromAddr1: shop?.address || "",
        fromAddr2: "",
        fromPlace: shop?.city || "",
        fromPincode: fromPin,
        fromStateCode: fromState,
        actualFromStateCode: fromState,
        toGstin: invoice.customerGstin || "URP",
        toTrdName: invoice.customerName,
        toAddr1: invoice.customer?.address || "",
        toAddr2: invoice.customer?.landmark || "",
        toPlace: invoice.customer?.city || "",
        toPincode: toPin,
        toStateCode: toState,
        actualToStateCode: toState,
        totalValue: round2(invoice.taxableAmount),
        cgstValue: round2(invoice.cgstAmount),
        sgstValue: round2(invoice.sgstAmount),
        igstValue: round2(invoice.igstAmount),
        cessValue: 0,
        totInvValue: round2(invoice.totalAmount),
        transMode: Number(mapTransportModeCode(invoice.transportDelivery)),
        transDistance: Number(invoice.ewayDistance || 0),
        transporterName: invoice.transportName || invoice.customer?.transportName || "",
        transporterId: invoice.transportId || invoice.customer?.transportId || "",
        transDocNo: invoice.transportDocNo || invoice.customer?.transportDocNo || "",
        transDocDate: invoice.transportDocDate
          ? formatGstDateDDMMYYYY(invoice.transportDocDate)
          : "",
        vehicleNo: (invoice.vehicleNumber || invoice.customer?.vehicleNumber || "").toUpperCase(),
        vehicleType: (invoice.transportDelivery || "").toLowerCase().includes("over") ? "O" : "R",
        itemList: invoice.items.map((it, idx) => ({
          itemNo: idx + 1,
          productName: it.itemName,
          productDesc: it.itemNote || it.itemName,
          hsnCode: parseInt(String(it.hsnCode || "0").replace(/\D/g, ""), 10) || 0,
          quantity: it.quantity,
          qtyUnit: (it.unitName || "PCS").toUpperCase().slice(0, 3),
          taxableAmount: round2(it.taxableAmount),
          sgstRate: invoice.isInterState ? 0 : round2(it.gstRate / 2),
          cgstRate: invoice.isInterState ? 0 : round2(it.gstRate / 2),
          igstRate: invoice.isInterState ? round2(it.gstRate) : 0,
          cessRate: 0,
        })),
      },
    ],
  };

  res.json(ewbPayload);
});

router.get("/:id/einvoice-json", requireAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  const withEwb = req.query.withEwb === "true" || req.query.withEwb === "1";
  const orgId = req.user!.organizationId;
  const [invoice, shop] = await Promise.all([
    prisma.invoice.findFirst({
      where: { id, organizationId: orgId },
      include: { items: true, customer: true },
    }),
    prisma.shopProfile.findUnique({ where: { id: orgId } }),
  ]);

  if (!invoice) {
    res.status(404).json({ error: "Invoice not found" });
    return;
  }

  const fromPin = parseInt(String(shop?.pincode || "0").replace(/\D/g, ""), 10) || 400001;
  const toPin = parseInt(String(invoice.customer?.pincode || "0").replace(/\D/g, ""), 10) || fromPin;
  const buyerGstin = invoice.customerGstin || "URP";

  const einvPayload: Record<string, unknown> = {
    Version: "1.1",
    TranDtls: {
      TaxSch: "GST",
      SupTyp: buyerGstin === "URP" ? "B2C" : "B2B",
      RegRev: "N",
      IgstOnIntra: "N",
    },
    DocDtls: {
      Typ: invoice.invoiceType === "CREDIT_NOTE" ? "CRN" : "INV",
      No: invoice.invoiceNumber,
      Dt: formatGstDateDDMMYYYY(invoice.invoiceDate),
    },
    SellerDtls: {
      Gstin: shop?.gstin || "",
      LglNm: shop?.legalName || shop?.name || "",
      TrdNm: shop?.name || "",
      Addr1: shop?.address || "-",
      Loc: shop?.city || "-",
      Pin: fromPin,
      Stcd: String(shop?.stateCode || "27"),
      Ph: shop?.phone || undefined,
      Em: shop?.email || undefined,
    },
    BuyerDtls: {
      Gstin: buyerGstin,
      LglNm: invoice.customerName,
      TrdNm: invoice.customerName,
      Pos: String(invoice.customerStateCode || shop?.stateCode || "27"),
      Addr1: invoice.customer?.address || "-",
      Loc: invoice.customer?.city || "-",
      Pin: toPin,
      Stcd: String(invoice.customerStateCode || "27"),
      Ph: invoice.customerPhone || undefined,
      Em: invoice.customer?.email || undefined,
    },
    ItemList: invoice.items.map((it, idx) => {
      const grossAmt = round2(it.rate * it.quantity);
      return {
        SlNo: String(idx + 1),
        PrdDesc: it.itemName,
        IsServc: "N",
        HsnCd: it.hsnCode || "0000",
        Qty: it.quantity,
        Unit: (it.unitName || "PCS").toUpperCase().slice(0, 3),
        UnitPrice: round2(it.rate),
        TotAmt: grossAmt,
        Discount: round2(it.discountAmount),
        AssAmt: round2(it.taxableAmount),
        GstRt: round2(it.gstRate),
        IgstAmt: round2(it.igstAmount),
        CgstAmt: round2(it.cgstAmount),
        SgstAmt: round2(it.sgstAmount),
        TotItemVal: round2(it.totalAmount),
      };
    }),
    ValDtls: {
      AssVal: round2(invoice.taxableAmount),
      CgstVal: round2(invoice.cgstAmount),
      SgstVal: round2(invoice.sgstAmount),
      IgstVal: round2(invoice.igstAmount),
      Discount: round2(invoice.discountAmount),
      OthChrg: round2(invoice.additionalChargeAmount),
      RndOffAmt: round2(invoice.roundOff),
      TotInvVal: round2(invoice.totalAmount),
    },
  };

  if (withEwb) {
    einvPayload.EwbDtls = {
      TransId: invoice.transportId || invoice.customer?.transportId || undefined,
      TransName: invoice.transportName || invoice.customer?.transportName || undefined,
      Distance: Number(invoice.ewayDistance || invoice.customer?.ewayDistance || 0),
      TransDocNo: invoice.transportDocNo || invoice.customer?.transportDocNo || undefined,
      TransDocDt: invoice.transportDocDate
        ? formatGstDateDDMMYYYY(invoice.transportDocDate)
        : undefined,
      VehNo: (invoice.vehicleNumber || invoice.customer?.vehicleNumber || "").toUpperCase() || undefined,
      VehType: (invoice.transportDelivery || "").toLowerCase().includes("over") ? "O" : "R",
      TransMode: mapTransportModeCode(invoice.transportDelivery || invoice.customer?.transportDelivery),
    };
  }

  res.json(einvPayload);
});

export default router;

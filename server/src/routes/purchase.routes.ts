import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth, requireRoles } from "../middleware/auth";
import { enforceSubscriptionAccess, requirePlanFeature } from "../middleware/subscription";
import { validateBody } from "../middleware/validate";
import { logAudit } from "../lib/audit";
import { nextDocumentNumber } from "../lib/numbering";
import { computeTaxLine, round2 } from "../lib/gst";
import { withRetry } from "../lib/retry";
import { createRateLimiter } from "../middleware/security";
import { matchExtractedBillToOrg, runBillExtraction, validateMagicBytes } from "../lib/billOcr";

const ocrLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: "Too many bill scan requests. Please wait a few minutes and try again.",
});

const router = Router();
router.use(requireAuth, enforceSubscriptionAccess);

const purchaseItemSchema = z.object({
  itemId: z.string(),
  variantId: z.string().optional().nullable(),
  itemName: z.string(),
  hsnCode: z.string().optional().nullable(),
  quantity: z.number().positive(),
  unitName: z.string().default("pcs"),
  conversionFactor: z.number().positive().default(1),
  rate: z.number().min(0),
  discountAmount: z.number().min(0).default(0),
  gstRate: z.number().min(0).max(28),
  newSellingPrice: z.number().min(0).optional().nullable(),
});

const createPurchaseSchema = z.object({
  purchaseType: z.enum(["PO", "BILL", "GRN", "DEBIT_NOTE"]).default("BILL"),
  vendorId: z.string(),
  vendorBillNo: z.string().optional().nullable(),
  vendorBillDate: z.string().optional().nullable(),
  paidAmount: z.number().min(0).default(0),
  paymentMode: z.enum(["CASH", "UPI", "CARD", "BANK_TRANSFER", "CHEQUE"]).default("BANK_TRANSFER"),
  notes: z.string().optional().nullable(),
  dueDate: z.string().optional().nullable(),
  source: z.enum(["MANUAL", "OCR"]).optional().default("MANUAL"),
  attachmentUrl: z.string().max(1500000).optional().nullable(),
  items: z.array(purchaseItemSchema).min(1),
});

router.get("/", requireAuth, async (req, res) => {
  const { purchaseType, vendorId, status, search, from, to } = req.query;
  const where: Record<string, unknown> = { organizationId: req.user!.organizationId };
  if (purchaseType) where.purchaseType = String(purchaseType);
  if (vendorId) where.vendorId = String(vendorId);
  if (status) where.status = String(status);
  if (search) {
    const q = String(search).trim();
    where.OR = [
      { purchaseNumber: { contains: q } },
      { vendorBillNo: { contains: q } },
      { vendor: { name: { contains: q } } },
      { vendor: { phone: { contains: q } } },
      { vendor: { gstin: { contains: q } } },
    ];
  }
  if (from || to) {
    where.purchaseDate = {
      ...(from ? { gte: new Date(String(from)) } : {}),
      ...(to ? { lte: new Date(String(to) + "T23:59:59.999Z") } : {}),
    };
  }

  const purchases = await prisma.purchase.findMany({
    where,
    include: {
      vendor: true,
      items: true,
      createdBy: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  res.json({ purchases });
});

router.post(
  "/",
  requireAuth,
  requireRoles("ADMIN", "MANAGER"),
  validateBody(createPurchaseSchema),
  async (req, res) => {
    const body = req.body as z.infer<typeof createPurchaseSchema>;
    const orgId = req.user!.organizationId;
    const shop = await prisma.shopProfile.findUniqueOrThrow({ where: { id: orgId } });
    const vendor = await prisma.vendor.findFirst({
      where: { id: body.vendorId, organizationId: orgId },
    });
    if (!vendor) {
      res.status(404).json({ error: "Vendor not found in your organization" });
      return;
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

    const isInterState = vendor.stateCode !== shop.stateCode;
    let subtotal = 0;
    let discountAmount = 0;
    let taxableAmount = 0;
    let cgstAmount = 0;
    let sgstAmount = 0;
    let igstAmount = 0;
    let rawTotal = 0;

    const computedItems = body.items.map((line) => {
      const calc = computeTaxLine({
        quantity: line.quantity,
        rate: line.rate,
        discountAmount: line.discountAmount,
        gstRate: line.gstRate,
        isInterState,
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
        hsnCode: line.hsnCode || null,
        quantity: line.quantity,
        unitName: line.unitName,
        conversionFactor: line.conversionFactor,
        rate: line.rate,
        discountAmount: calc.discountAmount,
        taxableAmount: calc.taxableAmount,
        gstRate: line.gstRate,
        cgstAmount: calc.cgstAmount,
        sgstAmount: calc.sgstAmount,
        igstAmount: calc.igstAmount,
        totalAmount: calc.totalAmount,
        newSellingPrice: line.newSellingPrice ?? null,
      };
    });

    const totalAmount = Math.round(rawTotal);
    const roundOff = round2(totalAmount - rawTotal);
    const isPO = body.purchaseType === "PO";
    const isDebitNote = body.purchaseType === "DEBIT_NOTE";
    const paidAmount = isPO ? 0 : Math.min(body.paidAmount || 0, totalAmount);
    const balanceAmount = isPO ? 0 : round2(totalAmount - paidAmount);
    const status = isPO
      ? "ORDERED"
      : balanceAmount <= 0
        ? "PAID"
        : paidAmount > 0
          ? "PARTIAL"
          : "RECEIVED";

    const purchase = await withRetry(() =>
      prisma.$transaction(async (tx) => {
      const prefix =
        body.purchaseType === "PO"
          ? shop.poPrefix
          : body.purchaseType === "DEBIT_NOTE"
            ? shop.debitNotePrefix
            : shop.purchasePrefix;
      const purchaseNumber = await nextDocumentNumber(tx, prefix, orgId);

      const created = await tx.purchase.create({
        data: {
          organizationId: orgId,
          purchaseNumber,
          purchaseType: body.purchaseType,
          status,
          vendorId: body.vendorId,
          vendorBillNo: body.vendorBillNo || null,
          vendorBillDate: body.vendorBillDate ? new Date(body.vendorBillDate) : null,
          isInterState,
          subtotal: round2(subtotal),
          discountAmount: round2(discountAmount),
          taxableAmount: round2(taxableAmount),
          cgstAmount: round2(cgstAmount),
          sgstAmount: round2(sgstAmount),
          igstAmount: round2(igstAmount),
          roundOff,
          totalAmount,
          paidAmount,
          balanceAmount,
          notes: body.notes || null,
          source: body.source,
          attachmentUrl: body.attachmentUrl || null,
          dueDate: body.dueDate ? new Date(body.dueDate) : null,
          createdById: req.user!.id,
          items: { create: computedItems },
        },
        include: { items: true, vendor: true },
      });

      if (!isPO) {
        for (const line of computedItems) {
          const baseQty = line.quantity * line.conversionFactor;
          const stockDelta = isDebitNote ? -baseQty : baseQty;
          const unitPurchasePrice = round2(line.rate / line.conversionFactor);

          await tx.item.update({
            where: { id: line.itemId },
            data: {
              currentStock: { increment: stockDelta },
              ...(!isDebitNote
                ? {
                    purchasePrice: unitPurchasePrice,
                    ...(line.newSellingPrice ? { sellingPrice: line.newSellingPrice } : {}),
                  }
                : {}),
            },
          });

          if (line.variantId) {
            await tx.itemVariant.update({
              where: { id: line.variantId },
              data: { currentStock: { increment: stockDelta } },
            });
          }

          await tx.stockMovement.create({
            data: {
              itemId: line.itemId,
              variantId: line.variantId,
              type: isDebitNote ? "PURCHASE_RETURN" : "PURCHASE",
              quantity: stockDelta,
              unitName: line.unitName,
              referenceType: body.purchaseType,
              referenceId: created.id,
              reason: `${body.purchaseType} ${created.purchaseNumber}`,
              costPrice: unitPurchasePrice,
              createdById: req.user!.id,
            },
          });
        }

        if (isDebitNote) {
          await tx.vendor.update({
            where: { id: body.vendorId },
            data: { currentBalance: { decrement: totalAmount } },
          });
        } else if (balanceAmount > 0) {
          await tx.vendor.update({
            where: { id: body.vendorId },
            data: { currentBalance: { increment: balanceAmount } },
          });
        }

        if (paidAmount > 0 && !isDebitNote) {
          const receiptNumber = await nextDocumentNumber(tx, shop.receiptPrefix, orgId);
          await tx.payment.create({
            data: {
              organizationId: orgId,
              receiptNumber,
              partyType: "VENDOR",
              vendorId: body.vendorId,
              purchaseId: created.id,
              direction: "OUT",
              mode: body.paymentMode,
              amount: paidAmount,
              notes: `Payment for ${created.purchaseNumber}`,
              createdById: req.user!.id,
            },
          });
        }
      }

      return created;
    })
    );

    await logAudit({
      organizationId: orgId,
      userId: req.user!.id,
      userName: req.user!.name,
      action: "CREATE",
      entity: "PURCHASE",
      entityId: purchase.id,
      details: {
        purchaseNumber: purchase.purchaseNumber,
        type: purchase.purchaseType,
        totalAmount: purchase.totalAmount,
        source: body.source.toLowerCase(),
      },
    });

    res.status(201).json({ purchase });
  }
);

// Convert PO to Purchase Bill (GRN)
router.post(
  "/:id/receive",
  requireAuth,
  requireRoles("ADMIN", "MANAGER"),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const { vendorBillNo } = req.body as { vendorBillNo?: string };
    const po = await prisma.purchase.findFirst({
      where: { id, organizationId: req.user!.organizationId },
      include: { items: true },
    });
    if (!po || po.purchaseType !== "PO") {
      res.status(404).json({ error: "Purchase Order not found" });
      return;
    }

    const orgId = req.user!.organizationId;
    const shop = await prisma.shopProfile.findUniqueOrThrow({ where: { id: orgId } });
    const received = await prisma.$transaction(async (tx) => {
      const purchaseNumber = await nextDocumentNumber(tx, shop.purchasePrefix, orgId);
      const updated = await tx.purchase.update({
        where: { id },
        data: {
          purchaseNumber,
          purchaseType: "GRN",
          status: "RECEIVED",
          vendorBillNo: vendorBillNo || null,
          balanceAmount: po.totalAmount,
          purchaseDate: new Date(),
        },
        include: { items: true, vendor: true },
      });

      for (const line of po.items) {
        const baseQty = line.quantity * line.conversionFactor;
        const unitCost = round2(line.rate / line.conversionFactor);
        await tx.item.update({
          where: { id: line.itemId },
          data: { currentStock: { increment: baseQty }, purchasePrice: unitCost },
        });
        await tx.stockMovement.create({
          data: {
            itemId: line.itemId,
            variantId: line.variantId,
            type: "PURCHASE",
            quantity: baseQty,
            unitName: line.unitName,
            referenceType: "GRN",
            referenceId: updated.id,
            reason: `GRN ${updated.purchaseNumber} (from ${po.purchaseNumber})`,
            costPrice: unitCost,
            createdById: req.user!.id,
          },
        });
      }

      await tx.vendor.update({
        where: { id: po.vendorId },
        data: { currentBalance: { increment: po.totalAmount } },
      });

      return updated;
    });

    await logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      action: "UPDATE",
      entity: "PURCHASE",
      entityId: received.id,
      details: { convertedFromPO: po.purchaseNumber, grn: received.purchaseNumber },
    });

    res.json({ purchase: received });
  }
);

const ocrExtractSchema = z.object({
  files: z
    .array(
      z.object({
        base64: z.string().min(1),
        mimeType: z.enum([
          "image/jpeg",
          "image/jpg",
          "image/png",
          "image/webp",
          "image/heic",
          "image/heif",
          "application/pdf",
        ]),
        name: z.string().optional(),
      })
    )
    .max(5)
    .default([]),
  fallbackText: z.string().max(100000).optional(),
});

router.post(
  "/ocr-extract",
  ocrLimiter,
  requireAuth,
  requireRoles("ADMIN", "MANAGER", "INVENTORY_MANAGER"),
  requirePlanFeature("ocrImport"),
  validateBody(ocrExtractSchema),
  async (req, res) => {
    const orgId = req.user!.organizationId;
    const { files, fallbackText } = req.body;

    if (files.length === 0 && !fallbackText) {
      return res.status(400).json({ error: "Please upload a bill image or PDF." });
    }

    for (const f of files) {
      if (!validateMagicBytes(f.base64, f.mimeType)) {
        return res.status(400).json({
          error: `Invalid or corrupted file content for "${f.name || "uploaded file"}".`,
        });
      }
    }

    const totalBytes = files.reduce((s: number, f: any) => s + Math.ceil((f.base64.length * 3) / 4), 0);
    if (totalBytes > 12 * 1024 * 1024) {
      return res.status(400).json({ error: "Total uploaded file size exceeds 10 MB limit." });
    }

    try {
      const result = await runBillExtraction(files, fallbackText);
      if ("needsClientOcr" in result) {
        return res.json({ needsClientOcr: true });
      }

      const matches = await matchExtractedBillToOrg(prisma, orgId, result.extracted);

      await logAudit({
        organizationId: orgId,
        userId: req.user!.id,
        userName: req.user!.name,
        action: "CREATE",
        entity: "PURCHASE_OCR",
        details: {
          provider: result.provider,
          billNumber: result.extracted.header.billNumber || null,
          itemCount: result.extracted.items.length,
        },
      });

      return res.json({
        provider: result.provider,
        extracted: result.extracted,
        matchedVendor: matches.matchedVendor,
        matchedItems: matches.matchedItems,
        duplicateWarning: matches.duplicateWarning,
      });
    } catch (err: any) {
      return res.status(502).json({
        error: err?.message || "Failed to read bill image. Please check image clarity and try again.",
      });
    }
  }
);

export default router;

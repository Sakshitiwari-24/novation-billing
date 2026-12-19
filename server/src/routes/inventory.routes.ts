import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth, requireRoles } from "../middleware/auth";
import { checkPlanLimit, enforceSubscriptionAccess, requirePlanFeature } from "../middleware/subscription";
import { validateBody } from "../middleware/validate";
import { logAudit } from "../lib/audit";

const router = Router();
router.use(requireAuth, enforceSubscriptionAccess);

// Categories
router.get("/categories", requireAuth, async (req, res) => {
  const categories = await prisma.category.findMany({
    where: { organizationId: req.user!.organizationId },
    orderBy: { name: "asc" },
  });
  res.json({ categories });
});

router.post(
  "/categories",
  requireAuth,
  requireRoles("ADMIN", "MANAGER", "INVENTORY_MANAGER"),
  validateBody(z.object({ name: z.string().min(2), description: z.string().optional() })),
  async (req, res) => {
    const category = await prisma.category.create({
      data: { ...req.body, organizationId: req.user!.organizationId },
    });
    res.status(201).json({ category });
  }
);

// Brands
router.get("/brands", requireAuth, async (req, res) => {
  const brands = await prisma.brand.findMany({
    where: { organizationId: req.user!.organizationId },
    orderBy: { name: "asc" },
  });
  res.json({ brands });
});

router.post(
  "/brands",
  requireAuth,
  requireRoles("ADMIN", "MANAGER", "INVENTORY_MANAGER"),
  validateBody(z.object({ name: z.string().min(2) })),
  async (req, res) => {
    const brand = await prisma.brand.create({
      data: { ...req.body, organizationId: req.user!.organizationId },
    });
    res.status(201).json({ brand });
  }
);

// Items list & search
router.get("/items", requireAuth, async (req, res) => {
  const search = req.query.search ? String(req.query.search).trim() : "";
  const categoryId = req.query.categoryId ? String(req.query.categoryId) : undefined;
  const brandId = req.query.brandId ? String(req.query.brandId) : undefined;

  const items = await prisma.item.findMany({
    where: {
      organizationId: req.user!.organizationId,
      isActive: true,
      ...(categoryId ? { categoryId } : {}),
      ...(brandId ? { brandId } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search } },
              { sku: { contains: search } },
              { barcode: { contains: search } },
              { hsnCode: { contains: search } },
              { category: { name: { contains: search } } },
              { brand: { name: { contains: search } } },
            ],
          }
        : {}),
    },
    include: {
      category: true,
      brand: true,
      variants: true,
      units: true,
    },
    orderBy: { name: "asc" },
  });

  res.json({ items });
});

router.get("/items/:id", requireAuth, async (req, res) => {
  const { id } = req.params as { id: string };
  const item = await prisma.item.findFirst({
    where: { id, organizationId: req.user!.organizationId },
    include: {
      category: true,
      brand: true,
      variants: true,
      units: true,
      stockMovements: {
        orderBy: { createdAt: "desc" },
        take: 50,
      },
    },
  });
  if (!item) {
    res.status(404).json({ error: "Item not found" });
    return;
  }
  res.json({ item });
});

const variantSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1),
  skuSuffix: z.string().optional().default(""),
  barcode: z.string().optional().default(""),
  size: z.string().optional().default(""),
  colour: z.string().optional().default(""),
  grade: z.string().optional().default(""),
  purchasePrice: z.number().min(0).default(0),
  sellingPrice: z.number().min(0).default(0),
  wholesalePrice: z.number().min(0).default(0),
  mrp: z.number().min(0).default(0),
  currentStock: z.number().min(0).default(0),
});

const unitSchema = z.object({
  unitName: z.string().min(1),
  conversionFactor: z.number().positive(),
  barcode: z.string().optional().default(""),
  sellingPrice: z.number().min(0).optional().nullable(),
});

const itemSchema = z.object({
  name: z.string().min(2),
  sku: z.string().optional().default(""),
  barcode: z.string().optional().nullable(),
  categoryId: z.string().optional().nullable(),
  brandId: z.string().optional().nullable(),
  hsnCode: z.string().optional().default(""),
  baseUnit: z.string().min(1).default("pcs"),
  gstRate: z.number().min(0).max(28).default(18),
  purchasePrice: z.number().min(0).default(0),
  sellingPrice: z.number().min(0).default(0),
  wholesalePrice: z.number().min(0).default(0),
  mrp: z.number().min(0).default(0),
  minStock: z.number().min(0).default(5),
  currentStock: z.number().min(0).default(0),
  rackLocation: z.string().optional().default(""),
  imageUrl: z.string().optional().nullable(),
  variants: z.array(variantSchema).optional(),
  units: z.array(unitSchema).optional(),
});

router.post(
  "/items",
  requireAuth,
  requireRoles("ADMIN", "MANAGER", "INVENTORY_MANAGER"),
  checkPlanLimit("products"),
  validateBody(itemSchema),
  async (req, res) => {
    const { variants, units, ...rest } = req.body;
    const sku =
      rest.sku && rest.sku.trim().length > 0
        ? rest.sku.trim()
        : `ITM-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
    const item = await prisma.$transaction(async (tx) => {
      const created = await tx.item.create({
        data: {
          ...rest,
          sku,
          organizationId: req.user!.organizationId,
          barcode: rest.barcode || null,
          categoryId: rest.categoryId || null,
          brandId: rest.brandId || null,
          variants: variants?.length ? { create: variants } : undefined,
          units: units?.length ? { create: units } : undefined,
        },
        include: { category: true, brand: true, variants: true, units: true },
      });

      if (created.currentStock > 0) {
        await tx.stockMovement.create({
          data: {
            organizationId: req.user!.organizationId,
            itemId: created.id,
            type: "OPENING",
            quantity: created.currentStock,
            unitName: created.baseUnit,
            reason: "Opening Stock",
            costPrice: created.purchasePrice,
            createdById: req.user!.id,
          },
        });
      }
      return created;
    });

    await logAudit({
      organizationId: req.user!.organizationId,
      userId: req.user!.id,
      userName: req.user!.name,
      action: "CREATE",
      entity: "ITEM",
      entityId: item.id,
      details: { name: item.name, sku: item.sku },
    });

    res.status(201).json({ item });
  }
);

const importRowSchema = z.object({
  rowNumber: z.number().int().positive().optional(),
  name: z.string().trim().min(2),
  unit: z.string().trim().min(1),
  sellPrice: z.number().min(0),
  category: z.string().trim().optional().default(""),
  brand: z.string().trim().optional().default(""),
  productCode: z.string().trim().optional().default(""),
  stock: z.number().min(0).default(0),
  openingStockDate: z.string().optional().nullable(),
  purchasePrice: z.number().min(0).default(0),
  hsn: z.string().trim().optional().default(""),
  mrp: z.number().min(0).default(0),
  gst: z.number().min(0).max(28).default(18),
  weight: z.number().min(0).optional().nullable(),
  sellPriceWithTax: z.boolean().default(false),
  purchasePriceWithTax: z.boolean().default(false),
  multiplier: z.number().positive().optional().nullable(),
  secUnit: z.string().trim().optional().default(""),
  erpId: z.string().trim().optional().default(""),
});

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

router.post(
  "/items/import",
  requireAuth,
  requireRoles("ADMIN", "MANAGER", "INVENTORY_MANAGER"),
  validateBody(
    z.object({
      fileName: z.string().optional().default("import.xlsx"),
      items: z.array(importRowSchema).min(1).max(1000),
    })
  ),
  async (req, res) => {
    const orgId = req.user!.organizationId;
    const fileName = String(req.body.fileName || "import.xlsx");
    const rows = req.body.items as z.infer<typeof importRowSchema>[];

    const result = await prisma.$transaction(async (tx) => {
      const catCache = new Map<string, string>();
      const brandCache = new Map<string, string>();
      const existingBarcodes = new Set<string>();
      const existingSkus = new Set<string>();

      const [existingCats, existingBrands, existingItems] = await Promise.all([
        tx.category.findMany({ where: { organizationId: orgId } }),
        tx.brand.findMany({ where: { organizationId: orgId } }),
        tx.item.findMany({
          where: { organizationId: orgId },
          select: { barcode: true, sku: true },
        }),
      ]);

      for (const c of existingCats) catCache.set(c.name.trim().toLowerCase(), c.id);
      for (const b of existingBrands) brandCache.set(b.name.trim().toLowerCase(), b.id);
      for (const it of existingItems) {
        if (it.barcode) existingBarcodes.add(it.barcode.trim().toLowerCase());
        if (it.sku) existingSkus.add(it.sku.trim().toLowerCase());
      }

      const imported: any[] = [];
      const failed: { rowNumber?: number; name: string; reason: string }[] = [];

      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const barcodeVal = r.productCode || null;
        if (barcodeVal && existingBarcodes.has(barcodeVal.toLowerCase())) {
          failed.push({
            rowNumber: r.rowNumber,
            name: r.name,
            reason: `Duplicate Product Code "${barcodeVal}" already exists in inventory`,
          });
          continue;
        }

        const requestedSku = r.erpId || "";
        if (requestedSku && existingSkus.has(requestedSku.toLowerCase())) {
          failed.push({
            rowNumber: r.rowNumber,
            name: r.name,
            reason: `Duplicate Erp ID / SKU "${requestedSku}" already exists in inventory`,
          });
          continue;
        }

        let categoryId: string | null = null;
        if (r.category) {
          const key = r.category.toLowerCase();
          if (catCache.has(key)) {
            categoryId = catCache.get(key)!;
          } else {
            const cat = await tx.category.create({
              data: { organizationId: orgId, name: r.category },
            });
            catCache.set(key, cat.id);
            categoryId = cat.id;
          }
        }

        let brandId: string | null = null;
        if (r.brand) {
          const key = r.brand.toLowerCase();
          if (brandCache.has(key)) {
            brandId = brandCache.get(key)!;
          } else {
            const br = await tx.brand.create({
              data: { organizationId: orgId, name: r.brand },
            });
            brandCache.set(key, br.id);
            brandId = br.id;
          }
        }

        const sku =
          requestedSku ||
          `ITM-${Date.now().toString().slice(-6)}-${i}-${Math.floor(100 + Math.random() * 900)}`;

        const sellingPrice =
          r.sellPriceWithTax && r.gst > 0
            ? round2(r.sellPrice / (1 + r.gst / 100))
            : round2(r.sellPrice);

        const purchasePrice =
          r.purchasePriceWithTax && r.gst > 0
            ? round2(r.purchasePrice / (1 + r.gst / 100))
            : round2(r.purchasePrice);

        const created = await tx.item.create({
          data: {
            organizationId: orgId,
            name: r.name,
            sku,
            barcode: barcodeVal,
            categoryId,
            brandId,
            hsnCode: r.hsn,
            baseUnit: r.unit,
            gstRate: r.gst,
            purchasePrice,
            sellingPrice,
            mrp: round2(r.mrp),
            currentStock: r.stock,
            units:
              r.secUnit && r.multiplier && r.multiplier > 0
                ? {
                    create: [
                      {
                        unitName: r.secUnit,
                        conversionFactor: r.multiplier,
                      },
                    ],
                  }
                : undefined,
          },
        });

        if (barcodeVal) existingBarcodes.add(barcodeVal.toLowerCase());
        existingSkus.add(sku.toLowerCase());

        if (created.currentStock > 0) {
          const parsedDate = r.openingStockDate ? new Date(r.openingStockDate) : null;
          await tx.stockMovement.create({
            data: {
              organizationId: orgId,
              itemId: created.id,
              type: "OPENING",
              quantity: created.currentStock,
              unitName: created.baseUnit,
              reason: "Bulk Excel Import Opening Stock",
              costPrice: created.purchasePrice,
              createdById: req.user!.id,
              ...(parsedDate && !isNaN(parsedDate.getTime()) ? { createdAt: parsedDate } : {}),
            },
          });
        }
        imported.push(created);
      }

      return { imported, failed };
    });

    await logAudit({
      organizationId: orgId,
      userId: req.user!.id,
      userName: req.user!.name,
      action: "IMPORT",
      entity: "ITEM",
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
      items: result.imported,
    });
  }
);

router.put(
  "/items/:id",
  requireAuth,
  requireRoles("ADMIN", "MANAGER", "INVENTORY_MANAGER"),
  validateBody(itemSchema.partial()),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const orgId = req.user!.organizationId;
    const existing = await prisma.item.findFirst({ where: { id, organizationId: orgId } });
    if (!existing) {
      res.status(404).json({ error: "Item not found" });
      return;
    }

    const { variants, units, ...rest } = req.body;
    const item = await prisma.$transaction(async (tx) => {
      if (units !== undefined) {
        await tx.itemUnit.deleteMany({ where: { itemId: id } });
      }
      if (variants !== undefined) {
        await tx.itemVariant.deleteMany({ where: { itemId: id } });
      }

      return tx.item.update({
        where: { id },
        data: {
          ...rest,
          barcode: rest.barcode === "" ? null : rest.barcode,
          categoryId: rest.categoryId === "" ? null : rest.categoryId,
          brandId: rest.brandId === "" ? null : rest.brandId,
          units: units?.length ? { create: units } : undefined,
          variants: variants?.length ? { create: variants } : undefined,
        },
        include: { category: true, brand: true, variants: true, units: true },
      });
    });

    const priceChanged =
      (rest.sellingPrice !== undefined && rest.sellingPrice !== existing.sellingPrice) ||
      (rest.purchasePrice !== undefined && rest.purchasePrice !== existing.purchasePrice);

    await logAudit({
      organizationId: orgId,
      userId: req.user!.id,
      userName: req.user!.name,
      action: priceChanged ? "PRICE_CHANGE" : "UPDATE",
      entity: "ITEM",
      entityId: item.id,
      correlationId: req.correlationId,
      details: {
        name: item.name,
        oldSelling: existing.sellingPrice,
        newSelling: item.sellingPrice,
        oldPurchase: existing.purchasePrice,
        newPurchase: item.purchasePrice,
      },
    });

    res.json({ item });
  }
);

router.delete(
  "/items/:id",
  requireAuth,
  requireRoles("ADMIN", "MANAGER", "INVENTORY_MANAGER"),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const orgId = req.user!.organizationId;
    const existing = await prisma.item.findFirst({ where: { id, organizationId: orgId } });
    if (!existing) {
      res.status(404).json({ error: "Item not found" });
      return;
    }
    const item = await prisma.item.update({
      where: { id },
      data: { isActive: false },
    });
    await logAudit({
      organizationId: orgId,
      userId: req.user!.id,
      userName: req.user!.name,
      action: "DELETE",
      entity: "ITEM",
      entityId: item.id,
      correlationId: req.correlationId,
      details: { name: item.name },
    });
    res.json({ ok: true });
  }
);

const adjustSchema = z.object({
  type: z.enum(["ADJUSTMENT_IN", "ADJUSTMENT_OUT"]),
  quantity: z.number().positive(),
  reason: z.string().min(2),
  variantId: z.string().optional(),
});

router.post(
  "/items/:id/adjust",
  requireAuth,
  requireRoles("ADMIN", "MANAGER", "INVENTORY_MANAGER"),
  validateBody(adjustSchema),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const orgId = req.user!.organizationId;
    const existing = await prisma.item.findFirst({ where: { id, organizationId: orgId } });
    if (!existing) {
      res.status(404).json({ error: "Item not found" });
      return;
    }
    const { type, quantity, reason, variantId } = req.body;
    const delta = type === "ADJUSTMENT_IN" ? quantity : -quantity;

    const updated = await prisma.$transaction(async (tx) => {
      const item = await tx.item.update({
        where: { id },
        data: { currentStock: { increment: delta } },
      });

      if (variantId) {
        await tx.itemVariant.update({
          where: { id: variantId },
          data: { currentStock: { increment: delta } },
        });
      }

      await tx.stockMovement.create({
        data: {
          organizationId: orgId,
          itemId: id,
          variantId,
          type,
          quantity: delta,
          unitName: item.baseUnit,
          reason,
          costPrice: item.purchasePrice,
          createdById: req.user!.id,
        },
      });

      return item;
    });

    await logAudit({
      organizationId: req.user!.organizationId,
      userId: req.user!.id,
      userName: req.user!.name,
      action: "ADJUST_STOCK",
      entity: "ITEM",
      entityId: id,
      details: { type, quantity, reason, newStock: updated.currentStock },
    });

    res.json({ item: updated });
  }
);

router.get("/alerts/low-stock", requireAuth, async (req, res) => {
  const items = await prisma.item.findMany({
    where: { organizationId: req.user!.organizationId, isActive: true },
    include: { category: true, brand: true },
  });
  const lowStock = items.filter((i) => i.currentStock <= i.minStock);
  res.json({ items: lowStock });
});

router.get("/alerts/dead-stock", requireAuth, async (req, res) => {
  const days = Number(req.query.days || 60);
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const items = await prisma.item.findMany({
    where: { organizationId: req.user!.organizationId, isActive: true, currentStock: { gt: 0 } },
    include: {
      category: true,
      brand: true,
      stockMovements: {
        where: { type: "SALE", createdAt: { gte: cutoff } },
        take: 1,
      },
    },
  });
  const deadStock = items
    .filter((i) => i.stockMovements.length === 0)
    .map(({ stockMovements: _sm, ...rest }) => rest);
  res.json({ items: deadStock, days });
});

router.get("/valuation", requireAuth, async (req, res) => {
  const items = await prisma.item.findMany({
    where: { organizationId: req.user!.organizationId, isActive: true },
    include: { category: true, brand: true },
  });
  let totalPurchaseValue = 0;
  let totalSellingValue = 0;
  const rows = items.map((i) => {
    const purchaseVal = Math.round(i.currentStock * i.purchasePrice * 100) / 100;
    const sellingVal = Math.round(i.currentStock * i.sellingPrice * 100) / 100;
    totalPurchaseValue += purchaseVal;
    totalSellingValue += sellingVal;
    return {
      ...i,
      purchaseValue: purchaseVal,
      sellingValue: sellingVal,
    };
  });
  res.json({
    items: rows,
    totalPurchaseValue: Math.round(totalPurchaseValue * 100) / 100,
    totalSellingValue: Math.round(totalSellingValue * 100) / 100,
  });
});

export default router;

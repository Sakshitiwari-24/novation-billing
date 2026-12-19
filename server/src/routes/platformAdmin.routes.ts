import { Router } from "express";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { env } from "../config/env";
import { requireAuth, requireRoles } from "../middleware/auth";
import { validateBody } from "../middleware/validate";
import { logAudit } from "../lib/audit";
import { isValidGSTIN } from "../lib/gst";
import { nextDocumentNumber } from "../lib/numbering";
import {
  buildTotpUri,
  ensureDefaultPlans,
  ensureOrgHasSubscription,
  generateTotpSecret,
  manualPaymentProvider,
  runDailySubscriptionLifecycleJob,
  verifyTotpCode,
} from "../lib/subscription";

const router = Router();

// Every route here is strictly restricted to SUPER_ADMIN
router.use(requireAuth, requireRoles("SUPER_ADMIN"));

async function recordSuperAdminAudit(params: {
  actorId: string;
  actorEmail: string;
  action: string;
  targetOrgId?: string | null;
  targetOrgName?: string | null;
  before?: unknown;
  after?: unknown;
  req?: { ip?: string; headers?: Record<string, unknown> };
}) {
  await prisma.superAdminAuditLog.create({
    data: {
      actorId: params.actorId,
      actorEmail: params.actorEmail,
      action: params.action,
      targetOrgId: params.targetOrgId || null,
      targetOrgName: params.targetOrgName || null,
      beforeJson: params.before !== undefined ? JSON.stringify(params.before) : null,
      afterJson: params.after !== undefined ? JSON.stringify(params.after) : null,
      ipAddress: params.req?.ip || null,
      userAgent: typeof params.req?.headers?.["user-agent"] === "string" ? params.req.headers["user-agent"] : null,
    },
  });
}

// ==================== 1. DASHBOARD & OVERVIEW ====================
router.get("/overview", async (_req, res) => {
  await ensureDefaultPlans();
  const [
    shops,
    users,
    invoiceGroups,
    itemGroups,
    customerGroups,
    vendorCount,
    subscriptions,
    subPayments,
  ] = await Promise.all([
    prisma.shopProfile.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.user.findMany({
      select: { id: true, organizationId: true, isActive: true, role: true },
    }),
    prisma.invoice.groupBy({
      by: ["organizationId"],
      where: { status: { notIn: ["CANCELLED", "HELD"] } },
      _count: { _all: true },
      _sum: { totalAmount: true },
    }),
    prisma.item.groupBy({
      by: ["organizationId"],
      where: { isActive: true },
      _count: { _all: true },
    }),
    prisma.customer.groupBy({
      by: ["organizationId"],
      where: { isActive: true },
      _count: { _all: true },
    }),
    prisma.vendor.count({ where: { isActive: true } }),
    prisma.subscription.findMany({ include: { plan: true } }),
    prisma.subscriptionPayment.findMany({ orderBy: { paymentDate: "desc" } }),
  ]);

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const yearStart = new Date(now.getFullYear(), 0, 1);

  const subMap = new Map(subscriptions.map((s) => [s.organizationId, s]));

  const userMap = new Map<string, { total: number; active: number }>();
  for (const u of users) {
    const cur = userMap.get(u.organizationId) || { total: 0, active: 0 };
    cur.total += 1;
    if (u.isActive) cur.active += 1;
    userMap.set(u.organizationId, cur);
  }

  const invMap = new Map<string, { count: number; revenue: number }>();
  let totalInvoices = 0;
  let totalRevenue = 0;
  for (const g of invoiceGroups) {
    const c = g._count._all;
    const rev = Math.round((g._sum.totalAmount || 0) * 100) / 100;
    invMap.set(g.organizationId, { count: c, revenue: rev });
    totalInvoices += c;
    totalRevenue = Math.round((totalRevenue + rev) * 100) / 100;
  }

  const itemMap = new Map<string, number>();
  let totalItems = 0;
  for (const g of itemGroups) {
    itemMap.set(g.organizationId, g._count._all);
    totalItems += g._count._all;
  }

  const custMap = new Map<string, number>();
  let totalCustomers = 0;
  for (const g of customerGroups) {
    custMap.set(g.organizationId, g._count._all);
    totalCustomers += g._count._all;
  }

  let activeCount = 0;
  let trialCount = 0;
  let graceCount = 0;
  let expiredCount = 0;
  let suspendedCount = 0;
  let blockedCount = 0;
  let archivedCount = 0;
  let expiring7 = 0;
  let expiring15 = 0;
  let expiring30 = 0;
  let newClientsMonth = 0;

  const needsAttention: Array<{
    organizationId: string;
    name: string;
    status: string;
    reason: string;
    expiryDate: Date | null;
    daysRemaining: number | null;
  }> = [];

  const firms = shops.map((s) => {
    const uStats = userMap.get(s.id) || { total: 0, active: 0 };
    const iStats = invMap.get(s.id) || { count: 0, revenue: 0 };
    const sub = subMap.get(s.id);
    const effectiveExpiry = sub
      ? new Date(sub.expiryDate.getTime() + (s.customExtraDays || 0) * 86400_000)
      : null;
    const daysRemaining = effectiveExpiry
      ? Math.ceil((effectiveExpiry.getTime() - now.getTime()) / 86400_000)
      : null;

    const status = s.status || sub?.status || "ACTIVE";
    if (status === "ACTIVE") activeCount++;
    else if (status === "TRIAL") trialCount++;
    else if (status === "GRACE") graceCount++;
    else if (status === "EXPIRED") expiredCount++;
    else if (status === "SUSPENDED") suspendedCount++;
    else if (status === "BLOCKED") blockedCount++;
    else if (status === "ARCHIVED") archivedCount++;

    if (s.createdAt >= monthStart) newClientsMonth++;

    if (
      daysRemaining !== null &&
      daysRemaining >= 0 &&
      !["SUSPENDED", "BLOCKED", "ARCHIVED", "EXPIRED"].includes(status)
    ) {
      if (daysRemaining <= 7) expiring7++;
      if (daysRemaining <= 15) expiring15++;
      if (daysRemaining <= 30) expiring30++;
    }

    if (status === "EXPIRED") {
      needsAttention.push({
        organizationId: s.id,
        name: s.name,
        status,
        reason: "Subscription expired (read-only mode)",
        expiryDate: effectiveExpiry,
        daysRemaining,
      });
    } else if (status === "GRACE") {
      needsAttention.push({
        organizationId: s.id,
        name: s.name,
        status,
        reason: "In grace period — payment overdue",
        expiryDate: effectiveExpiry,
        daysRemaining,
      });
    } else if (status === "TRIAL" && daysRemaining !== null && daysRemaining <= 7) {
      needsAttention.push({
        organizationId: s.id,
        name: s.name,
        status,
        reason: `Trial ending in ${Math.max(0, daysRemaining)} day(s)`,
        expiryDate: effectiveExpiry,
        daysRemaining,
      });
    } else if (status === "ACTIVE" && daysRemaining !== null && daysRemaining <= 15) {
      needsAttention.push({
        organizationId: s.id,
        name: s.name,
        status,
        reason: `Plan expiring in ${Math.max(0, daysRemaining)} day(s)`,
        expiryDate: effectiveExpiry,
        daysRemaining,
      });
    }

    return {
      id: s.id,
      name: s.name,
      ownerName: s.ownerName || "",
      gstin: s.gstin,
      phone: s.phone,
      email: s.email,
      address: s.address,
      city: s.city,
      state: s.state,
      status,
      suspendedReason: s.suspendedReason,
      notes: s.notes,
      supportAccessEnabled: s.supportAccessEnabled,
      customMaxUsers: s.customMaxUsers,
      customMaxInvoicesPerMonth: s.customMaxInvoicesPerMonth,
      customMaxProducts: s.customMaxProducts,
      customMaxCustomers: s.customMaxCustomers,
      customExtraDays: s.customExtraDays,
      planId: sub?.planId || null,
      planName: sub?.plan?.name || "Unlimited Legacy",
      startDate: sub?.startDate || s.createdAt,
      expiryDate: effectiveExpiry,
      graceDays: sub?.graceDays ?? 7,
      autoRenew: sub?.autoRenew ?? false,
      daysRemaining,
      createdAt: s.createdAt,
      userCount: uStats.total,
      activeUserCount: uStats.active,
      invoiceCount: iStats.count,
      totalSales: iStats.revenue,
      itemCount: itemMap.get(s.id) || 0,
      customerCount: custMap.get(s.id) || 0,
      isSuspended: ["SUSPENDED", "BLOCKED", "ARCHIVED"].includes(status),
    };
  });

  const revenueMonth = Math.round(
    subPayments
      .filter((p) => p.paymentDate >= monthStart)
      .reduce((s, p) => s + p.amount, 0) * 100
  ) / 100;
  const revenueYear = Math.round(
    subPayments
      .filter((p) => p.paymentDate >= yearStart)
      .reduce((s, p) => s + p.amount, 0) * 100
  ) / 100;

  res.json({
    kpis: {
      totalFirms: shops.length,
      activeCount,
      trialCount,
      graceCount,
      expiredCount,
      suspendedCount,
      blockedCount,
      archivedCount,
      expiring7,
      expiring15,
      expiring30,
      revenueMonth,
      revenueYear,
      newClientsMonth,
      totalUsers: users.length,
      activeUsers: users.filter((u) => u.isActive).length,
      totalInvoices,
      totalRevenue,
      totalItems,
      totalCustomers,
      totalVendors: vendorCount,
    },
    needsAttention,
    firms,
  });
});

// ==================== 2. CLIENT (ORGANIZATION) MANAGEMENT ====================
const createFirmSchema = z.object({
  businessName: z.string().min(2),
  ownerName: z.string().min(2),
  mobile: z.string().min(6),
  email: z.string().email(),
  gstin: z
    .string()
    .optional()
    .default("")
    .refine((v) => isValidGSTIN(v), "Invalid 15-character GSTIN format"),
  address: z.string().min(2),
  city: z.string().optional().default(""),
  state: z.string().min(2).default("Maharashtra"),
  stateCode: z.string().min(1).max(2).default("27"),
  pincode: z.string().optional().default("400001"),
  planId: z.string().optional(),
  status: z.enum(["TRIAL", "ACTIVE"]).default("TRIAL"),
  durationDays: z.number().int().min(1).max(3650).optional(),
  tempPassword: z.string().min(8).optional(),
  notes: z.string().optional().nullable(),
});

router.post("/firms", validateBody(createFirmSchema), async (req, res) => {
  const b = req.body as z.infer<typeof createFirmSchema>;
  const existingUser = await prisma.user.findUnique({ where: { email: b.email } });
  if (existingUser) {
    res.status(409).json({ error: "A user with this admin email already exists" });
    return;
  }

  await ensureDefaultPlans();
  const plan = b.planId
    ? await prisma.plan.findUnique({ where: { id: b.planId } })
    : (await prisma.plan.findFirst({ where: { name: "Starter", isActive: true } })) ||
      (await prisma.plan.findFirst({ where: { isActive: true } }));

  if (!plan) {
    res.status(404).json({ error: "Selected plan not found" });
    return;
  }

  const rawTempPassword =
    b.tempPassword ||
    `Nb@${crypto.randomBytes(4).toString("hex")}1`;
  const passwordHash = await bcrypt.hash(rawTempPassword, 12);
  const days =
    b.durationDays ??
    (b.status === "TRIAL" ? plan.trialDays || 14 : plan.durationDays || 30);

  const created = await prisma.$transaction(async (tx) => {
    const shop = await tx.shopProfile.create({
      data: {
        name: b.businessName.trim(),
        ownerName: b.ownerName.trim(),
        phone: b.mobile.trim(),
        email: b.email.trim(),
        gstin: b.gstin ? b.gstin.toUpperCase() : "",
        address: b.address.trim(),
        city: b.city?.trim() || "",
        state: b.state,
        stateCode: b.stateCode,
        pincode: b.pincode || "400001",
        status: b.status,
        notes: b.notes || null,
      },
    });

    const user = await tx.user.create({
      data: {
        organizationId: shop.id,
        name: b.ownerName.trim(),
        email: b.email.trim(),
        passwordHash,
        role: "ADMIN",
        mustChangePassword: true,
      },
      select: { id: true, name: true, email: true, role: true, organizationId: true },
    });

    const subscription = await tx.subscription.create({
      data: {
        organizationId: shop.id,
        planId: plan.id,
        status: b.status,
        startDate: new Date(),
        expiryDate: new Date(Date.now() + days * 86400_000),
        graceDays: 7,
      },
      include: { plan: true },
    });

    const starterCats = [
      "Pipes & Fittings",
      "Sanitaryware",
      "Tiles",
      "Paints",
      "Electricals",
      "Tools",
      "Cement & Building Material",
      "Fasteners",
      "Plumbing",
    ];
    for (const name of starterCats) {
      await tx.category.create({ data: { organizationId: shop.id, name } });
    }

    return { shop, user, subscription };
  });

  await recordSuperAdminAudit({
    actorId: req.user!.id,
    actorEmail: req.user!.email,
    action: "CREATE_CLIENT_ORGANIZATION",
    targetOrgId: created.shop.id,
    targetOrgName: created.shop.name,
    after: {
      plan: plan.name,
      status: b.status,
      adminEmail: created.user.email,
    },
    req,
  });

  res.status(201).json({
    firm: created.shop,
    adminUser: created.user,
    temporaryPassword: rawTempPassword,
    subscription: created.subscription,
  });
});

router.get("/firms/:id", async (req, res) => {
  const id = String(req.params.id);
  const shop = await prisma.shopProfile.findUnique({
    where: { id },
    include: { subscription: { include: { plan: true } } },
  });
  if (!shop) {
    res.status(404).json({ error: "Client organization not found" });
    return;
  }

  const sub = shop.subscription || (await ensureOrgHasSubscription(id));
  const [users, invoiceCount, productCount, customerCount, payments, auditLogs, notifications] =
    await Promise.all([
      prisma.user.findMany({
        where: { organizationId: id },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          isActive: true,
          mustChangePassword: true,
          createdAt: true,
        },
        orderBy: { createdAt: "asc" },
      }),
      prisma.invoice.count({ where: { organizationId: id, status: { notIn: ["CANCELLED", "HELD"] } } }),
      prisma.item.count({ where: { organizationId: id, isActive: true } }),
      prisma.customer.count({ where: { organizationId: id, isActive: true } }),
      prisma.subscriptionPayment.findMany({
        where: { organizationId: id },
        orderBy: { paymentDate: "desc" },
      }),
      prisma.superAdminAuditLog.findMany({
        where: { targetOrgId: id },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
      prisma.clientNotification.findMany({
        where: { organizationId: id },
        orderBy: { createdAt: "desc" },
        take: 25,
      }),
    ]);

  res.json({
    firm: shop,
    subscription: sub,
    usage: {
      users: users.filter((u) => u.isActive).length,
      invoices: invoiceCount,
      products: productCount,
      customers: customerCount,
    },
    users,
    payments,
    auditLogs,
    notifications,
  });
});

const editFirmSchema = z.object({
  name: z.string().min(2).optional(),
  ownerName: z.string().optional().nullable(),
  phone: z.string().min(6).optional(),
  email: z.string().email().optional(),
  gstin: z.string().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  notes: z.string().optional().nullable(),
  supportAccessEnabled: z.boolean().optional(),
  customMaxUsers: z.number().int().nullable().optional(),
  customMaxInvoicesPerMonth: z.number().int().nullable().optional(),
  customMaxProducts: z.number().int().nullable().optional(),
  customMaxCustomers: z.number().int().nullable().optional(),
  customExtraDays: z.number().int().min(0).max(3650).optional(),
});

router.patch("/firms/:id", validateBody(editFirmSchema), async (req, res) => {
  const id = String(req.params.id);
  const existing = await prisma.shopProfile.findUnique({ where: { id } });
  if (!existing) {
    res.status(404).json({ error: "Client organization not found" });
    return;
  }

  const updated = await prisma.shopProfile.update({
    where: { id },
    data: req.body,
  });

  await recordSuperAdminAudit({
    actorId: req.user!.id,
    actorEmail: req.user!.email,
    action: "UPDATE_CLIENT_ORGANIZATION",
    targetOrgId: id,
    targetOrgName: updated.name,
    before: {
      name: existing.name,
      customMaxUsers: existing.customMaxUsers,
      customExtraDays: existing.customExtraDays,
      supportAccessEnabled: existing.supportAccessEnabled,
    },
    after: req.body,
    req,
  });

  res.json({ firm: updated });
});

// Status transitions: ACTIVATE, SUSPEND, BLOCK, REACTIVATE, ARCHIVE, EXPIRE
router.post(
  "/firms/:id/status",
  validateBody(
    z.object({
      status: z.enum(["TRIAL", "ACTIVE", "GRACE", "EXPIRED", "SUSPENDED", "BLOCKED", "ARCHIVED"]),
      reason: z.string().optional().nullable(),
    })
  ),
  async (req, res) => {
    const id = String(req.params.id);
    const { status, reason } = req.body as { status: string; reason?: string | null };
    const existing = await prisma.shopProfile.findUnique({
      where: { id },
      include: { subscription: true },
    });
    if (!existing) {
      res.status(404).json({ error: "Client organization not found" });
      return;
    }

    const isBlocking = ["SUSPENDED", "BLOCKED", "ARCHIVED"].includes(status);

    await prisma.$transaction(async (tx) => {
      await tx.shopProfile.update({
        where: { id },
        data: {
          status,
          suspendedReason: isBlocking ? reason || `Marked as ${status} by Super Admin` : null,
        },
      });
      if (existing.subscription) {
        await tx.subscription.update({
          where: { id: existing.subscription.id },
          data: { status },
        });
      }
      if (isBlocking) {
        await tx.user.updateMany({
          where: { organizationId: id, role: { not: "SUPER_ADMIN" } },
          data: { tokenVersion: { increment: 1 } },
        });
        await tx.clientNotification.create({
          data: {
            organizationId: id,
            type: "SUSPENDED",
            channel: "IN_APP",
            title: `Account ${status}`,
            message: reason || `Your organization account has been ${status.toLowerCase()}. Please contact support.`,
            sentById: req.user!.id,
          },
        });
      }
    });

    await recordSuperAdminAudit({
      actorId: req.user!.id,
      actorEmail: req.user!.email,
      action: `CHANGE_STATUS_${status}`,
      targetOrgId: id,
      targetOrgName: existing.name,
      before: { status: existing.status },
      after: { status, reason },
      req,
    });

    res.json({ ok: true, status });
  }
);

// Backward-compatible toggle route
router.put(
  "/firms/:orgId/status",
  validateBody(z.object({ active: z.boolean() })),
  async (req, res) => {
    const { orgId } = req.params as { orgId: string };
    const { active } = req.body as { active: boolean };

    const shop = await prisma.shopProfile.findUnique({ where: { id: orgId } });
    if (!shop) {
      res.status(404).json({ error: "Firm not found" });
      return;
    }

    const nextStatus = active ? "ACTIVE" : "SUSPENDED";
    await prisma.$transaction([
      prisma.shopProfile.update({
        where: { id: orgId },
        data: { status: nextStatus, suspendedReason: active ? null : "Suspended by Super Admin" },
      }),
      prisma.user.updateMany({
        where: { organizationId: orgId, role: { not: "SUPER_ADMIN" } },
        data: {
          isActive: active,
          ...(active ? {} : { tokenVersion: { increment: 1 } }),
        },
      }),
    ]);

    await recordSuperAdminAudit({
      actorId: req.user!.id,
      actorEmail: req.user!.email,
      action: active ? "ACTIVATE_FIRM" : "SUSPEND_FIRM",
      targetOrgId: orgId,
      targetOrgName: shop.name,
      before: { status: shop.status },
      after: { status: nextStatus },
      req,
    });

    res.json({ ok: true, organizationId: orgId, active });
  }
);

router.post("/firms/:id/force-logout", async (req, res) => {
  const id = String(req.params.id);
  const shop = await prisma.shopProfile.findUnique({ where: { id } });
  if (!shop) {
    res.status(404).json({ error: "Client organization not found" });
    return;
  }

  await prisma.user.updateMany({
    where: { organizationId: id, role: { not: "SUPER_ADMIN" } },
    data: { tokenVersion: { increment: 1 } },
  });

  await recordSuperAdminAudit({
    actorId: req.user!.id,
    actorEmail: req.user!.email,
    action: "FORCE_LOGOUT_ALL_SESSIONS",
    targetOrgId: id,
    targetOrgName: shop.name,
    req,
  });

  res.json({ message: `All active sessions revoked for ${shop.name}` });
});

router.delete(
  "/firms/:id",
  validateBody(z.object({ confirmName: z.string(), hardDelete: z.boolean().default(false) })),
  async (req, res) => {
    const id = String(req.params.id);
    const { confirmName, hardDelete } = req.body as { confirmName: string; hardDelete: boolean };
    const shop = await prisma.shopProfile.findUnique({ where: { id } });
    if (!shop) {
      res.status(404).json({ error: "Client organization not found" });
      return;
    }
    if (confirmName.trim() !== shop.name.trim()) {
      res.status(400).json({ error: "Confirmation business name does not match" });
      return;
    }

    if (!hardDelete) {
      await prisma.$transaction([
        prisma.shopProfile.update({
          where: { id },
          data: { status: "ARCHIVED", suspendedReason: "Archived by Super Admin" },
        }),
        prisma.user.updateMany({
          where: { organizationId: id },
          data: { isActive: false, tokenVersion: { increment: 1 } },
        }),
      ]);
      await recordSuperAdminAudit({
        actorId: req.user!.id,
        actorEmail: req.user!.email,
        action: "ARCHIVE_CLIENT_ORGANIZATION",
        targetOrgId: id,
        targetOrgName: shop.name,
        req,
      });
      res.json({ archived: true });
      return;
    }

    await prisma.shopProfile.delete({ where: { id } });
    await recordSuperAdminAudit({
      actorId: req.user!.id,
      actorEmail: req.user!.email,
      action: "HARD_DELETE_CLIENT_ORGANIZATION",
      targetOrgId: id,
      targetOrgName: shop.name,
      req,
    });
    res.json({ deleted: true });
  }
);

// ==================== 3. SUBSCRIPTION LIFECYCLE ACTIONS ====================
router.post(
  "/firms/:id/subscription",
  validateBody(
    z.object({
      action: z.enum(["ASSIGN_PLAN", "RENEW", "EXTEND", "UPGRADE_DOWNGRADE", "CANCEL", "PAUSE"]),
      planId: z.string().optional(),
      extendDays: z.number().int().min(1).max(3650).optional(),
      graceDays: z.number().int().min(0).max(90).optional(),
      autoRenew: z.boolean().optional(),
      notes: z.string().optional().nullable(),
    })
  ),
  async (req, res) => {
    const id = String(req.params.id);
    const b = req.body as {
      action: string;
      planId?: string;
      extendDays?: number;
      graceDays?: number;
      autoRenew?: boolean;
      notes?: string | null;
    };

    const shop = await prisma.shopProfile.findUnique({ where: { id } });
    if (!shop) {
      res.status(404).json({ error: "Client organization not found" });
      return;
    }

    const currentSub = await ensureOrgHasSubscription(id);
    const targetPlan = b.planId
      ? await prisma.plan.findUnique({ where: { id: b.planId } })
      : await prisma.plan.findUnique({ where: { id: currentSub.planId } });

    if (!targetPlan) {
      res.status(404).json({ error: "Plan not found" });
      return;
    }

    let nextExpiry = currentSub.expiryDate;
    let nextStatus = currentSub.status;
    const now = new Date();

    if (b.action === "ASSIGN_PLAN" || b.action === "UPGRADE_DOWNGRADE") {
      if (b.extendDays) {
        nextExpiry = new Date(now.getTime() + b.extendDays * 86400_000);
      } else if (b.action === "ASSIGN_PLAN") {
        nextExpiry = new Date(now.getTime() + (targetPlan.durationDays || 30) * 86400_000);
      }
      nextStatus = "ACTIVE";
    } else if (b.action === "RENEW") {
      const baseDate = currentSub.expiryDate > now ? currentSub.expiryDate : now;
      const addDays = b.extendDays || targetPlan.durationDays || 30;
      nextExpiry = new Date(baseDate.getTime() + addDays * 86400_000);
      nextStatus = "ACTIVE";
    } else if (b.action === "EXTEND") {
      const baseDate = currentSub.expiryDate > now ? currentSub.expiryDate : now;
      nextExpiry = new Date(baseDate.getTime() + (b.extendDays || 7) * 86400_000);
      if (nextStatus === "EXPIRED" || nextStatus === "GRACE") {
        nextStatus = "ACTIVE";
      }
    } else if (b.action === "CANCEL") {
      nextStatus = "EXPIRED";
    } else if (b.action === "PAUSE") {
      nextStatus = "SUSPENDED";
    }

    const updatedSub = await prisma.$transaction(async (tx) => {
      const sub = await tx.subscription.update({
        where: { id: currentSub.id },
        data: {
          planId: targetPlan.id,
          status: nextStatus,
          expiryDate: nextExpiry,
          graceDays: b.graceDays ?? currentSub.graceDays,
          autoRenew: b.autoRenew ?? currentSub.autoRenew,
          notes: b.notes !== undefined ? b.notes : currentSub.notes,
        },
        include: { plan: true },
      });
      await tx.shopProfile.update({
        where: { id },
        data: {
          status: nextStatus,
          suspendedReason: nextStatus === "SUSPENDED" ? b.notes || "Subscription paused" : null,
        },
      });
      return sub;
    });

    await recordSuperAdminAudit({
      actorId: req.user!.id,
      actorEmail: req.user!.email,
      action: `SUBSCRIPTION_${b.action}`,
      targetOrgId: id,
      targetOrgName: shop.name,
      before: {
        planId: currentSub.planId,
        status: currentSub.status,
        expiryDate: currentSub.expiryDate,
      },
      after: {
        planId: updatedSub.planId,
        planName: updatedSub.plan.name,
        status: updatedSub.status,
        expiryDate: updatedSub.expiryDate,
      },
      req,
    });

    res.json({ subscription: updatedSub });
  }
);

// ==================== 4. PLANS CRUD ====================
const planSchema = z.object({
  name: z.string().min(2),
  description: z.string().optional().nullable(),
  price: z.number().min(0),
  billingCycle: z.enum(["MONTHLY", "QUARTERLY", "YEARLY", "CUSTOM"]).default("MONTHLY"),
  durationDays: z.number().int().min(1).max(3650).default(30),
  trialDays: z.number().int().min(0).max(365).default(14),
  isActive: z.boolean().default(true),
  maxUsers: z.number().int().min(-1).default(5),
  maxInvoicesPerMonth: z.number().int().min(-1).default(500),
  maxProducts: z.number().int().min(-1).default(1000),
  maxCustomers: z.number().int().min(-1).default(500),
  featMultiBranch: z.boolean().default(false),
  featOcrImport: z.boolean().default(true),
  featGstinFetch: z.boolean().default(true),
  featExcelImportExport: z.boolean().default(true),
  featReports: z.boolean().default(true),
  featApiAccess: z.boolean().default(false),
});

router.get("/plans", async (_req, res) => {
  await ensureDefaultPlans();
  const plans = await prisma.plan.findMany({
    orderBy: [{ price: "asc" }, { createdAt: "asc" }],
    include: { _count: { select: { subscriptions: true } } },
  });
  res.json({ plans });
});

router.post("/plans", validateBody(planSchema), async (req, res) => {
  const b = req.body as z.infer<typeof planSchema>;
  const existing = await prisma.plan.findUnique({ where: { name: b.name.trim() } });
  if (existing) {
    res.status(409).json({ error: "A plan with this name already exists" });
    return;
  }
  const plan = await prisma.plan.create({
    data: { ...b, name: b.name.trim() },
  });
  await recordSuperAdminAudit({
    actorId: req.user!.id,
    actorEmail: req.user!.email,
    action: "CREATE_PLAN",
    after: plan,
    req,
  });
  res.status(201).json({ plan });
});

router.put("/plans/:id", validateBody(planSchema.partial()), async (req, res) => {
  const id = String(req.params.id);
  const existing = await prisma.plan.findUnique({ where: { id } });
  if (!existing) {
    res.status(404).json({ error: "Plan not found" });
    return;
  }
  const plan = await prisma.plan.update({ where: { id }, data: req.body });
  await recordSuperAdminAudit({
    actorId: req.user!.id,
    actorEmail: req.user!.email,
    action: "UPDATE_PLAN",
    before: existing,
    after: plan,
    req,
  });
  res.json({ plan });
});

router.delete("/plans/:id", async (req, res) => {
  const id = String(req.params.id);
  const subCount = await prisma.subscription.count({ where: { planId: id } });
  if (subCount > 0) {
    const plan = await prisma.plan.update({ where: { id }, data: { isActive: false } });
    res.json({ deactivated: true, plan });
    return;
  }
  await prisma.plan.delete({ where: { id } });
  res.json({ deleted: true });
});

// ==================== 5. SUBSCRIPTION PAYMENTS (MANUAL + PROVIDER READY) ====================
router.get("/payments", async (req, res) => {
  const { organizationId, mode, from, to } = req.query;
  const where: Record<string, unknown> = {};
  if (organizationId) where.organizationId = String(organizationId);
  if (mode) where.mode = String(mode);
  if (from || to) {
    where.paymentDate = {
      ...(from ? { gte: new Date(String(from)) } : {}),
      ...(to ? { lte: new Date(String(to) + "T23:59:59.999Z") } : {}),
    };
  }
  const payments = await prisma.subscriptionPayment.findMany({
    where,
    include: { organization: { select: { id: true, name: true, gstin: true, phone: true, email: true } } },
    orderBy: { paymentDate: "desc" },
    take: 500,
  });
  res.json({ payments });
});

const subPaymentSchema = z.object({
  organizationId: z.string().min(1),
  planId: z.string().optional().nullable(),
  amount: z.number().positive(),
  paymentDate: z.string().optional().nullable(),
  mode: z.enum(["UPI", "BANK", "CASH", "CHEQUE", "ONLINE"]).default("UPI"),
  referenceNo: z.string().optional().nullable(),
  periodStart: z.string().optional().nullable(),
  periodEnd: z.string().optional().nullable(),
  proofUrl: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  renewSubscription: z.boolean().default(true),
  extendDays: z.number().int().min(1).max(3650).optional(),
  idempotencyKey: z.string().optional().nullable(),
});

router.post("/payments", validateBody(subPaymentSchema), async (req, res) => {
  const b = req.body as z.infer<typeof subPaymentSchema>;

  if (b.idempotencyKey) {
    const dup = await prisma.subscriptionPayment.findUnique({
      where: { idempotencyKey: b.idempotencyKey },
    });
    if (dup) {
      res.status(200).json({ payment: dup, idempotentReplay: true });
      return;
    }
  }

  const org = await prisma.shopProfile.findUnique({ where: { id: b.organizationId } });
  if (!org) {
    res.status(404).json({ error: "Client organization not found" });
    return;
  }

  const verified = await manualPaymentProvider.verifyPayment({
    amount: b.amount,
    referenceNo: b.referenceNo,
  });
  if (!verified.verified) {
    res.status(400).json({ error: "Payment verification failed" });
    return;
  }

  const currentSub = await ensureOrgHasSubscription(b.organizationId);
  const plan = b.planId
    ? await prisma.plan.findUnique({ where: { id: b.planId } })
    : await prisma.plan.findUnique({ where: { id: currentSub.planId } });

  const planName = plan?.name || "Custom";
  const now = new Date();
  const baseDate = currentSub.expiryDate > now ? currentSub.expiryDate : now;
  const addDays = b.extendDays || plan?.durationDays || 30;
  const nextExpiry = b.periodEnd
    ? new Date(b.periodEnd)
    : new Date(baseDate.getTime() + addDays * 86400_000);

  const result = await prisma.$transaction(async (tx) => {
    const receiptNumber = await nextDocumentNumber(tx, "SUB", "PLATFORM");
    const payment = await tx.subscriptionPayment.create({
      data: {
        receiptNumber,
        idempotencyKey: b.idempotencyKey || null,
        organizationId: b.organizationId,
        planId: plan?.id || null,
        planName,
        amount: b.amount,
        paymentDate: b.paymentDate ? new Date(b.paymentDate) : now,
        mode: b.mode,
        referenceNo: b.referenceNo || null,
        periodStart: b.periodStart ? new Date(b.periodStart) : baseDate,
        periodEnd: nextExpiry,
        proofUrl: b.proofUrl || null,
        notes: b.notes || null,
        provider: manualPaymentProvider.name,
        createdById: req.user!.id,
      },
      include: { organization: { select: { id: true, name: true, gstin: true } } },
    });

    if (b.renewSubscription) {
      await tx.subscription.update({
        where: { id: currentSub.id },
        data: {
          ...(plan ? { planId: plan.id } : {}),
          status: "ACTIVE",
          expiryDate: nextExpiry,
        },
      });
      await tx.shopProfile.update({
        where: { id: b.organizationId },
        data: { status: "ACTIVE", suspendedReason: null },
      });
    }

    return payment;
  });

  await recordSuperAdminAudit({
    actorId: req.user!.id,
    actorEmail: req.user!.email,
    action: "RECORD_SUBSCRIPTION_PAYMENT",
    targetOrgId: b.organizationId,
    targetOrgName: org.name,
    after: {
      receiptNumber: result.receiptNumber,
      amount: result.amount,
      mode: result.mode,
      renewedUntil: b.renewSubscription ? nextExpiry : null,
    },
    req,
  });

  res.status(201).json({ payment: result });
});

// ==================== 6. REMINDERS, IMPERSONATION & LIFECYCLE JOB ====================
router.post(
  "/firms/:id/remind",
  validateBody(
    z.object({
      channel: z.enum(["IN_APP", "WHATSAPP", "EMAIL"]).default("IN_APP"),
      title: z.string().min(2),
      message: z.string().min(5),
    })
  ),
  async (req, res) => {
    const id = String(req.params.id);
    const { channel, title, message } = req.body as {
      channel: string;
      title: string;
      message: string;
    };
    const org = await prisma.shopProfile.findUnique({ where: { id } });
    if (!org) {
      res.status(404).json({ error: "Client organization not found" });
      return;
    }

    const notification = await prisma.clientNotification.create({
      data: {
        organizationId: id,
        type: "REMINDER",
        channel,
        title,
        message,
        sentById: req.user!.id,
      },
    });

    await recordSuperAdminAudit({
      actorId: req.user!.id,
      actorEmail: req.user!.email,
      action: `SEND_REMINDER_${channel}`,
      targetOrgId: id,
      targetOrgName: org.name,
      after: { title, channel },
      req,
    });

    res.status(201).json({ notification });
  }
);

router.post("/firms/:id/impersonate", async (req, res) => {
  const id = String(req.params.id);
  const org = await prisma.shopProfile.findUnique({ where: { id } });
  if (!org) {
    res.status(404).json({ error: "Client organization not found" });
    return;
  }
  if (!org.supportAccessEnabled) {
    res.status(403).json({ error: "Support impersonation is disabled for this organization" });
    return;
  }

  const adminUser = await prisma.user.findUnique({ where: { id: req.user!.id } });
  if (!adminUser) {
    res.status(401).json({ error: "Super Admin user not found" });
    return;
  }

  const supportToken = jwt.sign(
    {
      id: adminUser.id,
      organizationId: org.id,
      name: `${adminUser.name} (Support)`,
      email: adminUser.email,
      role: "ADMIN",
      tokenVersion: adminUser.tokenVersion,
      isSupportSession: true,
      isSupportReadOnly: true,
      supportActorEmail: adminUser.email,
    },
    env.jwtAccessSecret,
    { expiresIn: "30m" }
  );

  await recordSuperAdminAudit({
    actorId: req.user!.id,
    actorEmail: req.user!.email,
    action: "SUPPORT_IMPERSONATE_START",
    targetOrgId: id,
    targetOrgName: org.name,
    after: { readOnly: true, expiresIn: "30m" },
    req,
  });

  res.json({
    accessToken: supportToken,
    organization: { id: org.id, name: org.name },
    readOnly: true,
    expiresInMinutes: 30,
  });
});

router.post("/run-lifecycle-job", async (req, res) => {
  const summary = await runDailySubscriptionLifecycleJob(req.user!.email);
  await recordSuperAdminAudit({
    actorId: req.user!.id,
    actorEmail: req.user!.email,
    action: "MANUAL_RUN_LIFECYCLE_JOB",
    after: summary,
    req,
  });
  res.json(summary);
});

// ==================== 7. SUPER ADMIN 2FA (TOTP) ====================
router.get("/2fa/status", async (req, res) => {
  const u = await prisma.user.findUnique({
    where: { id: req.user!.id },
    select: { totpEnabled: true },
  });
  res.json({ totpEnabled: Boolean(u?.totpEnabled) });
});

router.post("/2fa/setup", async (req, res) => {
  const secret = generateTotpSecret();
  await prisma.user.update({
    where: { id: req.user!.id },
    data: { totpSecret: secret, totpEnabled: false },
  });
  const otpauthUrl = buildTotpUri(secret, req.user!.email);
  res.json({ secret, otpauthUrl });
});

router.post(
  "/2fa/enable",
  validateBody(z.object({ code: z.string().min(6).max(8) })),
  async (req, res) => {
    const u = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!u?.totpSecret) {
      res.status(400).json({ error: "Run 2FA setup first" });
      return;
    }
    if (!verifyTotpCode(u.totpSecret, req.body.code)) {
      res.status(400).json({ error: "Invalid authenticator code" });
      return;
    }
    await prisma.user.update({
      where: { id: u.id },
      data: { totpEnabled: true },
    });
    await recordSuperAdminAudit({
      actorId: u.id,
      actorEmail: u.email,
      action: "ENABLE_SUPERADMIN_2FA",
      req,
    });
    res.json({ totpEnabled: true });
  }
);

router.post("/2fa/disable", async (req, res) => {
  await prisma.user.update({
    where: { id: req.user!.id },
    data: { totpEnabled: false, totpSecret: null },
  });
  await recordSuperAdminAudit({
    actorId: req.user!.id,
    actorEmail: req.user!.email,
    action: "DISABLE_SUPERADMIN_2FA",
    req,
  });
  res.json({ totpEnabled: false });
});

// ==================== 8. USERS, AUDIT LOGS & HEALTH ====================
router.get("/users", async (_req, res) => {
  const [users, shops] = await Promise.all([
    prisma.user.findMany({
      select: {
        id: true,
        organizationId: true,
        name: true,
        email: true,
        role: true,
        isActive: true,
        mustChangePassword: true,
        failedLoginAttempts: true,
        lockedUntil: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 500,
    }),
    prisma.shopProfile.findMany({ select: { id: true, name: true } }),
  ]);

  const shopNames = new Map(shops.map((s) => [s.id, s.name]));
  res.json({
    users: users.map((u) => ({
      ...u,
      firmName: shopNames.get(u.organizationId) || u.organizationId,
    })),
  });
});

router.put("/users/:id/toggle", async (req, res) => {
  const { id } = req.params as { id: string };
  if (id === req.user!.id) {
    res.status(400).json({ error: "Cannot disable your own Super Admin account" });
    return;
  }
  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  const nextActive = !existing.isActive;
  const updated = await prisma.user.update({
    where: { id },
    data: {
      isActive: nextActive,
      ...(nextActive ? { failedLoginAttempts: 0, lockedUntil: null } : { tokenVersion: { increment: 1 } }),
    },
    select: { id: true, name: true, email: true, role: true, isActive: true, organizationId: true },
  });

  await recordSuperAdminAudit({
    actorId: req.user!.id,
    actorEmail: req.user!.email,
    action: nextActive ? "ENABLE_USER" : "DISABLE_USER",
    targetOrgId: existing.organizationId,
    after: { targetEmail: existing.email, isActive: nextActive },
    req,
  });

  res.json({ user: updated });
});

router.put(
  "/users/:id/reset-password",
  validateBody(
    z.object({
      newPassword: z
        .string()
        .min(8, "Password must be at least 8 characters")
        .regex(/[A-Z]/, "Password must include an uppercase letter")
        .regex(/[a-z]/, "Password must include a lowercase letter")
        .regex(/[0-9!@#$%^&*]/, "Password must include a number or symbol"),
      mustChangePassword: z.boolean().default(true),
    })
  ),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const { newPassword, mustChangePassword } = req.body as {
      newPassword: string;
      mustChangePassword: boolean;
    };
    const existing = await prisma.user.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ error: "User not found" });
      return;
    }

    const passwordHash = await bcrypt.hash(newPassword, 12);
    await prisma.user.update({
      where: { id },
      data: {
        passwordHash,
        mustChangePassword,
        tokenVersion: { increment: 1 },
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });

    await recordSuperAdminAudit({
      actorId: req.user!.id,
      actorEmail: req.user!.email,
      action: "ADMIN_PASSWORD_RESET",
      targetOrgId: existing.organizationId,
      after: { targetEmail: existing.email, mustChangePassword },
      req,
    });

    res.json({ message: `Password reset for ${existing.email}` });
  }
);

router.get("/audit-logs", async (req, res) => {
  const { orgId, action } = req.query;
  const where: Record<string, unknown> = {};
  if (orgId) where.targetOrgId = String(orgId);
  if (action) where.action = { contains: String(action) };

  const [superLogs, tenantLogs] = await Promise.all([
    prisma.superAdminAuditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 250,
    }),
    prisma.auditLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
  ]);
  res.json({ logs: tenantLogs, superLogs });
});

router.get("/health", async (_req, res) => {
  const t0 = Date.now();
  await prisma.$queryRawUnsafe("SELECT 1");
  const dbLatencyMs = Date.now() - t0;
  const mem = process.memoryUsage();
  res.json({
    ok: true,
    nodeVersion: process.version,
    uptimeSeconds: Math.round(process.uptime()),
    dbLatencyMs,
    memoryRssMb: Math.round(mem.rss / 1024 / 1024),
    heapUsedMb: Math.round(mem.heapUsed / 1024 / 1024),
    environment: process.env.NODE_ENV || "development",
    platform: process.env.VERCEL === "1" ? "Vercel Serverless" : "Node.js Server",
  });
});

export default router;

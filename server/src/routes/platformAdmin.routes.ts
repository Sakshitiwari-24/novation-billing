import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth, requireRoles } from "../middleware/auth";
import { validateBody } from "../middleware/validate";
import { logAudit } from "../lib/audit";

const router = Router();

// Every route here is strictly restricted to SUPER_ADMIN
router.use(requireAuth, requireRoles("SUPER_ADMIN"));

router.get("/overview", async (_req, res) => {
  const [
    shops,
    users,
    invoiceGroups,
    itemGroups,
    customerGroups,
    vendorCount,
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
  ]);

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

  const firms = shops.map((s) => {
    const uStats = userMap.get(s.id) || { total: 0, active: 0 };
    const iStats = invMap.get(s.id) || { count: 0, revenue: 0 };
    return {
      id: s.id,
      name: s.name,
      gstin: s.gstin,
      phone: s.phone,
      email: s.email,
      city: s.city,
      state: s.state,
      createdAt: s.createdAt,
      userCount: uStats.total,
      activeUserCount: uStats.active,
      invoiceCount: iStats.count,
      totalSales: iStats.revenue,
      itemCount: itemMap.get(s.id) || 0,
      customerCount: custMap.get(s.id) || 0,
      isSuspended: uStats.total > 0 && uStats.active === 0,
    };
  });

  res.json({
    kpis: {
      totalFirms: shops.length,
      totalUsers: users.length,
      activeUsers: users.filter((u) => u.isActive).length,
      totalInvoices,
      totalRevenue,
      totalItems,
      totalCustomers,
      totalVendors: vendorCount,
    },
    firms,
  });
});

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

    await prisma.user.updateMany({
      where: { organizationId: orgId, role: { not: "SUPER_ADMIN" } },
      data: {
        isActive: active,
        ...(active ? {} : { tokenVersion: { increment: 1 } }),
      },
    });

    await logAudit({
      organizationId: req.user!.organizationId,
      userId: req.user!.id,
      userName: req.user!.name,
      action: active ? "ACTIVATE_FIRM" : "SUSPEND_FIRM",
      entity: "SHOP",
      entityId: orgId,
      correlationId: req.correlationId,
      details: { firmName: shop.name, active },
    });

    res.json({ ok: true, organizationId: orgId, active });
  }
);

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

  await logAudit({
    organizationId: req.user!.organizationId,
    userId: req.user!.id,
    userName: req.user!.name,
    action: "UPDATE",
    entity: "USER",
    entityId: id,
    correlationId: req.correlationId,
    details: { targetEmail: existing.email, isActive: nextActive },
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
    })
  ),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const { newPassword } = req.body as { newPassword: string };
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
        tokenVersion: { increment: 1 },
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });

    await logAudit({
      organizationId: req.user!.organizationId,
      userId: req.user!.id,
      userName: req.user!.name,
      action: "ADMIN_PASSWORD_RESET",
      entity: "USER",
      entityId: id,
      correlationId: req.correlationId,
      details: { targetEmail: existing.email },
    });

    res.json({ message: `Password reset for ${existing.email}` });
  }
);

router.get("/audit-logs", async (_req, res) => {
  const logs = await prisma.auditLog.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  res.json({ logs });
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

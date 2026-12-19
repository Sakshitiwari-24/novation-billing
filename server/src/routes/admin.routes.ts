import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth, requireRoles } from "../middleware/auth";
import { checkPlanLimit, enforceSubscriptionAccess } from "../middleware/subscription";
import { validateBody } from "../middleware/validate";
import { logAudit } from "../lib/audit";
import { isValidGSTIN, verifyGSTINChecksum } from "../lib/gst";

const router = Router();
router.use(requireAuth, enforceSubscriptionAccess);

// Public/Authenticated Shop Profile read
router.get("/shop", requireAuth, async (req, res) => {
  const orgId = req.user!.organizationId;
  const shop = await prisma.shopProfile.upsert({
    where: { id: orgId },
    update: {},
    create: { id: orgId },
  });
  res.json({ shop });
});

const shopSchema = z.object({
  name: z.string().min(2),
  legalName: z.string().optional().nullable().default(""),
  logoUrl: z.string().optional().nullable(),
  signatureUrl: z.string().optional().nullable(),
  upiQrUrl: z.string().optional().nullable(),
  address: z.string().min(2),
  city: z.string().min(2),
  state: z.string().min(2),
  stateCode: z.string().min(1).max(2),
  pincode: z.string().min(4),
  gstin: z
    .string()
    .optional()
    .default("")
    .refine((v) => isValidGSTIN(v), "Invalid 15-character GSTIN format"),
  phone: z.string().min(6),
  email: z.string().optional().default(""),
  bankName: z.string().optional().default(""),
  accountNumber: z.string().optional().default(""),
  ifscCode: z.string().optional().default(""),
  branchName: z.string().optional().default(""),
  upiId: z.string().optional().default(""),
  invoiceTerms: z.string().optional().default(""),
  invoicePrefix: z.string().min(1).default("INV"),
  quotationPrefix: z.string().min(1).default("QUO"),
  challanPrefix: z.string().min(1).default("DC"),
  proformaPrefix: z.string().min(1).default("PF"),
  creditNotePrefix: z.string().min(1).default("CN"),
  purchasePrefix: z.string().min(1).default("PUR"),
  poPrefix: z.string().min(1).default("PO"),
  debitNotePrefix: z.string().min(1).default("DN"),
  receiptPrefix: z.string().min(1).default("RCP"),
});

router.put(
  "/shop",
  requireAuth,
  requireRoles("ADMIN"),
  validateBody(shopSchema),
  async (req, res) => {
    const orgId = req.user!.organizationId;
    const shop = await prisma.shopProfile.upsert({
      where: { id: orgId },
      update: req.body,
      create: { id: orgId, ...req.body },
    });
    await logAudit({
      organizationId: orgId,
      userId: req.user!.id,
      userName: req.user!.name,
      action: "SETTINGS",
      entity: "SHOP",
      entityId: orgId,
      details: { name: shop.name, gstin: shop.gstin },
    });
    res.json({ shop });
  }
);

// Users management (ADMIN only)
router.get("/users", requireAuth, requireRoles("ADMIN"), async (req, res) => {
  const users = await prisma.user.findMany({
    where: { organizationId: req.user!.organizationId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
      createdAt: true,
    },
    orderBy: { createdAt: "desc" },
  });
  res.json({ users });
});

const createUserSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(8),
  role: z.enum(["ADMIN", "MANAGER", "ACCOUNTANT", "CASHIER", "INVENTORY_MANAGER", "AUDITOR"]),
});

router.post(
  "/users",
  requireAuth,
  requireRoles("ADMIN"),
  checkPlanLimit("users"),
  validateBody(createUserSchema),
  async (req, res) => {
    const { name, email, password, role } = req.body;
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      res.status(409).json({ error: "Email already exists" });
      return;
    }
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: {
        organizationId: req.user!.organizationId,
        name,
        email,
        passwordHash,
        role,
      },
      select: { id: true, name: true, email: true, role: true, isActive: true, createdAt: true },
    });
    await logAudit({
      organizationId: req.user!.organizationId,
      userId: req.user!.id,
      userName: req.user!.name,
      action: "CREATE",
      entity: "USER",
      entityId: user.id,
      details: { email: user.email, role: user.role },
    });
    res.status(201).json({ user });
  }
);

const updateUserSchema = z.object({
  name: z.string().min(2).optional(),
  role: z.enum(["ADMIN", "MANAGER", "ACCOUNTANT", "CASHIER", "INVENTORY_MANAGER", "AUDITOR"]).optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(8).optional(),
});

router.put(
  "/users/:id",
  requireAuth,
  requireRoles("ADMIN"),
  validateBody(updateUserSchema),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const orgId = req.user!.organizationId;
    const existing = await prisma.user.findFirst({ where: { id, organizationId: orgId } });
    if (!existing) {
      res.status(404).json({ error: "User not found in your organization" });
      return;
    }
    const { name, role, isActive, password } = req.body;
    const data: Record<string, unknown> = {};
    if (name !== undefined) data.name = name;
    if (role !== undefined) data.role = role;
    if (isActive !== undefined) data.isActive = isActive;
    if (password) {
      data.passwordHash = await bcrypt.hash(password, 12);
      data.tokenVersion = { increment: 1 };
    }

    const user = await prisma.user.update({
      where: { id },
      data,
      select: { id: true, name: true, email: true, role: true, isActive: true, createdAt: true },
    });
    await logAudit({
      organizationId: orgId,
      userId: req.user!.id,
      userName: req.user!.name,
      action: "UPDATE",
      entity: "USER",
      entityId: user.id,
      correlationId: req.correlationId,
      details: { role: user.role, isActive: user.isActive },
    });
    res.json({ user });
  }
);

// GSTIN Lookup & Verification (uses external GSP API if configured)
router.get("/gstin/:gstin", requireAuth, async (req, res) => {
  const gstin = String(req.params.gstin || "").trim().toUpperCase();
  if (!isValidGSTIN(gstin) || gstin.length !== 15) {
    res.status(400).json({ error: "Invalid 15-character GSTIN format" });
    return;
  }
  if (!verifyGSTINChecksum(gstin)) {
    res.status(400).json({ error: "Invalid GSTIN checksum digit — please verify the GST number for typos" });
    return;
  }

  const stateCode = gstin.slice(0, 2);
  const pan = gstin.slice(2, 12);

  const apiUrl = process.env.GST_LOOKUP_API_URL;
  const apiKey = process.env.GST_LOOKUP_API_KEY;

  if (apiUrl && apiKey) {
    try {
      const targetUrl = apiUrl.includes("{gstin}")
        ? apiUrl.replace("{gstin}", encodeURIComponent(gstin))
        : `${apiUrl.replace(/\/$/, "")}/${encodeURIComponent(gstin)}`;
      const resp = await fetch(targetUrl, {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "x-api-key": apiKey,
          Accept: "application/json",
        },
      });
      if (!resp.ok) {
        res.status(502).json({ error: `GSTN provider returned HTTP ${resp.status}` });
        return;
      }
      const raw: any = await resp.json();
      const d = raw.data || raw.result || raw;
      const addr = d.pradr?.addr || d.address || {};

      res.json({
        gstin,
        checksumValid: true,
        liveLookupConfigured: true,
        stateCode,
        pan,
        registrationType: d.dty || d.registrationType || "Regular",
        legalName: d.lgnm || d.legalName || "",
        tradeName: d.tradeNam || d.tradeName || d.lgnm || "",
        address: [addr.bno, addr.bnm, addr.st, addr.loc].filter(Boolean).join(", ") || (typeof addr === "string" ? addr : ""),
        landmark: addr.landMark || "",
        city: addr.dst || addr.city || "",
        pincode: addr.pncd || addr.pincode || "",
        status: d.sts || "Active",
      });
      return;
    } catch (err: any) {
      res.status(502).json({ error: `Live GSTIN lookup failed: ${err.message}` });
      return;
    }
  }

  res.json({
    gstin,
    checksumValid: true,
    liveLookupConfigured: false,
    stateCode,
    pan,
    registrationType: "Regular",
    message:
      "GSTIN checksum verified. PAN & State auto-filled. Configure GST_LOOKUP_API_URL and GST_LOOKUP_API_KEY in server/.env for live GSTN holder name & address.",
  });
});

// Audit Logs (ADMIN, MANAGER, ACCOUNTANT, AUDITOR)
router.get(
  "/audit-logs",
  requireAuth,
  requireRoles("ADMIN", "MANAGER", "ACCOUNTANT", "AUDITOR"),
  async (req, res) => {
    const limit = Math.min(Number(req.query.limit || 100), 500);
    const entity = req.query.entity ? String(req.query.entity) : undefined;
    const logs = await prisma.auditLog.findMany({
      where: {
        organizationId: req.user!.organizationId,
        ...(entity ? { entity } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: limit,
    });
    res.json({ logs });
  }
);

export default router;

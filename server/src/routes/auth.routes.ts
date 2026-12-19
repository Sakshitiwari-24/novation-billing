import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { env } from "../config/env";
import { requireAuth, UserRole } from "../middleware/auth";
import { validateBody } from "../middleware/validate";
import { logAudit } from "../lib/audit";
import { isValidGSTIN } from "../lib/gst";
import {
  ensureDefaultPlans,
  getEffectiveOrgSubscription,
  verifyTotpCode,
} from "../lib/subscription";

const router = Router();

const strongPassword = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .regex(/[A-Z]/, "Password must contain at least one uppercase letter")
  .regex(/[a-z]/, "Password must contain at least one lowercase letter")
  .regex(/[0-9!@#$%^&*]/, "Password must contain at least one number or special character");

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(4),
  totpCode: z.string().optional(),
});

function signTokens(user: {
  id: string;
  organizationId: string;
  name: string;
  email: string;
  role: string;
  tokenVersion: number;
}) {
  const payload = {
    id: user.id,
    organizationId: user.organizationId,
    name: user.name,
    email: user.email,
    role: user.role as UserRole,
    tokenVersion: user.tokenVersion,
  };
  const accessToken = jwt.sign(payload, env.jwtAccessSecret, {
    expiresIn: env.jwtAccessExpiresIn as jwt.SignOptions["expiresIn"],
  });
  const refreshToken = jwt.sign(
    { id: user.id, tokenVersion: user.tokenVersion },
    env.jwtRefreshSecret,
    { expiresIn: env.jwtRefreshExpiresIn as jwt.SignOptions["expiresIn"] }
  );
  return { accessToken, refreshToken };
}

const registerFirmSchema = z.object({
  firmName: z.string().min(2),
  gstin: z
    .string()
    .optional()
    .default("")
    .refine((v) => isValidGSTIN(v), "Invalid 15-character GSTIN format"),
  phone: z.string().min(6),
  firmEmail: z.string().email().optional().or(z.literal("")),
  address: z.string().min(2),
  city: z.string().min(2),
  state: z.string().min(2).default("Maharashtra"),
  stateCode: z.string().min(1).max(2).default("27"),
  pincode: z.string().min(4).default("400001"),
  adminName: z.string().min(2),
  adminEmail: z.string().email(),
  password: strongPassword,
});

router.post("/register-firm", validateBody(registerFirmSchema), async (req, res) => {
  const body = req.body as z.infer<typeof registerFirmSchema>;
  const existing = await prisma.user.findUnique({ where: { email: body.adminEmail } });
  if (existing) {
    res.status(409).json({ error: "An account with this admin email already exists" });
    return;
  }

  const passwordHash = await bcrypt.hash(body.password, 12);

  const result = await prisma.$transaction(async (tx) => {
    const shop = await tx.shopProfile.create({
      data: {
        name: body.firmName,
        ownerName: body.adminName,
        status: "TRIAL",
        gstin: body.gstin.toUpperCase(),
        phone: body.phone,
        email: body.firmEmail || body.adminEmail,
        address: body.address,
        city: body.city,
        state: body.state,
        stateCode: body.stateCode,
        pincode: body.pincode,
      },
    });

    const user = await tx.user.create({
      data: {
        organizationId: shop.id,
        name: body.adminName,
        email: body.adminEmail,
        passwordHash,
        role: "ADMIN",
      },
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
      await tx.category.create({
        data: { organizationId: shop.id, name },
      });
    }

    return { shop, user };
  });

  // Assign default 14-day Trial subscription on Starter plan
  await ensureDefaultPlans();
  const starterPlan =
    (await prisma.plan.findFirst({ where: { name: "Starter", isActive: true } })) ||
    (await prisma.plan.findFirst({ where: { isActive: true } }));
  if (starterPlan) {
    const trialDays = starterPlan.trialDays || 14;
    await prisma.subscription.create({
      data: {
        organizationId: result.shop.id,
        planId: starterPlan.id,
        status: "TRIAL",
        startDate: new Date(),
        expiryDate: new Date(Date.now() + trialDays * 86400_000),
        graceDays: 7,
      },
    });
  }

  const tokens = signTokens(result.user);
  await logAudit({
    organizationId: result.shop.id,
    userId: result.user.id,
    userName: result.user.name,
    action: "CREATE",
    entity: "SHOP",
    entityId: result.shop.id,
    correlationId: req.correlationId,
    details: { firmName: result.shop.name, adminEmail: result.user.email },
  });

  res.status(201).json({
    ...tokens,
    user: {
      id: result.user.id,
      organizationId: result.user.organizationId,
      name: result.user.name,
      email: result.user.email,
      role: result.user.role,
    },
    shop: result.shop,
  });
});

router.post("/login", validateBody(loginSchema), async (req, res) => {
  const { email, password, totpCode } = req.body;
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !user.isActive) {
    res.status(401).json({ error: "Invalid credentials or account disabled" });
    return;
  }

  if (user.lockedUntil && user.lockedUntil > new Date()) {
    res.status(423).json({
      error: "Account temporarily locked due to multiple failed login attempts. Try again later.",
    });
    return;
  }

  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) {
    const attempts = user.failedLoginAttempts + 1;
    const lockUntil = attempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null;
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: attempts,
        lockedUntil: lockUntil,
      },
    });
    await logAudit({
      organizationId: user.organizationId,
      userId: user.id,
      userName: user.name,
      action: "LOGIN_FAILED",
      entity: "USER",
      entityId: user.id,
      correlationId: req.correlationId,
      details: { attempts, locked: Boolean(lockUntil) },
    });
    res.status(401).json({ error: "Invalid credentials" });
    return;
  }

  if (user.role === "SUPER_ADMIN" && user.totpEnabled && user.totpSecret) {
    if (!totpCode) {
      res.status(401).json({
        requires2FA: true,
        error: "Two-factor authenticator code is required for Super Admin login.",
      });
      return;
    }
    if (!verifyTotpCode(user.totpSecret, totpCode)) {
      res.status(401).json({
        requires2FA: true,
        error: "Invalid 2FA authenticator code.",
      });
      return;
    }
  }

  let subscription = null;
  if (user.role !== "SUPER_ADMIN") {
    subscription = await getEffectiveOrgSubscription(user.organizationId);
    if (subscription?.isBlocked) {
      res.status(403).json({
        error: `Your organization account is ${subscription.status.toLowerCase()}.${subscription.suspendedReason ? ` Reason: ${subscription.suspendedReason}.` : ""} Please contact support.`,
        code: "ORGANIZATION_BLOCKED",
      });
      return;
    }
  }

  const updatedUser = await prisma.user.update({
    where: { id: user.id },
    data: { failedLoginAttempts: 0, lockedUntil: null },
  });

  const tokens = signTokens(updatedUser);
  await logAudit({
    organizationId: updatedUser.organizationId,
    userId: updatedUser.id,
    userName: updatedUser.name,
    action: "LOGIN",
    entity: "USER",
    entityId: updatedUser.id,
    correlationId: req.correlationId,
  });

  res.json({
    ...tokens,
    user: {
      id: updatedUser.id,
      organizationId: updatedUser.organizationId,
      name: updatedUser.name,
      email: updatedUser.email,
      role: updatedUser.role,
      mustChangePassword: updatedUser.mustChangePassword,
    },
    subscription,
  });
});

router.post("/refresh", async (req, res) => {
  const { refreshToken } = req.body as { refreshToken?: string };
  if (!refreshToken) {
    res.status(400).json({ error: "Refresh token required" });
    return;
  }
  try {
    const decoded = jwt.verify(refreshToken, env.jwtRefreshSecret) as {
      id: string;
      tokenVersion?: number;
    };
    const user = await prisma.user.findUnique({ where: { id: decoded.id } });
    if (!user || !user.isActive || user.tokenVersion !== (decoded.tokenVersion ?? 0)) {
      res.status(401).json({ error: "Session revoked or user inactive" });
      return;
    }
    const tokens = signTokens(user);
    res.json({
      ...tokens,
      user: {
        id: user.id,
        organizationId: user.organizationId,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch {
    res.status(401).json({ error: "Invalid refresh token" });
  }
});

router.post("/logout", requireAuth, async (req, res) => {
  await prisma.user.update({
    where: { id: req.user!.id },
    data: { tokenVersion: { increment: 1 } },
  });
  await logAudit({
    organizationId: req.user!.organizationId,
    userId: req.user!.id,
    userName: req.user!.name,
    action: "LOGOUT",
    entity: "USER",
    entityId: req.user!.id,
    correlationId: req.correlationId,
  });
  res.json({ ok: true });
});

router.get("/me", requireAuth, async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.id },
    select: {
      id: true,
      organizationId: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
      mustChangePassword: true,
    },
  });
  const subscription =
    req.user!.role !== "SUPER_ADMIN" || req.user!.isSupportSession
      ? await getEffectiveOrgSubscription(req.user!.organizationId)
      : null;
  res.json({
    user: user
      ? {
          ...user,
          organizationId: req.user!.organizationId,
          role: req.user!.role,
          isSupportSession: req.user!.isSupportSession || false,
          isSupportReadOnly: req.user!.isSupportReadOnly || false,
        }
      : null,
    subscription,
  });
});

router.get("/subscription", requireAuth, async (req, res) => {
  if (req.user!.role === "SUPER_ADMIN" && !req.user!.isSupportSession) {
    res.json({ subscription: null });
    return;
  }
  const subscription = await getEffectiveOrgSubscription(req.user!.organizationId);
  res.json({ subscription });
});

router.get("/notifications", requireAuth, async (req, res) => {
  const notifications = await prisma.clientNotification.findMany({
    where: { organizationId: req.user!.organizationId },
    orderBy: { createdAt: "desc" },
    take: 25,
  });
  res.json({ notifications });
});

router.post("/notifications/:id/read", requireAuth, async (req, res) => {
  const id = String(req.params.id);
  await prisma.clientNotification.updateMany({
    where: { id, organizationId: req.user!.organizationId },
    data: { isRead: true },
  });
  res.json({ ok: true });
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(4),
  newPassword: strongPassword,
});

router.post(
  "/change-password",
  requireAuth,
  validateBody(changePasswordSchema),
  async (req, res) => {
    const { currentPassword, newPassword } = req.body;
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) {
      res.status(404).json({ error: "User not found" });
      return;
    }
    const ok = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!ok) {
      res.status(400).json({ error: "Current password is incorrect" });
      return;
    }
    const passwordHash = await bcrypt.hash(newPassword, 12);
    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash, mustChangePassword: false, tokenVersion: { increment: 1 } },
    });
    await logAudit({
      organizationId: user.organizationId,
      userId: user.id,
      userName: user.name,
      action: "CHANGE_PASSWORD",
      entity: "USER",
      entityId: user.id,
      correlationId: req.correlationId,
    });
    res.json({ message: "Password updated successfully. Please sign in again." });
  }
);

router.post("/forgot-password", async (req, res) => {
  const { email, phone } = req.body as { email?: string; phone?: string };
  if (!email) {
    res.status(400).json({ error: "Email is required" });
    return;
  }
  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  const isProd = process.env.NODE_ENV === "production";
  if (!user) {
    if (isProd && phone) {
      res.status(400).json({ error: "No account found matching that email and business phone." });
      return;
    }
    res.json({ message: "If the email exists, a reset token has been generated." });
    return;
  }

  let phoneVerified = false;
  if (phone && phone.trim()) {
    const shop = await prisma.shopProfile.findUnique({ where: { id: user.organizationId } });
    const inputDigits = phone.replace(/\D/g, "").slice(-10);
    const shopDigits = (shop?.phone || "").replace(/\D/g, "").slice(-10);
    if (!inputDigits || !shopDigits || inputDigits !== shopDigits) {
      res.status(400).json({ error: "Email and registered business phone number do not match." });
      return;
    }
    phoneVerified = true;
  } else if (isProd) {
    res.status(400).json({ error: "Registered business phone number is required to verify your identity." });
    return;
  }

  const resetToken = crypto.randomBytes(24).toString("hex");
  const resetTokenHash = crypto.createHash("sha256").update(resetToken).digest("hex");
  const resetTokenExp = new Date(Date.now() + 30 * 60 * 1000);
  await prisma.user.update({
    where: { id: user.id },
    data: { resetToken: resetTokenHash, resetTokenExp },
  });

  res.json({
    message: phoneVerified
      ? "Identity verified! Enter your new password below."
      : "If the email exists, password reset instructions have been issued (valid for 30 minutes).",
    ...(phoneVerified || !isProd ? { resetToken } : {}),
  });
});

const resetPasswordSchema = z.object({
  token: z.string().min(6),
  newPassword: strongPassword,
});

router.post("/reset-password", validateBody(resetPasswordSchema), async (req, res) => {
  const { token, newPassword } = req.body;
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const user = await prisma.user.findFirst({
    where: { resetToken: tokenHash, resetTokenExp: { gt: new Date() } },
  });
  if (!user) {
    res.status(400).json({ error: "Invalid or expired reset token" });
    return;
  }
  const passwordHash = await bcrypt.hash(newPassword, 12);
  await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordHash,
      resetToken: null,
      resetTokenExp: null,
      tokenVersion: { increment: 1 },
      failedLoginAttempts: 0,
      lockedUntil: null,
    },
  });
  res.json({ message: "Password has been reset successfully" });
});

export default router;

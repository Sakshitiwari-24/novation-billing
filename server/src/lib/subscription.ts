import crypto from "node:crypto";
import { prisma } from "./prisma";

export interface PaymentProvider {
  readonly name: string;
  verifyPayment(input: {
    amount: number;
    referenceNo?: string | null;
    metadata?: Record<string, unknown>;
  }): Promise<{ verified: boolean; providerRef?: string }>;
}

export class ManualPaymentProvider implements PaymentProvider {
  readonly name = "MANUAL";
  async verifyPayment(input: { amount: number; referenceNo?: string | null }) {
    return {
      verified: input.amount > 0,
      providerRef: input.referenceNo || undefined,
    };
  }
}

export const manualPaymentProvider = new ManualPaymentProvider();

// RFC 6238 TOTP helpers (zero external dependencies)
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function generateTotpSecret(bytes = 20): string {
  const buf = crypto.randomBytes(bytes);
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(secret: string): Buffer {
  const cleaned = secret.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function verifyTotpCode(secret: string, code: string, window = 1): boolean {
  const cleanedCode = String(code || "").replace(/\s+/g, "");
  if (!/^\d{6}$/.test(cleanedCode)) return false;
  const key = decodeBase32(secret);
  const counter = Math.floor(Date.now() / 1000 / 30);

  for (let delta = -window; delta <= window; delta++) {
    const c = counter + delta;
    const buf = Buffer.alloc(8);
    buf.writeBigUInt64BE(BigInt(c));
    const hmac = crypto.createHmac("sha1", key).update(buf).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const binCode =
      ((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff);
    const otp = String(binCode % 1_000_000).padStart(6, "0");
    if (crypto.timingSafeEqual(Buffer.from(otp), Buffer.from(cleanedCode))) {
      return true;
    }
  }
  return false;
}

export function buildTotpUri(secret: string, email: string, issuer = "NovationBilling SuperAdmin"): string {
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(email)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&digits=6&period=30`;
}

export async function ensureDefaultPlans() {
  let unlimited = await prisma.plan.findFirst({ where: { isDefaultUnlimited: true } });
  if (!unlimited) {
    unlimited = await prisma.plan.upsert({
      where: { name: "Unlimited Legacy" },
      update: { isDefaultUnlimited: true },
      create: {
        name: "Unlimited Legacy",
        description: "Default unlimited plan for existing organizations",
        price: 0,
        billingCycle: "YEARLY",
        durationDays: 3650,
        trialDays: 0,
        isActive: true,
        isDefaultUnlimited: true,
        maxUsers: -1,
        maxInvoicesPerMonth: -1,
        maxProducts: -1,
        maxCustomers: -1,
        featMultiBranch: true,
        featOcrImport: true,
        featGstinFetch: true,
        featExcelImportExport: true,
        featReports: true,
        featApiAccess: true,
      },
    });
  }

  const starterCount = await prisma.plan.count();
  if (starterCount <= 1) {
    await Promise.all([
      prisma.plan.upsert({
        where: { name: "Starter" },
        update: {},
        create: {
          name: "Starter",
          description: "For small hardware & sanitaryware shops",
          price: 999,
          billingCycle: "MONTHLY",
          durationDays: 30,
          trialDays: 14,
          isActive: true,
          maxUsers: 3,
          maxInvoicesPerMonth: 300,
          maxProducts: 500,
          maxCustomers: 300,
          featMultiBranch: false,
          featOcrImport: false,
          featGstinFetch: true,
          featExcelImportExport: true,
          featReports: true,
          featApiAccess: false,
        },
      }),
      prisma.plan.upsert({
        where: { name: "Growth" },
        update: {},
        create: {
          name: "Growth",
          description: "For growing multi-staff billing & inventory teams",
          price: 2499,
          billingCycle: "MONTHLY",
          durationDays: 30,
          trialDays: 14,
          isActive: true,
          maxUsers: 10,
          maxInvoicesPerMonth: 2500,
          maxProducts: 5000,
          maxCustomers: 3000,
          featMultiBranch: true,
          featOcrImport: true,
          featGstinFetch: true,
          featExcelImportExport: true,
          featReports: true,
          featApiAccess: false,
        },
      }),
      prisma.plan.upsert({
        where: { name: "Enterprise" },
        update: {},
        create: {
          name: "Enterprise",
          description: "Unlimited billing, OCR, reports & API access",
          price: 19999,
          billingCycle: "YEARLY",
          durationDays: 365,
          trialDays: 14,
          isActive: true,
          maxUsers: -1,
          maxInvoicesPerMonth: -1,
          maxProducts: -1,
          maxCustomers: -1,
          featMultiBranch: true,
          featOcrImport: true,
          featGstinFetch: true,
          featExcelImportExport: true,
          featReports: true,
          featApiAccess: true,
        },
      }),
    ]);
  }

  return unlimited;
}

export async function ensureOrgHasSubscription(organizationId: string) {
  const existing = await prisma.subscription.findUnique({
    where: { organizationId },
    include: { plan: true },
  });
  if (existing) return existing;

  const unlimited = await ensureDefaultPlans();
  const expiry = new Date(Date.now() + 3650 * 86400_000);
  return prisma.subscription.create({
    data: {
      organizationId,
      planId: unlimited.id,
      status: "ACTIVE",
      startDate: new Date(),
      expiryDate: expiry,
      graceDays: 7,
      notes: "Auto-assigned default unlimited plan",
    },
    include: { plan: true },
  });
}

export interface EffectiveSubscription {
  organizationId: string;
  organizationName: string;
  status: string; // TRIAL | ACTIVE | GRACE | EXPIRED | SUSPENDED | BLOCKED | ARCHIVED
  suspendedReason: string | null;
  planId: string;
  planName: string;
  startDate: Date;
  expiryDate: Date;
  effectiveExpiryDate: Date;
  graceEndDate: Date;
  graceDays: number;
  daysRemaining: number;
  isReadOnly: boolean;
  isBlocked: boolean;
  supportAccessEnabled: boolean;
  limits: {
    maxUsers: number;
    maxInvoicesPerMonth: number;
    maxProducts: number;
    maxCustomers: number;
  };
  features: {
    multiBranch: boolean;
    ocrImport: boolean;
    gstinFetch: boolean;
    excelImportExport: boolean;
    reports: boolean;
    apiAccess: boolean;
  };
}

export async function getEffectiveOrgSubscription(
  organizationId: string
): Promise<EffectiveSubscription | null> {
  const org = await prisma.shopProfile.findUnique({
    where: { id: organizationId },
    include: { subscription: { include: { plan: true } } },
  });
  if (!org) return null;

  const sub = org.subscription || (await ensureOrgHasSubscription(organizationId));
  const plan = sub.plan;

  const effectiveExpiryDate = new Date(
    sub.expiryDate.getTime() + (org.customExtraDays || 0) * 86400_000
  );
  const graceEndDate = new Date(
    effectiveExpiryDate.getTime() + (sub.graceDays || 0) * 86400_000
  );

  const now = new Date();
  let status = org.status || sub.status || "ACTIVE";

  if (!["SUSPENDED", "BLOCKED", "ARCHIVED"].includes(status)) {
    if (now > graceEndDate) {
      status = "EXPIRED";
    } else if (now > effectiveExpiryDate) {
      status = "GRACE";
    } else if (sub.status === "TRIAL") {
      status = "TRIAL";
    } else {
      status = "ACTIVE";
    }
  }

  const daysRemaining = Math.ceil((effectiveExpiryDate.getTime() - now.getTime()) / 86400_000);
  const isBlocked = ["SUSPENDED", "BLOCKED", "ARCHIVED"].includes(status);
  const isReadOnly = status === "EXPIRED";

  return {
    organizationId: org.id,
    organizationName: org.name,
    status,
    suspendedReason: org.suspendedReason || null,
    planId: plan.id,
    planName: plan.name,
    startDate: sub.startDate,
    expiryDate: sub.expiryDate,
    effectiveExpiryDate,
    graceEndDate,
    graceDays: sub.graceDays,
    daysRemaining,
    isReadOnly,
    isBlocked,
    supportAccessEnabled: org.supportAccessEnabled,
    limits: {
      maxUsers: org.customMaxUsers ?? plan.maxUsers,
      maxInvoicesPerMonth: org.customMaxInvoicesPerMonth ?? plan.maxInvoicesPerMonth,
      maxProducts: org.customMaxProducts ?? plan.maxProducts,
      maxCustomers: org.customMaxCustomers ?? plan.maxCustomers,
    },
    features: {
      multiBranch: plan.featMultiBranch,
      ocrImport: plan.featOcrImport,
      gstinFetch: plan.featGstinFetch,
      excelImportExport: plan.featExcelImportExport,
      reports: plan.featReports,
      apiAccess: plan.featApiAccess,
    },
  };
}

export async function runDailySubscriptionLifecycleJob(actorEmail = "system@cron") {
  await ensureDefaultPlans();
  const orgs = await prisma.shopProfile.findMany({
    include: { subscription: { include: { plan: true } } },
  });

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const transitions: Array<{ organizationId: string; name: string; from: string; to: string }> = [];
  let warningsSent = 0;

  for (const org of orgs) {
    if (!org.subscription) {
      await ensureOrgHasSubscription(org.id);
      continue;
    }

    const sub = org.subscription;
    const currentStatus = org.status || sub.status;
    if (["SUSPENDED", "BLOCKED", "ARCHIVED"].includes(currentStatus)) {
      continue;
    }

    const effectiveExpiry = new Date(
      sub.expiryDate.getTime() + (org.customExtraDays || 0) * 86400_000
    );
    const graceEnd = new Date(effectiveExpiry.getTime() + (sub.graceDays || 0) * 86400_000);
    const daysRemaining = Math.ceil((effectiveExpiry.getTime() - now.getTime()) / 86400_000);

    let nextStatus = currentStatus;
    if (now > graceEnd) {
      nextStatus = "EXPIRED";
    } else if (now > effectiveExpiry) {
      nextStatus = "GRACE";
    }

    if (nextStatus !== currentStatus) {
      await prisma.$transaction([
        prisma.subscription.update({
          where: { id: sub.id },
          data: { status: nextStatus },
        }),
        prisma.shopProfile.update({
          where: { id: org.id },
          data: { status: nextStatus },
        }),
        prisma.superAdminAuditLog.create({
          data: {
            actorId: "SYSTEM",
            actorEmail,
            action: "SUBSCRIPTION_LIFECYCLE_TRANSITION",
            targetOrgId: org.id,
            targetOrgName: org.name,
            beforeJson: JSON.stringify({ status: currentStatus }),
            afterJson: JSON.stringify({ status: nextStatus }),
          },
        }),
        prisma.clientNotification.create({
          data: {
            organizationId: org.id,
            type: nextStatus === "EXPIRED" ? "EXPIRED" : "EXPIRY_WARNING",
            channel: "IN_APP",
            title:
              nextStatus === "EXPIRED"
                ? "Subscription Expired (Read-Only Mode)"
                : "Subscription in Grace Period",
            message:
              nextStatus === "EXPIRED"
                ? `Your ${sub.plan.name} plan has expired. Your account is now in read-only mode. Please contact support to renew.`
                : `Your ${sub.plan.name} plan has entered its ${sub.graceDays}-day grace period. Please renew before ${graceEnd.toISOString().slice(0, 10)}.`,
          },
        }),
      ]);
      transitions.push({
        organizationId: org.id,
        name: org.name,
        from: currentStatus,
        to: nextStatus,
      });
    } else if ([15, 7, 3, 1].includes(daysRemaining)) {
      const alreadyToday = await prisma.clientNotification.findFirst({
        where: {
          organizationId: org.id,
          type: "EXPIRY_WARNING",
          createdAt: { gte: startOfToday },
        },
      });
      if (!alreadyToday) {
        await prisma.clientNotification.create({
          data: {
            organizationId: org.id,
            type: "EXPIRY_WARNING",
            channel: "IN_APP",
            title: `Plan Expiring in ${daysRemaining} Day${daysRemaining === 1 ? "" : "s"}`,
            message: `Your ${sub.plan.name} subscription expires on ${effectiveExpiry.toISOString().slice(0, 10)}. Renew soon to avoid interruption.`,
          },
        });
        warningsSent += 1;
      }
    }
  }

  return {
    checkedCount: orgs.length,
    transitions,
    warningsSent,
    ranAt: now.toISOString(),
  };
}

import { Request, Response, NextFunction } from "express";
import { prisma } from "../lib/prisma";
import { getEffectiveOrgSubscription } from "../lib/subscription";

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export async function enforceSubscriptionAccess(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!req.user) {
    next();
    return;
  }

  // Super Admin operating outside a support session is never restricted by tenant subscription
  if (req.user.role === "SUPER_ADMIN" && !req.user.isSupportSession) {
    next();
    return;
  }

  // Support impersonation session: read-only by default
  if (req.user.isSupportSession && req.user.isSupportReadOnly && !READ_METHODS.has(req.method)) {
    res.status(403).json({
      error: "Support session is read-only. Modifications are disabled.",
      code: "SUPPORT_READ_ONLY",
    });
    return;
  }

  const sub = await getEffectiveOrgSubscription(req.user.organizationId);
  if (!sub) {
    next();
    return;
  }

  if (sub.isBlocked) {
    res.status(403).json({
      error: `Your organization account is ${sub.status.toLowerCase()}.${sub.suspendedReason ? ` Reason: ${sub.suspendedReason}.` : ""} Please contact support.`,
      code: "ORGANIZATION_BLOCKED",
      status: sub.status,
    });
    return;
  }

  if (sub.isReadOnly && !READ_METHODS.has(req.method)) {
    res.status(403).json({
      error:
        "Your subscription has expired. Account is in read-only mode — you can view and export data, but creating or editing records is disabled. Please renew your plan.",
      code: "SUBSCRIPTION_EXPIRED",
      status: sub.status,
    });
    return;
  }

  next();
}

export function checkPlanLimit(resource: "users" | "invoices" | "products" | "customers") {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user || (req.user.role === "SUPER_ADMIN" && !req.user.isSupportSession)) {
      next();
      return;
    }

    const sub = await getEffectiveOrgSubscription(req.user.organizationId);
    if (!sub) {
      next();
      return;
    }

    const orgId = req.user.organizationId;

    if (resource === "users") {
      const max = sub.limits.maxUsers;
      if (max >= 0) {
        const count = await prisma.user.count({ where: { organizationId: orgId, isActive: true } });
        if (count >= max) {
          res.status(403).json({
            error: `Plan limit reached: your ${sub.planName} plan allows up to ${max} users. Upgrade your plan to add more.`,
            code: "PLAN_LIMIT_REACHED",
            resource,
            limit: max,
          });
          return;
        }
      }
    } else if (resource === "products") {
      const max = sub.limits.maxProducts;
      if (max >= 0) {
        const count = await prisma.item.count({ where: { organizationId: orgId, isActive: true } });
        if (count >= max) {
          res.status(403).json({
            error: `Plan limit reached: your ${sub.planName} plan allows up to ${max} products. Upgrade your plan to add more.`,
            code: "PLAN_LIMIT_REACHED",
            resource,
            limit: max,
          });
          return;
        }
      }
    } else if (resource === "customers") {
      const max = sub.limits.maxCustomers;
      if (max >= 0) {
        const count = await prisma.customer.count({ where: { organizationId: orgId, isActive: true } });
        if (count >= max) {
          res.status(403).json({
            error: `Plan limit reached: your ${sub.planName} plan allows up to ${max} customers. Upgrade your plan to add more.`,
            code: "PLAN_LIMIT_REACHED",
            resource,
            limit: max,
          });
          return;
        }
      }
    } else if (resource === "invoices") {
      const max = sub.limits.maxInvoicesPerMonth;
      if (max >= 0) {
        const now = new Date();
        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
        const count = await prisma.invoice.count({
          where: {
            organizationId: orgId,
            createdAt: { gte: monthStart },
            status: { not: "HELD" },
          },
        });
        if (count >= max) {
          res.status(403).json({
            error: `Monthly invoice limit reached: your ${sub.planName} plan allows up to ${max} invoices/month. Upgrade your plan to continue.`,
            code: "PLAN_LIMIT_REACHED",
            resource,
            limit: max,
          });
          return;
        }
      }
    }

    next();
  };
}

export function requirePlanFeature(
  feature: "multiBranch" | "ocrImport" | "gstinFetch" | "excelImportExport" | "reports" | "apiAccess"
) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.user || (req.user.role === "SUPER_ADMIN" && !req.user.isSupportSession)) {
      next();
      return;
    }

    const sub = await getEffectiveOrgSubscription(req.user.organizationId);
    if (!sub) {
      next();
      return;
    }

    if (!sub.features[feature]) {
      res.status(403).json({
        error: `This feature (${feature}) is not included in your ${sub.planName} plan. Upgrade your plan to unlock it.`,
        code: "PLAN_FEATURE_LOCKED",
        feature,
      });
      return;
    }

    next();
  };
}

import { prisma } from "./prisma";

export interface AuditEntry {
  organizationId?: string;
  userId?: string;
  userName: string;
  action: string;
  entity: string;
  entityId?: string;
  correlationId?: string;
  details?: Record<string, unknown>;
}

const SENSITIVE_KEYS = new Set([
  "password",
  "passwordHash",
  "newPassword",
  "currentPassword",
  "token",
  "accessToken",
  "refreshToken",
  "resetToken",
  "secret",
]);

function sanitizeDetails(details?: Record<string, unknown>): string | undefined {
  if (!details) return undefined;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(details)) {
    clean[k] = SENSITIVE_KEYS.has(k) ? "[REDACTED]" : v;
  }
  return JSON.stringify(clean);
}

export async function logAudit(entry: AuditEntry): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        organizationId: entry.organizationId || "default",
        userId: entry.userId,
        userName: entry.userName,
        action: entry.action,
        entity: entry.entity,
        entityId: entry.entityId,
        correlationId: entry.correlationId,
        details: sanitizeDetails(entry.details),
      },
    });
  } catch (err) {
    console.error("Failed to write audit log:", err);
  }
}

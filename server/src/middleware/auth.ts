import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { prisma } from "../lib/prisma";

export type UserRole =
  | "SUPER_ADMIN"
  | "ADMIN"
  | "MANAGER"
  | "ACCOUNTANT"
  | "CASHIER"
  | "INVENTORY_MANAGER"
  | "AUDITOR";

export interface AuthUser {
  id: string;
  organizationId: string;
  name: string;
  email: string;
  role: UserRole;
  tokenVersion: number;
  isSupportSession?: boolean;
  isSupportReadOnly?: boolean;
  supportActorEmail?: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }
  const token = header.slice(7);
  try {
    const payload = jwt.verify(token, env.jwtAccessSecret) as AuthUser;
    const dbUser = await prisma.user.findUnique({
      where: { id: payload.id },
      select: { id: true, isActive: true, tokenVersion: true, organizationId: true, role: true },
    });
    if (!dbUser || !dbUser.isActive || dbUser.tokenVersion !== (payload.tokenVersion ?? 0)) {
      res.status(401).json({ error: "Session revoked or expired. Please sign in again." });
      return;
    }
    if (payload.isSupportSession && dbUser.role === "SUPER_ADMIN") {
      req.user = {
        id: payload.id,
        organizationId: payload.organizationId,
        name: payload.name,
        email: payload.email,
        role: "ADMIN",
        tokenVersion: dbUser.tokenVersion,
        isSupportSession: true,
        isSupportReadOnly: payload.isSupportReadOnly ?? true,
        supportActorEmail: payload.supportActorEmail || payload.email,
      };
    } else {
      req.user = {
        id: payload.id,
        organizationId: dbUser.organizationId,
        name: payload.name,
        email: payload.email,
        role: dbUser.role as UserRole,
        tokenVersion: dbUser.tokenVersion,
      };
    }
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired access token" });
  }
}

export function requireRoles(...roles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }
    if (req.user.role === "SUPER_ADMIN") {
      next();
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({
        error: `Access denied. Required role: ${roles.join(" or ")}`,
      });
      return;
    }
    next();
  };
}

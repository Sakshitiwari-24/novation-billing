import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

// On Vercel serverless, copy bundled SQLite DB to writable /tmp if no external DB is configured
if (
  process.env.VERCEL === "1" &&
  (!process.env.DATABASE_URL || process.env.DATABASE_URL.startsWith("file:"))
) {
  const tmpDbPath = "/tmp/novation.db";
  if (!fs.existsSync(tmpDbPath)) {
    const candidates = [
      path.join(process.cwd(), "server/prisma/dev.db"),
      path.resolve(__dirname, "../../prisma/dev.db"),
    ];
    const sourceDb = candidates.find((p) => fs.existsSync(p));
    if (sourceDb) {
      fs.copyFileSync(sourceDb, tmpDbPath);
    }
  }
  process.env.DATABASE_URL = `file:${tmpDbPath}`;
}

const globalForPrisma = globalThis as unknown as { __prisma?: PrismaClient };

export const prisma = globalForPrisma.__prisma ?? new PrismaClient();
if (!globalForPrisma.__prisma) {
  globalForPrisma.__prisma = prisma;
}

// Enable SQLite WAL mode & busy timeout for safe concurrent reads/writes
if (process.env.DATABASE_URL?.startsWith("file:")) {
  prisma
    .$queryRawUnsafe("PRAGMA journal_mode = WAL;")
    .then(() => prisma.$queryRawUnsafe("PRAGMA busy_timeout = 5000;"))
    .catch(() => {
      // ignore if not SQLite
    });
}

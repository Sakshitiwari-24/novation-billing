import bcrypt from "bcryptjs";
import { prisma } from "../lib/prisma";
import { ensureDefaultPlans } from "../lib/subscription";

async function main() {
  const email = process.env.SUPERADMIN_EMAIL || process.argv[2];
  const password = process.env.SUPERADMIN_PASSWORD || process.argv[3];
  const name = process.env.SUPERADMIN_NAME || process.argv[4] || "Platform Super Admin";

  if (!email || !password || password.length < 8) {
    console.error(
      "Usage: SUPERADMIN_EMAIL=owner@example.com SUPERADMIN_PASSWORD=StrongPass@123 npm --prefix server run seed:superadmin"
    );
    process.exit(1);
  }

  await ensureDefaultPlans();
  const passwordHash = await bcrypt.hash(password, 12);

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    const updated = await prisma.user.update({
      where: { id: existing.id },
      data: {
        name,
        passwordHash,
        role: "SUPER_ADMIN",
        organizationId: "PLATFORM",
        isActive: true,
        mustChangePassword: false,
        failedLoginAttempts: 0,
        lockedUntil: null,
        tokenVersion: { increment: 1 },
      },
    });
    console.log(`Updated existing user to SUPER_ADMIN: ${updated.email} (id: ${updated.id})`);
  } else {
    const created = await prisma.user.create({
      data: {
        organizationId: "PLATFORM",
        name,
        email,
        passwordHash,
        role: "SUPER_ADMIN",
        isActive: true,
        mustChangePassword: false,
      },
    });
    console.log(`Created SUPER_ADMIN account: ${created.email} (id: ${created.id})`);
  }
}

main()
  .catch((err) => {
    console.error("Failed to seed Super Admin:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

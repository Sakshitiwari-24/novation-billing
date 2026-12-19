import { prisma } from "../lib/prisma";
import { runDailySubscriptionLifecycleJob } from "../lib/subscription";

async function main() {
  const result = await runDailySubscriptionLifecycleJob("cli@cron");
  console.log("Daily subscription lifecycle job completed:", JSON.stringify(result, null, 2));
}

main()
  .catch((err) => {
    console.error("Lifecycle job failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

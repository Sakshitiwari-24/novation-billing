import http from "node:http";
import { app } from "../index";
import { prisma } from "../lib/prisma";

async function runLoadTest() {
  process.env.DISABLE_RATE_LIMIT = "true";
  let server: http.Server;
  let baseUrl = "";

  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      const addr = server.address();
      if (addr && typeof addr === "object") baseUrl = `http://localhost:${addr.port}`;
      resolve();
    });
  });

  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "admin@novationbilling.in", password: "Password@123" }),
  });
  const { accessToken } = (await loginRes.json()) as { accessToken: string };

  // 1. Concurrent Read Benchmark (100 concurrent dashboard + inventory requests)
  const readCount = 100;
  const readLatencies: number[] = [];
  const t0 = performance.now();
  const readResults = await Promise.all(
    Array.from({ length: readCount }).map(async (_, idx) => {
      const start = performance.now();
      const ep = idx % 2 === 0 ? "/api/reports/dashboard" : "/api/inventory/items";
      const r = await fetch(`${baseUrl}${ep}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      readLatencies.push(performance.now() - start);
      return r.status;
    })
  );
  const readTotalMs = performance.now() - t0;
  readLatencies.sort((a, b) => a - b);
  const readOk = readResults.filter((s) => s === 200).length;

  console.log("=== CONCURRENT READ BENCHMARK ===");
  console.log(`Requests: ${readCount}, Success: ${readOk}, Total: ${readTotalMs.toFixed(1)}ms`);
  console.log(
    `p50: ${readLatencies[Math.floor(readCount * 0.5)].toFixed(1)}ms, p95: ${readLatencies[
      Math.floor(readCount * 0.95)
    ].toFixed(1)}ms, max: ${readLatencies[readCount - 1].toFixed(1)}ms`
  );

  await new Promise<void>((resolve) => server!.close(() => resolve()));
  await prisma.$disconnect();
}

runLoadTest().catch((e) => {
  console.error(e);
  process.exit(1);
});

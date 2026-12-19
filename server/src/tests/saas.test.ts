import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import bcrypt from "bcryptjs";
import { app } from "../index";
import { prisma } from "../lib/prisma";
import { runDailySubscriptionLifecycleJob } from "../lib/subscription";

let server: http.Server;
let baseUrl = "";
const createdOrgIds: string[] = [];
const createdUserIds: string[] = [];
let createdPlanId = "";
let superAdminToken = "";

async function reqJson(path: string, opts: { method?: string; token?: string; body?: unknown } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method || "GET",
    headers: {
      "Content-Type": "application/json",
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

before(async () => {
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });

  // Seed temporary Super Admin for test
  const saEmail = `sa_test_${Date.now()}@novation.test`;
  const saHash = await bcrypt.hash("SuperAdmin@123", 10);
  const sa = await prisma.user.create({
    data: {
      organizationId: "PLATFORM",
      name: "Test Super Admin",
      email: saEmail,
      passwordHash: saHash,
      role: "SUPER_ADMIN",
    },
  });
  createdUserIds.push(sa.id);

  const loginRes = await reqJson("/api/auth/login", {
    method: "POST",
    body: { email: saEmail, password: "SuperAdmin@123" },
  });
  assert.equal(loginRes.status, 200);
  superAdminToken = loginRes.data.accessToken;
});

after(async () => {
  for (const orgId of createdOrgIds) {
    await prisma.user.deleteMany({ where: { organizationId: orgId } });
    await prisma.customer.deleteMany({ where: { organizationId: orgId } });
    await prisma.category.deleteMany({ where: { organizationId: orgId } });
    await prisma.shopProfile.deleteMany({ where: { id: orgId } });
  }
  if (createdPlanId) {
    await prisma.plan.deleteMany({ where: { id: createdPlanId } });
  }
  for (const uid of createdUserIds) {
    await prisma.user.deleteMany({ where: { id: uid } });
  }
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await prisma.$disconnect();
});

test("SaaS Super Admin, Plans, Limits, Lifecycle Read-Only, Suspension & Tenant Isolation", async () => {
  const ts = Date.now();

  // 1. Create custom plan with maxCustomers = 1
  const planRes = await reqJson("/api/platform-admin/plans", {
    method: "POST",
    token: superAdminToken,
    body: {
      name: `TestPlan_${ts}`,
      price: 500,
      billingCycle: "MONTHLY",
      durationDays: 30,
      trialDays: 14,
      maxUsers: 2,
      maxInvoicesPerMonth: 10,
      maxProducts: 10,
      maxCustomers: 1,
      featOcrImport: false,
    },
  });
  assert.equal(planRes.status, 201);
  createdPlanId = planRes.data.plan.id;

  // 2. Create 3 demo client organizations (Trial, Active, Expired-to-be)
  const createClient = async (suffix: string, status: "TRIAL" | "ACTIVE") => {
    const r = await reqJson("/api/platform-admin/firms", {
      method: "POST",
      token: superAdminToken,
      body: {
        businessName: `DemoBiz_${suffix}_${ts}`,
        ownerName: `Owner_${suffix}`,
        mobile: "9876543210",
        email: `owner_${suffix}_${ts}@demo.test`,
        address: "123 Test Road",
        state: "Maharashtra",
        stateCode: "27",
        planId: createdPlanId,
        status,
        durationDays: 14,
      },
    });
    assert.equal(r.status, 201);
    createdOrgIds.push(r.data.firm.id);
    return r.data;
  };

  const clientA = await createClient("TrialA", "TRIAL");
  const clientB = await createClient("ActiveB", "ACTIVE");
  const clientC = await createClient("ExpireC", "ACTIVE");

  // 3. First login shows mustChangePassword = true, then change password
  const loginA = await reqJson("/api/auth/login", {
    method: "POST",
    body: { email: clientA.adminUser.email, password: clientA.temporaryPassword },
  });
  assert.equal(loginA.status, 200);
  assert.equal(loginA.data.user.mustChangePassword, true);
  let tokenA = loginA.data.accessToken;

  const chgRes = await reqJson("/api/auth/change-password", {
    method: "POST",
    token: tokenA,
    body: { currentPassword: clientA.temporaryPassword, newPassword: "ClientNew@123" },
  });
  assert.equal(chgRes.status, 200);

  const loginA2 = await reqJson("/api/auth/login", {
    method: "POST",
    body: { email: clientA.adminUser.email, password: "ClientNew@123" },
  });
  assert.equal(loginA2.status, 200);
  assert.equal(loginA2.data.user.mustChangePassword, false);
  tokenA = loginA2.data.accessToken;

  // 4. Client user must get 403 on all Super Admin endpoints
  const forbiddenOverview = await reqJson("/api/platform-admin/overview", { token: tokenA });
  assert.equal(forbiddenOverview.status, 403);
  const forbiddenPlans = await reqJson("/api/platform-admin/plans", { token: tokenA });
  assert.equal(forbiddenPlans.status, 403);

  // 5. Plan limit enforcement: maxCustomers = 1
  const cust1 = await reqJson("/api/customers", {
    method: "POST",
    token: tokenA,
    body: { name: "Cust One", phone: "9998887771" },
  });
  assert.equal(cust1.status, 201);

  const cust2 = await reqJson("/api/customers", {
    method: "POST",
    token: tokenA,
    body: { name: "Cust Two", phone: "9998887772" },
  });
  assert.equal(cust2.status, 403);
  assert.equal(cust2.data.code, "PLAN_LIMIT_REACHED");

  // 6. Multi-tenant isolation: Client B cannot read or modify Client A's customer
  const loginB = await reqJson("/api/auth/login", {
    method: "POST",
    body: { email: clientB.adminUser.email, password: clientB.temporaryPassword },
  });
  const tokenB = loginB.data.accessToken;

  const crossRead = await reqJson(`/api/customers/${cust1.data.customer.id}/ledger`, {
    token: tokenB,
  });
  assert.equal(crossRead.status, 404);

  // 7. Payment recording extends subscription and is idempotent on double-click
  const idemKey = `test-pay-${ts}`;
  const pay1 = await reqJson("/api/platform-admin/payments", {
    method: "POST",
    token: superAdminToken,
    body: {
      organizationId: clientB.firm.id,
      planId: createdPlanId,
      amount: 500,
      mode: "UPI",
      referenceNo: "UTR123456",
      renewSubscription: true,
      extendDays: 30,
      idempotencyKey: idemKey,
    },
  });
  assert.equal(pay1.status, 201);

  const pay2 = await reqJson("/api/platform-admin/payments", {
    method: "POST",
    token: superAdminToken,
    body: {
      organizationId: clientB.firm.id,
      planId: createdPlanId,
      amount: 500,
      mode: "UPI",
      referenceNo: "UTR123456",
      idempotencyKey: idemKey,
    },
  });
  assert.equal(pay2.status, 200);
  assert.equal(pay2.data.idempotentReplay, true);

  // 8. Daily lifecycle job: simulate expired Client C -> EXPIRED -> Read-Only mode
  await prisma.subscription.update({
    where: { organizationId: clientC.firm.id },
    data: { expiryDate: new Date(Date.now() - 20 * 86400_000), graceDays: 7 },
  });
  await runDailySubscriptionLifecycleJob("test@cron");

  const loginC = await reqJson("/api/auth/login", {
    method: "POST",
    body: { email: clientC.adminUser.email, password: clientC.temporaryPassword },
  });
  assert.equal(loginC.status, 200);
  assert.equal(loginC.data.subscription.isReadOnly, true);
  const tokenC = loginC.data.accessToken;

  // Read allowed, Write blocked with 403 SUBSCRIPTION_EXPIRED
  const readC = await reqJson("/api/customers", { token: tokenC });
  assert.equal(readC.status, 200);
  const writeC = await reqJson("/api/customers", {
    method: "POST",
    token: tokenC,
    body: { name: "Blocked Write", phone: "9000000000" },
  });
  assert.equal(writeC.status, 403);
  assert.equal(writeC.data.code, "SUBSCRIPTION_EXPIRED");

  // 9. Suspend Client A -> session invalidated + login blocked -> Reactivate -> login works
  const suspRes = await reqJson(`/api/platform-admin/firms/${clientA.firm.id}/status`, {
    method: "POST",
    token: superAdminToken,
    body: { status: "SUSPENDED", reason: "Overdue test" },
  });
  assert.equal(suspRes.status, 200);

  const blockedCall = await reqJson("/api/customers", { token: tokenA });
  assert.equal(blockedCall.status, 401); // tokenVersion incremented!

  const blockedLogin = await reqJson("/api/auth/login", {
    method: "POST",
    body: { email: clientA.adminUser.email, password: "ClientNew@123" },
  });
  assert.equal(blockedLogin.status, 403);

  const reactivate = await reqJson(`/api/platform-admin/firms/${clientA.firm.id}/status`, {
    method: "POST",
    token: superAdminToken,
    body: { status: "ACTIVE" },
  });
  assert.equal(reactivate.status, 200);

  const okLoginAgain = await reqJson("/api/auth/login", {
    method: "POST",
    body: { email: clientA.adminUser.email, password: "ClientNew@123" },
  });
  assert.equal(okLoginAgain.status, 200);
});

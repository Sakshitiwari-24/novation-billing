import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth, requireRoles } from "../middleware/auth";
import { enforceSubscriptionAccess } from "../middleware/subscription";
import { validateBody } from "../middleware/validate";
import { logAudit } from "../lib/audit";
import { nextDocumentNumber } from "../lib/numbering";
import { round2 } from "../lib/gst";
import { withRetry } from "../lib/retry";

const router = Router();
router.use(requireAuth, enforceSubscriptionAccess);

// Payments list
router.get("/payments", requireAuth, async (req, res) => {
  const { partyType, mode, from, to, advanceOnly } = req.query;
  const where: Record<string, unknown> = { organizationId: req.user!.organizationId };
  if (partyType) where.partyType = String(partyType);
  if (mode) where.mode = String(mode);
  if (advanceOnly === "true") {
    where.invoiceId = null;
    where.purchaseId = null;
  }
  if (from || to) {
    where.paymentDate = {
      ...(from ? { gte: new Date(String(from)) } : {}),
      ...(to ? { lte: new Date(String(to) + "T23:59:59.999Z") } : {}),
    };
  }

  const payments = await prisma.payment.findMany({
    where,
    include: {
      customer: {
        select: {
          id: true,
          name: true,
          phone: true,
          address: true,
          city: true,
          state: true,
          stateCode: true,
          pincode: true,
          gstin: true,
          pan: true,
        },
      },
      vendor: {
        select: {
          id: true,
          name: true,
          phone: true,
          address: true,
          city: true,
          state: true,
          stateCode: true,
          pincode: true,
          gstin: true,
          pan: true,
        },
      },
      invoice: { select: { id: true, invoiceNumber: true, invoiceDate: true } },
      purchase: { select: { id: true, purchaseNumber: true, purchaseDate: true, vendorBillNo: true } },
    },
    orderBy: { paymentDate: "desc" },
    take: 200,
  });
  res.json({ payments });
});

router.get("/unpaid-bills", requireAuth, async (req, res) => {
  const { partyType, partyId } = req.query;
  if (!partyId) {
    res.json({ bills: [] });
    return;
  }
  if (partyType === "VENDOR") {
    const purchases = await prisma.purchase.findMany({
      where: {
        organizationId: req.user!.organizationId,
        vendorId: String(partyId),
        status: { in: ["RECEIVED", "PARTIAL"] },
        balanceAmount: { gt: 0 },
      },
      orderBy: { purchaseDate: "desc" },
    });
    res.json({
      bills: purchases.map((p) => ({
        id: p.id,
        docNumber: p.purchaseNumber,
        date: p.purchaseDate,
        totalAmount: p.totalAmount,
        balanceAmount: p.balanceAmount,
      })),
    });
    return;
  }

  const invoices = await prisma.invoice.findMany({
    where: {
      organizationId: req.user!.organizationId,
      customerId: String(partyId),
      status: { in: ["UNPAID", "ISSUED", "PARTIAL"] },
      balanceAmount: { gt: 0 },
    },
    orderBy: { invoiceDate: "desc" },
  });
  res.json({
    bills: invoices.map((i) => ({
      id: i.id,
      docNumber: i.invoiceNumber,
      date: i.invoiceDate,
      totalAmount: i.totalAmount,
      balanceAmount: i.balanceAmount,
    })),
  });
});

const paymentSchema = z.object({
  partyType: z.enum(["CUSTOMER", "VENDOR"]),
  customerId: z.string().optional().nullable(),
  vendorId: z.string().optional().nullable(),
  invoiceId: z.string().optional().nullable(),
  purchaseId: z.string().optional().nullable(),
  allocations: z
    .array(
      z.object({
        billId: z.string(),
        amount: z.number().positive(),
      })
    )
    .optional(),
  idempotencyKey: z.string().optional().nullable(),
  mode: z.enum(["CASH", "UPI", "CARD", "BANK_TRANSFER", "CHEQUE"]).default("CASH"),
  amount: z.number().positive(),
  autoAdjust: z.boolean().default(true),
  chequeNumber: z.string().optional().nullable(),
  chequeBank: z.string().optional().nullable(),
  chequeDate: z.string().optional().nullable(),
  referenceNo: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  accountId: z.string().optional().nullable(),
  paymentDate: z.string().optional().nullable(),
});

router.post(
  "/payments",
  requireAuth,
  requireRoles("ADMIN", "MANAGER", "CASHIER"),
  validateBody(paymentSchema),
  async (req, res) => {
    const body = req.body as z.infer<typeof paymentSchema>;
    if (body.partyType === "CUSTOMER" && !body.customerId) {
      res.status(400).json({ error: "customerId is required for customer payment" });
      return;
    }
    if (body.partyType === "VENDOR" && !body.vendorId) {
      res.status(400).json({ error: "vendorId is required for vendor payment" });
      return;
    }

    const orgId = req.user!.organizationId;
    const idemKey =
      body.idempotencyKey ||
      (typeof req.headers["idempotency-key"] === "string" ? req.headers["idempotency-key"] : null);

    if (idemKey) {
      const existingPay = await prisma.payment.findFirst({
        where: { organizationId: orgId, idempotencyKey: idemKey },
        include: { customer: true, vendor: true },
      });
      if (existingPay) {
        res.status(200).json({ payment: existingPay, idempotentReplay: true });
        return;
      }
    }

    if (body.partyType === "CUSTOMER" && body.customerId) {
      const c = await prisma.customer.findFirst({
        where: { id: body.customerId, organizationId: orgId },
      });
      if (!c) {
        res.status(403).json({ error: "Customer does not belong to your organization" });
        return;
      }
    }
    if (body.partyType === "VENDOR" && body.vendorId) {
      const v = await prisma.vendor.findFirst({
        where: { id: body.vendorId, organizationId: orgId },
      });
      if (!v) {
        res.status(403).json({ error: "Vendor does not belong to your organization" });
        return;
      }
    }

    const shop = await prisma.shopProfile.upsert({
      where: { id: orgId },
      update: {},
      create: { id: orgId },
    });

    const linkedAccount = body.accountId
      ? await prisma.financialAccount.findFirst({
          where: { id: body.accountId, organizationId: orgId },
        })
      : null;

    const payment = await withRetry(() =>
      prisma.$transaction(async (tx) => {
        const receiptNumber = await nextDocumentNumber(tx, shop.receiptPrefix, orgId);
        const direction = body.partyType === "CUSTOMER" ? "IN" : "OUT";

        const created = await tx.payment.create({
          data: {
            organizationId: orgId,
            receiptNumber,
            idempotencyKey: idemKey || null,
          partyType: body.partyType,
          customerId: body.customerId || null,
          vendorId: body.vendorId || null,
          invoiceId: body.invoiceId || null,
          purchaseId: body.purchaseId || null,
          direction,
          mode: body.mode,
          amount: body.amount,
          chequeNumber: body.chequeNumber || null,
          chequeBank: body.chequeBank || null,
          chequeDate: body.chequeDate ? new Date(body.chequeDate) : null,
          chequeStatus: body.mode === "CHEQUE" ? "PENDING" : null,
          referenceNo: body.referenceNo || null,
          notes: body.notes || null,
          accountId: linkedAccount?.id || null,
          accountName: linkedAccount?.accountName || null,
          paymentDate: body.paymentDate ? new Date(body.paymentDate) : new Date(),
          createdById: req.user!.id,
        },
        include: { customer: true, vendor: true },
      });

      if (linkedAccount) {
        await tx.financialAccount.update({
          where: { id: linkedAccount.id },
          data: {
            balance:
              direction === "IN"
                ? { increment: body.amount }
                : { decrement: body.amount },
          },
        });
      }

      if (body.partyType === "CUSTOMER" && body.customerId) {
        await tx.customer.update({
          where: { id: body.customerId },
          data: { currentBalance: { decrement: body.amount } },
        });

        let remaining = body.amount;
        if (body.allocations && body.allocations.length > 0) {
          for (const alloc of body.allocations) {
            const inv = await tx.invoice.findUnique({ where: { id: alloc.billId } });
            if (inv && inv.balanceAmount > 0) {
              const apply = Math.min(alloc.amount, inv.balanceAmount);
              const newPaid = round2(inv.paidAmount + apply);
              const newBal = round2(inv.totalAmount - newPaid);
              await tx.invoice.update({
                where: { id: inv.id },
                data: {
                  paidAmount: newPaid,
                  balanceAmount: newBal,
                  status: newBal <= 0 ? "PAID" : "PARTIAL",
                },
              });
            }
          }
        } else if (body.invoiceId) {
          const inv = await tx.invoice.findUnique({ where: { id: body.invoiceId } });
          if (inv && inv.balanceAmount > 0) {
            const apply = Math.min(remaining, inv.balanceAmount);
            const newPaid = round2(inv.paidAmount + apply);
            const newBal = round2(inv.totalAmount - newPaid);
            await tx.invoice.update({
              where: { id: inv.id },
              data: {
                paidAmount: newPaid,
                balanceAmount: newBal,
                status: newBal <= 0 ? "PAID" : "PARTIAL",
              },
            });
            remaining = round2(remaining - apply);
          }
        } else if (body.autoAdjust) {
          const unpaid = await tx.invoice.findMany({
            where: {
              customerId: body.customerId,
              status: { in: ["UNPAID", "ISSUED", "PARTIAL"] },
              balanceAmount: { gt: 0 },
            },
            orderBy: { invoiceDate: "asc" },
          });
          for (const inv of unpaid) {
            if (remaining <= 0) break;
            const apply = Math.min(remaining, inv.balanceAmount);
            const newPaid = round2(inv.paidAmount + apply);
            const newBal = round2(inv.totalAmount - newPaid);
            await tx.invoice.update({
              where: { id: inv.id },
              data: {
                paidAmount: newPaid,
                balanceAmount: newBal,
                status: newBal <= 0 ? "PAID" : "PARTIAL",
              },
            });
            remaining = round2(remaining - apply);
          }
        }
      }

      if (body.partyType === "VENDOR" && body.vendorId) {
        await tx.vendor.update({
          where: { id: body.vendorId },
          data: { currentBalance: { decrement: body.amount } },
        });

        let remaining = body.amount;
        if (body.allocations && body.allocations.length > 0) {
          for (const alloc of body.allocations) {
            const pur = await tx.purchase.findUnique({ where: { id: alloc.billId } });
            if (pur && pur.balanceAmount > 0) {
              const apply = Math.min(alloc.amount, pur.balanceAmount);
              const newPaid = round2(pur.paidAmount + apply);
              const newBal = round2(pur.totalAmount - newPaid);
              await tx.purchase.update({
                where: { id: pur.id },
                data: {
                  paidAmount: newPaid,
                  balanceAmount: newBal,
                  status: newBal <= 0 ? "PAID" : "PARTIAL",
                },
              });
            }
          }
        } else if (body.purchaseId) {
          const pur = await tx.purchase.findUnique({ where: { id: body.purchaseId } });
          if (pur && pur.balanceAmount > 0) {
            const apply = Math.min(remaining, pur.balanceAmount);
            const newPaid = round2(pur.paidAmount + apply);
            const newBal = round2(pur.totalAmount - newPaid);
            await tx.purchase.update({
              where: { id: pur.id },
              data: {
                paidAmount: newPaid,
                balanceAmount: newBal,
                status: newBal <= 0 ? "PAID" : "PARTIAL",
              },
            });
          }
        } else if (body.autoAdjust) {
          const unpaid = await tx.purchase.findMany({
            where: {
              vendorId: body.vendorId,
              status: { in: ["RECEIVED", "PARTIAL"] },
              balanceAmount: { gt: 0 },
            },
            orderBy: { purchaseDate: "asc" },
          });
          for (const pur of unpaid) {
            if (remaining <= 0) break;
            const apply = Math.min(remaining, pur.balanceAmount);
            const newPaid = round2(pur.paidAmount + apply);
            const newBal = round2(pur.totalAmount - newPaid);
            await tx.purchase.update({
              where: { id: pur.id },
              data: {
                paidAmount: newPaid,
                balanceAmount: newBal,
                status: newBal <= 0 ? "PAID" : "PARTIAL",
              },
            });
            remaining = round2(remaining - apply);
          }
        }
      }

      return created;
    })
    );

    await logAudit({
      organizationId: orgId,
      userId: req.user!.id,
      userName: req.user!.name,
      action: "CREATE",
      entity: "PAYMENT",
      entityId: payment.id,
      details: {
        receiptNumber: payment.receiptNumber,
        partyType: payment.partyType,
        amount: payment.amount,
        mode: payment.mode,
      },
    });

    res.status(201).json({ payment });
  }
);

// Update cheque status (CLEARED / BOUNCED)
router.put(
  "/payments/:id/cheque-status",
  requireAuth,
  requireRoles("ADMIN", "MANAGER"),
  validateBody(z.object({ chequeStatus: z.enum(["PENDING", "CLEARED", "BOUNCED"]) })),
  async (req, res) => {
    const { id } = req.params as { id: string };
    const orgId = req.user!.organizationId;
    const existing = await prisma.payment.findFirst({ where: { id, organizationId: orgId } });
    if (!existing) {
      res.status(404).json({ error: "Payment not found" });
      return;
    }
    const { chequeStatus } = req.body;
    const wasBounced = existing.chequeStatus === "BOUNCED";
    const willBeBounced = chequeStatus === "BOUNCED";

    const payment = await prisma.$transaction(async (tx) => {
      const updated = await tx.payment.update({
        where: { id },
        data: { chequeStatus },
      });

      if (!wasBounced && willBeBounced) {
        // Reverse payment effects when cheque bounces
        if (existing.partyType === "CUSTOMER") {
          if (existing.invoiceId) {
            const inv = await tx.invoice.findFirst({ where: { id: existing.invoiceId, organizationId: orgId } });
            if (inv) {
              const newPaid = Math.max(0, round2(inv.paidAmount - existing.amount));
              const newBal = round2(inv.totalAmount - newPaid);
              await tx.invoice.update({
                where: { id: inv.id },
                data: {
                  paidAmount: newPaid,
                  balanceAmount: newBal,
                  status: newPaid <= 0 ? "UNPAID" : newBal <= 0 ? "PAID" : "PARTIAL",
                },
              });
            }
          }
          if (existing.customerId) {
            await tx.customer.update({
              where: { id: existing.customerId },
              data: { currentBalance: { increment: existing.amount } },
            });
          }
        } else if (existing.partyType === "VENDOR") {
          if (existing.purchaseId) {
            const pur = await tx.purchase.findFirst({ where: { id: existing.purchaseId, organizationId: orgId } });
            if (pur) {
              const newPaid = Math.max(0, round2(pur.paidAmount - existing.amount));
              const newBal = round2(pur.totalAmount - newPaid);
              await tx.purchase.update({
                where: { id: pur.id },
                data: {
                  paidAmount: newPaid,
                  balanceAmount: newBal,
                  status: newBal <= 0 ? "PAID" : newPaid > 0 ? "PARTIAL" : "RECEIVED",
                },
              });
            }
          }
          if (existing.vendorId) {
            await tx.vendor.update({
              where: { id: existing.vendorId },
              data: { currentBalance: { increment: existing.amount } },
            });
          }
        }
      }

      return updated;
    });

    await logAudit({
      organizationId: orgId,
      userId: req.user!.id,
      userName: req.user!.name,
      action: "UPDATE",
      entity: "PAYMENT",
      entityId: payment.id,
      correlationId: req.correlationId,
      details: { chequeStatus, previousStatus: existing.chequeStatus },
    });
    res.json({ payment });
  }
);

// Expenses
router.get("/expenses", requireAuth, async (req, res) => {
  const { from, to, category } = req.query;
  const where: Record<string, unknown> = { organizationId: req.user!.organizationId };
  if (category) where.category = String(category);
  if (from || to) {
    where.expenseDate = {
      ...(from ? { gte: new Date(String(from)) } : {}),
      ...(to ? { lte: new Date(String(to) + "T23:59:59.999Z") } : {}),
    };
  }
  const expenses = await prisma.expense.findMany({
    where,
    orderBy: { expenseDate: "desc" },
    take: 200,
  });
  res.json({ expenses });
});

const expenseSchema = z.object({
  category: z.string().min(2),
  description: z.string().min(2),
  amount: z.number().positive(),
  mode: z.enum(["CASH", "UPI", "CARD", "BANK_TRANSFER", "CHEQUE"]).default("CASH"),
  accountId: z.string().optional().nullable(),
  referenceNo: z.string().optional().nullable(),
  expenseDate: z.string().optional().nullable(),
});

router.post(
  "/expenses",
  requireAuth,
  requireRoles("ADMIN", "MANAGER", "CASHIER"),
  validateBody(expenseSchema),
  async (req, res) => {
    const body = req.body as z.infer<typeof expenseSchema>;
    const orgId = req.user!.organizationId;
    const linkedAccount = body.accountId
      ? await prisma.financialAccount.findFirst({
          where: { id: body.accountId, organizationId: orgId },
        })
      : null;

    if (body.accountId && !linkedAccount) {
      return res.status(404).json({ error: "Selected bank account not found" });
    }

    const expense = await prisma.$transaction(async (tx) => {
      const expenseNumber = await nextDocumentNumber(tx, "EXP", orgId);
      const created = await tx.expense.create({
        data: {
          organizationId: orgId,
          expenseNumber,
          category: body.category,
          description: body.description,
          amount: body.amount,
          mode: body.mode,
          accountId: linkedAccount?.id || null,
          accountName: linkedAccount?.accountName || null,
          referenceNo: body.referenceNo || null,
          expenseDate: body.expenseDate ? new Date(body.expenseDate) : new Date(),
          createdById: req.user!.id,
        },
      });

      if (linkedAccount) {
        await tx.financialAccount.update({
          where: { id: linkedAccount.id },
          data: { balance: { decrement: body.amount } },
        });
      }

      return created;
    });

    await logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      action: "CREATE",
      entity: "EXPENSE",
      entityId: expense.id,
      details: {
        expenseNumber: expense.expenseNumber,
        amount: expense.amount,
        accountName: expense.accountName,
      },
    });

    res.status(201).json({ expense });
  }
);

router.delete(
  "/expenses/:id",
  requireAuth,
  requireRoles("ADMIN", "MANAGER"),
  async (req, res) => {
    const orgId = req.user!.organizationId;
    const id = String(req.params.id);
    const existing = await prisma.expense.findFirst({
      where: { id, organizationId: orgId },
    });
    if (!existing) {
      return res.status(404).json({ error: "Expense not found" });
    }

    await prisma.$transaction(async (tx) => {
      if (existing.accountId) {
        await tx.financialAccount.update({
          where: { id: existing.accountId },
          data: { balance: { increment: existing.amount } },
        });
      }
      await tx.expense.delete({ where: { id } });
    });

    await logAudit({
      userId: req.user!.id,
      userName: req.user!.name,
      action: "DELETE",
      entity: "EXPENSE",
      entityId: id,
      details: { expenseNumber: existing.expenseNumber, amount: existing.amount },
    });

    res.json({ deleted: true });
  }
);

// Cash & Bank Book
router.get("/cash-bank-book", requireAuth, async (req, res) => {
  const orgId = req.user!.organizationId;
  const book = req.query.book === "BANK" ? "BANK" : "CASH";
  const modes = book === "CASH" ? ["CASH"] : ["UPI", "CARD", "BANK_TRANSFER", "CHEQUE"];

  const [payments, expenses] = await Promise.all([
    prisma.payment.findMany({
      where: { organizationId: orgId, mode: { in: modes } },
      include: { customer: true, vendor: true },
      orderBy: { paymentDate: "desc" },
      take: 150,
    }),
    prisma.expense.findMany({
      where: { organizationId: orgId, mode: { in: modes } },
      orderBy: { expenseDate: "desc" },
      take: 150,
    }),
  ]);

  const entries = [
    ...payments.map((p) => ({
      id: p.id,
      date: p.paymentDate,
      ref: p.receiptNumber,
      party: p.customer?.name || p.vendor?.name || "Walk-in",
      mode: p.mode,
      type: p.direction === "IN" ? "RECEIPT" : "PAYMENT",
      inAmount: p.direction === "IN" ? p.amount : 0,
      outAmount: p.direction === "OUT" ? p.amount : 0,
      notes: p.notes,
    })),
    ...expenses.map((e) => ({
      id: e.id,
      date: e.expenseDate,
      ref: e.expenseNumber,
      party: e.category,
      mode: e.mode,
      type: "EXPENSE",
      inAmount: 0,
      outAmount: e.amount,
      notes: e.description,
    })),
  ].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

  const totalIn = round2(entries.reduce((s, e) => s + e.inAmount, 0));
  const totalOut = round2(entries.reduce((s, e) => s + e.outAmount, 0));

  res.json({ book, entries, totalIn, totalOut, netBalance: round2(totalIn - totalOut) });
});

// Day-End Closing / Cash Register
router.get("/day-closing", requireAuth, async (req, res) => {
  const orgId = req.user!.organizationId;
  const closings = await prisma.dayClosing.findMany({
    where: { organizationId: orgId },
    orderBy: { closingDate: "desc" },
    take: 30,
    include: { closedBy: { select: { id: true, name: true } } },
  });

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayEnd = new Date();
  todayEnd.setHours(23, 59, 59, 999);

  const [cashPaymentsIn, cashPaymentsOut, cashExpenses, lastClosing] = await Promise.all([
    prisma.payment.aggregate({
      where: { organizationId: orgId, mode: "CASH", direction: "IN", paymentDate: { gte: todayStart, lte: todayEnd } },
      _sum: { amount: true },
    }),
    prisma.payment.aggregate({
      where: { organizationId: orgId, mode: "CASH", direction: "OUT", paymentDate: { gte: todayStart, lte: todayEnd } },
      _sum: { amount: true },
    }),
    prisma.expense.aggregate({
      where: { organizationId: orgId, mode: "CASH", expenseDate: { gte: todayStart, lte: todayEnd } },
      _sum: { amount: true },
    }),
    prisma.dayClosing.findFirst({ where: { organizationId: orgId }, orderBy: { closingDate: "desc" } }),
  ]);

  const openingCash = lastClosing?.actualCash ?? 0;
  const cashReceipts = cashPaymentsIn._sum.amount ?? 0;
  const cashPayments = cashPaymentsOut._sum.amount ?? 0;
  const expensesSum = cashExpenses._sum.amount ?? 0;
  const expectedCash = round2(openingCash + cashReceipts - cashPayments - expensesSum);

  res.json({
    closings,
    todaySummary: {
      openingCash,
      cashReceipts,
      cashPayments,
      cashExpenses: expensesSum,
      expectedCash,
    },
  });
});

router.post(
  "/day-closing",
  requireAuth,
  requireRoles("ADMIN", "MANAGER", "CASHIER"),
  validateBody(
    z.object({
      openingCash: z.number().min(0),
      cashReceipts: z.number().min(0),
      cashPayments: z.number().min(0),
      cashExpenses: z.number().min(0),
      expectedCash: z.number(),
      actualCash: z.number().min(0),
      notes: z.string().optional().default(""),
    })
  ),
  async (req, res) => {
    const body = req.body;
    const variance = round2(body.actualCash - body.expectedCash);
    const closing = await prisma.dayClosing.create({
      data: {
        organizationId: req.user!.organizationId,
        closingDate: new Date(),
        ...body,
        variance,
        closedById: req.user!.id,
      },
    });
    res.status(201).json({ closing });
  }
);

router.get("/dashboard", requireAuth, async (req, res) => {
  const orgId = req.user!.organizationId;
  const now = new Date();
  const months: { key: string; label: string; start: Date; end: Date }[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const end = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999);
    const label = d.toLocaleDateString("en-US", { month: "short", year: "numeric" }).replace(" ", ",");
    months.push({
      key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
      label,
      start: d,
      end,
    });
  }
  const rangeStart = months[0].start;

  const [payments, expenses, invoices, purchases, recAgg, payAgg, recentInvoices] =
    await Promise.all([
      prisma.payment.findMany({
        where: { organizationId: orgId },
        select: { direction: true, mode: true, amount: true },
      }),
      prisma.expense.findMany({
        where: { organizationId: orgId },
        select: { mode: true, amount: true, expenseDate: true },
      }),
      prisma.invoice.findMany({
        where: {
          organizationId: orgId,
          invoiceType: { in: ["REGULAR", "BILL_OF_SUPPLY", "CASH", "CREDIT"] },
          status: { notIn: ["CANCELLED", "HELD"] },
          invoiceDate: { gte: rangeStart },
        },
        select: { invoiceDate: true, totalAmount: true },
      }),
      prisma.purchase.findMany({
        where: {
          organizationId: orgId,
          purchaseType: { in: ["BILL", "GRN"] },
          status: { not: "CANCELLED" },
          purchaseDate: { gte: rangeStart },
        },
        select: { purchaseDate: true, totalAmount: true },
      }),
      prisma.customer.aggregate({
        where: { organizationId: orgId },
        _sum: { currentBalance: true },
      }),
      prisma.vendor.aggregate({
        where: { organizationId: orgId },
        _sum: { currentBalance: true },
      }),
      prisma.invoice.findMany({
        where: {
          organizationId: orgId,
          invoiceType: { in: ["REGULAR", "BILL_OF_SUPPLY", "CASH", "CREDIT"] },
          status: { not: "HELD" },
        },
        select: {
          id: true,
          invoiceNumber: true,
          invoiceDate: true,
          customerName: true,
          totalAmount: true,
          status: true,
          createdBy: { select: { name: true } },
        },
        orderBy: { invoiceDate: "desc" },
        take: 10,
      }),
    ]);

  let cashIn = 0;
  let cashOut = 0;
  let bankIn = 0;
  let bankOut = 0;
  for (const p of payments) {
    if (p.mode === "CASH") {
      if (p.direction === "IN") cashIn += p.amount;
      else cashOut += p.amount;
    } else {
      if (p.direction === "IN") bankIn += p.amount;
      else bankOut += p.amount;
    }
  }
  let cashExp = 0;
  let bankExp = 0;
  let rangeExp = 0;
  for (const e of expenses) {
    if (e.mode === "CASH") cashExp += e.amount;
    else bankExp += e.amount;
    if (new Date(e.expenseDate) >= rangeStart) rangeExp += e.amount;
  }

  const bucket = new Map<string, { month: string; purchase: number; sales: number; expense: number }>();
  for (const m of months) {
    bucket.set(m.key, { month: m.label, purchase: 0, sales: 0, expense: 0 });
  }
  const toKey = (dt: Date) =>
    `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;

  for (const inv of invoices) {
    const b = bucket.get(toKey(new Date(inv.invoiceDate)));
    if (b) b.sales = round2(b.sales + inv.totalAmount);
  }
  for (const pur of purchases) {
    const b = bucket.get(toKey(new Date(pur.purchaseDate)));
    if (b) b.purchase = round2(b.purchase + pur.totalAmount);
  }
  for (const ex of expenses) {
    const b = bucket.get(toKey(new Date(ex.expenseDate)));
    if (b) b.expense = round2(b.expense + ex.amount);
  }

  res.json({
    summary: {
      cashBalance: round2(cashIn - cashOut - cashExp),
      bankBalance: round2(bankIn - bankOut - bankExp),
      totalReceivables: round2(recAgg._sum.currentBalance || 0),
      totalPayables: round2(payAgg._sum.currentBalance || 0),
      totalExpenses: round2(rangeExp),
    },
    monthlySeries: Array.from(bucket.values()),
    recentInvoices,
  });
});

// ==================== ACCOUNTS LIST ====================
router.get("/list", requireAuth, async (req, res) => {
  const orgId = req.user!.organizationId;
  const accounts = await prisma.financialAccount.findMany({
    where: { organizationId: orgId },
    orderBy: { createdAt: "desc" },
  });
  res.json({ accounts });
});

router.post(
  "/list",
  requireAuth,
  requireRoles("ADMIN", "MANAGER", "ACCOUNTANT"),
  validateBody(
    z.object({
      accountNumber: z.string().min(1),
      accountName: z.string().min(1),
      parentAccountName: z.string().optional().nullable().default(""),
      openingBalance: z.number().default(0),
    })
  ),
  async (req, res) => {
    const orgId = req.user!.organizationId;
    const { accountNumber, accountName, parentAccountName, openingBalance } = req.body;
    const account = await prisma.financialAccount.create({
      data: {
        organizationId: orgId,
        accountNumber: accountNumber.trim(),
        accountName: accountName.trim(),
        parentAccountName: parentAccountName?.trim() || null,
        openingBalance,
        balance: openingBalance,
        createdById: req.user!.id,
        createdByName: req.user!.name,
      },
    });
    await logAudit({
      organizationId: orgId,
      userId: req.user!.id,
      userName: req.user!.name,
      action: "CREATE",
      entity: "FINANCIAL_ACCOUNT",
      entityId: account.id,
      details: { accountNumber: account.accountNumber, accountName: account.accountName },
    });
    res.status(201).json({ account });
  }
);

router.delete("/list/:id", requireAuth, requireRoles("ADMIN"), async (req, res) => {
  const orgId = req.user!.organizationId;
  const id = String(req.params.id);
  const existing = await prisma.financialAccount.findFirst({
    where: { id, organizationId: orgId },
  });
  if (!existing) return res.status(404).json({ error: "Account not found" });
  await prisma.financialAccount.delete({ where: { id } });
  res.json({ deleted: true });
});

// ==================== DEPOSIT LIST ====================
router.get("/deposits", requireAuth, async (req, res) => {
  const orgId = req.user!.organizationId;
  const { date, debitAccountId, creditAccountId, userId } = req.query;
  const where: Record<string, unknown> = { organizationId: orgId };
  if (debitAccountId) where.debitAccountId = String(debitAccountId);
  if (creditAccountId) where.creditAccountId = String(creditAccountId);
  if (userId) where.createdById = String(userId);
  if (date) {
    const start = new Date(String(date));
    const end = new Date(String(date) + "T23:59:59.999Z");
    where.depositDate = { gte: start, lte: end };
  }
  const deposits = await prisma.accountDeposit.findMany({
    where,
    orderBy: { depositDate: "desc" },
    take: 200,
  });
  res.json({ deposits });
});

router.post(
  "/deposits",
  requireAuth,
  requireRoles("ADMIN", "MANAGER", "ACCOUNTANT"),
  validateBody(
    z.object({
      depositDate: z.string().optional(),
      referenceNo: z.string().optional().nullable(),
      debitAccountId: z.string().optional().nullable(),
      creditAccountId: z.string().min(1),
      amount: z.number().positive(),
      notes: z.string().optional().nullable(),
    })
  ),
  async (req, res) => {
    const orgId = req.user!.organizationId;
    const { depositDate, referenceNo, debitAccountId, creditAccountId, amount, notes } = req.body;

    const creditAcc = await prisma.financialAccount.findFirst({
      where: { id: creditAccountId, organizationId: orgId },
    });
    if (!creditAcc) return res.status(404).json({ error: "Credit account not found" });

    let debitAcc = null;
    if (debitAccountId) {
      debitAcc = await prisma.financialAccount.findFirst({
        where: { id: debitAccountId, organizationId: orgId },
      });
      if (!debitAcc) return res.status(404).json({ error: "Debit account not found" });
    }

    const deposit = await prisma.$transaction(async (tx) => {
      const created = await tx.accountDeposit.create({
        data: {
          organizationId: orgId,
          depositDate: depositDate ? new Date(depositDate) : new Date(),
          referenceNo: referenceNo?.trim() || null,
          debitAccountId: debitAcc?.id || null,
          debitAccountName: debitAcc?.accountName || null,
          creditAccountId: creditAcc.id,
          creditAccountName: creditAcc.accountName,
          amount,
          notes: notes?.trim() || null,
          createdById: req.user!.id,
          createdByName: req.user!.name,
        },
      });
      await tx.financialAccount.update({
        where: { id: creditAcc.id },
        data: { balance: { increment: amount } },
      });
      if (debitAcc) {
        await tx.financialAccount.update({
          where: { id: debitAcc.id },
          data: { balance: { decrement: amount } },
        });
      }
      return created;
    });

    res.status(201).json({ deposit });
  }
);

router.delete("/deposits/:id", requireAuth, requireRoles("ADMIN"), async (req, res) => {
  const orgId = req.user!.organizationId;
  const id = String(req.params.id);
  const existing = await prisma.accountDeposit.findFirst({
    where: { id, organizationId: orgId },
  });
  if (!existing) return res.status(404).json({ error: "Deposit not found" });

  await prisma.$transaction(async (tx) => {
    await tx.financialAccount.update({
      where: { id: existing.creditAccountId },
      data: { balance: { decrement: existing.amount } },
    });
    if (existing.debitAccountId) {
      await tx.financialAccount.update({
        where: { id: existing.debitAccountId },
        data: { balance: { increment: existing.amount } },
      });
    }
    await tx.accountDeposit.delete({ where: { id } });
  });
  res.json({ deleted: true });
});

// ==================== CASH TRANSACTIONS + LINK ACCOUNT ====================
router.get("/transactions", requireAuth, async (req, res) => {
  const orgId = req.user!.organizationId;
  const { from, to, userId } = req.query;
  const where: Record<string, unknown> = { organizationId: orgId };
  if (userId) where.createdById = String(userId);
  if (from || to) {
    where.paymentDate = {
      ...(from ? { gte: new Date(String(from)) } : {}),
      ...(to ? { lte: new Date(String(to) + "T23:59:59.999Z") } : {}),
    };
  }
  const [payments, users] = await Promise.all([
    prisma.payment.findMany({
      where,
      select: {
        id: true,
        paymentDate: true,
        receiptNumber: true,
        mode: true,
        amount: true,
        notes: true,
        accountId: true,
        accountName: true,
        createdById: true,
        createdBy: { select: { id: true, name: true } },
      },
      orderBy: { paymentDate: "desc" },
      take: 250,
    }),
    prisma.user.findMany({
      where: { organizationId: orgId },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);
  res.json({
    transactions: payments.map((p) => ({
      id: p.id,
      date: p.paymentDate,
      paymentCode: p.receiptNumber,
      paymentType: p.mode === "CASH" ? "CASH" : "ONLINE",
      payment: p.amount,
      note: p.notes || "",
      createdBy: p.createdBy?.name || "Admin",
      accountId: p.accountId || "",
      accountName: p.accountName || (p.mode === "CASH" ? "CASH" : ""),
    })),
    users,
  });
});

router.patch(
  "/transactions/:id/link-account",
  requireAuth,
  requireRoles("ADMIN", "MANAGER", "ACCOUNTANT"),
  validateBody(z.object({ accountId: z.string().min(1) })),
  async (req, res) => {
    const orgId = req.user!.organizationId;
    const id = String(req.params.id);
    const [payment, account] = await Promise.all([
      prisma.payment.findFirst({ where: { id, organizationId: orgId } }),
      prisma.financialAccount.findFirst({
        where: { id: req.body.accountId, organizationId: orgId },
      }),
    ]);
    if (!payment || !account) {
      return res.status(404).json({ error: "Payment or Account not found" });
    }
    const updated = await prisma.payment.update({
      where: { id },
      data: { accountId: account.id, accountName: account.accountName },
    });
    res.json({ payment: updated });
  }
);

// Approve or Reject a payment (ADMIN / SUPER_ADMIN only)
router.patch(
  "/payments/:id/approval",
  requireAuth,
  requireRoles("ADMIN"),
  validateBody(z.object({ status: z.enum(["APPROVED", "REJECTED"]) })),
  async (req, res) => {
    const orgId = req.user!.organizationId;
    const id = String(req.params.id);
    const existing = await prisma.payment.findFirst({
      where: { id, organizationId: orgId },
    });
    if (!existing) {
      return res.status(404).json({ error: "Payment not found" });
    }
    const updated = await prisma.payment.update({
      where: { id },
      data: {
        approvalStatus: req.body.status,
        approvedByName: req.user!.name,
        approvedAt: new Date(),
      },
    });
    await logAudit({
      organizationId: orgId,
      userId: req.user!.id,
      userName: req.user!.name,
      action: "UPDATE",
      entity: "PAYMENT",
      entityId: id,
      details: { receiptNumber: existing.receiptNumber, approvalStatus: req.body.status },
    });
    res.json({ payment: updated });
  }
);

// Delete a payment (once APPROVED by Admin, only Admin can delete it)
router.delete(
  "/payments/:id",
  requireAuth,
  requireRoles("ADMIN", "MANAGER", "CASHIER", "ACCOUNTANT"),
  async (req, res) => {
    const orgId = req.user!.organizationId;
    const id = String(req.params.id);
    const payment = await prisma.payment.findFirst({
      where: { id, organizationId: orgId },
    });
    if (!payment) {
      return res.status(404).json({ error: "Payment not found" });
    }
    const isAdmin = req.user!.role === "ADMIN" || req.user!.role === "SUPER_ADMIN";
    if (payment.approvalStatus === "APPROVED" && !isAdmin) {
      return res.status(403).json({
        error: "Approved payments can only be deleted by Admin.",
      });
    }

    await prisma.$transaction(async (tx) => {
      if (payment.partyType === "CUSTOMER" && payment.customerId) {
        await tx.customer.update({
          where: { id: payment.customerId },
          data: { currentBalance: { increment: payment.amount } },
        });
      } else if (payment.partyType === "VENDOR" && payment.vendorId) {
        await tx.vendor.update({
          where: { id: payment.vendorId },
          data: { currentBalance: { increment: payment.amount } },
        });
      }

      if (payment.accountId) {
        await tx.financialAccount.update({
          where: { id: payment.accountId },
          data: {
            balance:
              payment.direction === "IN"
                ? { decrement: payment.amount }
                : { increment: payment.amount },
          },
        });
      }

      if (payment.invoiceId) {
        const inv = await tx.invoice.findUnique({ where: { id: payment.invoiceId } });
        if (inv) {
          const newPaid = Math.max(0, round2(inv.paidAmount - payment.amount));
          const newBal = round2(inv.totalAmount - newPaid);
          await tx.invoice.update({
            where: { id: inv.id },
            data: {
              paidAmount: newPaid,
              balanceAmount: newBal,
              status: newBal <= 0 ? "PAID" : newPaid > 0 ? "PARTIAL" : "UNPAID",
            },
          });
        }
      }

      if (payment.purchaseId) {
        const pur = await tx.purchase.findUnique({ where: { id: payment.purchaseId } });
        if (pur) {
          const newPaid = Math.max(0, round2(pur.paidAmount - payment.amount));
          const newBal = round2(pur.totalAmount - newPaid);
          await tx.purchase.update({
            where: { id: pur.id },
            data: {
              paidAmount: newPaid,
              balanceAmount: newBal,
              status: newBal <= 0 ? "PAID" : newPaid > 0 ? "PARTIAL" : "RECEIVED",
            },
          });
        }
      }

      await tx.payment.delete({ where: { id } });
    });

    await logAudit({
      organizationId: orgId,
      userId: req.user!.id,
      userName: req.user!.name,
      action: "DELETE",
      entity: "PAYMENT",
      entityId: id,
      details: { receiptNumber: payment.receiptNumber, amount: payment.amount },
    });

    res.json({ deleted: true });
  }
);

export default router;

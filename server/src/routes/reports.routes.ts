import { Router } from "express";
import { prisma } from "../lib/prisma";
import { requireAuth } from "../middleware/auth";
import { enforceSubscriptionAccess, requirePlanFeature } from "../middleware/subscription";
import { round2 } from "../lib/gst";

const router = Router();
router.use(requireAuth, enforceSubscriptionAccess);

function dateRange(from?: unknown, to?: unknown) {
  if (!from && !to) return undefined;
  return {
    ...(from ? { gte: new Date(String(from)) } : {}),
    ...(to ? { lte: new Date(String(to) + "T23:59:59.999Z") } : {}),
  };
}

router.get("/dashboard", requireAuth, async (req, res) => {
  const orgId = req.user!.organizationId;
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const fourteenDaysAgo = new Date(now.getTime() - 13 * 24 * 60 * 60 * 1000);

  const [
    todaySalesAgg,
    monthSalesAgg,
    todayReturnsAgg,
    monthReturnsAgg,
    receivablesAgg,
    payablesAgg,
    allItems,
    recentInvoices,
    recentPayments,
    chartInvoices,
    categoryItems,
  ] = await Promise.all([
    prisma.invoice.aggregate({
      where: {
        organizationId: orgId,
        invoiceType: { in: ["REGULAR", "BILL_OF_SUPPLY", "CASH", "CREDIT"] },
        status: { notIn: ["CANCELLED", "HELD"] },
        invoiceDate: { gte: todayStart },
      },
      _sum: { totalAmount: true },
      _count: true,
    }),
    prisma.invoice.aggregate({
      where: {
        organizationId: orgId,
        invoiceType: { in: ["REGULAR", "BILL_OF_SUPPLY", "CASH", "CREDIT"] },
        status: { notIn: ["CANCELLED", "HELD"] },
        invoiceDate: { gte: monthStart },
      },
      _sum: { totalAmount: true },
    }),
    prisma.invoice.aggregate({
      where: {
        organizationId: orgId,
        invoiceType: "CREDIT_NOTE",
        status: { notIn: ["CANCELLED", "HELD"] },
        invoiceDate: { gte: todayStart },
      },
      _sum: { totalAmount: true },
    }),
    prisma.invoice.aggregate({
      where: {
        organizationId: orgId,
        invoiceType: "CREDIT_NOTE",
        status: { notIn: ["CANCELLED", "HELD"] },
        invoiceDate: { gte: monthStart },
      },
      _sum: { totalAmount: true },
    }),
    prisma.customer.aggregate({
      where: { organizationId: orgId, isActive: true, currentBalance: { gt: 0 } },
      _sum: { currentBalance: true },
    }),
    prisma.vendor.aggregate({
      where: { organizationId: orgId, isActive: true, currentBalance: { gt: 0 } },
      _sum: { currentBalance: true },
    }),
    prisma.item.findMany({
      where: { organizationId: orgId, isActive: true },
      select: {
        id: true,
        name: true,
        sku: true,
        baseUnit: true,
        currentStock: true,
        minStock: true,
      },
    }),
    prisma.invoice.findMany({
      where: { organizationId: orgId, status: { not: "HELD" } },
      select: {
        id: true,
        invoiceNumber: true,
        invoiceType: true,
        status: true,
        customerName: true,
        totalAmount: true,
        balanceAmount: true,
        invoiceDate: true,
      },
      orderBy: { createdAt: "desc" },
      take: 6,
    }),
    prisma.payment.findMany({
      where: { organizationId: orgId, chequeStatus: { not: "BOUNCED" } },
      include: {
        customer: { select: { name: true } },
        vendor: { select: { name: true } },
      },
      orderBy: { paymentDate: "desc" },
      take: 6,
    }),
    prisma.invoice.findMany({
      where: {
        organizationId: orgId,
        invoiceType: { in: ["REGULAR", "BILL_OF_SUPPLY", "CASH", "CREDIT"] },
        status: { notIn: ["CANCELLED", "HELD"] },
        invoiceDate: { gte: fourteenDaysAgo },
      },
      select: { invoiceDate: true, totalAmount: true },
    }),
    prisma.invoiceItem.findMany({
      where: {
        invoice: {
          organizationId: orgId,
          invoiceType: { in: ["REGULAR", "BILL_OF_SUPPLY", "CASH", "CREDIT"] },
          status: { notIn: ["CANCELLED", "HELD"] },
          invoiceDate: { gte: monthStart },
        },
      },
      include: { item: { include: { category: true } } },
    }),
  ]);

  const lowStockItems = allItems.filter((i) => i.currentStock <= i.minStock);

  // Build 14-day sales series
  const dailyMap: Record<string, number> = {};
  for (let i = 13; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
    const key = d.toISOString().slice(0, 10);
    dailyMap[key] = 0;
  }
  for (const inv of chartInvoices) {
    const key = inv.invoiceDate.toISOString().slice(0, 10);
    if (key in dailyMap) dailyMap[key] = round2(dailyMap[key] + inv.totalAmount);
  }
  const salesTrend = Object.entries(dailyMap).map(([date, amount]) => ({
    date: date.slice(5),
    amount,
  }));

  // Sales by category
  const catMap: Record<string, number> = {};
  for (const line of categoryItems) {
    const cat = line.item?.category?.name || "Uncategorized";
    catMap[cat] = round2((catMap[cat] || 0) + line.totalAmount);
  }
  const salesByCategory = Object.entries(catMap).map(([name, value]) => ({ name, value }));

  res.json({
    kpis: {
      todaySales: round2((todaySalesAgg._sum.totalAmount ?? 0) - (todayReturnsAgg._sum.totalAmount ?? 0)),
      todayInvoices: todaySalesAgg._count,
      monthSales: round2((monthSalesAgg._sum.totalAmount ?? 0) - (monthReturnsAgg._sum.totalAmount ?? 0)),
      totalReceivables: receivablesAgg._sum.currentBalance ?? 0,
      totalPayables: payablesAgg._sum.currentBalance ?? 0,
      lowStockCount: lowStockItems.length,
      totalItems: allItems.length,
    },
    lowStockItems: lowStockItems.slice(0, 8),
    recentInvoices,
    recentPayments,
    salesTrend,
    salesByCategory,
  });
});

router.get("/sales", requireAuth, async (req, res) => {
  const { from, to } = req.query;
  const range = dateRange(from, to);

  const invoices = await prisma.invoice.findMany({
    where: {
      organizationId: req.user!.organizationId,
      invoiceType: { in: ["REGULAR", "BILL_OF_SUPPLY", "CASH", "CREDIT"] },
      status: { notIn: ["CANCELLED", "HELD"] },
      ...(range ? { invoiceDate: range } : {}),
    },
    include: {
      createdBy: { select: { id: true, name: true } },
      items: { include: { item: { include: { category: true, brand: true } } } },
    },
    orderBy: { invoiceDate: "desc" },
  });

  const byItem: Record<string, { itemName: string; qty: number; revenue: number }> = {};
  const byCategory: Record<string, { category: string; qty: number; revenue: number }> = {};
  const byBrand: Record<string, { brand: string; qty: number; revenue: number }> = {};
  const byCustomer: Record<
    string,
    { customerName: string; count: number; revenue: number; paidAmount: number; balanceAmount: number }
  > = {};
  const byStaff: Record<string, { staffName: string; count: number; revenue: number }> = {};

  let totalSales = 0;
  let totalTax = 0;

  for (const inv of invoices) {
    totalSales += inv.totalAmount;
    totalTax += inv.cgstAmount + inv.sgstAmount + inv.igstAmount;

    const cKey = inv.customerName;
    if (!byCustomer[cKey]) {
      byCustomer[cKey] = {
        customerName: cKey,
        count: 0,
        revenue: 0,
        paidAmount: 0,
        balanceAmount: 0,
      };
    }
    byCustomer[cKey].count += 1;
    byCustomer[cKey].revenue = round2(byCustomer[cKey].revenue + inv.totalAmount);
    byCustomer[cKey].paidAmount = round2(byCustomer[cKey].paidAmount + inv.paidAmount);
    byCustomer[cKey].balanceAmount = round2(byCustomer[cKey].balanceAmount + inv.balanceAmount);

    const sKey = inv.createdBy?.name || "System";
    if (!byStaff[sKey]) byStaff[sKey] = { staffName: sKey, count: 0, revenue: 0 };
    byStaff[sKey].count += 1;
    byStaff[sKey].revenue = round2(byStaff[sKey].revenue + inv.totalAmount);

    for (const line of inv.items) {
      const lineQty = line.quantity * line.conversionFactor;
      if (!byItem[line.itemId]) {
        byItem[line.itemId] = { itemName: line.itemName, qty: 0, revenue: 0 };
      }
      byItem[line.itemId].qty += lineQty;
      byItem[line.itemId].revenue = round2(byItem[line.itemId].revenue + line.totalAmount);

      const cat = line.item?.category?.name || "Uncategorized";
      if (!byCategory[cat]) byCategory[cat] = { category: cat, qty: 0, revenue: 0 };
      byCategory[cat].qty += lineQty;
      byCategory[cat].revenue = round2(byCategory[cat].revenue + line.totalAmount);

      const br = line.item?.brand?.name || "Unbranded";
      if (!byBrand[br]) byBrand[br] = { brand: br, qty: 0, revenue: 0 };
      byBrand[br].qty += lineQty;
      byBrand[br].revenue = round2(byBrand[br].revenue + line.totalAmount);
    }
  }

  res.json({
    summary: {
      invoiceCount: invoices.length,
      totalSales: round2(totalSales),
      totalTax: round2(totalTax),
    },
    invoices,
    byItem: Object.values(byItem).sort((a, b) => b.revenue - a.revenue),
    byCategory: Object.values(byCategory).sort((a, b) => b.revenue - a.revenue),
    byBrand: Object.values(byBrand).sort((a, b) => b.revenue - a.revenue),
    byCustomer: Object.values(byCustomer).sort((a, b) => b.revenue - a.revenue),
    byStaff: Object.values(byStaff).sort((a, b) => b.revenue - a.revenue),
  });
});

router.get("/items", requireAuth, async (req, res) => {
  const items = await prisma.item.findMany({
    where: { organizationId: req.user!.organizationId, isActive: true },
    select: {
      id: true,
      name: true,
      sku: true,
      barcode: true,
      hsnCode: true,
      baseUnit: true,
      gstRate: true,
      purchasePrice: true,
      sellingPrice: true,
      wholesalePrice: true,
      mrp: true,
      minStock: true,
      currentStock: true,
      rackLocation: true,
      category: { select: { name: true } },
      brand: { select: { name: true } },
    },
    orderBy: { name: "asc" },
  });

  const lowStock = items.filter((i) => i.currentStock <= i.minStock);

  const byCat: Record<
    string,
    { category: string; itemCount: number; totalStock: number; purchaseValue: number; sellingValue: number }
  > = {};
  const byBrand: Record<
    string,
    { brand: string; itemCount: number; totalStock: number; purchaseValue: number; sellingValue: number }
  > = {};

  let totalStockQty = 0;
  let totalPurchaseValue = 0;
  let totalSellingValue = 0;

  for (const it of items) {
    const qty = Number(it.currentStock || 0);
    const pVal = round2(qty * Number(it.purchasePrice || 0));
    const sVal = round2(qty * Number(it.sellingPrice || 0));
    totalStockQty += qty;
    totalPurchaseValue = round2(totalPurchaseValue + pVal);
    totalSellingValue = round2(totalSellingValue + sVal);

    const cat = it.category?.name || "Uncategorized";
    if (!byCat[cat]) {
      byCat[cat] = { category: cat, itemCount: 0, totalStock: 0, purchaseValue: 0, sellingValue: 0 };
    }
    byCat[cat].itemCount += 1;
    byCat[cat].totalStock += qty;
    byCat[cat].purchaseValue = round2(byCat[cat].purchaseValue + pVal);
    byCat[cat].sellingValue = round2(byCat[cat].sellingValue + sVal);

    const br = it.brand?.name || "Unbranded";
    if (!byBrand[br]) {
      byBrand[br] = { brand: br, itemCount: 0, totalStock: 0, purchaseValue: 0, sellingValue: 0 };
    }
    byBrand[br].itemCount += 1;
    byBrand[br].totalStock += qty;
    byBrand[br].purchaseValue = round2(byBrand[br].purchaseValue + pVal);
    byBrand[br].sellingValue = round2(byBrand[br].sellingValue + sVal);
  }

  res.json({
    summary: {
      totalItems: items.length,
      totalStockQty: round2(totalStockQty),
      totalPurchaseValue,
      totalSellingValue,
      lowStockCount: lowStock.length,
    },
    items: items.map((it) => ({
      ...it,
      categoryName: it.category?.name || "Uncategorized",
      brandName: it.brand?.name || "Unbranded",
      stockPurchaseValue: round2(Number(it.currentStock || 0) * Number(it.purchasePrice || 0)),
      stockSellingValue: round2(Number(it.currentStock || 0) * Number(it.sellingPrice || 0)),
    })),
    lowStock: lowStock.map((it) => ({
      ...it,
      categoryName: it.category?.name || "Uncategorized",
      brandName: it.brand?.name || "Unbranded",
      shortage: round2(Math.max(0, Number(it.minStock || 0) - Number(it.currentStock || 0))),
    })),
    byCategory: Object.values(byCat).sort((a, b) => b.sellingValue - a.sellingValue),
    byBrand: Object.values(byBrand).sort((a, b) => b.sellingValue - a.sellingValue),
  });
});

router.get("/purchases", requireAuth, async (req, res) => {
  const { from, to } = req.query;
  const range = dateRange(from, to);

  const purchases = await prisma.purchase.findMany({
    where: {
      organizationId: req.user!.organizationId,
      purchaseType: { in: ["BILL", "GRN"] },
      status: { not: "CANCELLED" },
      ...(range ? { purchaseDate: range } : {}),
    },
    include: { vendor: true, items: true },
    orderBy: { purchaseDate: "desc" },
  });

  const totalPurchases = round2(purchases.reduce((s, p) => s + p.totalAmount, 0));
  const totalGst = round2(
    purchases.reduce((s, p) => s + p.cgstAmount + p.sgstAmount + p.igstAmount, 0)
  );

  res.json({
    summary: { count: purchases.length, totalPurchases, totalGst },
    purchases,
  });
});

router.get("/profit-loss", requireAuth, async (req, res) => {
  const { from, to } = req.query;
  const range = dateRange(from, to);

  const orgId = req.user!.organizationId;
  const [invoiceItems, expenses] = await Promise.all([
    prisma.invoiceItem.findMany({
      where: {
        invoice: {
          organizationId: orgId,
          invoiceType: { in: ["REGULAR", "BILL_OF_SUPPLY", "CASH", "CREDIT"] },
          status: { notIn: ["CANCELLED", "HELD"] },
          ...(range ? { invoiceDate: range } : {}),
        },
      },
      include: { item: true },
    }),
    prisma.expense.findMany({
      where: {
        organizationId: orgId,
        ...(range ? { expenseDate: range } : {}),
      },
    }),
  ]);

  let totalRevenue = 0;
  let totalCost = 0;
  const marginMap: Record<
    string,
    { itemName: string; qty: number; revenue: number; cost: number; profit: number; marginPct: number }
  > = {};

  for (const line of invoiceItems) {
    const baseQty = line.quantity * line.conversionFactor;
    const lineRevenue = line.taxableAmount;
    const lineCost = round2(baseQty * (line.item?.purchasePrice || 0));
    totalRevenue += lineRevenue;
    totalCost += lineCost;

    if (!marginMap[line.itemId]) {
      marginMap[line.itemId] = {
        itemName: line.itemName,
        qty: 0,
        revenue: 0,
        cost: 0,
        profit: 0,
        marginPct: 0,
      };
    }
    const m = marginMap[line.itemId];
    m.qty += baseQty;
    m.revenue = round2(m.revenue + lineRevenue);
    m.cost = round2(m.cost + lineCost);
    m.profit = round2(m.revenue - m.cost);
    m.marginPct = m.revenue > 0 ? round2((m.profit / m.revenue) * 100) : 0;
  }

  const totalExpenses = round2(expenses.reduce((s, e) => s + e.amount, 0));
  const grossProfit = round2(totalRevenue - totalCost);
  const netProfit = round2(grossProfit - totalExpenses);

  res.json({
    summary: {
      totalRevenue: round2(totalRevenue),
      totalCost: round2(totalCost),
      grossProfit,
      totalExpenses,
      netProfit,
    },
    itemMargins: Object.values(marginMap).sort((a, b) => b.profit - a.profit),
  });
});

router.get("/gst", requireAuth, async (req, res) => {
  const { from, to } = req.query;
  const range = dateRange(from, to);

  const orgId = req.user!.organizationId;
  const [invoices, purchases] = await Promise.all([
    prisma.invoice.findMany({
      where: {
        organizationId: orgId,
        invoiceType: { in: ["REGULAR", "BILL_OF_SUPPLY", "CASH", "CREDIT"] },
        status: { notIn: ["CANCELLED", "HELD"] },
        ...(range ? { invoiceDate: range } : {}),
      },
      select: {
        id: true,
        invoiceNumber: true,
        invoiceDate: true,
        customerName: true,
        customerGstin: true,
        taxableAmount: true,
        discountAmount: true,
        cgstAmount: true,
        sgstAmount: true,
        igstAmount: true,
        roundOff: true,
        totalAmount: true,
        items: {
          select: {
            hsnCode: true,
            quantity: true,
            conversionFactor: true,
            taxableAmount: true,
            cgstAmount: true,
            sgstAmount: true,
            igstAmount: true,
          },
        },
      },
      orderBy: { invoiceDate: "desc" },
    }),
    prisma.purchase.findMany({
      where: {
        organizationId: orgId,
        purchaseType: { in: ["BILL", "GRN"] },
        status: { not: "CANCELLED" },
        ...(range ? { purchaseDate: range } : {}),
      },
      select: {
        id: true,
        purchaseNumber: true,
        vendorBillNo: true,
        purchaseDate: true,
        taxableAmount: true,
        discountAmount: true,
        cgstAmount: true,
        sgstAmount: true,
        igstAmount: true,
        roundOff: true,
        totalAmount: true,
        vendor: { select: { name: true, gstin: true } },
      },
      orderBy: { purchaseDate: "desc" },
    }),
  ]);

  const b2b = invoices.filter((i) => Boolean(i.customerGstin));
  const b2c = invoices.filter((i) => !i.customerGstin);

  const hsnMap: Record<
    string,
    {
      hsnCode: string;
      qty: number;
      taxableValue: number;
      cgst: number;
      sgst: number;
      igst: number;
      totalTax: number;
    }
  > = {};

  for (const inv of invoices) {
    for (const line of inv.items) {
      const hsn = line.hsnCode || "N/A";
      if (!hsnMap[hsn]) {
        hsnMap[hsn] = {
          hsnCode: hsn,
          qty: 0,
          taxableValue: 0,
          cgst: 0,
          sgst: 0,
          igst: 0,
          totalTax: 0,
        };
      }
      const h = hsnMap[hsn];
      h.qty += line.quantity * line.conversionFactor;
      h.taxableValue = round2(h.taxableValue + line.taxableAmount);
      h.cgst = round2(h.cgst + line.cgstAmount);
      h.sgst = round2(h.sgst + line.sgstAmount);
      h.igst = round2(h.igst + line.igstAmount);
      h.totalTax = round2(h.cgst + h.sgst + h.igst);
    }
  }

  const outputTax = round2(
    invoices.reduce((s, i) => s + i.cgstAmount + i.sgstAmount + i.igstAmount, 0)
  );
  const inputTaxCredit = round2(
    purchases.reduce((s, p) => s + p.cgstAmount + p.sgstAmount + p.igstAmount, 0)
  );

  const gstr1Records = invoices.map((inv, idx) => ({
    srNo: idx + 1,
    id: inv.id,
    invoiceNo: inv.invoiceNumber,
    salesDate: inv.invoiceDate,
    customerName: inv.customerName,
    gstNumber: inv.customerGstin || "-",
    taxableAmount: round2(inv.taxableAmount),
    discountAmount: round2(inv.discountAmount),
    gstAmount: round2(inv.cgstAmount + inv.sgstAmount + inv.igstAmount),
    cgstAmount: round2(inv.cgstAmount),
    sgstAmount: round2(inv.sgstAmount),
    igstAmount: round2(inv.igstAmount),
    roundOff: round2(inv.roundOff),
    invoiceTotal: round2(inv.totalAmount),
  }));

  const gstr2Records = purchases.map((p, idx) => ({
    srNo: idx + 1,
    id: p.id,
    invoiceNo: p.vendorBillNo || p.purchaseNumber,
    purchaseDate: p.purchaseDate,
    supplierName: p.vendor?.name || "-",
    gstNumber: p.vendor?.gstin || "-",
    taxableAmount: round2(p.taxableAmount),
    discountAmount: round2(p.discountAmount),
    gstAmount: round2(p.cgstAmount + p.sgstAmount + p.igstAmount),
    cgstAmount: round2(p.cgstAmount),
    sgstAmount: round2(p.sgstAmount),
    igstAmount: round2(p.igstAmount),
    roundOff: round2(p.roundOff),
    invoiceTotal: round2(p.totalAmount),
  }));

  res.json({
    gstr1: {
      b2bCount: b2b.length,
      b2bTaxable: round2(b2b.reduce((s, i) => s + i.taxableAmount, 0)),
      b2cCount: b2c.length,
      b2cTaxable: round2(b2c.reduce((s, i) => s + i.taxableAmount, 0)),
      outputCgst: round2(invoices.reduce((s, i) => s + i.cgstAmount, 0)),
      outputSgst: round2(invoices.reduce((s, i) => s + i.sgstAmount, 0)),
      outputIgst: round2(invoices.reduce((s, i) => s + i.igstAmount, 0)),
      outputTax,
      hsnSummary: Object.values(hsnMap),
      records: gstr1Records,
    },
    gstr2: {
      records: gstr2Records,
      totalTaxable: round2(purchases.reduce((s, p) => s + p.taxableAmount, 0)),
      totalGst: inputTaxCredit,
      totalAmount: round2(purchases.reduce((s, p) => s + p.totalAmount, 0)),
    },
    itc: {
      purchaseCount: purchases.length,
      inputTaxCredit,
      netGstPayable: round2(outputTax - inputTaxCredit),
    },
  });
});

router.get("/payments", requireAuth, async (req, res) => {
  const { from, to } = req.query;
  const range = dateRange(from, to);
  const orgId = req.user!.organizationId;

  const [payments, expenses] = await Promise.all([
    prisma.payment.findMany({
      where: {
        organizationId: orgId,
        ...(range ? { paymentDate: range } : {}),
      },
      select: {
        id: true,
        receiptNumber: true,
        paymentDate: true,
        partyType: true,
        direction: true,
        mode: true,
        amount: true,
        accountName: true,
        referenceNo: true,
        notes: true,
        customer: { select: { name: true } },
        vendor: { select: { name: true } },
        invoice: { select: { invoiceNumber: true } },
        purchase: { select: { purchaseNumber: true } },
      },
      orderBy: { paymentDate: "desc" },
    }),
    prisma.expense.findMany({
      where: {
        organizationId: orgId,
        ...(range ? { expenseDate: range } : {}),
      },
      orderBy: { expenseDate: "desc" },
    }),
  ]);

  const paymentIn = payments.filter((p) => p.direction === "IN");
  const paymentOut = payments.filter((p) => p.direction === "OUT");
  const totalReceived = round2(paymentIn.reduce((s, p) => s + p.amount, 0));
  const totalPaid = round2(paymentOut.reduce((s, p) => s + p.amount, 0));
  const totalExpenses = round2(expenses.reduce((s, e) => s + e.amount, 0));

  const mapRow = (p: (typeof payments)[number], idx: number) => ({
    srNo: idx + 1,
    id: p.id,
    receiptNumber: p.receiptNumber,
    paymentDate: p.paymentDate,
    partyName: p.customer?.name || p.vendor?.name || "-",
    partyType: p.partyType,
    direction: p.direction,
    mode: p.mode,
    accountName: p.accountName || "-",
    referenceNo: p.referenceNo || "-",
    documentNo: p.invoice?.invoiceNumber || p.purchase?.purchaseNumber || "On Account",
    amount: round2(p.amount),
  });

  res.json({
    summary: {
      totalReceived,
      totalPaid,
      totalExpenses,
      netCashFlow: round2(totalReceived - totalPaid - totalExpenses),
      paymentInCount: paymentIn.length,
      paymentOutCount: paymentOut.length,
      expenseCount: expenses.length,
    },
    paymentIn: paymentIn.map(mapRow),
    paymentOut: paymentOut.map(mapRow),
    expenses,
  });
});

export default router;

import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("Seeding NovationBilling database...");

  // 1. Shop Profile
  await prisma.shopProfile.upsert({
    where: { id: "default" },
    update: {
      name: "NovationBilling",
      email: "billing@novationbilling.in",
      upiId: "novationbilling@hdfcbank",
    },
    create: {
      id: "default",
      name: "NovationBilling",
      address: "142, Station Road, Industrial Area",
      city: "Pune",
      state: "Maharashtra",
      stateCode: "27",
      pincode: "411001",
      gstin: "27AABCN1429B1Z5",
      phone: "+91 98220 11223",
      email: "billing@novationbilling.in",
      bankName: "HDFC Bank",
      accountNumber: "50200012345678",
      ifscCode: "HDFC0000104",
      branchName: "Station Road, Pune",
      upiId: "novationbilling@hdfcbank",
    },
  });

  // 2. Users
  const passwordHash = await bcrypt.hash("Password@123", 10);
  const users = [
    { name: "Super Admin", email: "superadmin@novationbilling.in", role: "SUPER_ADMIN" },
    { name: "Admin", email: "admin@novationbilling.in", role: "ADMIN" },
    { name: "Manager", email: "manager@novationbilling.in", role: "MANAGER" },
    { name: "Cashier", email: "cashier@novationbilling.in", role: "CASHIER" },
    { name: "Accountant", email: "accountant@novationbilling.in", role: "ACCOUNTANT" },
  ];

  for (const u of users) {
    await prisma.user.upsert({
      where: { email: u.email },
      update: { name: u.name, role: u.role },
      create: { ...u, passwordHash },
    });
  }

  const adminUser = await prisma.user.findUniqueOrThrow({
    where: { email: "admin@novationbilling.in" },
  });

  // 3. Categories
  const categoryNames = [
    "Pipes & Fittings",
    "Sanitaryware",
    "Tiles",
    "Paints",
    "Electricals",
    "Tools",
    "Cement & Building Material",
    "Fasteners",
    "Plumbing",
  ];
  const categoryMap: Record<string, string> = {};
  for (const name of categoryNames) {
    const cat = await prisma.category.upsert({
      where: { name },
      update: {},
      create: { name },
    });
    categoryMap[name] = cat.id;
  }

  // 4. Brands
  const brandNames = [
    "Astral",
    "Finolex",
    "Jaquar",
    "Parryware",
    "Kajaria",
    "Asian Paints",
    "Bosch",
    "UltraTech",
    "Taparia",
  ];
  const brandMap: Record<string, string> = {};
  for (const name of brandNames) {
    const brand = await prisma.brand.upsert({
      where: { name },
      update: {},
      create: { name },
    });
    brandMap[name] = brand.id;
  }

  // 5. Items
  const existingItems = await prisma.item.count();
  if (existingItems === 0) {
    const itemsData = [
      {
        name: "Astral CPVC Pipe 1 inch (3m)",
        sku: "PIP-AST-001",
        barcode: "8901001000011",
        categoryId: categoryMap["Pipes & Fittings"],
        brandId: brandMap["Astral"],
        hsnCode: "3917",
        baseUnit: "pcs",
        gstRate: 18,
        purchasePrice: 240,
        sellingPrice: 310,
        wholesalePrice: 285,
        mrp: 350,
        minStock: 20,
        currentStock: 85,
        rackLocation: "R-A1",
        units: [{ unitName: "bundle", conversionFactor: 10, sellingPrice: 2950 }],
      },
      {
        name: "Finolex PVC Elbow 1 inch",
        sku: "PIP-FIN-002",
        barcode: "8901001000028",
        categoryId: categoryMap["Pipes & Fittings"],
        brandId: brandMap["Finolex"],
        hsnCode: "3917",
        baseUnit: "pcs",
        gstRate: 18,
        purchasePrice: 18,
        sellingPrice: 28,
        wholesalePrice: 24,
        mrp: 35,
        minStock: 50,
        currentStock: 240,
        rackLocation: "R-A2",
        units: [{ unitName: "box", conversionFactor: 20, sellingPrice: 500 }],
      },
      {
        name: "Jaquar Continental Basin Mixer",
        sku: "SAN-JAQ-001",
        barcode: "8901002000018",
        categoryId: categoryMap["Sanitaryware"],
        brandId: brandMap["Jaquar"],
        hsnCode: "8481",
        baseUnit: "pcs",
        gstRate: 18,
        purchasePrice: 2450,
        sellingPrice: 3250,
        wholesalePrice: 2950,
        mrp: 3690,
        minStock: 5,
        currentStock: 14,
        rackLocation: "S-B1",
      },
      {
        name: "Parryware Wall Hung EWC White",
        sku: "SAN-PAR-002",
        barcode: "8901002000025",
        categoryId: categoryMap["Sanitaryware"],
        brandId: brandMap["Parryware"],
        hsnCode: "6910",
        baseUnit: "set",
        gstRate: 18,
        purchasePrice: 5200,
        sellingPrice: 6850,
        wholesalePrice: 6300,
        mrp: 7800,
        minStock: 4,
        currentStock: 3, // Low stock!
        rackLocation: "S-B3",
      },
      {
        name: "Kajaria Vitrified Floor Tile 2x2 ft",
        sku: "TIL-KAJ-001",
        barcode: "8901003000015",
        categoryId: categoryMap["Tiles"],
        brandId: brandMap["Kajaria"],
        hsnCode: "6907",
        baseUnit: "box",
        gstRate: 18,
        purchasePrice: 580,
        sellingPrice: 760,
        wholesalePrice: 700,
        mrp: 890,
        minStock: 15,
        currentStock: 62,
        rackLocation: "T-C1",
      },
      {
        name: "Asian Paints Apex Ultima Exterior 20L",
        sku: "PNT-ASP-001",
        barcode: "8901004000012",
        categoryId: categoryMap["Paints"],
        brandId: brandMap["Asian Paints"],
        hsnCode: "3209",
        baseUnit: "pcs",
        gstRate: 18,
        purchasePrice: 5400,
        sellingPrice: 6600,
        wholesalePrice: 6250,
        mrp: 7450,
        minStock: 6,
        currentStock: 11,
        rackLocation: "P-D1",
      },
      {
        name: "UltraTech OPC 53 Grade Cement 50kg",
        sku: "CEM-ULT-001",
        barcode: "8901005000019",
        categoryId: categoryMap["Cement & Building Material"],
        brandId: brandMap["UltraTech"],
        hsnCode: "2523",
        baseUnit: "bag",
        gstRate: 28,
        purchasePrice: 345,
        sellingPrice: 395,
        wholesalePrice: 380,
        mrp: 420,
        minStock: 50,
        currentStock: 35, // Low stock!
        rackLocation: "Y-E1",
      },
      {
        name: "Bosch GSB 500W Impact Drill",
        sku: "TOL-BOS-001",
        barcode: "8901006000016",
        categoryId: categoryMap["Tools"],
        brandId: brandMap["Bosch"],
        hsnCode: "8467",
        baseUnit: "pcs",
        gstRate: 18,
        purchasePrice: 2300,
        sellingPrice: 2990,
        wholesalePrice: 2750,
        mrp: 3450,
        minStock: 4,
        currentStock: 9,
        rackLocation: "T-F1",
      },
      {
        name: "Taparia Steel Screw 2 inch",
        sku: "FST-TAP-001",
        barcode: "8901007000013",
        categoryId: categoryMap["Fasteners"],
        brandId: brandMap["Taparia"],
        hsnCode: "7318",
        baseUnit: "pcs",
        gstRate: 18,
        purchasePrice: 1.5,
        sellingPrice: 3,
        wholesalePrice: 2.2,
        mrp: 4,
        minStock: 200,
        currentStock: 1200,
        rackLocation: "F-G2",
        units: [{ unitName: "box", conversionFactor: 100, sellingPrice: 240 }],
      },
      {
        name: "Finolex FR PVC Wire 2.5 sqmm (90m)",
        sku: "ELC-FIN-001",
        barcode: "8901008000010",
        categoryId: categoryMap["Electricals"],
        brandId: brandMap["Finolex"],
        hsnCode: "8544",
        baseUnit: "pcs",
        gstRate: 18,
        purchasePrice: 1650,
        sellingPrice: 2050,
        wholesalePrice: 1920,
        mrp: 2350,
        minStock: 10,
        currentStock: 28,
        rackLocation: "E-H1",
      },
    ];

    for (const itemData of itemsData) {
      const { units, ...rest } = itemData;
      const created = await prisma.item.create({
        data: {
          ...rest,
          units: units ? { create: units } : undefined,
        },
      });
      await prisma.stockMovement.create({
        data: {
          itemId: created.id,
          type: "OPENING",
          quantity: created.currentStock,
          unitName: created.baseUnit,
          reason: "Opening Stock",
          costPrice: created.purchasePrice,
          createdById: adminUser.id,
        },
      });
    }
  }

  // 6. Customers
  const existingCustomers = await prisma.customer.count();
  if (existingCustomers === 0) {
    await prisma.customer.createMany({
      data: [
        {
          name: "Om Sai Builders & Contractors",
          phone: "9823045678",
          email: "omsai@builders.in",
          address: "Plot 18, Wakad, Pune",
          state: "Maharashtra",
          stateCode: "27",
          gstin: "27AAACO1234F1Z2",
          customerType: "CONTRACTOR",
          creditLimit: 250000,
          openingBalance: 18500,
          currentBalance: 18500,
        },
        {
          name: "Mahalaxmi Plumbing Works",
          phone: "9765012345",
          address: "Shop 4, Kothrud, Pune",
          state: "Maharashtra",
          stateCode: "27",
          customerType: "WHOLESALE",
          creditLimit: 100000,
          openingBalance: 0,
          currentBalance: 0,
        },
        {
          name: "Anil Deshmukh",
          phone: "9890112233",
          address: "Baner Road, Pune",
          state: "Maharashtra",
          stateCode: "27",
          customerType: "RETAIL",
          creditLimit: 15000,
          openingBalance: 0,
          currentBalance: 0,
        },
        {
          name: "Surat Ceramic & Sanitary Hub",
          phone: "9825098765",
          email: "accounts@suratceramic.in",
          address: "Ring Road, Surat, Gujarat",
          state: "Gujarat",
          stateCode: "24",
          gstin: "24AABCS9988K1Z9",
          customerType: "WHOLESALE",
          creditLimit: 500000,
          openingBalance: 0,
          currentBalance: 0,
        },
      ],
    });
  }

  // 7. Vendors
  const existingVendors = await prisma.vendor.count();
  if (existingVendors === 0) {
    await prisma.vendor.createMany({
      data: [
        {
          name: "Astral Pipes Regional Depot",
          contactPerson: "Mahesh Patel",
          phone: "9820055443",
          email: "orders@astraldepot.in",
          address: "Chakan MIDC Phase II, Pune",
          state: "Maharashtra",
          stateCode: "27",
          gstin: "27AABCA4455L1Z1",
          bankName: "ICICI Bank",
          accountNumber: "000505012345",
          ifscCode: "ICIC0000005",
          openingBalance: 45000,
          currentBalance: 45000,
        },
        {
          name: "Jaquar Bath Concepts Pvt Ltd",
          contactPerson: "Nitin Verma",
          phone: "9811122334",
          email: "west@jaquar.com",
          address: "Bhiwandi Logistics Park, Thane",
          state: "Maharashtra",
          stateCode: "27",
          gstin: "27AABCJ7788M1Z4",
          openingBalance: 0,
          currentBalance: 0,
        },
        {
          name: "UltraTech Cement Authorized Stockist",
          contactPerson: "Prakash Nair",
          phone: "9822199887",
          address: "Hadapsar Industrial Estate, Pune",
          state: "Maharashtra",
          stateCode: "27",
          gstin: "27AABCU3344N1Z8",
          openingBalance: 12000,
          currentBalance: 12000,
        },
      ],
    });
  }

  console.log("Seed completed successfully.");
}

main()
  .catch((e) => {
    console.error("Seed error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

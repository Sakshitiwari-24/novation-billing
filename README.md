# NovationBilling — Multi-Firm Billing & Inventory Management Software

A full-stack, multi-tenant **Billing, GST Invoicing & Inventory Management** web application built for hardware, sanitaryware, and trading businesses in India.

- **Live Deployment (Vercel):** [https://novation-billing.vercel.app](https://novation-billing.vercel.app)
- **GitHub Repository:** [https://github.com/Sakshitiwari-24/novation-billing](https://github.com/Sakshitiwari-24/novation-billing)

---

## Key Features

- **Multi-Firm Isolation & Onboarding**: Self-service firm registration (`POST /api/auth/register-firm`) with isolated organization data, role-based access control (`ADMIN`, `MANAGER`, `CASHIER`, `ACCOUNTANT`, `INVENTORY_MANAGER`, `AUDITOR`), JWT access/refresh tokens, and audit logging.
- **Full Billing & Invoices (`Create Invoice`, `Invoices & Returns`)**:
  - Regular & Bill of Supply invoices, Hold & Resume bills, Duplicate Invoice, Edit Invoice (`PUT /api/sales/:id`), Cancel Invoice, Sales Return / Credit Note, and Convert to Delivery Challan.
  - Sequential zero-padded document numbering (`PREFIX-01`, `PREFIX-02`, ...) with custom prefix configuration per firm.
  - **Tally-style GST Tax Invoice PDF** (`A4` portrait with selectable text, multi-page table headers, HSN/SAC summary, CGST/SGST/UTGST/IGST breakdown, amount in Indian words, bank details, UPI QR, and digital signature) plus A5 and 80mm thermal print formats.
  - **Pay Outstanding & WhatsApp Reminders**: Track unpaid balances and share receipts/reminders via WhatsApp.
- **Inventory Management**:
  - Item master with GST-inclusive purchase/selling prices, HSN, categories & brands (`+` quick add), multi-unit conversions, barcode printing/scanning, stock adjustments, low-stock & dead-stock alerts, and **product image upload** (with automatic client-side compression & PNG transparency preservation).
- **Customers & Vendors (`Customer / Vendors`)**:
  - Separate Customer and Vendor sections (plus combined `Customer / Vendor` creation), full GST/PAN/billing address form, party image upload, customer/vendor ledgers, and delete with confirmation.
- **Purchases, Payments & Accounts**:
  - Purchase orders, purchase bills, GRNs, debit notes, dedicated **Payment In** / **Payment Out** pages, expenses, cash/bank book, and day-end closing.
- **Reports & Exports**:
  - Sales, Purchase, Stock, Customer Outstanding, Vendor Payable, Profit & Loss, and GSTR-1 GST reports with CSV/Excel export.
- **Organization Settings**:
  - Firm profile, custom document prefixes, bank & UPI QR details, and **Shop Logo, Digital Signature, and UPI QR image uploads**.

---

## Tech Stack

- **Frontend**: React 19, Vite, TypeScript, Tailwind CSS, TanStack Table, Recharts, jsPDF + jspdf-autotable, qrcode.react, jsbarcode, xlsx
- **Backend**: Node.js, Express, TypeScript, Zod, Prisma ORM, bcryptjs, jsonwebtoken, Helmet, CORS
- **Database**: SQLite (local dev / serverless `/tmp` fallback) with PostgreSQL RLS schema support (`server/prisma/postgres-rls.sql`)

---

## Local Development

```bash
# 1. Install dependencies
npm install --prefix client
npm install --prefix server

# 2. Setup database & seed demo data
npm --prefix server run prisma:generate
npm --prefix server run prisma:push
npm --prefix server run prisma:seed

# 3. Run backend (http://localhost:4000) & frontend (http://localhost:5173)
npm run dev:server
npm run dev:client
```

### Build & Test

```bash
# Production builds
npm --prefix client run build
npm --prefix server run build

# Backend integration, security & concurrency tests
./server/node_modules/.bin/tsx --test server/src/tests/api.test.ts server/src/tests/security-and-concurrency.test.ts
```

---

## Deployment

- **Vercel**: Configured via `vercel.json` and `api/index.ts` (Express serverless function + `client/dist` static output).
  - Set `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` in Vercel Environment Variables.
  - Note: By default on Vercel without an external database, SQLite runs in `/tmp` (ephemeral across cold starts). For permanent cloud persistence, connect a PostgreSQL database (e.g., Neon or Supabase) and update `DATABASE_URL` and `server/prisma/schema.prisma` provider to `postgresql`.
- **Hostinger / VPS**: See [deploy/HOSTINGER_DEPLOYMENT_GUIDE.md](deploy/HOSTINGER_DEPLOYMENT_GUIDE.md) for PM2 + Nginx configuration.

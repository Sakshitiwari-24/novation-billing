# Hostinger Production Deployment & Disaster Recovery Guide

## 1. Hostinger Plan Compatibility Assessment
- **Required Runtime**: Node.js >= 20 LTS (`server/` Express + TypeScript + Prisma) + Static SPA (`client/dist`) + PostgreSQL 15+ (recommended for 50+ firms and 250–500 concurrent users).
- **Hostinger Shared / Web Hosting (PHP-only)**: **NOT COMPATIBLE** for Node.js + PostgreSQL + PM2 cluster workloads.
- **Recommended Hostinger Plan**: **Hostinger KVM VPS** (KVM 2 or KVM 4: 2–4 vCPU, 8–16 GB RAM, Ubuntu 24.04 LTS) with PostgreSQL 16, Nginx, Certbot (Let's Encrypt SSL), and PM2.

## 2. Production Server Setup (Hostinger KVM VPS)
1. **Install Runtime & Database**:
   - Install Node.js 22 LTS, PM2 (`npm i -g pm2`), PostgreSQL 16, Nginx, and Certbot.
   - Create PostgreSQL database and dedicated non-superuser app role.
2. **Configure Environment & Build**:
   - Copy `deploy/.env.production.example` to `server/.env` (outside web root).
   - Update `server/prisma/schema.prisma` `datasource db { provider = "postgresql" }`.
   - Run `npx prisma migrate deploy` and apply `server/prisma/postgres-rls.sql` for database-level Row-Level Security and immutable `AuditLog` triggers.
   - Build server (`npm --prefix server run build`) and client (`npm --prefix client run build`).
3. **Start Process Manager & Reverse Proxy**:
   - Start API in cluster mode: `pm2 start deploy/ecosystem.config.cjs --env production && pm2 save`.
   - Copy `deploy/nginx.conf` to `/etc/nginx/sites-available/novation-billing`, replace `yourdomain.com`, enable site, and run `certbot --nginx -d yourdomain.com -d www.yourdomain.com` for HTTPS + automatic HTTP→HTTPS redirect.

## 3. Automated Backups & Disaster Recovery
- **Daily Cron Backup**: Schedule `0 2 * * * /usr/bin/npx tsx /var/www/novation-billing/server/scripts/backup.ts` (or `pg_dump` piped to AES-256-GCM encryption) storing encrypted `.enc` files outside the web root with 30-day retention.
- **Disaster Recovery Procedure**:
  1. Stop PM2 (`pm2 stop novation-billing-api`).
  2. Decrypt latest verified backup using `server/scripts/restore.ts <backup.enc> <target>`.
  3. Verify database integrity (`PRAGMA integrity_check;` on SQLite or `pg_restore` row counts on PostgreSQL).
  4. Restart PM2 (`pm2 start novation-billing-api`) and verify `/api/health`.

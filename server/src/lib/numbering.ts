import { Prisma } from "@prisma/client";

export function cleanPrefix(prefix: string): string {
  return prefix.trim().replace(/-+$/, "") || "INV";
}

export function getSequenceKey(prefix: string, organizationId = "default"): string {
  const p = cleanPrefix(prefix);
  return `${organizationId}:${p}`;
}

export function formatDocumentNumber(prefix: string, value: number): string {
  const p = cleanPrefix(prefix);
  return `${p}-${String(value).padStart(2, "0")}`;
}

async function getMaxExistingSequence(
  tx: Prisma.TransactionClient,
  prefix: string,
  organizationId: string
): Promise<number> {
  const p = cleanPrefix(prefix);
  const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`^${escaped}-(\\d+)$`);
  const existing = await tx.invoice.findMany({
    where: { organizationId, invoiceNumber: { startsWith: `${p}-` } },
    select: { invoiceNumber: true },
  });
  let maxVal = 0;
  for (const row of existing) {
    const m = row.invoiceNumber.match(re);
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxVal) maxVal = n;
    }
  }
  return maxVal;
}

export async function peekNextDocumentNumber(
  tx: Prisma.TransactionClient,
  prefix: string,
  organizationId = "default"
): Promise<string> {
  const p = cleanPrefix(prefix);
  const key = getSequenceKey(p, organizationId);
  const [seq, maxExisting] = await Promise.all([
    tx.sequence.findUnique({ where: { key } }),
    getMaxExistingSequence(tx, p, organizationId),
  ]);
  const nextVal = Math.max(seq?.value ?? 0, maxExisting) + 1;
  return formatDocumentNumber(p, nextVal);
}

export async function nextDocumentNumber(
  tx: Prisma.TransactionClient,
  prefix: string,
  organizationId = "default"
): Promise<string> {
  const p = cleanPrefix(prefix);
  const key = getSequenceKey(p, organizationId);
  const seq = await tx.sequence.upsert({
    where: { key },
    update: { value: { increment: 1 } },
    create: { key, value: 1 },
  });
  return formatDocumentNumber(p, seq.value);
}

export async function syncSequenceAtLeast(
  tx: Prisma.TransactionClient,
  prefix: string,
  organizationId: string,
  value: number
): Promise<void> {
  if (!Number.isFinite(value) || value <= 0) return;
  const p = cleanPrefix(prefix);
  const key = getSequenceKey(p, organizationId);
  const existing = await tx.sequence.findUnique({ where: { key } });
  if (!existing) {
    await tx.sequence.create({ data: { key, value } });
  } else if (existing.value < value) {
    await tx.sequence.update({ where: { key }, data: { value } });
  }
}

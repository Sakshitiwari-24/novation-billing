export async function withRetry<T>(
  fn: () => Promise<T>,
  maxAttempts = 5,
  baseDelayMs = 40
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastError = err;
      const msg = String(err?.message || "");
      const code = String(err?.code || "");
      const isTransient =
        code === "P2034" ||
        code === "P2028" ||
        code === "40001" ||
        msg.includes("SQLITE_BUSY") ||
        msg.includes("database is locked") ||
        msg.includes("Socket timeout") ||
        msg.includes("Transaction already closed") ||
        msg.includes("deadlock");
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * baseDelayMs);
      await new Promise((r) => setTimeout(r, baseDelayMs * attempt + jitter));
    }
  }
  throw lastError;
}

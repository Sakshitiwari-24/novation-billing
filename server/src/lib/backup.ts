import fs from "fs";
import path from "path";
import crypto from "crypto";

const DB_PATH = path.resolve(__dirname, "../../prisma/dev.db");
const BACKUP_DIR = path.resolve(__dirname, "../../backups");
const MANIFEST_PATH = path.join(BACKUP_DIR, "manifest.json");
const RETENTION_COUNT = Number(process.env.BACKUP_RETENTION_COUNT || 30);

function getEncryptionKey(): Buffer {
  const secret =
    process.env.BACKUP_ENCRYPTION_KEY ||
    process.env.JWT_ACCESS_SECRET ||
    "novation-billing-dev-backup-key";
  return crypto.createHash("sha256").update(secret).digest();
}

export function runBackup(): { file: string; bytes: number; sha256: string } {
  if (!fs.existsSync(DB_PATH)) {
    throw new Error(`Database file not found at ${DB_PATH}`);
  }
  fs.mkdirSync(BACKUP_DIR, { recursive: true });

  const raw = fs.readFileSync(DB_PATH);
  const sha256 = crypto.createHash("sha256").update(raw).digest("hex");
  const iv = crypto.randomBytes(12);
  const key = getEncryptionKey();
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(raw), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const payload = Buffer.concat([iv, authTag, encrypted]);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const fileName = `backup-${stamp}.db.enc`;
  const outPath = path.join(BACKUP_DIR, fileName);
  fs.writeFileSync(outPath, payload, { mode: 0o600 });

  const manifest: any[] = fs.existsSync(MANIFEST_PATH)
    ? JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"))
    : [];
  manifest.unshift({
    fileName,
    createdAt: new Date().toISOString(),
    originalBytes: raw.length,
    encryptedBytes: payload.length,
    sha256,
  });

  while (manifest.length > RETENTION_COUNT) {
    const old = manifest.pop();
    const oldPath = path.join(BACKUP_DIR, old.fileName);
    if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
  }
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2));

  return { file: outPath, bytes: payload.length, sha256 };
}

export function restoreBackup(
  encryptedFilePath: string,
  targetPath: string
): { sha256: string; bytes: number } {
  const payload = fs.readFileSync(encryptedFilePath);
  const iv = payload.subarray(0, 12);
  const authTag = payload.subarray(12, 28);
  const ciphertext = payload.subarray(28);

  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, decrypted);
  const sha256 = crypto.createHash("sha256").update(decrypted).digest("hex");
  return { sha256, bytes: decrypted.length };
}

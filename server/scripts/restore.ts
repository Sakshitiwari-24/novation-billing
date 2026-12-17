import fs from "fs";
import path from "path";
import crypto from "crypto";

function getEncryptionKey(): Buffer {
  const secret =
    process.env.BACKUP_ENCRYPTION_KEY ||
    process.env.JWT_ACCESS_SECRET ||
    "novation-billing-dev-backup-key";
  return crypto.createHash("sha256").update(secret).digest();
}

export function restoreBackup(encryptedFilePath: string, targetPath: string): { sha256: string; bytes: number } {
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

if (require.main === module) {
  const [, , encFile, outFile] = process.argv;
  if (!encFile || !outFile) {
    console.error("Usage: tsx scripts/restore.ts <backup.db.enc> <target.db>");
    process.exit(1);
  }
  const res = restoreBackup(path.resolve(encFile), path.resolve(outFile));
  console.log("Backup restored and verified:", res);
}

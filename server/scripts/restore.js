"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.restoreBackup = restoreBackup;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const crypto_1 = __importDefault(require("crypto"));
function getEncryptionKey() {
    const secret = process.env.BACKUP_ENCRYPTION_KEY ||
        process.env.JWT_ACCESS_SECRET ||
        "novation-billing-dev-backup-key";
    return crypto_1.default.createHash("sha256").update(secret).digest();
}
function restoreBackup(encryptedFilePath, targetPath) {
    const payload = fs_1.default.readFileSync(encryptedFilePath);
    const iv = payload.subarray(0, 12);
    const authTag = payload.subarray(12, 28);
    const ciphertext = payload.subarray(28);
    const key = getEncryptionKey();
    const decipher = crypto_1.default.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    fs_1.default.mkdirSync(path_1.default.dirname(targetPath), { recursive: true });
    fs_1.default.writeFileSync(targetPath, decrypted);
    const sha256 = crypto_1.default.createHash("sha256").update(decrypted).digest("hex");
    return { sha256, bytes: decrypted.length };
}
if (require.main === module) {
    const [, , encFile, outFile] = process.argv;
    if (!encFile || !outFile) {
        console.error("Usage: tsx scripts/restore.ts <backup.db.enc> <target.db>");
        process.exit(1);
    }
    const res = restoreBackup(path_1.default.resolve(encFile), path_1.default.resolve(outFile));
    console.log("Backup restored and verified:", res);
}

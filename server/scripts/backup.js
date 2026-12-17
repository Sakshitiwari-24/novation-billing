"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.runBackup = runBackup;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const crypto_1 = __importDefault(require("crypto"));
const DB_PATH = path_1.default.resolve(__dirname, "../prisma/dev.db");
const BACKUP_DIR = path_1.default.resolve(__dirname, "../backups");
const MANIFEST_PATH = path_1.default.join(BACKUP_DIR, "manifest.json");
const RETENTION_COUNT = Number(process.env.BACKUP_RETENTION_COUNT || 30);
function getEncryptionKey() {
    const secret = process.env.BACKUP_ENCRYPTION_KEY ||
        process.env.JWT_ACCESS_SECRET ||
        "novation-billing-dev-backup-key";
    return crypto_1.default.createHash("sha256").update(secret).digest();
}
function runBackup() {
    if (!fs_1.default.existsSync(DB_PATH)) {
        throw new Error(`Database file not found at ${DB_PATH}`);
    }
    fs_1.default.mkdirSync(BACKUP_DIR, { recursive: true });
    const raw = fs_1.default.readFileSync(DB_PATH);
    const sha256 = crypto_1.default.createHash("sha256").update(raw).digest("hex");
    const iv = crypto_1.default.randomBytes(12);
    const key = getEncryptionKey();
    const cipher = crypto_1.default.createCipheriv("aes-256-gcm", key, iv);
    const encrypted = Buffer.concat([cipher.update(raw), cipher.final()]);
    const authTag = cipher.getAuthTag();
    // File format: [12-byte IV][16-byte AuthTag][Ciphertext]
    const payload = Buffer.concat([iv, authTag, encrypted]);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const fileName = `backup-${stamp}.db.enc`;
    const outPath = path_1.default.join(BACKUP_DIR, fileName);
    fs_1.default.writeFileSync(outPath, payload, { mode: 0o600 });
    // Update manifest
    const manifest = fs_1.default.existsSync(MANIFEST_PATH)
        ? JSON.parse(fs_1.default.readFileSync(MANIFEST_PATH, "utf8"))
        : [];
    manifest.unshift({
        fileName,
        createdAt: new Date().toISOString(),
        originalBytes: raw.length,
        encryptedBytes: payload.length,
        sha256,
    });
    // Retention cleanup
    while (manifest.length > RETENTION_COUNT) {
        const old = manifest.pop();
        const oldPath = path_1.default.join(BACKUP_DIR, old.fileName);
        if (fs_1.default.existsSync(oldPath))
            fs_1.default.unlinkSync(oldPath);
    }
    fs_1.default.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2));
    return { file: outPath, bytes: payload.length, sha256 };
}
if (require.main === module) {
    const result = runBackup();
    console.log("Encrypted backup created:", result);
}

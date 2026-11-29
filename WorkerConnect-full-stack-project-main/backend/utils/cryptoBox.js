import crypto from "crypto";
import { ApiError } from "./ApiError.js";

// AES-256-GCM encryption for sensitive payout data (bank account numbers).
// Key comes from PAYOUT_ENCRYPTION_KEY (any long random string; hashed to 32 bytes).
const key = () => {
  const raw = process.env.PAYOUT_ENCRYPTION_KEY;
  if (!raw || raw.length < 16) return null;
  return crypto.createHash("sha256").update(raw).digest();
};

export const encryptionAvailable = () => !!key();

export const encrypt = (plain) => {
  const k = key();
  if (!k) throw new ApiError(503, "Bank account storage is not enabled on this server. Use a UPI ID instead.");
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", k, iv);
  const enc = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), enc].map((b) => b.toString("base64")).join(".");
};

export const decrypt = (packed) => {
  const k = key();
  if (!k || !packed) return "";
  const [iv, tag, enc] = packed.split(".").map((s) => Buffer.from(s, "base64"));
  const decipher = crypto.createDecipheriv("aes-256-gcm", k, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
};

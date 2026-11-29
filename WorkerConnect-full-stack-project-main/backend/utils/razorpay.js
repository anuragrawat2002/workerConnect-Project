import crypto from "crypto";
import Razorpay from "razorpay";
import { ApiError } from "./ApiError.js";

// Razorpay credentials live ONLY in backend environment variables.
//   RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET
// Env is read lazily so tests / hosting dashboards can change it without code changes.
let cached = null;
let override = null;

export const isRazorpayConfigured = () => !!(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
export const publicKeyId = () => process.env.RAZORPAY_KEY_ID || "";
export const razorpayMode = () => {
  const id = publicKeyId();
  return id.startsWith("rzp_live_") ? "live" : id.startsWith("rzp_test_") ? "test" : "unknown";
};
export const isRouteEnabled = () => process.env.RAZORPAY_ROUTE_ENABLED === "true";

export const getRazorpay = () => {
  if (override) return override;
  if (!isRazorpayConfigured()) throw new ApiError(503, "Online payments are not configured on this server");
  const key = `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`;
  if (!cached || cached.key !== key) {
    cached = { key, client: new Razorpay({ key_id: process.env.RAZORPAY_KEY_ID, key_secret: process.env.RAZORPAY_KEY_SECRET }) };
  }
  return cached.client;
};

// Test hook: inject a fake Razorpay client (never used in production code paths)
export const setRazorpayClientForTests = (client) => { override = client; };

const safeEqual = (a, b) => {
  const x = Buffer.from(String(a), "utf8");
  const y = Buffer.from(String(b), "utf8");
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

// Checkout callback signature: HMAC_SHA256(order_id + "|" + payment_id, KEY_SECRET)
export const verifyPaymentSignature = (orderId, paymentId, signature) => {
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret || !orderId || !paymentId || typeof signature !== "string") return false;
  const expected = crypto.createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex");
  return safeEqual(expected, signature);
};

// Webhook signature: HMAC_SHA256(raw request body, WEBHOOK_SECRET) - must use the RAW bytes, not re-serialised JSON
export const verifyWebhookSignature = (rawBody, signature, secret = process.env.RAZORPAY_WEBHOOK_SECRET) => {
  if (!secret || !Buffer.isBuffer(rawBody) || typeof signature !== "string") return false;
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  return safeEqual(expected, signature);
};

export const rzpMessage = (err) => err?.error?.description || err?.message || "Razorpay request failed";

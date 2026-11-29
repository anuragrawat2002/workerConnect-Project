import test from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import { calculatePricing, netSettlement, cancellationRefundPercent, computeServicePaise, buildBreakdown, formatRupees } from "../utils/pricing.js";
import { verifyPaymentSignature, verifyWebhookSignature } from "../utils/razorpay.js";
import { encrypt, decrypt } from "../utils/cryptoBox.js";

const base = { commission: { commissionPercent: 10, fixedFeePaise: 0, taxPercent: 0, feeMode: "deduct_from_worker" } };
const withC = (c) => ({ commission: { ...base.commission, ...c } });

test("commission: Rs 1,000 at 10% => worker Rs 900, WorkerConnect Rs 100, customer pays Rs 1,000", () => {
  const p = calculatePricing({ servicePaise: 100000, settings: base });
  assert.equal(p.platformFeePaise, 10000);
  assert.equal(p.workerPayablePaise, 90000);
  assert.equal(p.totalPaise, 100000);
});

test("add_to_customer mode: customer pays service + fee, worker keeps 100%", () => {
  const p = calculatePricing({ servicePaise: 100000, settings: withC({ feeMode: "add_to_customer" }) });
  assert.equal(p.totalPaise, 110000);
  assert.equal(p.workerPayablePaise, 100000);
});

test("fixed fee + percentage + tax on the platform fee", () => {
  const p = calculatePricing({ servicePaise: 100000, settings: withC({ commissionPercent: 10, fixedFeePaise: 2000, taxPercent: 18, feeMode: "add_to_customer" }) });
  assert.equal(p.platformFeePaise, 12000);
  assert.equal(p.taxPaise, 2160);
  assert.equal(p.totalPaise, 100000 + 12000 + 2160);
  assert.equal(p.workerPayablePaise, 100000);
});

test("platform fee can never exceed the service price", () => {
  const p = calculatePricing({ servicePaise: 5000, settings: withC({ commissionPercent: 50, fixedFeePaise: 100000 }) });
  assert.equal(p.platformFeePaise, 5000);
  assert.equal(p.workerPayablePaise, 0);
});

test("invariant: money in = worker + platform (fee + tax - discount) for random inputs", () => {
  for (let i = 0; i < 2000; i++) {
    const servicePaise = 100 + Math.floor(Math.random() * 5_000_000);
    const settings = withC({
      commissionPercent: Math.round(Math.random() * 500) / 10, fixedFeePaise: Math.floor(Math.random() * 5000),
      taxPercent: [0, 5, 12, 18][i % 4], feeMode: i % 2 ? "add_to_customer" : "deduct_from_worker",
    });
    const discountPaise = i % 5 === 0 ? Math.floor(Math.random() * 3000) : 0;
    const p = calculatePricing({ servicePaise, discountPaise, settings });
    assert.ok(Number.isInteger(p.totalPaise) && p.totalPaise >= 0);
    assert.equal(p.totalPaise - p.workerPayablePaise, p.platformFeePaise + p.taxPaise - p.discountPaise);
    assert.ok(p.workerPayablePaise >= 0 && p.workerPayablePaise <= servicePaise);
  }
});

test("net settlement after a partial refund is proportional", () => {
  const p = calculatePricing({ servicePaise: 100000, settings: base });
  const n = netSettlement(p, 100000, 50000);
  assert.equal(n.workerPayablePaise, 45000);
  assert.equal(n.platformFeePaise, 5000);
  const none = netSettlement(p, 100000, 100000);
  assert.equal(none.workerPayablePaise, 0);
  assert.equal(none.platformFeePaise, 0);
});

test("cancellation policy", () => {
  const policy = { fullRefundHoursBefore: 24, lateCancelRefundPercent: 50 };
  const now = new Date("2026-12-01T10:00:00Z");
  const soon = new Date("2026-12-01T20:00:00Z");
  const later = new Date("2026-12-05T10:00:00Z");
  assert.equal(cancellationRefundPercent({ booking: { status: "accepted", scheduledDate: later }, by: "customer", policy, now }), 100);
  assert.equal(cancellationRefundPercent({ booking: { status: "accepted", scheduledDate: soon }, by: "customer", policy, now }), 50);
  assert.equal(cancellationRefundPercent({ booking: { status: "pending", scheduledDate: soon }, by: "customer", policy, now }), 100);
  assert.equal(cancellationRefundPercent({ booking: { status: "accepted", scheduledDate: soon }, by: "worker", policy, now }), 100);
});

test("service price comes from the worker's rate; missing rate is rejected", () => {
  assert.equal(computeServicePaise({ dailyWage: 800 }, "day", 3), 240000);
  assert.equal(computeServicePaise({ dailyWage: 800, hourlyWage: 150.5 }, "hour", 2), 30100);
  assert.throws(() => computeServicePaise({ dailyWage: 800 }, "hour", 1), /hourly rate/);
});

test("breakdown shows no hidden charges and explains who gets what", () => {
  const p = calculatePricing({ servicePaise: 100000, settings: base });
  const b = buildBreakdown(p, "Ramesh");
  assert.deepEqual(b.lines.map((l) => l.key), ["service", "total"]);
  assert.match(b.explanation, /Ramesh receives ₹900/);
  assert.match(b.explanation, /₹100/);
  assert.equal(formatRupees(123456), "₹1,234.56");
});

test("checkout signature: valid, tampered, wrong secret and malformed", () => {
  process.env.RAZORPAY_KEY_SECRET = "unit_secret";
  const sig = crypto.createHmac("sha256", "unit_secret").update("order_1|pay_1").digest("hex");
  assert.equal(verifyPaymentSignature("order_1", "pay_1", sig), true);
  assert.equal(verifyPaymentSignature("order_1", "pay_2", sig), false);
  assert.equal(verifyPaymentSignature("order_2", "pay_1", sig), false);
  assert.equal(verifyPaymentSignature("order_1", "pay_1", sig.slice(0, -1)), false);
  assert.equal(verifyPaymentSignature("order_1", "pay_1", undefined), false);
  assert.equal(verifyPaymentSignature("order_1", "pay_1", crypto.createHmac("sha256", "other").update("order_1|pay_1").digest("hex")), false);
});

test("webhook signature uses the raw body bytes", () => {
  const raw = Buffer.from('{"event":"payment.captured"}');
  const sig = crypto.createHmac("sha256", "whsec").update(raw).digest("hex");
  assert.equal(verifyWebhookSignature(raw, sig, "whsec"), true);
  assert.equal(verifyWebhookSignature(Buffer.from('{"event": "payment.captured"}'), sig, "whsec"), false); // re-serialised JSON must fail
  assert.equal(verifyWebhookSignature(raw, sig, "wrong"), false);
  assert.equal(verifyWebhookSignature(raw, sig, ""), false);
});

test("bank account encryption round-trips and is not plaintext", () => {
  process.env.PAYOUT_ENCRYPTION_KEY = "a-long-random-test-key-123456";
  const enc = encrypt("123456789012");
  assert.ok(!enc.includes("123456789012"));
  assert.equal(decrypt(enc), "123456789012");
});

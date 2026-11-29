// End-to-end tests of the payment system against a REAL MongoDB and the real Express app.
// Razorpay itself is replaced by FakeRazorpay (same SDK interface) so no network / real money is involved.
//   TEST_MONGO_URI=mongodb://127.0.0.1:27017/workerconnect_paytest npm test
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test_jwt_secret";
process.env.RATE_LIMIT_MAX = "1000000";
process.env.PAYMENT_RATE_LIMIT_MAX = "1000000";
process.env.RAZORPAY_KEY_ID = "rzp_test_FAKEKEY12345";
process.env.RAZORPAY_KEY_SECRET = "fake_key_secret_for_tests";
process.env.RAZORPAY_WEBHOOK_SECRET = "whsec_fake_for_tests";
process.env.PAYOUT_ENCRYPTION_KEY = "test-payout-encryption-key-123456";
process.env.PAYMENT_RECONCILER = "off";
process.env.CLIENT_URL = "*";
delete process.env.RAZORPAY_ROUTE_ENABLED;

import test, { before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import mongoose from "mongoose";

const MONGO = process.env.TEST_MONGO_URI || "mongodb://127.0.0.1:27018/workerconnect_paytest";
const { default: app } = await import("../app.js");
const { setRazorpayClientForTests } = await import("../utils/razorpay.js");
const { FakeRazorpay } = await import("./fakeRazorpay.js");
const { reconcilePayments } = await import("../utils/paymentService.js");
const M = Object.fromEntries(
  await Promise.all(["User", "Worker", "Booking", "Payment", "Payout", "Setting", "Notification", "WebhookEvent", "ActivityLog"].map(async (n) => [n, (await import(`../models/${n}.js`)).default]))
);

const fake = new FakeRazorpay({ keySecret: process.env.RAZORPAY_KEY_SECRET });
setRazorpayClientForTests(fake);

let server, base, admin;
let counter = 0;

before(async () => {
  await mongoose.connect(MONGO);
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.init())); // build unique indexes before any test
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}/api`;

  const mobile = "9000000001";
  await M.User.create({ fullName: "Test Admin", mobile, password: "AdminPass#1", role: "admin" });
  const r = await api("POST", "/admin/auth/login", { body: { mobile, password: "AdminPass#1" } });
  admin = r.token;
  assert.ok(admin, "admin login");
});
after(async () => { server?.close(); await mongoose.disconnect(); });
afterEach(async () => {
  await M.Setting.deleteMany({});
  fake.refundStatus = "processed"; fake.failRefund = false; fake.failTransfer = false; fake.transferStatus = "created";
  delete process.env.RAZORPAY_ROUTE_ENABLED;
});

/* --------------------------------- helpers --------------------------------- */
const api = async (method, path, { body, token, headers } = {}) => {
  const r = await fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  let j = {};
  try { j = await r.json(); } catch { /* empty */ }
  return { ...j, status: r.status, body: j }; // HTTP status wins over any "status" field in the JSON body
};
const mobile = () => `9${String(200000000 + ++counter)}`;
const dayOffset = (d) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);

const makeCustomer = async () => {
  const m = mobile();
  await M.User.create({ fullName: `Customer ${m}`, mobile: m, password: "secret12", role: "customer" });
  const r = await api("POST", "/auth/login", { body: { mobile: m, password: "secret12", userType: "customer" } });
  return { id: r.user._id, token: r.token };
};
const makeWorker = async (extra = {}) => {
  const m = mobile();
  const r = await api("POST", "/auth/register/worker", {
    body: { fullName: `Worker ${m}`, mobile: m, password: "secret12", occupation: "Electrician", experience: 3, dailyWage: 1000, address: "1 Test Road", district: "Mathura", state: "Uttar Pradesh", pincode: "281001", latitude: 27.49, longitude: 77.67 },
  });
  assert.equal(r.status, 201, `worker register: ${r.message}`);
  await M.Worker.updateOne({ _id: r.user._id }, { hourlyWage: 200, ...extra });
  return { id: r.user._id, token: r.token, mobile: m };
};
const book = async (c, w, { days = 10, quantity = 1, unit = "day" } = {}) => {
  const r = await api("POST", "/bookings", { token: c.token, body: { workerId: w.id, scheduledDate: dayOffset(days), address: "12 Test Street", description: "Test job", unit, quantity } });
  assert.equal(r.status, 201, `book: ${r.message}`);
  return r.booking._id;
};
const accept = (w, id) => api("PUT", `/bookings/${id}/status`, { token: w.token, body: { status: "accepted" } });
const order = async (c, bookingId) => {
  const r = await api("POST", "/payments/orders", { token: c.token, body: { bookingId } });
  assert.equal(r.status, 201, `order: ${r.message}`);
  return r.order;
};
const verify = (c, o, paymentId, signature) =>
  api("POST", "/payments/verify", { token: c.token, body: { razorpay_order_id: o.orderId, razorpay_payment_id: paymentId, razorpay_signature: signature ?? fake.sign(o.orderId, paymentId) } });
// Customer completes checkout successfully
const payOk = async (c, bookingId, opts = {}) => {
  const o = await order(c, bookingId);
  const pid = fake.simulatePayment(o.orderId, opts);
  const v = await verify(c, o, pid);
  return { o, pid, v };
};
// a fully paid + accepted booking
const paidBooking = async ({ days = 10, quantity = 1, accepted = true } = {}) => {
  const c = await makeCustomer(), w = await makeWorker();
  const id = await book(c, w, { days, quantity });
  if (accepted) assert.equal((await accept(w, id)).status, 200);
  const p = await payOk(c, id);
  assert.equal(p.v.status, 200, `pay: ${p.v.message}`);
  return { c, w, id, ...p };
};
const sendWebhook = async (event, payload, { id, secret = process.env.RAZORPAY_WEBHOOK_SECRET, signature } = {}) => {
  const raw = JSON.stringify({ entity: "event", event, payload, created_at: Math.floor(Date.now() / 1000) });
  const sig = signature ?? crypto.createHmac("sha256", secret).update(raw).digest("hex");
  const r = await fetch(`${base}/webhooks/razorpay`, { method: "POST", headers: { "Content-Type": "application/json", "x-razorpay-signature": sig, "x-razorpay-event-id": id || crypto.randomUUID() }, body: raw });
  const j = await r.json();
  return { ...j, status: r.status };
};
const capturedHook = (pid) => ({ payment: { entity: fake.store.payments.get(pid) } });
const refundHook = (rid) => ({ refund: { entity: fake.store.refunds.get(rid) } });
const db = {
  payment: (bookingId) => M.Payment.find({ booking: bookingId }).sort({ createdAt: 1 }),
  booking: (id) => M.Booking.findById(id),
  payout: (bookingId) => M.Payout.findOne({ booking: bookingId }),
};
const adminApi = (method, path, body) => api(method, path, { token: admin, body });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Notifications and most activity-log entries are written fire-and-forget, so assertions poll instead of racing the response
const eventually = async (fn, ms = 4000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) assert.fail("condition was not met in time");
    await sleep(25);
  }
};
const eventuallyEqual = async (fn, expected, ms = 4000) => {
  const end = Date.now() + ms;
  while ((await fn()) !== expected && Date.now() < end) await sleep(25);
  await sleep(150); // let any late duplicate show up before the final check
  assert.equal(await fn(), expected);
};
const lastRefundId = () => [...fake.store.refunds.keys()].pop();

/* ================================ pricing & orders ================================ */

test("price tampering: the client cannot set the booking price or the Razorpay amount", async () => {
  const c = await makeCustomer(), w = await makeWorker();
  const r = await api("POST", "/bookings", { token: c.token, body: { workerId: w.id, scheduledDate: dayOffset(5), address: "A", unit: "day", quantity: 2, estimatedAmount: 1, serviceAmountPaise: 1, totalPaise: 1 } });
  assert.equal(r.status, 201);
  assert.equal(r.booking.serviceAmountPaise, 200000); // 2 days x Rs 1000, from the worker's rate
  const o = await api("POST", "/payments/orders", { token: c.token, body: { bookingId: r.booking._id, amount: 100, amountPaise: 100, totalPaise: 100 } });
  assert.equal(o.status, 201);
  assert.equal(o.order.amountPaise, 200000);
  assert.equal(fake.store.orders.get(o.order.orderId).amount, 200000); // what Razorpay was asked to charge
  assert.equal(o.order.keyId, process.env.RAZORPAY_KEY_ID);
  assert.ok(!JSON.stringify(o).includes(process.env.RAZORPAY_KEY_SECRET), "secret must never be returned");
});

test("price preview matches the later order and shows an honest breakdown", async () => {
  const c = await makeCustomer(), w = await makeWorker();
  const pv = await api("GET", `/payments/preview?workerId=${w.id}&unit=day&quantity=2`);
  assert.equal(pv.status, 200);
  assert.equal(pv.pricing.totalPaise, 200000);
  assert.equal(pv.pricing.workerPayablePaise, 180000);
  assert.deepEqual(pv.lines.map((l) => l.key), ["service", "total"]);
  const id = await book(c, w, { quantity: 2 });
  const o = await order(c, id);
  assert.equal(o.amountPaise, pv.pricing.totalPaise);
  const hr = await api("GET", `/payments/preview?workerId=${w.id}&unit=hour&quantity=3`);
  assert.equal(hr.pricing.servicePaise, 60000);
});

test("order creation: ownership, role and booking-status checks", async () => {
  const c = await makeCustomer(), other = await makeCustomer(), w = await makeWorker();
  const id = await book(c, w);
  assert.equal((await api("POST", "/payments/orders", { body: { bookingId: id } })).status, 401);
  assert.equal((await api("POST", "/payments/orders", { token: w.token, body: { bookingId: id } })).status, 403);
  assert.equal((await api("POST", "/payments/orders", { token: other.token, body: { bookingId: id } })).status, 404, "someone else's booking");
  await api("PUT", `/bookings/${id}/status`, { token: c.token, body: { status: "cancelled" } });
  assert.equal((await api("POST", "/payments/orders", { token: c.token, body: { bookingId: id } })).status, 400, "cancelled booking");
});

test("customer closes checkout and comes back: the same order is reused, no duplicate payment records", async () => {
  const c = await makeCustomer(), w = await makeWorker();
  const id = await book(c, w);
  const before = fake.calls.orderCreate;
  const a = await order(c, id);
  const b = await order(c, id);
  assert.equal(a.orderId, b.orderId);
  assert.equal(fake.calls.orderCreate, before + 1);
  assert.equal((await db.payment(id)).length, 1);
  assert.equal((await db.booking(id)).paymentStatus, "pending");
});

/* ================================ verification ================================ */

test("invalid signature never marks a booking paid", async () => {
  const c = await makeCustomer(), w = await makeWorker();
  const id = await book(c, w);
  const o = await order(c, id);
  const pid = fake.simulatePayment(o.orderId); // money really moved at Razorpay...
  const bad = await verify(c, o, pid, "0".repeat(64)); // ...but the callback is forged
  assert.equal(bad.status, 400);
  assert.equal((await verify(c, o, pid, fake.sign(o.orderId, pid, "wrong-secret"))).status, 400);
  assert.equal((await verify(c, o, pid, "")).status, 400);
  assert.notEqual((await db.booking(id)).paymentStatus, "paid");
  assert.equal((await db.payment(id))[0].isPaid, false);
  await eventually(() => M.ActivityLog.exists({ action: "payment.signature_invalid" }));
});

test("successful payment: verified, recorded, payout record + notifications created, replay is idempotent", async () => {
  const c = await makeCustomer(), w = await makeWorker();
  const id = await book(c, w, { quantity: 2 });
  await accept(w, id);
  const o = await order(c, id);
  const pid = fake.simulatePayment(o.orderId, { method: "card" });
  const v = await verify(c, o, pid);
  assert.equal(v.status, 200);
  assert.equal(v.payment.status, "paid");

  const [p] = await db.payment(id);
  assert.equal(p.isPaid, true);
  assert.equal(p.razorpayPaymentId, pid);
  assert.equal(p.method, "card");
  assert.equal(p.amountPaise, 200000);
  assert.deepEqual([p.pricing.platformFeePaise, p.pricing.workerPayablePaise], [20000, 180000]);
  const b = await db.booking(id);
  assert.equal(b.paymentStatus, "paid");
  assert.equal(String(b.payment), String(p._id));
  const payout = await db.payout(id);
  assert.deepEqual([payout.status, payout.amountPaise], ["awaiting_completion", 180000]);
  await eventually(() => M.Notification.exists({ recipient: c.id, type: "payment" }));
  await eventually(() => M.Notification.exists({ recipient: w.id, type: "payment" }));

  // replay + two simultaneous verifies
  const replays = await Promise.all([verify(c, o, pid), verify(c, o, pid), verify(c, o, pid)]);
  replays.forEach((r) => assert.equal(r.status, 200));
  assert.equal(await M.Payout.countDocuments({ booking: id }), 1);
  await eventuallyEqual(() => M.Notification.countDocuments({ recipient: c.id, type: "payment", title: "Payment successful" }), 1);
});

test("payment amount mismatch is rejected even with a valid signature", async () => {
  const c = await makeCustomer(), w = await makeWorker();
  const id = await book(c, w);
  const o = await order(c, id);
  const pid = fake.simulatePayment(o.orderId, { amount: 100 }); // attacker paid Rs 1 against a Rs 1000 order
  const v = await verify(c, o, pid);
  assert.equal(v.status, 400);
  assert.equal((await db.payment(id))[0].isPaid, false);
  await eventually(() => M.ActivityLog.exists({ action: "payment.amount_mismatch" }));
});

test("a payment that belongs to a different order cannot be used to pay this one", async () => {
  const c = await makeCustomer(), w = await makeWorker();
  const idA = await book(c, w), idB = await book(c, w);
  const oA = await order(c, idA), oB = await order(c, idB);
  const payA = fake.simulatePayment(oA.orderId);
  const forged = await verify(c, oB, payA, fake.sign(oB.orderId, payA)); // signature is "valid" for the pair, but Razorpay says payA is for order A
  assert.equal(forged.status, 400);
  assert.equal((await db.booking(idB)).paymentStatus, "pending");
});

test("authorized (not yet captured) payments are captured by the backend for the server-known amount", async () => {
  const c = await makeCustomer(), w = await makeWorker();
  const id = await book(c, w);
  const o = await order(c, id);
  const pid = fake.simulatePayment(o.orderId, { status: "authorized" });
  const calls = fake.calls.capture;
  const v = await verify(c, o, pid);
  assert.equal(v.status, 200);
  assert.equal(fake.calls.capture, calls + 1);
  assert.equal((await db.booking(id)).paymentStatus, "paid");
});

test("failed payment is recorded, customer is told, and the same order can be retried successfully", async () => {
  const c = await makeCustomer(), w = await makeWorker();
  const id = await book(c, w);
  const o = await order(c, id);
  const bad = fake.simulatePayment(o.orderId, { status: "failed" });
  const v = await verify(c, o, bad);
  assert.equal(v.status, 202);
  assert.equal(v.status === 202 && (await db.payment(id))[0].status, "failed");
  assert.equal((await db.payment(id))[0].failureReason, "Payment failed: insufficient funds");
  assert.notEqual((await db.booking(id)).paymentStatus, "paid");
  await eventually(() => M.Notification.exists({ recipient: c.id, title: "Payment failed" }));

  const good = fake.simulatePayment(o.orderId); // retry inside the same Checkout
  assert.equal((await verify(c, o, good)).status, 200);
  assert.equal((await db.payment(id))[0].status, "paid");
});

test("browser closed / network timeout: /sync and webhooks still settle the payment from Razorpay's records", async () => {
  // A) customer paid but never reached our verify endpoint; app asks Razorpay on return
  const c = await makeCustomer(), w = await makeWorker();
  const id = await book(c, w);
  const o = await order(c, id);
  fake.simulatePayment(o.orderId);
  const s = await api("POST", "/payments/sync", { token: c.token, body: { razorpay_order_id: o.orderId } });
  assert.equal(s.status, 200);
  assert.equal(s.status && (await db.booking(id)).paymentStatus, "paid");
  const other = await makeCustomer();
  assert.equal((await api("POST", "/payments/sync", { token: other.token, body: { razorpay_order_id: o.orderId } })).status, 404);

  // B) pure webhook path (no browser involvement at all)
  const c2 = await makeCustomer(), w2 = await makeWorker();
  const id2 = await book(c2, w2);
  const o2 = await order(c2, id2);
  const pid = fake.simulatePayment(o2.orderId);
  const h = await sendWebhook("payment.captured", capturedHook(pid));
  assert.equal(h.status, 200);
  assert.equal((await db.booking(id2)).paymentStatus, "paid");
});

test("reconciler heals a payment whose callback and webhook were both lost, and expires abandoned orders", async () => {
  const c = await makeCustomer(), w = await makeWorker();
  const id = await book(c, w);
  const o = await order(c, id);
  fake.simulatePayment(o.orderId);
  await M.Payment.collection.updateOne({ razorpayOrderId: o.orderId }, { $set: { createdAt: new Date(Date.now() - 10 * 60000) } });

  const c2 = await makeCustomer(), w2 = await makeWorker();
  const id2 = await book(c2, w2);
  await order(c2, id2); // abandoned, no payment attempt
  await M.Payment.collection.updateOne({ booking: new mongoose.Types.ObjectId(id2) }, { $set: { createdAt: new Date(Date.now() - 26 * 3600000) } });

  const summary = await reconcilePayments();
  assert.ok(summary.synced >= 1);
  assert.equal((await db.booking(id)).paymentStatus, "paid");
  assert.equal((await db.payment(id2))[0].status, "failed");
  assert.equal((await db.payment(id2))[0].failureReason, "expired");
});

/* ================================ webhooks ================================ */

test("webhooks: bad signature rejected, duplicates ignored, out-of-order and foreign events are harmless", async () => {
  const c = await makeCustomer(), w = await makeWorker();
  const id = await book(c, w);
  const o = await order(c, id);
  const pid = fake.simulatePayment(o.orderId);
  const payload = capturedHook(pid);

  assert.equal((await sendWebhook("payment.captured", payload, { signature: "deadbeef" })).status, 400);
  assert.equal((await sendWebhook("payment.captured", payload, { secret: "wrong-secret" })).status, 400);
  assert.equal((await db.booking(id)).paymentStatus, "pending", "nothing changes on a bad signature");

  const eventId = "evt_" + crypto.randomUUID();
  assert.equal((await sendWebhook("payment.captured", payload, { id: eventId })).status, 200);
  const dup = await sendWebhook("payment.captured", payload, { id: eventId });
  assert.equal(dup.status, 200);
  assert.equal(dup.duplicate, true);
  assert.equal(await M.WebhookEvent.countDocuments({ eventId }), 1);

  assert.equal((await sendWebhook("order.paid", payload)).status, 200); // different event, same business fact
  assert.equal((await sendWebhook("payment.failed", payload)).status, 200); // stale "failed" arriving late
  assert.equal((await sendWebhook("payment.authorized", payload)).status, 200);
  assert.equal((await db.payment(id))[0].status, "paid");
  assert.equal(await M.Payout.countDocuments({ booking: id }), 1);
  await eventuallyEqual(() => M.Notification.countDocuments({ recipient: c.id, title: "Payment successful" }), 1);

  const foreign = { payment: { entity: { id: "pay_other", order_id: "order_not_ours", amount: 100, status: "captured" } } };
  assert.equal((await sendWebhook("payment.captured", foreign)).status, 200);
  assert.equal((await sendWebhook("subscription.charged", {})).status, 200);
});

/* ============================ duplicate payment prevention ============================ */

test("two successful payments for one booking: only one counts, the other is refunded automatically", async () => {
  const c = await makeCustomer(), w = await makeWorker();
  const id = await book(c, w);
  const A = await order(c, id);
  // admin changes the tax setting while checkout A is open => next order has a different amount, A is superseded
  assert.equal((await adminApi("PUT", "/admin/settings", { commission: { taxPercent: 18 } })).status, 200);
  const B = await order(c, id);
  assert.notEqual(A.orderId, B.orderId);
  assert.equal((await db.payment(id))[0].status, "failed");

  const payA = fake.simulatePayment(A.orderId);
  assert.equal((await verify(c, A, payA)).status, 200); // customer finishes the old checkout tab
  const refunds = fake.calls.refund;
  const payB = fake.simulatePayment(B.orderId);
  assert.equal((await verify(c, B, payB)).status, 200); // ...and also the new one

  const [pa, pb] = await db.payment(id);
  assert.equal(pa.isPaid, true);
  assert.equal(pb.isPaid, false);
  assert.equal(pb.isDuplicate, true);
  assert.equal(pb.status, "refunded");
  assert.equal(fake.calls.refund, refunds + 1);
  assert.equal(String((await db.booking(id)).payment), String(pa._id));
  assert.equal(await M.Payout.countDocuments({ booking: id }), 1);
  assert.equal((await db.payout(id)).status, "awaiting_completion", "refunding the duplicate must not touch the real payout");
});

/* ================================ commission ================================ */

test("commission snapshot: changing the rate later does not change historic payments", async () => {
  const first = await paidBooking();
  const p1 = (await db.payment(first.id))[0];
  assert.equal(p1.pricing.platformFeePercent, 10);
  assert.equal(p1.pricing.platformFeePaise, 10000);

  assert.equal((await adminApi("PUT", "/admin/settings", { commission: { commissionPercent: 20, fixedFeePaise: 500 } })).status, 200);

  const c = await makeCustomer(), w = await makeWorker();
  const id = await book(c, w);
  const o = await order(c, id);
  assert.equal(o.pricing.platformFeePercent, 20);
  assert.equal(o.pricing.platformFeePaise, 20500);
  assert.equal(o.pricing.workerPayablePaise, 100000 - 20500);

  const again = (await db.payment(first.id))[0];
  assert.equal(again.pricing.platformFeePaise, 10000);
  assert.equal((await db.payout(first.id)).amountPaise, 90000);
});

test("settings are validated and admin-only", async () => {
  assert.equal((await api("GET", "/admin/settings")).status, 401);
  const cust = await makeCustomer();
  assert.equal((await api("PUT", "/admin/settings", { token: cust.token, body: { commission: { commissionPercent: 1 } } })).status, 403);
  assert.equal((await adminApi("PUT", "/admin/settings", { commission: { commissionPercent: 80 } })).status, 400);
  assert.equal((await adminApi("PUT", "/admin/settings", { commission: { feeMode: "free_money" } })).status, 400);
  const ok = await adminApi("PUT", "/admin/settings", { commission: { commissionPercent: 12.5, feeMode: "add_to_customer" }, policy: { payoutHoldHours: 0 } });
  assert.equal(ok.status, 200);
  const g = await adminApi("GET", "/admin/settings");
  assert.equal(g.settings.commission.commissionPercent, 12.5);
  assert.equal(g.integration.configured, true);
  assert.ok(!JSON.stringify(g).includes(process.env.RAZORPAY_KEY_SECRET));
  assert.ok(!JSON.stringify(g).includes(process.env.RAZORPAY_WEBHOOK_SECRET));
  await eventually(() => M.ActivityLog.exists({ action: "admin.settings.update" }));
  // add_to_customer: customer pays on top of the service price, worker keeps 100%
  const c = await makeCustomer(), w = await makeWorker();
  const o = await order(c, await book(c, w));
  assert.equal(o.amountPaise, 112500);
  assert.equal(o.pricing.workerPayablePaise, 100000);
  assert.ok(o.lines.some((l) => l.key === "platform_fee"));
});

/* ================================ completion & payouts ================================ */

test("worker earnings and the manual payout workflow (approval + transaction reference)", async () => {
  const c = await makeCustomer(), w = await makeWorker();
  const id = await book(c, w, { quantity: 1 });
  await accept(w, id);

  const early = await api("PUT", `/bookings/${id}/status`, { token: w.token, body: { status: "completed" } });
  assert.equal(early.status, 400, "cannot complete an unpaid booking");

  await payOk(c, id);
  let earn = await api("GET", "/workers/me/earnings", { token: w.token });
  assert.equal(earn.summary.heldPaise, 90000);
  assert.equal(earn.summary.totalEarningsPaise, 0);

  assert.equal((await api("PUT", `/bookings/${id}/status`, { token: w.token, body: { status: "completed" } })).status, 200);
  const payout = await db.payout(id);
  assert.equal(payout.status, "pending");
  const hours = (payout.eligibleAt - Date.now()) / 3600000;
  assert.ok(hours > 23 && hours <= 24, `hold period applied (${hours}h)`);

  assert.equal((await adminApi("PUT", `/admin/payouts/${payout._id}/approve`)).status, 409, "not eligible during the hold period");
  await M.Payout.updateOne({ _id: payout._id }, { eligibleAt: new Date(Date.now() - 1000) });
  assert.equal((await adminApi("PUT", `/admin/payouts/${payout._id}/mark-paid`, { reference: "UTR123456" })).status, 409, "must be approved first");
  assert.equal((await adminApi("PUT", `/admin/payouts/${payout._id}/approve`)).status, 200);
  assert.equal((await adminApi("PUT", `/admin/payouts/${payout._id}/mark-paid`, { reference: "" })).status, 400, "reference required");
  const paid = await adminApi("PUT", `/admin/payouts/${payout._id}/mark-paid`, { reference: "UTR123456789", method: "upi" });
  assert.equal(paid.status, 200);
  assert.equal(paid.payout.status, "paid");
  assert.equal(paid.payout.paidAmountPaise, 90000);
  assert.equal((await adminApi("PUT", `/admin/payouts/${payout._id}/mark-paid`, { reference: "UTR999999" })).status, 409, "no double payout");
  assert.equal((await adminApi("PUT", `/admin/payouts/${payout._id}/approve`)).status, 409);

  earn = await api("GET", "/workers/me/earnings", { token: w.token });
  assert.deepEqual(
    [earn.summary.completedJobs, earn.summary.totalServiceValuePaise, earn.summary.platformCommissionPaise, earn.summary.totalEarningsPaise, earn.summary.pendingPayoutPaise, earn.summary.paidOutPaise],
    [1, 100000, 10000, 90000, 0, 90000]
  );
  assert.equal(earn.history[0].reference, "UTR123456789");
  await eventually(() => M.Notification.exists({ recipient: w.id, type: "payout", title: "Payout sent" }));
  assert.equal((await api("GET", "/workers/me/earnings", { token: c.token })).status, 403);
});

test("with 'require payment before completion' switched off, an unpaid job can complete but earns no commission record", async () => {
  await adminApi("PUT", "/admin/settings", { policy: { requirePaymentBeforeCompletion: false } });
  const c = await makeCustomer(), w = await makeWorker();
  const id = await book(c, w);
  await accept(w, id);
  assert.equal((await api("PUT", `/bookings/${id}/status`, { token: w.token, body: { status: "completed" } })).status, 200);
  assert.equal(await M.Payout.countDocuments({ booking: id }), 0);
});

/* ================================ cancellation & refunds ================================ */

test("customer cancels a paid booking well in advance: full refund via Razorpay, payout cancelled", async () => {
  const { c, w, id } = await paidBooking({ days: 10 });
  const pv = await api("GET", `/bookings/${id}/cancellation-preview`, { token: c.token });
  assert.deepEqual([pv.preview.percent, pv.preview.refundPaise], [100, 100000]);

  const calls = fake.calls.refund;
  const r = await api("PUT", `/bookings/${id}/status`, { token: c.token, body: { status: "cancelled" } });
  assert.equal(r.status, 200);
  assert.equal(r.refundPercent, 100);
  assert.equal(fake.calls.refund, calls + 1);
  const [p] = await db.payment(id);
  assert.deepEqual([p.status, p.refundedPaise, p.refunds.length, p.refunds[0].status], ["refunded", 100000, 1, "processed"]);
  assert.ok(p.refunds[0].razorpayRefundId.startsWith("rfnd_"));
  assert.equal((await db.booking(id)).paymentStatus, "refunded");
  assert.equal((await db.payout(id)).status, "cancelled");
  await eventually(() => M.Notification.exists({ recipient: c.id, type: "refund" }));
  await eventually(() => M.Notification.exists({ recipient: w.id, title: "Booking cancelled" }));
});

test("late customer cancellation refunds 50%; the worker keeps their share of the retained half", async () => {
  const { c, id } = await paidBooking({ days: 0 }); // job is today => inside the 24h window
  const r = await api("PUT", `/bookings/${id}/status`, { token: c.token, body: { status: "cancelled" } });
  assert.equal(r.refundPercent, 50);
  const [p] = await db.payment(id);
  assert.deepEqual([p.status, p.refundedPaise], ["partially_refunded", 50000]);
  assert.equal((await db.booking(id)).paymentStatus, "partially_refunded");
  const payout = await db.payout(id);
  assert.deepEqual([payout.status, payout.amountPaise, payout.platformFeePaise], ["pending", 45000, 5000]);
  assert.ok(payout.eligibleAt);
});

test("worker cancellations and pending-booking cancellations always refund 100%", async () => {
  const a = await paidBooking({ days: 0 });
  const r1 = await api("PUT", `/bookings/${a.id}/status`, { token: a.w.token, body: { status: "cancelled", reason: "sick" } });
  assert.equal(r1.refundPercent, 100);
  assert.equal((await db.payment(a.id))[0].status, "refunded");

  const b = await paidBooking({ days: 0, accepted: false }); // paid but worker hasn't accepted yet
  const r2 = await api("PUT", `/bookings/${b.id}/status`, { token: b.c.token, body: { status: "cancelled" } });
  assert.equal(r2.refundPercent, 100);
  assert.equal((await db.payment(b.id))[0].status, "refunded");
});

test("refund is only 'refunded' after Razorpay says processed; webhooks (even repeated) never double count", async () => {
  fake.refundStatus = "pending";
  const { c, id } = await paidBooking();
  await api("PUT", `/bookings/${id}/status`, { token: c.token, body: { status: "cancelled" } });
  let [p] = await db.payment(id);
  assert.deepEqual([p.status, p.refundedPaise, p.refunds[0].status], ["refund_pending", 0, "pending"]);
  assert.equal((await db.booking(id)).paymentStatus, "refund_pending");

  const rid = lastRefundId();
  fake.setRefundStatus(rid, "processed");
  assert.equal((await sendWebhook("refund.processed", refundHook(rid))).status, 200);
  assert.equal((await sendWebhook("refund.processed", refundHook(rid))).status, 200); // new event id, same refund
  assert.equal((await sendWebhook("refund.created", refundHook(rid))).status, 200); // late "created" must not regress it
  [p] = await db.payment(id);
  assert.deepEqual([p.status, p.refundedPaise, p.refunds.length, p.refunds[0].status], ["refunded", 100000, 1, "processed"]);
  await eventuallyEqual(() => M.Notification.countDocuments({ recipient: c.id, title: "Refund processed" }), 1);
});

test("if Razorpay is down at cancellation the booking still cancels, the failure is recorded and the reconciler retries", async () => {
  fake.failRefund = true;
  const { c, id } = await paidBooking();
  const r = await api("PUT", `/bookings/${id}/status`, { token: c.token, body: { status: "cancelled" } });
  assert.equal(r.status, 200);
  assert.ok(r.refund.error);
  const [p] = await db.payment(id);
  assert.deepEqual([p.status, p.refundReservedPaise, p.refunds[0].status], ["paid", 0, "failed"]);

  fake.failRefund = false;
  const s = await reconcilePayments();
  assert.ok(s.refundsRetried >= 1);
  assert.equal((await db.payment(id))[0].status, "refunded");
});

test("customer pays on a checkout that was open while the booking got cancelled: automatically refunded in full", async () => {
  const c = await makeCustomer(), w = await makeWorker();
  const id = await book(c, w);
  const o = await order(c, id);
  await api("PUT", `/bookings/${id}/status`, { token: c.token, body: { status: "cancelled" } });
  const pid = fake.simulatePayment(o.orderId);
  assert.equal((await verify(c, o, pid)).status, 200);
  const [p] = await db.payment(id);
  assert.equal(p.status, "refunded");
  assert.equal((await db.payout(id)).status, "cancelled");
});

test("admin refunds: amount is capped, partial then remaining, and concurrent requests cannot over-refund", async () => {
  const { id } = await paidBooking();
  const [p] = await db.payment(id);
  assert.equal((await adminApi("POST", `/admin/payments/${p._id}/refund`, { amountPaise: 30000 })).status, 400, "reason required");
  assert.equal((await adminApi("POST", `/admin/payments/${p._id}/refund`, { amountPaise: 999999, reason: "too much" })).status, 409);
  assert.equal((await adminApi("POST", `/admin/payments/${p._id}/refund`, { amountPaise: -5, reason: "negative" })).status, 400);

  const part = await adminApi("POST", `/admin/payments/${p._id}/refund`, { amountPaise: 30000, reason: "goodwill" });
  assert.equal(part.status, 200);
  assert.equal((await db.payment(id))[0].status, "partially_refunded");
  assert.equal((await db.payout(id)).amountPaise, 63000, "worker share shrinks proportionally (90000 x 70%)");

  const calls = fake.calls.refund;
  const race = await Promise.all([
    adminApi("POST", `/admin/payments/${p._id}/refund`, { reason: "full remaining A" }),
    adminApi("POST", `/admin/payments/${p._id}/refund`, { reason: "full remaining B" }),
    adminApi("POST", `/admin/payments/${p._id}/refund`, { reason: "full remaining C" }),
  ]);
  assert.deepEqual(race.map((r) => r.status).sort(), [200, 409, 409]);
  assert.equal(fake.calls.refund, calls + 1);
  const [after] = await db.payment(id);
  assert.deepEqual([after.status, after.refundedPaise, after.refundReservedPaise], ["refunded", 100000, 100000]);
});

test("a refund created directly in the Razorpay dashboard is picked up via webhook", async () => {
  const { id, pid } = await paidBooking();
  const rid = "rfnd_EXTERNAL1";
  fake.store.refunds.set(rid, { id: rid, entity: "refund", payment_id: pid, amount: 100000, status: "processed", notes: {} });
  assert.equal((await sendWebhook("refund.processed", refundHook(rid))).status, 200);
  const [p] = await db.payment(id);
  assert.deepEqual([p.status, p.refunds[0].initiatedBy], ["refunded", "external"]);
  assert.equal((await db.payout(id)).status, "cancelled");
});

test("refund is blocked once the worker payout has been sent", async () => {
  const { c, w, id } = await paidBooking();
  await api("PUT", `/bookings/${id}/status`, { token: w.token, body: { status: "completed" } });
  const payout = await db.payout(id);
  await M.Payout.updateOne({ _id: payout._id }, { eligibleAt: new Date(Date.now() - 1000) });
  await adminApi("PUT", `/admin/payouts/${payout._id}/approve`);
  await adminApi("PUT", `/admin/payouts/${payout._id}/mark-paid`, { reference: "UTR55555555" });
  const [p] = await db.payment(id);
  assert.equal((await adminApi("POST", `/admin/payments/${p._id}/refund`, { reason: "dispute" })).status, 409);
  assert.equal((await api("PUT", `/bookings/${id}/status`, { token: c.token, body: { status: "cancelled" } })).status, 400, "completed bookings cannot be cancelled");
});

/* ================================ Razorpay Route ================================ */

test("Route transfers: disabled by default; when enabled they are duplicate-safe and tracked through webhooks", async () => {
  const { w, id } = await paidBooking();
  await api("PUT", `/bookings/${id}/status`, { token: w.token, body: { status: "completed" } });
  const payout = await db.payout(id);
  await M.Payout.updateOne({ _id: payout._id }, { eligibleAt: new Date(Date.now() - 1000) });
  await adminApi("PUT", `/admin/payouts/${payout._id}/approve`);

  assert.equal((await adminApi("POST", `/admin/payouts/${payout._id}/transfer`)).status, 400, "Route not enabled");

  process.env.RAZORPAY_ROUTE_ENABLED = "true";
  assert.equal((await adminApi("PUT", `/admin/workers/${w.id}/linked-account`, { accountId: "not-valid" })).status, 400);
  const noAcc = await adminApi("POST", `/admin/payouts/${payout._id}/transfer`);
  assert.equal(noAcc.status, 400, "worker has no linked account");
  assert.equal((await db.payout(id)).status, "failed");

  assert.equal((await adminApi("PUT", `/admin/workers/${w.id}/linked-account`, { accountId: "acc_TESTACCOUNT123" })).status, 200);
  fake.failTransfer = true;
  assert.equal((await adminApi("POST", `/admin/payouts/${payout._id}/transfer`)).status, 502);
  assert.equal((await db.payout(id)).status, "failed");

  fake.failTransfer = false;
  const calls = fake.calls.transfer;
  const ok = await adminApi("POST", `/admin/payouts/${payout._id}/transfer`);
  assert.equal(ok.status, 200);
  assert.equal(ok.payout.status, "processing");
  const again = await Promise.all([adminApi("POST", `/admin/payouts/${payout._id}/transfer`), adminApi("POST", `/admin/payouts/${payout._id}/transfer`)]);
  again.forEach((r) => assert.equal(r.status, 409, "no duplicate transfer while processing"));
  assert.equal(fake.calls.transfer, calls + 1);

  const tid = (await db.payout(id)).transferId;
  assert.ok(tid.startsWith("trf_"));
  assert.equal((await adminApi("POST", `/admin/payments/${(await db.payment(id))[0]._id}/refund`, { reason: "dispute" })).status, 409, "refund blocked while transfer in flight");

  fake.setTransferStatus(tid, "processed");
  const hook = { transfer: { entity: fake.store.transfers.get(tid) } };
  assert.equal((await sendWebhook("transfer.processed", hook)).status, 200);
  assert.equal((await sendWebhook("transfer.processed", hook)).status, 200);
  const done = await db.payout(id);
  assert.deepEqual([done.status, done.mode, done.paidAmountPaise, done.reference], ["paid", "route", 90000, tid]);
  await eventuallyEqual(() => M.Notification.countDocuments({ recipient: w.id, title: "Payout sent" }), 1);
});

test("Route transfer.failed webhook marks the payout failed so it can be retried", async () => {
  process.env.RAZORPAY_ROUTE_ENABLED = "true";
  const { w, id } = await paidBooking();
  await api("PUT", `/bookings/${id}/status`, { token: w.token, body: { status: "completed" } });
  const payout = await db.payout(id);
  await M.Payout.updateOne({ _id: payout._id }, { eligibleAt: new Date(Date.now() - 1000) });
  await adminApi("PUT", `/admin/payouts/${payout._id}/approve`);
  await adminApi("PUT", `/admin/workers/${w.id}/linked-account`, { accountId: "acc_TESTACCOUNT456" });
  assert.equal((await adminApi("POST", `/admin/payouts/${payout._id}/transfer`)).status, 200);
  const tid = (await db.payout(id)).transferId;
  fake.setTransferStatus(tid, "failed");
  await sendWebhook("transfer.failed", { transfer: { entity: fake.store.transfers.get(tid) } });
  assert.equal((await db.payout(id)).status, "failed");
});

/* ================================ security & privacy ================================ */

test("payout details: validated, bank number encrypted at rest, masked for the worker, revealed (audited) only to admins", async () => {
  const w = await makeWorker(), c = await makeCustomer();
  const put = (body) => api("PUT", "/workers/me/payout-details", { token: w.token, body });
  assert.equal((await put({ method: "upi", upiId: "not a upi" })).status, 400);
  assert.equal((await put({ method: "bank", accountHolderName: "A B", bankAccountNumber: "12", ifsc: "BAD" })).status, 400);
  assert.equal((await api("PUT", "/workers/me/payout-details", { token: c.token, body: { method: "upi", upiId: "x@okaxis" } })).status, 403);
  assert.equal((await put({ method: "bank", accountHolderName: "Ramesh Kumar", bankAccountNumber: "123456789012", ifsc: "sbin0001234" })).status, 200);

  const raw = await M.Worker.findById(w.id).select("+payoutDetails");
  assert.ok(!JSON.stringify(raw.payoutDetails).includes("123456789012"), "plaintext account number must not be stored");
  const mine = await api("GET", "/workers/me/payout-details", { token: w.token });
  assert.deepEqual([mine.details.bankAccountLast4, mine.details.ifsc], ["9012", "SBIN0001234"]);
  assert.ok(!JSON.stringify(mine).includes("123456789012"));

  // reveal through a payout record
  const cust = await makeCustomer();
  const id = await book(cust, w);
  await accept(w, id);
  await payOk(cust, id);
  const payout = await db.payout(id);
  assert.equal((await api("GET", `/admin/payouts/${payout._id}/destination`, { token: w.token })).status, 403);
  const rev = await adminApi("GET", `/admin/payouts/${payout._id}/destination`);
  assert.equal(rev.destination.bankAccountNumber, "123456789012");
  await eventually(() => M.ActivityLog.exists({ action: "admin.payout.view_destination" }));
});

test("private payout fields never leak through public worker endpoints or the geo search aggregate", async () => {
  const w = await makeWorker();
  await api("PUT", "/workers/me/payout-details", { token: w.token, body: { method: "upi", upiId: "secret.upi@okaxis" } });
  await adminApi("PUT", `/admin/workers/${w.id}/linked-account`, { accountId: "acc_PRIVATE12345" });
  const single = JSON.stringify(await api("GET", `/workers/${w.id}`));
  const search = JSON.stringify(await api("GET", "/workers?lat=27.49&lng=77.67&radius=50&limit=50"));
  const plain = JSON.stringify(await api("GET", "/workers?limit=50"));
  for (const body of [single, search, plain]) {
    assert.ok(!body.includes("secret.upi@okaxis"), "UPI id leaked");
    assert.ok(!body.includes("acc_PRIVATE12345"), "linked account leaked");
    assert.ok(!body.includes("$2a$") && !body.includes("$2b$"), "password hash leaked");
  }
  assert.ok(search.includes(w.mobile) || search.includes("Worker"), "search actually returned workers");
});

test("every admin payment endpoint requires an admin token", async () => {
  const cust = await makeCustomer();
  for (const [m, p] of [["GET", "/admin/payments/summary"], ["GET", "/admin/payments"], ["GET", "/admin/payouts"], ["POST", "/admin/payments/reconcile"], ["GET", "/admin/settings"]]) {
    assert.equal((await api(m, p)).status, 401, `${m} ${p} anonymous`);
    assert.equal((await api(m, p, { token: cust.token })).status, 403, `${m} ${p} customer`);
  }
});

test("webhook endpoint is not usable without the secret configured", async () => {
  const saved = process.env.RAZORPAY_WEBHOOK_SECRET;
  delete process.env.RAZORPAY_WEBHOOK_SECRET;
  const r = await sendWebhook("payment.captured", {}, { secret: "anything" });
  process.env.RAZORPAY_WEBHOOK_SECRET = saved;
  assert.equal(r.status, 503);
});

/* ================================ admin revenue dashboard ================================ */

test("admin revenue figures equal an independent recomputation from MongoDB; filters work", async () => {
  const sum = await adminApi("GET", "/admin/payments/summary");
  assert.equal(sum.status, 200);
  const s = sum.summary;

  const all = await M.Payment.find().lean();
  const paid = all.filter((p) => p.isPaid && !p.isDuplicate);
  const exp = { volume: 0, refunded: 0, commission: 0 };
  for (const p of paid) {
    exp.volume += p.amountPaise;
    exp.refunded += p.refundedPaise;
    exp.commission += p.pricing.platformFeePaise * ((p.amountPaise - p.refundedPaise) / p.amountPaise);
  }
  assert.ok(paid.length >= 10, "enough data to be meaningful");
  assert.equal(s.payments.successful, paid.length);
  assert.equal(s.volumePaise, exp.volume);
  assert.equal(s.refundedPaise, exp.refunded);
  assert.equal(s.netVolumePaise, exp.volume - exp.refunded);
  assert.ok(Math.abs(s.commissionPaise - exp.commission) <= 1, `commission ${s.commissionPaise} vs ${exp.commission}`);
  assert.equal(s.payments.failed, all.filter((p) => p.status === "failed").length);
  assert.equal(s.payments.duplicates, all.filter((p) => p.isDuplicate).length);

  const payouts = await M.Payout.find().lean();
  assert.equal(s.payouts.paidPaise, payouts.filter((p) => p.status === "paid").reduce((n, p) => n + p.paidAmountPaise, 0));
  assert.equal(s.payouts.pendingPaise, payouts.filter((p) => ["pending", "approved", "processing", "failed"].includes(p.status)).reduce((n, p) => n + p.amountPaise, 0));

  // listing + filters
  const list = await adminApi("GET", "/admin/payments?limit=100");
  assert.equal(list.total, all.length);
  assert.equal((await adminApi("GET", "/admin/payments?status=refunded")).total, all.filter((p) => p.status === "refunded").length);
  assert.equal((await adminApi("GET", "/admin/payments?status=duplicate")).total, all.filter((p) => p.isDuplicate).length);
  const one = paid[0];
  assert.equal((await adminApi("GET", `/admin/payments?booking=${one.booking}`)).total, all.filter((p) => String(p.booking) === String(one.booking)).length);
  assert.equal((await adminApi("GET", `/admin/payments?booking=${one.razorpayPaymentId}`)).total, 1);
  const wk = await M.Worker.findById(one.worker);
  assert.ok((await adminApi("GET", `/admin/payments?worker=${encodeURIComponent(wk.fullName)}`)).total >= 1);
  assert.equal((await adminApi("GET", `/admin/payments?from=${new Date(Date.now() + 86400000).toISOString()}`)).total, 0);
  assert.equal((await adminApi("GET", "/admin/payments?booking=nonsense")).total, 0);

  const detail = await adminApi("GET", `/admin/payments/${one._id}`);
  assert.equal(detail.payment.razorpayOrderId, one.razorpayOrderId);
  assert.ok(detail.payout);
  const trend = await adminApi("GET", "/admin/payments/summary?range=7d");
  assert.equal(trend.trend.data.length, 7);
  assert.equal(trend.trend.data.reduce((n, d) => n + d.volumePaise, 0), exp.volume);

  const st = await adminApi("GET", "/admin/stats");
  assert.equal(st.stats.revenue.volumePaise, exp.volume);
  const pl = await adminApi("GET", "/admin/payouts?status=paid");
  assert.equal(pl.total, payouts.filter((p) => p.status === "paid").length);
});

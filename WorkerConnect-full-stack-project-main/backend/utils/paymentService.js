import mongoose from "mongoose";
import Booking from "../models/Booking.js";
import Payment from "../models/Payment.js";
import Payout from "../models/Payout.js";
import Worker from "../models/Worker.js";
import { ApiError } from "./ApiError.js";
import { getSettings } from "./settings.js";
import { logActivity } from "./activityLog.js";
import { notify } from "./notify.js";
import {
  getRazorpay, publicKeyId, verifyPaymentSignature, rzpMessage, isRouteEnabled,
} from "./razorpay.js";
import {
  calculatePricing, computeServicePaise, bookingServicePaise, buildBreakdown, netSettlement, cancellationRefundPercent, formatRupees, MIN_ORDER_PAISE,
} from "./pricing.js";

export const PAID_FAMILY = ["paid", "refund_pending", "partially_refunded", "refunded"];
const log = (action, message, extra = {}) => logActivity({ actorType: "system", action, message, ...extra });

/* ------------------------------------------------------------------ */
/* Quotes & orders                                                     */
/* ------------------------------------------------------------------ */

// Price preview for a worker (before a booking exists). The customer sees exactly what the backend will charge.
export const previewPrice = async (worker, unit, quantity) => {
  const settings = await getSettings();
  const servicePaise = computeServicePaise(worker, unit, quantity);
  const pricing = calculatePricing({ servicePaise, settings });
  return { pricing, ...buildBreakdown(pricing, worker.fullName) };
};

const loadPayableBooking = async (bookingId, customerId) => {
  if (!mongoose.Types.ObjectId.isValid(bookingId)) throw new ApiError(404, "Booking not found");
  const booking = await Booking.findById(bookingId);
  // ownership check: a customer can only pay for their own booking
  if (!booking || String(booking.customer) !== String(customerId)) throw new ApiError(404, "Booking not found");
  if (!["pending", "accepted"].includes(booking.status)) throw new ApiError(400, "Only active bookings can be paid");
  if (PAID_FAMILY.includes(booking.paymentStatus)) throw new ApiError(409, "This booking is already paid");
  const worker = await Worker.findById(booking.worker);
  if (!worker || worker.isSuspended) throw new ApiError(400, "This worker is no longer available");
  return { booking, worker };
};

export const quoteBooking = async ({ bookingId, customerId }) => {
  const { booking, worker } = await loadPayableBooking(bookingId, customerId);
  const settings = await getSettings();
  const pricing = calculatePricing({ servicePaise: bookingServicePaise(booking, worker), settings });
  if (pricing.totalPaise < MIN_ORDER_PAISE) throw new ApiError(400, "Amount is below the minimum payable amount");
  return { booking, worker, pricing, ...buildBreakdown(pricing, worker.fullName) };
};

const orderPayload = (payment, worker, booking) => ({
  paymentId: payment._id,
  orderId: payment.razorpayOrderId,
  amountPaise: payment.amountPaise,
  currency: payment.currency,
  keyId: publicKeyId(), // public key id only - the secret never leaves the server
  bookingId: booking._id,
  pricing: payment.pricing,
  ...buildBreakdown(payment.pricing, worker.fullName),
});

// The ONLY place a Razorpay order is created - always on the server, with a server-calculated amount.
export const createOrder = async ({ bookingId, customerId }) => {
  const { booking, worker, pricing } = await quoteBooking({ bookingId, customerId });
  const rz = getRazorpay();

  // Re-use a still-valid open order with identical amounts instead of creating duplicates
  const open = await Payment.findOne({ booking: booking._id, isPaid: false, status: { $in: ["created", "pending"] } }).sort({ createdAt: -1 });
  if (open) {
    const fresh = Date.now() - open.createdAt.getTime() < 23 * 3600 * 1000;
    if (fresh && open.amountPaise === pricing.totalPaise && open.pricing.workerPayablePaise === pricing.workerPayablePaise) {
      return orderPayload(open, worker, booking);
    }
    await Payment.updateOne({ _id: open._id, isPaid: false }, { $set: { status: "failed", failureReason: "superseded_by_new_order" } });
  }

  let order;
  try {
    order = await rz.orders.create({
      amount: pricing.totalPaise,
      currency: "INR",
      receipt: `bk_${booking._id}_${Date.now().toString(36)}`.slice(0, 40),
      notes: { bookingId: String(booking._id), customerId: String(customerId), app: "workerconnect" },
    });
  } catch (err) {
    throw new ApiError(502, `Could not start payment: ${rzpMessage(err)}`);
  }
  if (order.amount !== pricing.totalPaise) throw new ApiError(502, "Payment provider returned an unexpected amount");

  const payment = await Payment.create({
    booking: booking._id, customer: customerId, worker: worker._id,
    razorpayOrderId: order.id, amountPaise: pricing.totalPaise, currency: "INR", status: "created", pricing,
  });
  // Freeze the commission snapshot on the booking (only while still unpaid)
  await Booking.updateOne({ _id: booking._id, paymentStatus: { $in: ["unpaid", "pending"] } }, { $set: { paymentStatus: "pending", pricing } });

  log("payment.order_created", `Razorpay order created for ${formatRupees(pricing.totalPaise)}`, { entityType: "payment", entityId: payment._id });
  return orderPayload(payment, worker, booking);
};

/* ------------------------------------------------------------------ */
/* Payout record + downstream state (idempotent)                       */
/* ------------------------------------------------------------------ */

const ensurePayout = async (payment, booking) => {
  const settings = await getSettings();
  const completed = booking.status === "completed";
  const status = completed ? "pending" : booking.status === "cancelled" ? "cancelled" : "awaiting_completion";
  const completedAt = booking.completedAt || null;
  try {
    await Payout.updateOne(
      { booking: booking._id },
      {
        $setOnInsert: {
          booking: booking._id, worker: payment.worker, customer: payment.customer, payment: payment._id, status,
          servicePaise: payment.pricing.servicePaise, platformFeePaise: payment.pricing.platformFeePaise,
          deductedFromWorkerPaise: payment.pricing.feeMode === "deduct_from_worker" ? payment.pricing.platformFeePaise : 0,
          amountPaise: payment.pricing.workerPayablePaise, completedAt,
          eligibleAt: completed && completedAt ? new Date(completedAt.getTime() + settings.policy.payoutHoldHours * 3600000) : null,
          mode: isRouteEnabled() ? "route" : "manual",
        },
      },
      { upsert: true }
    );
  } catch (e) {
    if (e.code !== 11000) throw e; // concurrent upsert: the payout already exists
  }
};

const ensureDownstream = async (payment) => {
  const updated = await Booking.findOneAndUpdate(
    { _id: payment.booking, paymentStatus: { $in: ["unpaid", "pending"] } },
    { $set: { paymentStatus: "paid", paidAt: payment.paidAt, payment: payment._id, pricing: payment.pricing } },
    { new: true }
  );
  const booking = updated || (await Booking.findById(payment.booking));
  if (!booking) return { first: false, booking: null };
  await ensurePayout(payment, booking);
  return { first: !!updated, booking };
};

// Marks a payment as paid. Safe to call any number of times, from verify / webhook / reconciler in any order.
export const finalizePaid = async (paymentId, rp) => {
  const now = new Date();
  let payment;
  try {
    payment = await Payment.findOneAndUpdate(
      { _id: paymentId, isPaid: false, isDuplicate: { $ne: true }, status: { $in: ["created", "pending", "failed"] } },
      { $set: { status: "paid", isPaid: true, razorpayPaymentId: rp.id, method: rp.method || "", paidAt: now, failureCode: "", failureReason: "" } },
      { new: true }
    );
  } catch (e) {
    if (e.code !== 11000) throw e;
    // The booking already has a verified payment => this is a second (duplicate) charge. Record it and refund it.
    const dup = await Payment.findOneAndUpdate(
      { _id: paymentId, isPaid: false, isDuplicate: { $ne: true } },
      { $set: { status: "paid", isDuplicate: true, razorpayPaymentId: rp.id, method: rp.method || "", paidAt: now } },
      { new: true }
    );
    if (dup) {
      log("payment.duplicate", `Duplicate payment ${rp.id} for an already-paid booking - refunding`, { entityType: "payment", entityId: dup._id });
      await initiateRefund({ payment: dup, reason: "Duplicate payment for an already paid booking", initiatedBy: "system" }).catch((err) =>
        log("refund.failed_initiation", `Auto-refund of duplicate payment failed: ${err.message}`, { entityType: "payment", entityId: dup._id })
      );
      notify(dup.customer, "customer", { type: "payment", title: "Duplicate payment refunded", message: `A second payment of ${formatRupees(dup.amountPaise)} was automatically refunded.` });
    }
    return { payment: dup || (await Payment.findById(paymentId)), duplicate: true };
  }

  if (!payment) {
    // Already finalised earlier (or never eligible). Make sure downstream records exist, then return.
    const existing = await Payment.findById(paymentId);
    if (existing?.isPaid) await ensureDownstream(existing);
    return { payment: existing, alreadyProcessed: true };
  }

  const { first, booking } = await ensureDownstream(payment);
  if (first) {
    notify(payment.customer, "customer", { type: "payment", title: "Payment successful", message: `We received ${formatRupees(payment.amountPaise)} for your booking.`, link: "/my-bookings" });
    notify(payment.worker, "worker", { type: "payment", title: "Customer has paid", message: `${formatRupees(payment.pricing.workerPayablePaise)} will be added to your earnings once the job is completed.`, link: "/worker/dashboard" });
    log("payment.paid", `Payment of ${formatRupees(payment.amountPaise)} verified`, { entityType: "payment", entityId: payment._id, meta: { razorpayPaymentId: rp.id } });
    if (booking?.status === "cancelled") {
      // Customer paid on an already-open checkout after cancelling => refund in full
      await initiateRefund({ payment, reason: "Booking was cancelled before the payment completed", initiatedBy: "system" }).catch((err) =>
        log("refund.failed_initiation", `Auto-refund failed: ${err.message}`, { entityType: "payment", entityId: payment._id })
      );
    }
  }
  return { payment, alreadyProcessed: !first };
};

export const markPaymentFailed = async (payment, rp, fallbackReason = "") => {
  const update = { status: "failed", failureCode: rp?.error_code || "", failureReason: rp?.error_description || fallbackReason };
  let updated = await Payment.findOneAndUpdate({ _id: payment._id, isPaid: false, status: { $in: ["created", "pending"] } }, { $set: update, $inc: { attempts: 1 } }, { new: true });
  if (updated) {
    notify(payment.customer, "customer", { type: "payment", title: "Payment failed", message: "Your payment did not go through. You can try again from My Bookings.", link: "/my-bookings" });
    log("payment.failed", `Payment failed: ${update.failureReason || "unknown reason"}`, { entityType: "payment", entityId: payment._id });
  } else {
    updated = await Payment.findOneAndUpdate({ _id: payment._id, isPaid: false, status: "failed" }, { $set: update }, { new: true });
  }
  return updated;
};

// Ask Razorpay for the truth about a payment id and move our records accordingly.
export const reconcileWithRazorpay = async (payment, razorpayPaymentId) => {
  const rz = getRazorpay();
  let rp;
  try {
    rp = await rz.payments.fetch(razorpayPaymentId);
  } catch (err) {
    throw new ApiError(502, `Could not confirm payment with Razorpay: ${rzpMessage(err)}`);
  }
  if (rp.order_id !== payment.razorpayOrderId) {
    log("payment.order_mismatch", `Payment ${razorpayPaymentId} does not belong to order ${payment.razorpayOrderId}`, { entityType: "payment", entityId: payment._id });
    throw new ApiError(400, "This payment does not belong to the order");
  }
  if (rp.amount !== payment.amountPaise || rp.currency !== payment.currency) {
    log("payment.amount_mismatch", `Amount mismatch on ${razorpayPaymentId}: expected ${payment.amountPaise}, got ${rp.amount}`, { entityType: "payment", entityId: payment._id });
    throw new ApiError(400, "Payment amount does not match the order");
  }

  if (rp.status === "authorized") {
    try {
      rp = await rz.payments.capture(rp.id, payment.amountPaise, payment.currency); // capture only the server-known amount
    } catch (err) {
      const again = await rz.payments.fetch(rp.id).catch(() => null); // maybe auto-capture won the race
      if (!again || again.status !== "captured") throw new ApiError(502, `Could not capture payment: ${rzpMessage(err)}`);
      rp = again;
    }
  }
  if (["captured", "refunded"].includes(rp.status)) {
    const result = await finalizePaid(payment._id, rp);
    return { status: "paid", ...result };
  }
  if (rp.status === "failed") {
    const failed = await markPaymentFailed(payment, rp);
    return { status: "failed", payment: failed || payment };
  }
  await Payment.updateOne({ _id: payment._id, status: "created" }, { $set: { status: "pending" } });
  return { status: "pending", payment };
};

// Called by the browser after Razorpay Checkout succeeds. The signature is checked first, then Razorpay is asked directly.
export const verifyCheckoutPayment = async ({ orderId, paymentId, signature, customerId }) => {
  const payment = await Payment.findOne({ razorpayOrderId: String(orderId) });
  if (!payment || String(payment.customer) !== String(customerId)) throw new ApiError(404, "Payment not found");
  if (payment.isPaid) return { status: "paid", payment, alreadyProcessed: true };

  if (!verifyPaymentSignature(orderId, paymentId, signature)) {
    logActivity({ actor: customerId, actorType: "customer", action: "payment.signature_invalid", entityType: "payment", entityId: payment._id, message: "Payment signature verification failed" });
    throw new ApiError(400, "Payment verification failed. If money was deducted it will be refunded automatically.");
  }
  return reconcileWithRazorpay(payment, String(paymentId));
};

// Used when checkout is closed/timed out, and by the reconciler: ask Razorpay what happened on the order.
export const syncOrder = async (payment) => {
  if (payment.isPaid) return { status: "paid", payment };
  const rz = getRazorpay();
  let list;
  try {
    list = await rz.orders.fetchPayments(payment.razorpayOrderId);
  } catch (err) {
    throw new ApiError(502, `Could not reach Razorpay: ${rzpMessage(err)}`);
  }
  const items = list.items || [];
  const ok = items.find((i) => ["captured", "authorized", "refunded"].includes(i.status));
  if (ok) return reconcileWithRazorpay(payment, ok.id);
  if (items.length && items.every((i) => i.status === "failed")) {
    const latest = [...items].sort((a, b) => b.created_at - a.created_at)[0];
    return reconcileWithRazorpay(payment, latest.id);
  }
  return { status: payment.status, payment };
};

/* ------------------------------------------------------------------ */
/* Refunds                                                             */
/* ------------------------------------------------------------------ */

// Recomputes refund totals + status from the refunds array in ONE atomic pipeline update
const RECOMPUTE = [
  {
    $set: {
      refundedPaise: { $sum: { $map: { input: { $filter: { input: { $ifNull: ["$refunds", []] }, as: "r", cond: { $eq: ["$$r.status", "processed"] } } }, as: "r", in: "$$r.amountPaise" } } },
      refundReservedPaise: { $sum: { $map: { input: { $filter: { input: { $ifNull: ["$refunds", []] }, as: "r", cond: { $in: ["$$r.status", ["initiating", "pending", "processed"]] } } }, as: "r", in: "$$r.amountPaise" } } },
    },
  },
  {
    $set: {
      status: {
        $switch: {
          branches: [
            { case: { $gte: ["$refundedPaise", "$amountPaise"] }, then: "refunded" },
            { case: { $gt: [{ $subtract: ["$refundReservedPaise", "$refundedPaise"] }, 0] }, then: "refund_pending" },
            { case: { $gt: ["$refundedPaise", 0] }, then: "partially_refunded" },
          ],
          default: "paid",
        },
      },
    },
  },
];

const recomputeRefundState = (paymentId) =>
  Payment.findOneAndUpdate({ _id: paymentId, status: { $in: PAID_FAMILY } }, RECOMPUTE, { new: true });

// Keep booking.paymentStatus and the worker payout in line with the payment after any refund change
export const syncSettlement = async (payment) => {
  if (!payment || payment.isDuplicate) return;
  await Booking.updateOne({ _id: payment.booking }, { $set: { paymentStatus: payment.status } });
  const net = netSettlement(payment.pricing, payment.amountPaise, payment.refundReservedPaise);
  const payout = await Payout.findOneAndUpdate(
    { booking: payment.booking },
    { $set: {
        servicePaise: net.servicePaise, platformFeePaise: net.platformFeePaise, amountPaise: net.workerPayablePaise,
        deductedFromWorkerPaise: payment.pricing.feeMode === "deduct_from_worker" ? net.platformFeePaise : 0,
    } },
    { new: true }
  );
  if (!payout) return;
  if (net.retainedPaise <= 0) {
    await Payout.updateOne({ _id: payout._id, status: { $in: ["awaiting_completion", "pending", "approved", "failed"] } }, { $set: { status: "cancelled" } });
  }
  if (["paid", "processing"].includes(payout.status) && payout.paidAmountPaise > net.workerPayablePaise) {
    await Payout.updateOne({ _id: payout._id }, { $set: { clawbackPaise: payout.paidAmountPaise - net.workerPayablePaise } });
  }
};

const mapRefundStatus = (s) => (s === "processed" ? "processed" : s === "failed" ? "failed" : "pending");

// Applies a Razorpay refund entity (from the refund API response, a webhook, or a reconciliation fetch)
export const applyRefundEntity = async (entity) => {
  const payment = await Payment.findOne({ razorpayPaymentId: entity.payment_id });
  if (!payment) return null;
  const status = mapRefundStatus(entity.status);
  const key = entity.notes?.refundKey;
  const sub = payment.refunds.find((r) => r.razorpayRefundId === entity.id) || (key && payment.refunds.find((r) => r.key === key));

  let becameProcessed = false;
  if (sub) {
    if (sub.status === "processed") return payment; // processed is terminal - ignore out-of-order events
    const res = await Payment.updateOne(
      { _id: payment._id, refunds: { $elemMatch: { _id: sub._id, status: { $ne: "processed" } } } },
      { $set: {
          "refunds.$.razorpayRefundId": entity.id, "refunds.$.status": status,
          "refunds.$.failureReason": status === "failed" ? "Refund failed at Razorpay" : "",
          "refunds.$.processedAt": status === "processed" ? new Date() : null,
      } }
    );
    becameProcessed = status === "processed" && res.modifiedCount > 0;
  } else {
    // A refund created outside our app (e.g. from the Razorpay dashboard) - record it so the books stay correct
    const res = await Payment.updateOne(
      { _id: payment._id, "refunds.razorpayRefundId": { $ne: entity.id } },
      { $push: { refunds: { key: key || `ext_${entity.id}`, razorpayRefundId: entity.id, amountPaise: entity.amount, status, initiatedBy: "external", reason: "Refund created outside WorkerConnect", processedAt: status === "processed" ? new Date() : null } } }
    );
    becameProcessed = status === "processed" && res.modifiedCount > 0;
  }

  const updated = await recomputeRefundState(payment._id);
  await syncSettlement(updated);
  if (becameProcessed) {
    notify(payment.customer, "customer", { type: "refund", title: "Refund processed", message: `${formatRupees(entity.amount)} has been refunded to your original payment method.`, link: "/my-bookings" });
    log("refund.processed", `Refund of ${formatRupees(entity.amount)} processed`, { entityType: "payment", entityId: payment._id });
  }
  return updated;
};

export const initiateRefund = async ({ payment, paymentId, amountPaise, reason = "", initiatedBy = "system", initiatedById = null, speed = "normal" }) => {
  const doc = payment || (await Payment.findById(paymentId));
  if (!doc || !doc.razorpayPaymentId || !["paid", "refund_pending", "partially_refunded"].includes(doc.status)) {
    throw new ApiError(409, "This payment cannot be refunded");
  }
  if (!doc.isDuplicate) {
    const payout = await Payout.findOne({ booking: doc.booking }).select("status");
    if (payout && ["processing", "paid"].includes(payout.status)) {
      throw new ApiError(409, "The worker payout for this booking has already been sent. Settle it manually before refunding.");
    }
  }
  const remaining = doc.amountPaise - doc.refundReservedPaise;
  // Nothing refundable left (e.g. a concurrent request just refunded it): always the same answer, 409
  if (remaining <= 0) throw new ApiError(409, "This payment has already been fully refunded");
  const amount = amountPaise === undefined || amountPaise === null ? remaining : Math.round(Number(amountPaise));
  if (!Number.isInteger(amount) || amount <= 0) throw new ApiError(400, "Invalid refund amount");

  // Atomic reservation: concurrent requests can never refund more than was paid
  const refundKey = new mongoose.Types.ObjectId().toString();
  const reserved = await Payment.findOneAndUpdate(
    { _id: doc._id, status: { $in: ["paid", "refund_pending", "partially_refunded"] }, $expr: { $lte: [{ $add: ["$refundReservedPaise", amount] }, "$amountPaise"] } },
    {
      // push + counter in ONE atomic update, so the $expr guard above sees every concurrent reservation
      $inc: { refundReservedPaise: amount },
      $push: { refunds: { key: refundKey, amountPaise: amount, status: "initiating", reason: String(reason).slice(0, 200), initiatedBy, initiatedById, speed } },
    },
    { new: true }
  );
  if (!reserved) throw new ApiError(409, `Refund exceeds the refundable balance (${formatRupees(Math.max(0, remaining))} left)`);
  await recomputeRefundState(doc._id).then(syncSettlement);

  const rz = getRazorpay();
  try {
    const entity = await rz.payments.refund(doc.razorpayPaymentId, {
      amount, speed,
      notes: { bookingId: String(doc.booking), refundKey, reason: String(reason).slice(0, 100) },
      receipt: `rf_${refundKey}`,
    });
    // Status comes from Razorpay's own response - we never mark a refund "processed" ourselves
    const updated = await applyRefundEntity({ ...entity, payment_id: doc.razorpayPaymentId, notes: { ...(entity.notes || {}), refundKey } });
    log("refund.initiated", `Refund of ${formatRupees(amount)} initiated (${initiatedBy})`, { entityType: "payment", entityId: doc._id, meta: { refundId: entity.id, reason } });
    return { payment: updated, refundId: entity.id, amountPaise: amount, status: entity.status };
  } catch (err) {
    await Payment.updateOne(
      { _id: doc._id, "refunds.key": refundKey, "refunds.status": "initiating" },
      { $set: { "refunds.$.status": "failed", "refunds.$.failureReason": rzpMessage(err).slice(0, 200) } }
    );
    await recomputeRefundState(doc._id).then(syncSettlement);
    throw err instanceof ApiError ? err : new ApiError(502, `Refund failed: ${rzpMessage(err)}`);
  }
};

// Refund according to the cancellation policy
export const refundForBooking = async (booking, percent, { initiatedBy, reason }) => {
  const payment = await Payment.findOne({ booking: booking._id, isPaid: true });
  if (!payment) return { refundPaise: 0, percent };
  const wanted = Math.round((payment.amountPaise * percent) / 100);
  const amount = Math.min(wanted, payment.amountPaise - payment.refundReservedPaise);
  if (amount <= 0) return { refundPaise: 0, percent };
  const r = await initiateRefund({ payment, amountPaise: amount, reason, initiatedBy });
  return { refundPaise: amount, percent, refundId: r.refundId, status: r.status };
};

export const previewCancellation = async (booking, by) => {
  const settings = await getSettings();
  const paid = ["paid", "partially_refunded", "refund_pending"].includes(booking.paymentStatus);
  const percent = cancellationRefundPercent({ booking, by, policy: settings.policy });
  const payment = paid ? await Payment.findOne({ booking: booking._id, isPaid: true }) : null;
  return { paid, percent, refundPaise: payment ? Math.round((payment.amountPaise * percent) / 100) : 0, policy: settings.policy };
};

/* ------------------------------------------------------------------ */
/* Booking lifecycle hooks used by the booking controller              */
/* ------------------------------------------------------------------ */

export const cancelBooking = async ({ bookingId, by, byId = null, reason = "" }) => {
  const booking = await Booking.findById(bookingId);
  if (!booking) throw new ApiError(404, "Booking not found");
  if (!["pending", "accepted"].includes(booking.status)) throw new ApiError(400, `A ${booking.status} booking cannot be cancelled`);

  const settings = await getSettings();
  const percent = cancellationRefundPercent({ booking, by, policy: settings.policy });
  const wasPaid = ["paid", "partially_refunded", "refund_pending"].includes(booking.paymentStatus);

  const updated = await Booking.findOneAndUpdate(
    { _id: bookingId, status: { $in: ["pending", "accepted"] } },
    { $set: { status: "cancelled", cancelledAt: new Date(), cancelledBy: by, cancelReason: reason, refundPercent: wasPaid ? percent : null } },
    { new: true }
  );
  if (!updated) throw new ApiError(409, "Booking was just updated. Please refresh.");

  // Any open (unpaid) Razorpay order for this booking is no longer valid
  await Payment.updateMany({ booking: bookingId, isPaid: false, status: { $in: ["created", "pending"] } }, { $set: { status: "failed", failureReason: "booking_cancelled" } });

  let refund = null;
  if (wasPaid) {
    try {
      refund = await refundForBooking(updated, percent, { initiatedBy: by, reason: `Booking cancelled by ${by}` });
      if (percent < 100) {
        // The worker keeps their share of the retained amount: make it payable after the hold period
        await Payout.updateOne(
          { booking: bookingId, status: "awaiting_completion" },
          { $set: { status: "pending", completedAt: new Date(), eligibleAt: new Date(Date.now() + settings.policy.payoutHoldHours * 3600000) } }
        );
      }
    } catch (err) {
      refund = { error: err.message, percent };
      log("refund.failed_initiation", `Refund after cancellation failed: ${err.message}`, { entityType: "booking", entityId: bookingId });
    }
  }
  return { booking: updated, refund, percent, wasPaid };
};

export const markBookingCompleted = async (booking) => {
  if (booking.paymentStatus !== "paid") return;
  const settings = await getSettings();
  const now = new Date();
  await Payout.updateOne(
    { booking: booking._id, status: "awaiting_completion" },
    { $set: { status: "pending", completedAt: now, eligibleAt: new Date(now.getTime() + settings.policy.payoutHoldHours * 3600000) } }
  );
};

/* ------------------------------------------------------------------ */
/* Worker payouts (manual approval workflow + optional Razorpay Route) */
/* ------------------------------------------------------------------ */

export const approvePayout = async (payoutId, adminId) => {
  const payout = await Payout.findOneAndUpdate(
    { _id: payoutId, status: "pending", eligibleAt: { $lte: new Date() }, amountPaise: { $gt: 0 } },
    { $set: { status: "approved", approvedBy: adminId, approvedAt: new Date() } },
    { new: true }
  );
  if (!payout) throw new ApiError(409, "Payout is not eligible for approval yet (job must be completed and the hold period over)");
  return payout;
};

export const markPayoutPaid = async (payoutId, adminId, { reference, method = "other", note = "" }) => {
  if (!reference || String(reference).trim().length < 4) throw new ApiError(400, "Enter the bank / UPI transaction reference");
  const current = await Payout.findOne({ _id: payoutId, status: "approved" });
  if (!current) throw new ApiError(409, "Only an approved payout can be marked as paid");
  // The amount is pinned in the filter: if a refund changed it meanwhile, the update fails instead of paying the wrong sum
  const payout = await Payout.findOneAndUpdate(
    { _id: payoutId, status: "approved", amountPaise: current.amountPaise },
    { $set: { status: "paid", mode: "manual", paidBy: adminId, paidAt: new Date(), paidAmountPaise: current.amountPaise, reference: String(reference).trim(), payoutMethod: method, note: String(note).slice(0, 300) } },
    { new: true }
  );
  if (!payout) throw new ApiError(409, "The payout changed while you were paying it. Please review and try again.");
  notify(payout.worker, "worker", { type: "payout", title: "Payout sent", message: `${formatRupees(payout.amountPaise)} was paid out to you (ref ${payout.reference}).`, link: "/worker/dashboard" });
  log("payout.paid", `Payout of ${formatRupees(payout.amountPaise)} marked paid (ref ${payout.reference})`, { entityType: "payout", entityId: payout._id, actor: adminId, actorType: "admin" });
  return payout;
};

// Route: create a transfer from the captured payment to the worker's linked account. Duplicate-safe.
export const createRouteTransfer = async (payoutId, adminId) => {
  if (!isRouteEnabled()) throw new ApiError(400, "Razorpay Route is not enabled for this deployment (RAZORPAY_ROUTE_ENABLED)");
  const rz = getRazorpay();
  const claimed = await Payout.findOneAndUpdate(
    { _id: payoutId, amountPaise: { $gt: 0 }, $or: [{ status: "approved" }, { status: "failed" }] },
    { $set: { status: "processing", mode: "route", transferError: "" }, $inc: { attempts: 1 } },
    { new: false }
  );
  if (!claimed) throw new ApiError(409, "Payout must be approved (or failed) before creating a transfer");
  const release = (status, extra = {}) => Payout.updateOne({ _id: payoutId }, { $set: { status, ...extra } });

  try {
    const [worker, payment] = await Promise.all([
      Worker.findById(claimed.worker).select("+razorpayLinkedAccountId"),
      Payment.findById(claimed.payment),
    ]);
    if (!worker?.razorpayLinkedAccountId) throw new ApiError(400, "Worker has no Razorpay linked account id");
    if (!payment?.isPaid || !["paid", "partially_refunded"].includes(payment.status)) {
      throw new ApiError(409, "Payment is not in a transferable state");
    }
    // Adopt an existing transfer for this payout if a previous attempt succeeded but its response was lost
    const existing = await rz.payments.fetchTransfer(payment.razorpayPaymentId).catch(() => ({ items: [] }));
    const prior = (existing.items || []).find((t) => t.notes?.payoutId === String(payoutId) && t.status !== "failed");
    const transfer = prior || (await rz.payments.transfer(payment.razorpayPaymentId, {
      transfers: [{ account: worker.razorpayLinkedAccountId, amount: claimed.amountPaise, currency: "INR", notes: { payoutId: String(payoutId), bookingId: String(claimed.booking) } }],
    })).items?.[0];
    if (!transfer?.id) throw new ApiError(502, "Razorpay did not return a transfer");

    await Payout.updateOne({ _id: payoutId }, { $set: { transferId: transfer.id, transferStatus: transfer.status || "created", approvedBy: claimed.approvedBy || adminId } });
    log("payout.transfer_created", `Route transfer ${transfer.id} created for ${formatRupees(claimed.amountPaise)}`, { entityType: "payout", entityId: payoutId });
    return applyTransferEntity({ ...transfer, notes: { ...(transfer.notes || {}), payoutId: String(payoutId) } });
  } catch (err) {
    await release("failed", { transferError: (err.message || "Transfer failed").slice(0, 200) });
    throw err instanceof ApiError ? err : new ApiError(502, `Transfer failed: ${rzpMessage(err)}`);
  }
};

export const applyTransferEntity = async (entity) => {
  const payout = await Payout.findOne({ $or: [{ transferId: entity.id }, ...(entity.notes?.payoutId && mongoose.Types.ObjectId.isValid(entity.notes.payoutId) ? [{ _id: entity.notes.payoutId }] : [])] });
  if (!payout) return null;
  if (entity.status === "processed") {
    const done = await Payout.findOneAndUpdate(
      { _id: payout._id, status: { $in: ["processing", "approved", "pending", "failed"] } },
      { $set: { status: "paid", mode: "route", transferId: entity.id, transferStatus: "processed", paidAt: new Date(), paidAmountPaise: payout.amountPaise, reference: entity.id, payoutMethod: "razorpay_route", transferError: "" } },
      { new: true }
    );
    if (done) notify(done.worker, "worker", { type: "payout", title: "Payout sent", message: `${formatRupees(done.amountPaise)} was transferred to your account.`, link: "/worker/dashboard" });
    return done || payout;
  }
  if (entity.status === "failed") {
    return Payout.findOneAndUpdate({ _id: payout._id, status: { $ne: "paid" } }, { $set: { status: "failed", transferId: entity.id, transferStatus: "failed", transferError: entity.error?.description || "Transfer failed at Razorpay" } }, { new: true });
  }
  return Payout.findOneAndUpdate({ _id: payout._id, status: { $ne: "paid" } }, { $set: { transferId: entity.id, transferStatus: entity.status || "created" } }, { new: true });
};

/* ------------------------------------------------------------------ */
/* Reconciliation (heals missed webhooks / closed browsers)            */
/* ------------------------------------------------------------------ */

export const reconcilePayments = async () => {
  const summary = { synced: 0, expired: 0, refundsRetried: 0, refundsChecked: 0, errors: 0 };
  const rz = getRazorpay();
  const now = Date.now();

  // 1. Open orders: ask Razorpay what happened (skip very fresh ones - the customer may still be in checkout)
  const open = await Payment.find({ isPaid: false, status: { $in: ["created", "pending"] }, createdAt: { $lt: new Date(now - 3 * 60000) } }).limit(100);
  for (const p of open) {
    try {
      if (now - p.createdAt.getTime() > 24 * 3600000) {
        const r = await syncOrder(p);
        if (r.status !== "paid") {
          await Payment.updateOne({ _id: p._id, isPaid: false, status: { $in: ["created", "pending"] } }, { $set: { status: "failed", failureReason: "expired" } });
          summary.expired++;
        } else summary.synced++;
      } else {
        const r = await syncOrder(p);
        if (r.status !== p.status) summary.synced++;
      }
    } catch (e) { summary.errors++; }
  }

  // 2. Cancelled bookings that are paid but have no refund started (e.g. Razorpay was down at cancel time)
  const stuck = await Booking.find({ status: "cancelled", paymentStatus: "paid", refundPercent: { $ne: null } }).limit(50);
  for (const b of stuck) {
    try {
      const r = await refundForBooking(b, b.refundPercent, { initiatedBy: "system", reason: "Retrying refund after cancellation" });
      if (r.refundPaise > 0) summary.refundsRetried++;
    } catch (e) { summary.errors++; }
  }

  // 3. Pending refunds older than 10 minutes: fetch their real status
  const pendingRefunds = await Payment.find({ "refunds.status": { $in: ["pending", "initiating"] } }).limit(50);
  for (const p of pendingRefunds) {
    for (const r of p.refunds.filter((x) => ["pending", "initiating"].includes(x.status) && x.razorpayRefundId && now - new Date(x.createdAt).getTime() > 10 * 60000)) {
      try {
        const entity = await rz.refunds.fetch(r.razorpayRefundId);
        await applyRefundEntity(entity);
        summary.refundsChecked++;
      } catch (e) { summary.errors++; }
    }
  }
  return summary;
};

export const startReconciler = () => {
  if (process.env.PAYMENT_RECONCILER === "off") return null;
  const every = (Number(process.env.RECONCILE_INTERVAL_MINUTES) || 10) * 60000;
  return setInterval(() => {
    reconcilePayments().then((s) => { if (s.synced || s.expired || s.refundsRetried || s.refundsChecked) console.log("Payment reconciler:", s); }).catch((e) => console.error("Reconciler error:", e.message));
  }, every).unref();
};

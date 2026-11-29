import mongoose from "mongoose";
import Payment from "../../models/Payment.js";
import Payout from "../../models/Payout.js";
import Booking from "../../models/Booking.js";
import ActivityLog from "../../models/ActivityLog.js";
import Worker from "../../models/Worker.js";
import User from "../../models/User.js";
import { asyncHandler } from "../../middleware/errorMiddleware.js";
import { ApiError } from "../../utils/ApiError.js";
import { logFromReq } from "../../utils/activityLog.js";
import { escapeRegex, getPagination, paged } from "../../utils/helpers.js";
import { revenueSummary, revenueTrend } from "../../utils/revenue.js";
import { getSettings, updateSettings } from "../../utils/settings.js";
import { decrypt, encryptionAvailable } from "../../utils/cryptoBox.js";
import { formatRupees } from "../../utils/pricing.js";
import { isRazorpayConfigured, razorpayMode, isRouteEnabled, publicKeyId } from "../../utils/razorpay.js";
import {
  initiateRefund, syncOrder, reconcilePayments, approvePayout, markPayoutPaid, createRouteTransfer,
} from "../../utils/paymentService.js";

const isId = (v) => mongoose.Types.ObjectId.isValid(v);
const dateRange = (from, to) => {
  const f = from && !Number.isNaN(new Date(from).getTime()) ? new Date(from) : null;
  const t = to && !Number.isNaN(new Date(to).getTime()) ? new Date(to) : null;
  return f || t ? { ...(f && { $gte: f }), ...(t && { $lte: t }) } : null;
};

// Accepts an ObjectId or a name/mobile fragment and returns matching ids
const resolvePeople = async (Model, value) => {
  if (isId(value)) return [value];
  const rx = new RegExp(escapeRegex(value), "i");
  const filter = Model === User ? { role: "customer", $or: [{ fullName: rx }, { mobile: rx }] } : { $or: [{ fullName: rx }, { mobile: rx }] };
  return (await Model.find(filter).select("_id").limit(200)).map((d) => d._id);
};

/* ------------------------------ Payments ------------------------------ */

// @route GET /api/admin/payments/summary?from=&to=&range=7d|30d|90d|12m
export const getPaymentSummary = asyncHandler(async (req, res) => {
  const [summary, trend] = await Promise.all([revenueSummary({ from: req.query.from, to: req.query.to }), revenueTrend(req.query.range)]);
  res.json({ success: true, summary, trend });
});

// @route GET /api/admin/payments?status=&worker=&customer=&booking=&from=&to=&page=&limit=
export const listPayments = asyncHandler(async (req, res) => {
  const { status, worker, customer, booking, from, to } = req.query;
  const { page, limit, skip } = getPagination(req.query, 15);

  const q = {};
  if (["created", "pending", "paid", "failed", "refund_pending", "partially_refunded", "refunded"].includes(status)) q.status = status;
  if (status === "duplicate") q.isDuplicate = true;
  if (worker) q.worker = { $in: await resolvePeople(Worker, worker) };
  if (customer) q.customer = { $in: await resolvePeople(User, customer) };
  if (booking) {
    const b = String(booking).trim();
    if (isId(b)) q.booking = b;
    else if (b.startsWith("order_")) q.razorpayOrderId = b;
    else if (b.startsWith("pay_")) q.razorpayPaymentId = b;
    else q._id = new mongoose.Types.ObjectId(); // unknown reference => no results
  }
  const range = dateRange(from, to);
  if (range) q.createdAt = range;

  const [total, payments] = await Promise.all([
    Payment.countDocuments(q),
    Payment.find(q).sort({ createdAt: -1 }).skip(skip).limit(limit)
      .populate("customer", "fullName mobile").populate("worker", "fullName mobile occupation").populate("booking", "category scheduledDate status").lean(),
  ]);
  res.json({ success: true, ...paged(total, page, limit), payments });
});

// @route GET /api/admin/payments/:id
export const getPaymentDetail = asyncHandler(async (req, res) => {
  const payment = await Payment.findById(req.params.id)
    .populate("customer", "fullName mobile email").populate("worker", "fullName mobile occupation").populate("booking").lean();
  if (!payment) throw new ApiError(404, "Payment not found");
  const payout = await Payout.findOne({ booking: payment.booking?._id || payment.booking }).lean();
  res.json({ success: true, payment, payout });
});

// @route POST /api/admin/payments/:id/refund   body: { amountPaise?, reason }   (omit amountPaise for the full remaining balance)
export const refundPayment = asyncHandler(async (req, res) => {
  const reason = String(req.body.reason || "").trim();
  if (reason.length < 3) throw new ApiError(400, "Give a reason for the refund");
  const amountPaise = req.body.amountPaise === undefined || req.body.amountPaise === "" ? undefined : Number(req.body.amountPaise);
  const result = await initiateRefund({ paymentId: req.params.id, amountPaise, reason, initiatedBy: "admin", initiatedById: req.userId });
  logFromReq(req, "admin.payment.refund", { entityType: "payment", entityId: req.params.id, message: `Refunded ${formatRupees(result.amountPaise)}`, meta: { reason } });
  res.json({ success: true, refundId: result.refundId, status: result.status, amountPaise: result.amountPaise });
});

// @route POST /api/admin/payments/:id/sync - ask Razorpay for the current truth
export const syncPayment = asyncHandler(async (req, res) => {
  const payment = await Payment.findById(req.params.id);
  if (!payment) throw new ApiError(404, "Payment not found");
  const result = await syncOrder(payment);
  logFromReq(req, "admin.payment.sync", { entityType: "payment", entityId: payment._id, message: `Synced payment with Razorpay (${result.status})` });
  res.json({ success: true, status: result.status });
});

// @route POST /api/admin/payments/reconcile
export const runReconcile = asyncHandler(async (req, res) => {
  const summary = await reconcilePayments();
  logFromReq(req, "admin.payment.reconcile", { message: "Ran payment reconciliation", meta: summary });
  res.json({ success: true, summary });
});

/* ------------------------------- Payouts ------------------------------- */

// @route GET /api/admin/payouts?status=&worker=&eligible=true&page=
export const listPayouts = asyncHandler(async (req, res) => {
  const { status, worker, eligible } = req.query;
  const { page, limit, skip } = getPagination(req.query, 15);
  const q = {};
  if (["awaiting_completion", "pending", "approved", "processing", "paid", "failed", "cancelled"].includes(status)) q.status = status;
  if (worker) q.worker = { $in: await resolvePeople(Worker, worker) };
  if (eligible === "true") Object.assign(q, { status: "pending", eligibleAt: { $lte: new Date() } });

  const [total, payouts] = await Promise.all([
    Payout.countDocuments(q),
    Payout.find(q).sort({ createdAt: -1 }).skip(skip).limit(limit)
      .populate("worker", "fullName mobile occupation").populate("booking", "category scheduledDate").populate("customer", "fullName").lean(),
  ]);
  const now = Date.now();
  payouts.forEach((p) => (p.isEligible = p.status === "pending" && p.eligibleAt && new Date(p.eligibleAt).getTime() <= now && p.amountPaise > 0));
  res.json({ success: true, ...paged(total, page, limit), routeEnabled: isRouteEnabled(), payouts });
});

// @route PUT /api/admin/payouts/:id/approve
export const approve = asyncHandler(async (req, res) => {
  const payout = await approvePayout(req.params.id, req.userId);
  logFromReq(req, "admin.payout.approve", { entityType: "payout", entityId: payout._id, message: `Approved payout of ${formatRupees(payout.amountPaise)}` });
  res.json({ success: true, payout });
});

// @route PUT /api/admin/payouts/:id/mark-paid   body: { reference, method, note }
export const markPaid = asyncHandler(async (req, res) => {
  const payout = await markPayoutPaid(req.params.id, req.userId, req.body);
  logFromReq(req, "admin.payout.paid", { entityType: "payout", entityId: payout._id, message: `Marked payout of ${formatRupees(payout.amountPaise)} as paid`, meta: { reference: payout.reference } });
  res.json({ success: true, payout });
});

// @route POST /api/admin/payouts/:id/transfer   (Razorpay Route - only when RAZORPAY_ROUTE_ENABLED=true)
export const transfer = asyncHandler(async (req, res) => {
  const payout = await createRouteTransfer(req.params.id, req.userId);
  logFromReq(req, "admin.payout.transfer", { entityType: "payout", entityId: req.params.id, message: "Started a Razorpay Route transfer" });
  res.json({ success: true, payout });
});

// @route GET /api/admin/payouts/:id/destination - reveals where to send the money (audited)
export const getDestination = asyncHandler(async (req, res) => {
  const payout = await Payout.findById(req.params.id);
  if (!payout) throw new ApiError(404, "Payout not found");
  const worker = await Worker.findById(payout.worker).select("+payoutDetails +razorpayLinkedAccountId fullName mobile");
  const d = worker?.payoutDetails || {};
  // Sensitive data: the audit entry is written (and awaited) BEFORE anything is revealed. If it cannot be written, nothing is shown.
  await ActivityLog.create({
    actor: req.userId, actorType: "admin", actorName: req.user?.fullName || "", action: "admin.payout.view_destination",
    entityType: "payout", entityId: payout._id, message: `Viewed payout destination of ${worker?.fullName}`, ip: req.ip || "",
  });
  res.json({
    success: true,
    destination: {
      workerName: worker?.fullName, mobile: worker?.mobile, method: d.method || "", upiId: d.upiId || "",
      accountHolderName: d.accountHolderName || "", ifsc: d.ifsc || "",
      bankAccountNumber: d.bankAccountEnc ? decrypt(d.bankAccountEnc) : "", linkedAccountId: worker?.razorpayLinkedAccountId || "",
    },
  });
});

// @route PUT /api/admin/workers/:id/linked-account   body: { accountId }  (Route linked account, e.g. acc_XXXX)
export const setLinkedAccount = asyncHandler(async (req, res) => {
  const accountId = String(req.body.accountId || "").trim();
  if (accountId && !/^acc_[A-Za-z0-9]{6,30}$/.test(accountId)) throw new ApiError(400, "Linked account ids look like acc_XXXXXXXXXXXXXX");
  const worker = await Worker.findByIdAndUpdate(req.params.id, { $set: { razorpayLinkedAccountId: accountId } }, { new: true }).select("fullName");
  if (!worker) throw new ApiError(404, "Worker not found");
  logFromReq(req, "admin.worker.linked_account", { entityType: "worker", entityId: worker._id, message: accountId ? `Set Razorpay linked account for ${worker.fullName}` : `Cleared Razorpay linked account for ${worker.fullName}` });
  res.json({ success: true });
});

/* ------------------------------- Settings ------------------------------- */

const integrationStatus = () => ({
  configured: isRazorpayConfigured(),
  mode: razorpayMode(),
  keyIdHint: publicKeyId() ? `${publicKeyId().slice(0, 9)}…${publicKeyId().slice(-4)}` : "",
  webhookSecretSet: !!process.env.RAZORPAY_WEBHOOK_SECRET,
  routeEnabled: isRouteEnabled(),
  bankStorageEnabled: encryptionAvailable(),
  reconciler: process.env.PAYMENT_RECONCILER !== "off",
});

// @route GET /api/admin/settings
export const getPlatformSettings = asyncHandler(async (req, res) => {
  res.json({ success: true, settings: await getSettings(), integration: integrationStatus() });
});

// @route PUT /api/admin/settings   body: { commission?: {...}, policy?: {...} }
export const putPlatformSettings = asyncHandler(async (req, res) => {
  const { before, after } = await updateSettings(req.body, req.userId);
  logFromReq(req, "admin.settings.update", { entityType: "settings", message: "Updated commission / payment settings", meta: { before, after } });
  res.json({ success: true, settings: after, note: "New rates apply to bookings paid from now on. Existing payments keep the rate they were charged at." });
});

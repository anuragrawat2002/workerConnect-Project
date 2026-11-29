import mongoose from "mongoose";
import Payment from "../models/Payment.js";
import Worker from "../models/Worker.js";
import { asyncHandler } from "../middleware/errorMiddleware.js";
import { ApiError } from "../utils/ApiError.js";
import { getSettings } from "../utils/settings.js";
import { isRazorpayConfigured, razorpayMode } from "../utils/razorpay.js";
import { createOrder, quoteBooking, previewPrice, verifyCheckoutPayment, syncOrder } from "../utils/paymentService.js";

// @desc    Public payment config for the UI (no secrets)
// @route   GET /api/payments/config
export const getPaymentConfig = asyncHandler(async (req, res) => {
  const settings = await getSettings();
  res.json({
    success: true,
    enabled: isRazorpayConfigured(),
    mode: razorpayMode(),
    requirePaymentBeforeCompletion: settings.policy.requirePaymentBeforeCompletion,
    feeMode: settings.commission.feeMode,
  });
});

// @desc    Price breakdown for a worker BEFORE booking (calculated by the server)
// @route   GET /api/payments/preview?workerId=&unit=day|hour&quantity=
export const getPricePreview = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.query.workerId)) throw new ApiError(404, "Worker not found");
  const worker = await Worker.findById(req.query.workerId);
  if (!worker || worker.isSuspended) throw new ApiError(404, "Worker not found");
  const unit = req.query.unit === "hour" ? "hour" : "day";
  const quantity = Math.min(unit === "hour" ? 24 : 30, Math.max(1, parseInt(req.query.quantity, 10) || 1));
  res.json({ success: true, unit, quantity, ...(await previewPrice(worker, unit, quantity)) });
});

// @desc    Payment summary for an existing booking (what will be charged)
// @route   GET /api/payments/quote/:bookingId
export const getQuote = asyncHandler(async (req, res) => {
  const { pricing, lines, explanation, workerReceivesPaise, platformReceivesPaise } = await quoteBooking({ bookingId: req.params.bookingId, customerId: req.userId });
  res.json({ success: true, pricing, lines, explanation, workerReceivesPaise, platformReceivesPaise });
});

// @desc    Create a Razorpay order for a booking (amount is calculated server-side)
// @route   POST /api/payments/orders   body: { bookingId }
export const postOrder = asyncHandler(async (req, res) => {
  const order = await createOrder({ bookingId: req.body.bookingId, customerId: req.userId });
  res.status(201).json({ success: true, order });
});

// @desc    Verify the payment after Razorpay Checkout. The booking is marked paid ONLY if the signature is valid
//          AND Razorpay confirms the payment (status + amount + order) from its own API.
// @route   POST /api/payments/verify
export const postVerify = asyncHandler(async (req, res) => {
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.body;
  const result = await verifyCheckoutPayment({ orderId, paymentId, signature, customerId: req.userId });
  const code = result.status === "paid" ? 200 : 202;
  res.status(code).json({
    success: result.status === "paid",
    status: result.status,
    message: result.status === "paid" ? "Payment successful" : result.status === "failed" ? "Payment failed" : "Payment is still being confirmed",
    payment: { _id: result.payment?._id, status: result.payment?.status, amountPaise: result.payment?.amountPaise },
  });
});

// @desc    Re-check an order with Razorpay (customer closed checkout / network dropped)
// @route   POST /api/payments/sync   body: { razorpay_order_id }
export const postSync = asyncHandler(async (req, res) => {
  const payment = await Payment.findOne({ razorpayOrderId: String(req.body.razorpay_order_id) });
  if (!payment || String(payment.customer) !== String(req.userId)) throw new ApiError(404, "Payment not found");
  const result = await syncOrder(payment);
  res.json({ success: true, status: result.status, payment: { _id: payment._id, status: result.payment?.status || payment.status } });
});

// @desc    My payment history
// @route   GET /api/payments/my
export const getMyPayments = asyncHandler(async (req, res) => {
  const payments = await Payment.find({ customer: req.userId })
    .sort({ createdAt: -1 }).limit(50)
    .select("-refunds.initiatedById")
    .populate("booking", "category scheduledDate status")
    .populate("worker", "fullName occupation");
  res.json({ success: true, payments });
});

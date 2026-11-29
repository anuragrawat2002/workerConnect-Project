import mongoose from "mongoose";
import Booking from "../models/Booking.js";
import Worker from "../models/Worker.js";
import ContactRequest from "../models/ContactRequest.js";
import { asyncHandler } from "../middleware/errorMiddleware.js";
import { ApiError } from "../utils/ApiError.js";
import { logFromReq } from "../utils/activityLog.js";
import { notify } from "../utils/notify.js";
import { getSettings } from "../utils/settings.js";
import { computeServicePaise, formatRupees } from "../utils/pricing.js";
import { cancelBooking, markBookingCompleted, previewCancellation } from "../utils/paymentService.js";

// Allowed status transitions per role
const TRANSITIONS = {
  worker: { pending: ["accepted", "cancelled"], accepted: ["completed", "cancelled"] },
  customer: { pending: ["cancelled"], accepted: ["cancelled"] },
};

// @desc    Customer books a worker. The price is calculated HERE from the worker's rate - any amount sent by the client is ignored.
// @route   POST /api/bookings
// @access  Private (customer)
export const createBooking = asyncHandler(async (req, res) => {
  const { workerId, scheduledDate, address, description } = req.body;

  if (!mongoose.Types.ObjectId.isValid(workerId)) {
    return res.status(400).json({ success: false, message: "Invalid worker" });
  }
  const worker = await Worker.findById(workerId);
  if (!worker || worker.isSuspended) {
    return res.status(404).json({ success: false, message: "Worker not available" });
  }

  const date = new Date(scheduledDate);
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  if (Number.isNaN(date.getTime()) || date < startOfToday) {
    return res.status(400).json({ success: false, message: "Please choose today or a future date" });
  }

  const unit = req.body.unit === "hour" ? "hour" : "day";
  const quantity = parseInt(req.body.quantity, 10) || 1;
  if (quantity < 1 || quantity > (unit === "hour" ? 24 : 30)) {
    return res.status(400).json({ success: false, message: `Choose between 1 and ${unit === "hour" ? 24 : 30} ${unit}s` });
  }
  const serviceAmountPaise = computeServicePaise(worker, unit, quantity);

  const booking = await Booking.create({
    customer: req.userId, worker: worker._id, category: worker.occupation,
    scheduledDate: date, address, description, unit, quantity,
    serviceAmountPaise, estimatedAmount: serviceAmountPaise / 100,
  });

  await ContactRequest.create({ worker: worker._id, type: "booking", customer: req.userId });
  notify(worker._id, "worker", { type: "booking", title: "New booking request", message: `${req.user.fullName} requested ${quantity} ${unit}${quantity > 1 ? "s" : ""} of ${worker.occupation} work.`, link: "/worker/dashboard" });
  logFromReq(req, "booking.created", {
    entityType: "booking", entityId: booking._id, message: `Booked ${worker.fullName} (${worker.occupation})`,
  });

  res.status(201).json({ success: true, booking });
});

// @desc    List my bookings (customer: bookings I made, worker: bookings I received)
// @route   GET /api/bookings?status=
// @access  Private (customer | worker)
export const getMyBookings = asyncHandler(async (req, res) => {
  const filter = req.userType === "worker" ? { worker: req.userId } : { customer: req.userId };
  if (["pending", "accepted", "completed", "cancelled"].includes(req.query.status)) filter.status = req.query.status;

  const bookings = await Booking.find(filter)
    .sort({ createdAt: -1 })
    .limit(100)
    .populate("worker", "fullName occupation mobile profilePhoto")
    .populate("customer", "fullName mobile");
  res.json({ success: true, count: bookings.length, bookings });
});

const loadOwnBooking = async (req) => {
  const role = req.userType === "worker" ? "worker" : "customer";
  const booking = await Booking.findById(req.params.id);
  if (!booking) throw new ApiError(404, "Booking not found");
  const owner = role === "worker" ? booking.worker : booking.customer;
  if (String(owner) !== String(req.userId)) throw new ApiError(403, "This is not your booking");
  return { booking, role };
};

// @desc    What would I get back if I cancelled now? (shown before the user confirms)
// @route   GET /api/bookings/:id/cancellation-preview
// @access  Private (customer | worker)
export const getCancellationPreview = asyncHandler(async (req, res) => {
  const { booking, role } = await loadOwnBooking(req);
  if (!["pending", "accepted"].includes(booking.status)) throw new ApiError(400, `A ${booking.status} booking cannot be cancelled`);
  res.json({ success: true, preview: await previewCancellation(booking, role) });
});

// @desc    Change a booking's status (accept / complete / cancel)
// @route   PUT /api/bookings/:id/status
// @access  Private (customer | worker - must be a party to the booking)
export const updateBookingStatus = asyncHandler(async (req, res) => {
  const { status, reason } = req.body;
  const { booking, role } = await loadOwnBooking(req);

  const allowed = TRANSITIONS[role][booking.status] || [];
  if (!allowed.includes(status)) {
    return res.status(400).json({ success: false, message: `A ${booking.status} booking cannot be marked ${status}` });
  }

  if (status === "cancelled") {
    const result = await cancelBooking({ bookingId: booking._id, by: role, byId: req.userId, reason: reason || "" });
    const other = role === "worker" ? [booking.customer, "customer"] : [booking.worker, "worker"];
    const refundNote = result.wasPaid && result.refund?.refundPaise ? ` ${formatRupees(result.refund.refundPaise)} will be refunded.` : "";
    notify(other[0], other[1], { type: "booking", title: "Booking cancelled", message: `The booking was cancelled by the ${role}.${role === "worker" && refundNote ? refundNote : ""}`, link: other[1] === "worker" ? "/worker/dashboard" : "/my-bookings" });
    logFromReq(req, "booking.cancelled", { entityType: "booking", entityId: booking._id, message: `Booking marked cancelled${result.wasPaid ? ` (refund ${result.percent}%)` : ""}` });
    return res.json({ success: true, booking: result.booking, refund: result.refund, refundPercent: result.wasPaid ? result.percent : null });
  }

  if (status === "completed") {
    const settings = await getSettings();
    if (settings.policy.requirePaymentBeforeCompletion && booking.paymentStatus !== "paid") {
      return res.status(400).json({ success: false, message: "The customer has not paid for this booking yet. Ask them to pay before marking it completed." });
    }
  }

  const stamp = status === "accepted" ? { acceptedAt: new Date() } : { completedAt: new Date() };
  // conditional update => two simultaneous requests cannot both apply the transition
  const updated = await Booking.findOneAndUpdate({ _id: booking._id, status: booking.status }, { $set: { status, ...stamp } }, { new: true });
  if (!updated) return res.status(409).json({ success: false, message: "Booking was just updated. Please refresh." });

  if (status === "accepted") {
    notify(booking.customer, "customer", { type: "booking", title: "Booking accepted", message: updated.paymentStatus === "paid" ? "Your worker accepted the booking." : "Your worker accepted the booking. You can pay now from My Bookings.", link: "/my-bookings" });
  }
  if (status === "completed") {
    await markBookingCompleted(updated);
    notify(booking.customer, "customer", { type: "booking", title: "Job completed", message: "Your booking was marked completed. Please leave a review.", link: "/my-bookings" });
    notify(booking.worker, "worker", { type: "payout", title: "Earnings recorded", message: "Your earnings for this job will be available for payout after the review period.", link: "/worker/dashboard" });
  }
  logFromReq(req, `booking.${status}`, { entityType: "booking", entityId: booking._id, message: `Booking marked ${status}` });
  res.json({ success: true, booking: updated });
});

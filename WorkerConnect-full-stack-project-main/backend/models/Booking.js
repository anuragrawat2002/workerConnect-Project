import mongoose from "mongoose";
import { pricingSchema } from "./schemas/pricingSchema.js";

// A customer's request to hire a worker. Powers the admin booking statistics/trends.
const bookingSchema = new mongoose.Schema(
  {
    customer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    worker: { type: mongoose.Schema.Types.ObjectId, ref: "Worker", required: true },
    category: { type: String, required: true, trim: true }, // snapshot of the worker's occupation at booking time
    description: { type: String, default: "", maxlength: 1000 },
    address: { type: String, required: true, trim: true, maxlength: 300 },
    scheduledDate: { type: Date, required: true },
    estimatedAmount: { type: Number, default: 0, min: 0 }, // display only (INR). Real money fields below are in paise.

    // Priced on the server from the worker's rate - the client never supplies a price
    unit: { type: String, enum: ["day", "hour"], default: "day" },
    quantity: { type: Number, default: 1, min: 1, max: 60 },
    serviceAmountPaise: { type: Number, default: 0 },
    pricing: { type: pricingSchema, default: undefined }, // commission snapshot, frozen when the Razorpay order is created

    paymentStatus: {
      type: String,
      enum: ["unpaid", "pending", "paid", "refund_pending", "partially_refunded", "refunded"],
      default: "unpaid",
    },
    paidAt: { type: Date, default: null },
    payment: { type: mongoose.Schema.Types.ObjectId, ref: "Payment", default: null },
    refundPercent: { type: Number, default: null }, // refund % decided by the cancellation policy at cancel time

    status: { type: String, enum: ["pending", "accepted", "completed", "cancelled"], default: "pending" },
    acceptedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    cancelledBy: { type: String, enum: ["customer", "worker", "admin", null], default: null },
    cancelReason: { type: String, default: "", maxlength: 300 },
  },
  { timestamps: true }
);

bookingSchema.index({ status: 1, createdAt: -1 });
bookingSchema.index({ worker: 1, createdAt: -1 });
bookingSchema.index({ customer: 1, createdAt: -1 });
bookingSchema.index({ category: 1 });
bookingSchema.index({ createdAt: -1 });
bookingSchema.index({ paymentStatus: 1, status: 1 });

export default mongoose.model("Booking", bookingSchema);

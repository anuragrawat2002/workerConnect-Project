import mongoose from "mongoose";
import { pricingSchema } from "./schemas/pricingSchema.js";

// One document per Razorpay order. All amounts are integer paise.
const refundSchema = new mongoose.Schema(
  {
    key: { type: String, required: true }, // our own idempotency key, sent to Razorpay in notes/receipt
    razorpayRefundId: { type: String, default: "" },
    amountPaise: { type: Number, required: true },
    status: { type: String, enum: ["initiating", "pending", "processed", "failed"], default: "initiating" },
    reason: { type: String, default: "" },
    initiatedBy: { type: String, enum: ["customer", "worker", "admin", "system", "external"], default: "system" },
    initiatedById: { type: mongoose.Schema.Types.ObjectId, default: null },
    speed: { type: String, default: "normal" },
    failureReason: { type: String, default: "" },
    createdAt: { type: Date, default: Date.now },
    processedAt: { type: Date, default: null },
  }
);

const paymentSchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", required: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    worker: { type: mongoose.Schema.Types.ObjectId, ref: "Worker", required: true },

    razorpayOrderId: { type: String, required: true },
    razorpayPaymentId: { type: String, default: undefined },
    amountPaise: { type: Number, required: true },
    currency: { type: String, default: "INR" },

    status: {
      type: String,
      enum: ["created", "pending", "paid", "failed", "refund_pending", "partially_refunded", "refunded"],
      default: "created",
    },
    isPaid: { type: Boolean, default: false }, // true once verified; unique per booking (see index) => no double payment
    isDuplicate: { type: Boolean, default: false }, // a second successful payment for an already-paid booking (auto-refunded)

    pricing: { type: pricingSchema, required: true }, // commission snapshot
    method: { type: String, default: "" },
    failureCode: { type: String, default: "" },
    failureReason: { type: String, default: "" },
    attempts: { type: Number, default: 0 },
    paidAt: { type: Date, default: null },

    refunds: { type: [refundSchema], default: [] },
    refundReservedPaise: { type: Number, default: 0 }, // initiating + pending + processed refunds
    refundedPaise: { type: Number, default: 0 }, // processed refunds only
  },
  { timestamps: true }
);

paymentSchema.index({ razorpayOrderId: 1 }, { unique: true });
paymentSchema.index({ razorpayPaymentId: 1 }, { unique: true, partialFilterExpression: { razorpayPaymentId: { $type: "string" } } });
// At most ONE verified payment per booking, enforced by the database
paymentSchema.index({ booking: 1 }, { unique: true, partialFilterExpression: { isPaid: true } });
paymentSchema.index({ customer: 1, createdAt: -1 });
paymentSchema.index({ worker: 1, createdAt: -1 });
paymentSchema.index({ status: 1, createdAt: -1 });
paymentSchema.index({ createdAt: -1 });

export default mongoose.model("Payment", paymentSchema);

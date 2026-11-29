import mongoose from "mongoose";

// The worker's earning for ONE booking. The unique index on `booking` guarantees a booking can never be paid out twice.
// awaiting_completion -> pending (job done, hold period) -> approved (admin) -> paid
//                                              \-> processing (Razorpay Route transfer) -> paid | failed
const payoutSchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", required: true },
    worker: { type: mongoose.Schema.Types.ObjectId, ref: "Worker", required: true },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    payment: { type: mongoose.Schema.Types.ObjectId, ref: "Payment", required: true },

    status: {
      type: String,
      enum: ["awaiting_completion", "pending", "approved", "processing", "paid", "failed", "cancelled"],
      default: "awaiting_completion",
    },
    // net of refunds, integer paise
    servicePaise: { type: Number, default: 0 },
    platformFeePaise: { type: Number, default: 0 },
    deductedFromWorkerPaise: { type: Number, default: 0 },
    amountPaise: { type: Number, required: true }, // what the worker should receive

    completedAt: { type: Date, default: null },
    eligibleAt: { type: Date, default: null },

    mode: { type: String, enum: ["manual", "route"], default: "manual" },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
    paidBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    paidAt: { type: Date, default: null },
    paidAmountPaise: { type: Number, default: 0 },
    payoutMethod: { type: String, default: "" }, // upi | bank | other
    reference: { type: String, default: "" }, // UTR / transaction reference
    note: { type: String, default: "" },
    clawbackPaise: { type: Number, default: 0 }, // set if a refund happened after the payout was already sent

    transferId: { type: String, default: undefined }, // Razorpay Route transfer id
    transferStatus: { type: String, default: "" },
    transferError: { type: String, default: "" },
    attempts: { type: Number, default: 0 },
  },
  { timestamps: true }
);

payoutSchema.index({ booking: 1 }, { unique: true });
payoutSchema.index({ transferId: 1 }, { unique: true, partialFilterExpression: { transferId: { $type: "string" } } });
payoutSchema.index({ worker: 1, createdAt: -1 });
payoutSchema.index({ status: 1, eligibleAt: 1 });

export default mongoose.model("Payout", payoutSchema);

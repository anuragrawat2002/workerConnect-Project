import mongoose from "mongoose";

// Commission snapshot stored on every booking/payment so history stays accurate when rates change later.
// All amounts are integer paise.
export const pricingSchema = new mongoose.Schema(
  {
    servicePaise: { type: Number, required: true },
    platformFeePercent: { type: Number, default: 0 },
    fixedFeePaise: { type: Number, default: 0 },
    platformFeePaise: { type: Number, required: true },
    taxPercent: { type: Number, default: 0 },
    taxPaise: { type: Number, default: 0 },
    discountPaise: { type: Number, default: 0 },
    feeMode: { type: String, enum: ["deduct_from_worker", "add_to_customer"], default: "deduct_from_worker" },
    totalPaise: { type: Number, required: true },
    workerPayablePaise: { type: Number, required: true },
  },
  { _id: false }
);

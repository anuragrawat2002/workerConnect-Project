import mongoose from "mongoose";

// Idempotency ledger for Razorpay webhooks (delivery is at-least-once). Unique eventId => each event is processed once.
const webhookEventSchema = new mongoose.Schema(
  {
    eventId: { type: String, required: true },
    event: { type: String, default: "" },
    status: { type: String, enum: ["processing", "processed", "failed"], default: "processing" },
    error: { type: String, default: "" },
    attempts: { type: Number, default: 1 },
    createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 60 }, // keep 60 days
  },
  { versionKey: false }
);
webhookEventSchema.index({ eventId: 1 }, { unique: true });

export default mongoose.model("WebhookEvent", webhookEventSchema);

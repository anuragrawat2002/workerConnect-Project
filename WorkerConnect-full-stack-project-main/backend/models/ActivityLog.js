import mongoose from "mongoose";

// Append-only audit trail shown on the admin "System Activity Logs" page.
const activityLogSchema = new mongoose.Schema(
  {
    actor: { type: mongoose.Schema.Types.ObjectId, default: null },
    actorType: { type: String, enum: ["customer", "worker", "admin", "system"], default: "system" },
    actorName: { type: String, default: "" },
    action: { type: String, required: true }, // dotted name, e.g. "auth.login", "booking.created", "admin.worker.verify"
    entityType: { type: String, default: "" },
    entityId: { type: mongoose.Schema.Types.ObjectId, default: null },
    message: { type: String, default: "" },
    meta: { type: mongoose.Schema.Types.Mixed, default: undefined },
    ip: { type: String, default: "" },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

activityLogSchema.index({ createdAt: -1 });
activityLogSchema.index({ action: 1, createdAt: -1 });
activityLogSchema.index({ actorType: 1, createdAt: -1 });

export default mongoose.model("ActivityLog", activityLogSchema);

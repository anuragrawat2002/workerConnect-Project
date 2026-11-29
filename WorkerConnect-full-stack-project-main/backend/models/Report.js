import mongoose from "mongoose";

// Complaints / reports filed by customers or workers (fake profile, fraud, abuse, bad review...).
const reportSchema = new mongoose.Schema(
  {
    reporter: { type: mongoose.Schema.Types.ObjectId, required: true },
    reporterType: { type: String, enum: ["customer", "worker"], required: true },
    reporterName: { type: String, default: "" }, // snapshot so the report stays readable if the account is deleted

    targetType: { type: String, enum: ["worker", "customer", "review", "booking"], required: true },
    target: { type: mongoose.Schema.Types.ObjectId, required: true },

    category: {
      type: String,
      enum: ["fake_profile", "abusive_behavior", "fraud", "poor_service", "payment_issue", "inappropriate_review", "other"],
      default: "other",
    },
    description: { type: String, default: "", maxlength: 1500 },

    status: { type: String, enum: ["open", "in_review", "resolved", "dismissed"], default: "open" },
    adminNote: { type: String, default: "", maxlength: 1000 },
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    resolvedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

reportSchema.index({ status: 1, createdAt: -1 });
reportSchema.index({ targetType: 1, target: 1 });

export default mongoose.model("Report", reportSchema);

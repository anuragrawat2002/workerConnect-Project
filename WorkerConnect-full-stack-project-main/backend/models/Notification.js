import mongoose from "mongoose";

const notificationSchema = new mongoose.Schema(
  {
    recipient: { type: mongoose.Schema.Types.ObjectId, required: true },
    recipientType: { type: String, enum: ["customer", "worker", "admin"], required: true },
    type: { type: String, default: "info" },
    title: { type: String, required: true },
    message: { type: String, default: "" },
    link: { type: String, default: "" },
    isRead: { type: Boolean, default: false },
  },
  { timestamps: true }
);
notificationSchema.index({ recipient: 1, recipientType: 1, createdAt: -1 });

export default mongoose.model("Notification", notificationSchema);

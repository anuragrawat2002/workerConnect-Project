import mongoose from "mongoose";
import Report from "../models/Report.js";
import Worker from "../models/Worker.js";
import User from "../models/User.js";
import Review from "../models/Review.js";
import Booking from "../models/Booking.js";
import { asyncHandler } from "../middleware/errorMiddleware.js";
import { logFromReq } from "../utils/activityLog.js";

const TARGET_MODELS = { worker: Worker, customer: User, review: Review, booking: Booking };

// @desc    File a complaint / report against a worker, customer, review or booking
// @route   POST /api/reports
// @access  Private (customer | worker)
export const createReport = asyncHandler(async (req, res) => {
  const { targetType, targetId, category = "other", description = "" } = req.body;

  if (!mongoose.Types.ObjectId.isValid(targetId)) {
    return res.status(400).json({ success: false, message: "Invalid target" });
  }
  if (String(targetId) === String(req.userId)) {
    return res.status(400).json({ success: false, message: "You cannot report yourself" });
  }
  const target = await TARGET_MODELS[targetType].findById(targetId);
  if (!target) return res.status(404).json({ success: false, message: "The reported item no longer exists" });

  const duplicate = await Report.exists({
    reporter: req.userId, targetType, target: targetId, status: { $in: ["open", "in_review"] },
  });
  if (duplicate) {
    return res.status(400).json({ success: false, message: "You have already reported this. Our team is reviewing it." });
  }

  const report = await Report.create({
    reporter: req.userId,
    reporterType: req.userType === "worker" ? "worker" : "customer",
    reporterName: req.user.fullName,
    targetType, target: targetId, category, description,
  });

  logFromReq(req, "report.created", {
    entityType: "report", entityId: report._id, message: `Filed a ${category.replace(/_/g, " ")} report against a ${targetType}`,
  });
  res.status(201).json({ success: true, message: "Report submitted. Our team will review it.", report });
});

import mongoose from "mongoose";
import Booking from "../../models/Booking.js";
import Report from "../../models/Report.js";
import Review from "../../models/Review.js";
import Worker from "../../models/Worker.js";
import User from "../../models/User.js";
import ActivityLog from "../../models/ActivityLog.js";
import { asyncHandler } from "../../middleware/errorMiddleware.js";
import { logFromReq } from "../../utils/activityLog.js";
import { escapeRegex, getPagination, paged } from "../../utils/helpers.js";
import { recalculateWorkerRating } from "../reviewController.js";

const clean = (v, max = 1000) => String(v || "").trim().slice(0, max);
const validDate = (v) => (v && !Number.isNaN(new Date(v).getTime()) ? new Date(v) : null);

/* -------------------------------- Bookings -------------------------------- */

// @route GET /api/admin/bookings?status=&category=&from=&to=&page=&limit=
export const listBookings = asyncHandler(async (req, res) => {
  const { status, category, from, to } = req.query;
  const { page, limit, skip } = getPagination(req.query, 15);

  const query = {};
  if (["pending", "accepted", "completed", "cancelled"].includes(status)) query.status = status;
  if (category) query.category = category;
  const f = validDate(from), t = validDate(to);
  if (f || t) query.createdAt = { ...(f && { $gte: f }), ...(t && { $lte: t }) };

  const [total, bookings] = await Promise.all([
    Booking.countDocuments(query),
    Booking.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit)
      .populate("customer", "fullName mobile").populate("worker", "fullName mobile occupation").lean(),
  ]);
  res.json({ success: true, ...paged(total, page, limit), bookings });
});

/* -------------------------- Reports & complaints -------------------------- */

// Attach a readable label for what each report points at (worker / customer / review / booking)
const attachTargets = async (reports) => {
  const ids = (type) => [...new Set(reports.filter((r) => r.targetType === type).map((r) => String(r.target)))];
  const [workers, customers, reviews, bookings] = await Promise.all([
    Worker.find({ _id: { $in: ids("worker") } }).select("fullName mobile occupation isSuspended").lean(),
    User.find({ _id: { $in: ids("customer") } }).select("fullName mobile isSuspended").lean(),
    Review.find({ _id: { $in: ids("review") } }).populate("worker", "fullName").populate("customer", "fullName").lean(),
    Booking.find({ _id: { $in: ids("booking") } }).select("category status scheduledDate").lean(),
  ]);
  const index = (arr) => new Map(arr.map((d) => [String(d._id), d]));
  const maps = { worker: index(workers), customer: index(customers), review: index(reviews), booking: index(bookings) };

  return reports.map((r) => {
    const doc = maps[r.targetType].get(String(r.target));
    let targetInfo = { exists: false, label: "Deleted item", sub: "" };
    if (doc) {
      targetInfo = { exists: true, suspended: !!doc.isSuspended };
      if (r.targetType === "worker") Object.assign(targetInfo, { label: doc.fullName, sub: `${doc.occupation} · ${doc.mobile}` });
      if (r.targetType === "customer") Object.assign(targetInfo, { label: doc.fullName, sub: doc.mobile });
      if (r.targetType === "review") {
        Object.assign(targetInfo, {
          label: `${doc.rating}★ review by ${doc.customer?.fullName || "unknown"}`,
          sub: `${doc.comment ? doc.comment.slice(0, 120) : "(no comment)"} — for ${doc.worker?.fullName || "unknown"}`,
        });
      }
      if (r.targetType === "booking") Object.assign(targetInfo, { label: `${doc.category} booking`, sub: `${doc.status} · ${new Date(doc.scheduledDate).toLocaleDateString("en-IN")}` });
    }
    return { ...r, targetInfo };
  });
};

// @route GET /api/admin/reports?status=&category=&targetType=&page=&limit=
export const listReports = asyncHandler(async (req, res) => {
  const { status, category, targetType } = req.query;
  const { page, limit, skip } = getPagination(req.query, 15);

  const query = {};
  if (status === "pending") query.status = { $in: ["open", "in_review"] };
  else if (["open", "in_review", "resolved", "dismissed"].includes(status)) query.status = status;
  if (category) query.category = category;
  if (targetType) query.targetType = targetType;

  const [total, reports, countAgg] = await Promise.all([
    Report.countDocuments(query),
    Report.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Report.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
  ]);
  const counts = { open: 0, in_review: 0, resolved: 0, dismissed: 0, ...Object.fromEntries(countAgg.map((c) => [c._id, c.n])) };

  res.json({ success: true, ...paged(total, page, limit), counts, reports: await attachTargets(reports) });
});

// @route PUT /api/admin/reports/:id   body: { status, adminNote? }
export const updateReport = asyncHandler(async (req, res) => {
  const { status, adminNote } = req.body;
  const update = { status };
  if (adminNote !== undefined) update.adminNote = clean(adminNote);
  if (status === "resolved" || status === "dismissed") {
    update.resolvedBy = req.userId;
    update.resolvedAt = new Date();
  } else {
    update.resolvedBy = null;
    update.resolvedAt = null;
  }

  const report = await Report.findByIdAndUpdate(req.params.id, update, { new: true });
  if (!report) return res.status(404).json({ success: false, message: "Report not found" });

  // Dismissing a report about a review puts the review back on the public profile
  if (report.targetType === "review" && status === "dismissed") {
    const stillOpen = await Report.exists({
      targetType: "review", target: report.target, status: { $in: ["open", "in_review"] }, _id: { $ne: report._id },
    });
    if (!stillOpen) await Review.updateOne({ _id: report.target }, { isReported: false, reportReason: "" });
  }

  logFromReq(req, `admin.report.${status}`, {
    entityType: "report", entityId: report._id, message: `Marked a ${report.category.replace(/_/g, " ")} report as ${status.replace("_", " ")}`,
  });
  res.json({ success: true, report });
});

/* --------------------------------- Reviews --------------------------------- */

// @route GET /api/admin/reviews?reported=true|false&rating=&keyword=&page=&limit=
export const listReviews = asyncHandler(async (req, res) => {
  const { reported, rating, keyword } = req.query;
  const { page, limit, skip } = getPagination(req.query, 15);

  const query = {};
  if (reported === "true") query.isReported = true;
  if (reported === "false") query.isReported = false;
  if (["1", "2", "3", "4", "5"].includes(rating)) query.rating = Number(rating);
  if (keyword) query.comment = new RegExp(escapeRegex(keyword), "i");

  const [total, reviews, summary] = await Promise.all([
    Review.countDocuments(query),
    Review.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit)
      .populate("worker", "fullName occupation").populate("customer", "fullName").lean(),
    Review.aggregate([{ $group: { _id: null, total: { $sum: 1 }, avg: { $avg: "$rating" }, reported: { $sum: { $cond: ["$isReported", 1, 0] } } } }]),
  ]);

  res.json({
    success: true, ...paged(total, page, limit),
    summary: { total: summary[0]?.total || 0, reported: summary[0]?.reported || 0, averageRating: Math.round((summary[0]?.avg || 0) * 10) / 10 },
    reviews,
  });
});

// @route DELETE /api/admin/reviews/:id
export const deleteReview = asyncHandler(async (req, res) => {
  const review = await Review.findByIdAndDelete(req.params.id);
  if (!review) return res.status(404).json({ success: false, message: "Review not found" });

  await recalculateWorkerRating(review.worker);
  await Report.updateMany(
    { targetType: "review", target: review._id, status: { $in: ["open", "in_review"] } },
    { status: "resolved", adminNote: "Review removed by admin", resolvedBy: req.userId, resolvedAt: new Date() }
  );
  logFromReq(req, "admin.review.delete", { entityType: "review", entityId: review._id, message: "Removed a review" });
  res.json({ success: true, message: "Review removed" });
});

// @route PUT /api/admin/reviews/:id/dismiss-report  - keep the review, clear the flag
export const dismissReviewReport = asyncHandler(async (req, res) => {
  const review = await Review.findByIdAndUpdate(req.params.id, { isReported: false, reportReason: "" }, { new: true });
  if (!review) return res.status(404).json({ success: false, message: "Review not found" });

  await Report.updateMany(
    { targetType: "review", target: review._id, status: { $in: ["open", "in_review"] } },
    { status: "dismissed", resolvedBy: req.userId, resolvedAt: new Date() }
  );
  logFromReq(req, "admin.review.dismiss", { entityType: "review", entityId: review._id, message: "Cleared report flag on a review" });
  res.json({ success: true, review });
});

/* ------------------------------ Activity logs ------------------------------ */

// @route GET /api/admin/logs?actorType=&group=auth|booking|review|report|admin|worker&keyword=&from=&to=&page=&limit=
export const listLogs = asyncHandler(async (req, res) => {
  const { actorType, group, keyword, from, to } = req.query;
  const { page, limit, skip } = getPagination(req.query, 25);

  const query = {};
  if (["customer", "worker", "admin", "system"].includes(actorType)) query.actorType = actorType;
  if (group) query.action = new RegExp(`^${escapeRegex(group)}\\.`);
  if (keyword) {
    const rx = new RegExp(escapeRegex(keyword), "i");
    query.$or = [{ message: rx }, { actorName: rx }, { action: rx }];
  }
  const f = validDate(from), t = validDate(to);
  if (f || t) query.createdAt = { ...(f && { $gte: f }), ...(t && { $lte: t }) };

  const [total, logs] = await Promise.all([
    ActivityLog.countDocuments(query),
    ActivityLog.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
  ]);
  res.json({ success: true, ...paged(total, page, limit), logs });
});

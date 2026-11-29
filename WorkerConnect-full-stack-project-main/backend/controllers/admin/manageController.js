import User from "../../models/User.js";
import Worker from "../../models/Worker.js";
import Booking from "../../models/Booking.js";
import Category from "../../models/Category.js";
import { asyncHandler } from "../../middleware/errorMiddleware.js";
import { logFromReq } from "../../utils/activityLog.js";
import { escapeRegex, getPagination, paged } from "../../utils/helpers.js";
import { PENDING_VERIFICATION, ONLINE_WINDOW_MINUTES } from "./statsController.js";
import { cancelBooking } from "../../utils/paymentService.js";

const notFound = (res, what) => res.status(404).json({ success: false, message: `${what} not found` });
const clean = (v, max = 300) => String(v || "").trim().slice(0, max);

// Active bookings of a deleted account are cancelled (paid ones are refunded in full) so money and stats stay consistent
const cancelOpenBookings = async (filter) => {
  const open = await Booking.find({ ...filter, status: { $in: ["pending", "accepted"] } }).select("_id");
  for (const b of open) {
    await cancelBooking({ bookingId: b._id, by: "admin", reason: "Account removed by admin" }).catch((e) => console.error("cancelOpenBookings:", e.message));
  }
};

const verificationFilter = (status) => {
  if (status === "pending") return PENDING_VERIFICATION;
  if (status === "verified") return { isVerified: true };
  if (status === "rejected") return { isVerified: false, verificationStatus: "rejected" };
  return {};
};

/* ------------------------------ Customers ------------------------------ */

// @route GET /api/admin/users?keyword=&status=active|suspended&page=&limit=
export const listUsers = asyncHandler(async (req, res) => {
  const { keyword, status } = req.query;
  const { page, limit, skip } = getPagination(req.query);

  const query = { role: "customer" };
  if (keyword) {
    const rx = new RegExp(escapeRegex(keyword), "i");
    query.$or = [{ fullName: rx }, { mobile: rx }, { email: rx }];
  }
  if (status === "suspended") query.isSuspended = true;
  if (status === "active") query.isSuspended = false;

  const [total, users] = await Promise.all([
    User.countDocuments(query),
    User.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
  ]);

  const counts = await Booking.aggregate([
    { $match: { customer: { $in: users.map((u) => u._id) } } },
    { $group: { _id: "$customer", bookings: { $sum: 1 } } },
  ]);
  const byUser = new Map(counts.map((c) => [String(c._id), c.bookings]));
  users.forEach((u) => (u.bookingCount = byUser.get(String(u._id)) || 0));

  res.json({ success: true, ...paged(total, page, limit), users });
});

/* ------------------------------- Workers ------------------------------- */

// @route GET /api/admin/workers?keyword=&status=&verification=&category=&online=true&page=&limit=
export const listWorkers = asyncHandler(async (req, res) => {
  const { keyword, status, verification, category, online } = req.query;
  const { page, limit, skip } = getPagination(req.query);
  const onlineSince = new Date(Date.now() - ONLINE_WINDOW_MINUTES * 60 * 1000);

  const query = { ...verificationFilter(verification) };
  if (keyword) {
    const rx = new RegExp(escapeRegex(keyword), "i");
    query.$or = [{ fullName: rx }, { mobile: rx }, { email: rx }];
  }
  if (status === "suspended") query.isSuspended = true;
  if (status === "active") query.isSuspended = false;
  if (category) query.occupation = category;
  if (online === "true") {
    Object.assign(query, { isSuspended: false, availability: { $ne: "Offline" }, lastActiveAt: { $gte: onlineSince } });
  }

  const [total, workers] = await Promise.all([
    Worker.countDocuments(query),
    Worker.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
  ]);

  const counts = await Booking.aggregate([
    { $match: { worker: { $in: workers.map((w) => w._id) } } },
    { $group: { _id: "$worker", bookings: { $sum: 1 }, completed: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } } } },
  ]);
  const byWorker = new Map(counts.map((c) => [String(c._id), c]));
  workers.forEach((w) => {
    const c = byWorker.get(String(w._id));
    w.bookingCount = c?.bookings || 0;
    w.completedCount = c?.completed || 0;
    w.isOnline = !w.isSuspended && w.availability !== "Offline" && new Date(w.lastActiveAt) >= onlineSince;
    w.verificationStatus = w.isVerified ? "verified" : w.verificationStatus || "pending";
  });

  res.json({ success: true, ...paged(total, page, limit), workers });
});

/* ---------------------------- Verification queue ---------------------------- */

// @route GET /api/admin/verifications?status=pending|rejected|verified|all&keyword=&page=&limit=
export const listVerifications = asyncHandler(async (req, res) => {
  const status = ["pending", "rejected", "verified", "all"].includes(req.query.status) ? req.query.status : "pending";
  const { page, limit, skip } = getPagination(req.query, 12, 50);

  const query = { ...verificationFilter(status) };
  if (req.query.keyword) {
    const rx = new RegExp(escapeRegex(req.query.keyword), "i");
    query.$or = [{ fullName: rx }, { mobile: rx }, { occupation: rx }];
  }

  const [total, workers] = await Promise.all([
    Worker.countDocuments(query),
    // oldest request first so nobody waits forever; history views show newest first
    Worker.find(query).sort({ createdAt: status === "pending" ? 1 : -1 }).skip(skip).limit(limit).lean(),
  ]);
  workers.forEach((w) => (w.verificationStatus = w.isVerified ? "verified" : w.verificationStatus || "pending"));

  res.json({ success: true, ...paged(total, page, limit), workers });
});

// @route PUT /api/admin/workers/:id/verify   (alias: /approve)
export const verifyWorker = asyncHandler(async (req, res) => {
  const worker = await Worker.findByIdAndUpdate(
    req.params.id,
    { isVerified: true, verificationStatus: "verified", verificationNote: "", verifiedAt: new Date() },
    { new: true }
  );
  if (!worker) return notFound(res, "Worker");
  logFromReq(req, "admin.worker.verify", { entityType: "worker", entityId: worker._id, message: `Verified worker ${worker.fullName}` });
  res.json({ success: true, worker });
});

// @route PUT /api/admin/workers/:id/reject   body: { reason }
export const rejectWorker = asyncHandler(async (req, res) => {
  const reason = clean(req.body.reason);
  const worker = await Worker.findByIdAndUpdate(
    req.params.id,
    { isVerified: false, verificationStatus: "rejected", verificationNote: reason, verifiedAt: null },
    { new: true }
  );
  if (!worker) return notFound(res, "Worker");
  logFromReq(req, "admin.worker.reject", {
    entityType: "worker", entityId: worker._id, message: `Rejected verification of ${worker.fullName}`, meta: { reason },
  });
  res.json({ success: true, worker });
});

/* ------------------------ Suspend / reactivate / delete ------------------------ */

const suspension = (Model, type, suspend) =>
  asyncHandler(async (req, res) => {
    const filter = type === "customer" ? { _id: req.params.id, role: "customer" } : { _id: req.params.id };
    const update = suspend
      ? { isSuspended: true, suspensionReason: clean(req.body?.reason), suspendedAt: new Date() }
      : { isSuspended: false, suspensionReason: "", suspendedAt: null };
    const doc = await Model.findOneAndUpdate(filter, update, { new: true });
    if (!doc) return notFound(res, type === "customer" ? "User" : "Worker");
    logFromReq(req, `admin.${type}.${suspend ? "suspend" : "reactivate"}`, {
      entityType: type, entityId: doc._id,
      message: `${suspend ? "Suspended" : "Reactivated"} ${type} ${doc.fullName}`,
      meta: suspend ? { reason: update.suspensionReason } : undefined,
    });
    res.json({ success: true, [type === "customer" ? "user" : "worker"]: doc });
  });

export const suspendUser = suspension(User, "customer", true);
export const reactivateUser = suspension(User, "customer", false);
export const suspendWorker = suspension(Worker, "worker", true);
export const reactivateWorker = suspension(Worker, "worker", false);

export const deleteUser = asyncHandler(async (req, res) => {
  const user = await User.findOneAndDelete({ _id: req.params.id, role: "customer" });
  if (!user) return notFound(res, "User");
  await cancelOpenBookings({ customer: user._id });
  logFromReq(req, "admin.customer.delete", { entityType: "customer", entityId: user._id, message: `Deleted customer ${user.fullName}` });
  res.json({ success: true, message: "User deleted" });
});

export const deleteWorker = asyncHandler(async (req, res) => {
  const worker = await Worker.findByIdAndDelete(req.params.id);
  if (!worker) return notFound(res, "Worker");
  await cancelOpenBookings({ worker: worker._id });
  logFromReq(req, "admin.worker.delete", { entityType: "worker", entityId: worker._id, message: `Deleted worker ${worker.fullName}` });
  res.json({ success: true, message: "Worker account deleted" });
});

/* -------------------------------- Categories -------------------------------- */

const validName = (name) => name.length >= 2 && name.length <= 40;
const sameName = (name, excludeId) =>
  Category.findOne({ name: new RegExp(`^${escapeRegex(name)}$`, "i"), ...(excludeId && { _id: { $ne: excludeId } }) });

// @route GET /api/admin/categories
export const listCategories = asyncHandler(async (req, res) => {
  const [categories, workerAgg, bookingAgg] = await Promise.all([
    Category.find().sort({ name: 1 }).lean(),
    Worker.aggregate([{ $group: { _id: "$occupation", n: { $sum: 1 } } }]),
    Booking.aggregate([{ $group: { _id: "$category", n: { $sum: 1 } } }]),
  ]);
  const w = new Map(workerAgg.map((r) => [r._id, r.n]));
  const b = new Map(bookingAgg.map((r) => [r._id, r.n]));
  categories.forEach((c) => {
    c.workerCount = w.get(c.name) || 0;
    c.bookingCount = b.get(c.name) || 0;
    c.isActive = c.isActive !== false;
  });
  res.json({ success: true, categories });
});

// @route POST /api/admin/categories   body: { name, icon?, description? }
export const createCategory = asyncHandler(async (req, res) => {
  const name = clean(req.body.name, 40);
  if (!validName(name)) return res.status(400).json({ success: false, message: "Category name must be 2-40 characters" });
  if (await sameName(name)) return res.status(400).json({ success: false, message: "A category with this name already exists" });

  const category = await Category.create({ name, icon: clean(req.body.icon, 40), description: clean(req.body.description) });
  logFromReq(req, "admin.category.create", { entityType: "category", entityId: category._id, message: `Created category "${name}"` });
  res.status(201).json({ success: true, category });
});

// @route PUT /api/admin/categories/:id   body: { name?, icon?, description?, isActive? }
// Renaming cascades to workers and bookings so history stays consistent.
export const updateCategory = asyncHandler(async (req, res) => {
  const category = await Category.findById(req.params.id);
  if (!category) return notFound(res, "Category");

  const oldName = category.name;
  if (req.body.name !== undefined) {
    const name = clean(req.body.name, 40);
    if (!validName(name)) return res.status(400).json({ success: false, message: "Category name must be 2-40 characters" });
    if (await sameName(name, category._id)) return res.status(400).json({ success: false, message: "A category with this name already exists" });
    category.name = name;
  }
  if (req.body.icon !== undefined) category.icon = clean(req.body.icon, 40);
  if (req.body.description !== undefined) category.description = clean(req.body.description);
  if (req.body.isActive !== undefined) category.isActive = Boolean(req.body.isActive);
  await category.save();

  if (oldName !== category.name) {
    await Promise.all([
      Worker.updateMany({ occupation: oldName }, { occupation: category.name }),
      Booking.updateMany({ category: oldName }, { category: category.name }),
    ]);
  }
  logFromReq(req, "admin.category.update", {
    entityType: "category", entityId: category._id,
    message: oldName !== category.name ? `Renamed category "${oldName}" to "${category.name}"` : `Updated category "${category.name}"`,
  });
  res.json({ success: true, category });
});

// @route DELETE /api/admin/categories/:id  (blocked while workers/bookings still use it - deactivate instead)
export const deleteCategory = asyncHandler(async (req, res) => {
  const category = await Category.findById(req.params.id);
  if (!category) return notFound(res, "Category");

  const [workers, bookings] = await Promise.all([
    Worker.countDocuments({ occupation: category.name }),
    Booking.countDocuments({ category: category.name }),
  ]);
  if (workers || bookings) {
    return res.status(409).json({
      success: false,
      message: `"${category.name}" is used by ${workers} worker(s) and ${bookings} booking(s). Deactivate it instead of deleting.`,
    });
  }
  await category.deleteOne();
  logFromReq(req, "admin.category.delete", { entityType: "category", entityId: category._id, message: `Deleted category "${category.name}"` });
  res.json({ success: true, message: "Category deleted" });
});

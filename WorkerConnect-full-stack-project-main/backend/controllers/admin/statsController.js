import User from "../../models/User.js";
import Worker from "../../models/Worker.js";
import Booking from "../../models/Booking.js";
import Report from "../../models/Report.js";
import Review from "../../models/Review.js";
import Category from "../../models/Category.js";
import { asyncHandler } from "../../middleware/errorMiddleware.js";
import { buildBuckets, DEFAULT_TZ } from "../../utils/dates.js";
import { revenueSummary } from "../../utils/revenue.js";

// "Online" = worker is not suspended, hasn't set themselves Offline, and was seen in the last N minutes.
// "Active" = not suspended and seen in the last N days.
// lastActiveAt is refreshed on login, on every authenticated request (max 1/min) and by the worker app heartbeat.
export const ONLINE_WINDOW_MINUTES = Number(process.env.ONLINE_WINDOW_MINUTES) || 5;
const ACTIVE_WINDOW_DAYS = Number(process.env.ACTIVE_WINDOW_DAYS) || 30;

export const PENDING_VERIFICATION = { isVerified: false, verificationStatus: { $ne: "rejected" } };

// @desc    Headline numbers for the dashboard cards - all computed live from MongoDB
// @route   GET /api/admin/stats
// @access  Private (admin)
export const getStats = asyncHandler(async (req, res) => {
  const now = Date.now();
  const onlineSince = new Date(now - ONLINE_WINDOW_MINUTES * 60 * 1000);
  const activeSince = new Date(now - ACTIVE_WINDOW_DAYS * 24 * 60 * 60 * 1000);

  const [
    customers, workers, suspendedCustomers, suspendedWorkers, activeWorkers, onlineWorkers,
    verifiedWorkers, pendingVerification, rejectedWorkers, bookingAgg,
    openReports, totalReports, totalReviews, reportedReviews, totalCategories, activeCategories, revenue,
  ] = await Promise.all([
    User.countDocuments({ role: "customer" }),
    Worker.countDocuments(),
    User.countDocuments({ role: "customer", isSuspended: true }),
    Worker.countDocuments({ isSuspended: true }),
    Worker.countDocuments({ isSuspended: false, lastActiveAt: { $gte: activeSince } }),
    Worker.countDocuments({ isSuspended: false, availability: { $ne: "Offline" }, lastActiveAt: { $gte: onlineSince } }),
    Worker.countDocuments({ isVerified: true }),
    Worker.countDocuments(PENDING_VERIFICATION),
    Worker.countDocuments({ isVerified: false, verificationStatus: "rejected" }),
    Booking.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
    Report.countDocuments({ status: { $in: ["open", "in_review"] } }),
    Report.countDocuments(),
    Review.countDocuments(),
    Review.countDocuments({ isReported: true }),
    Category.countDocuments(),
    Category.countDocuments({ isActive: { $ne: false } }),
    revenueSummary(),
  ]);

  const byStatus = Object.fromEntries(bookingAgg.map((b) => [b._id, b.count]));
  const bookings = {
    pending: byStatus.pending || 0,
    accepted: byStatus.accepted || 0,
    completed: byStatus.completed || 0,
    cancelled: byStatus.cancelled || 0,
  };
  bookings.total = bookings.pending + bookings.accepted + bookings.completed + bookings.cancelled;

  res.json({
    success: true,
    stats: {
      users: { total: customers + workers, customers, workers, suspendedCustomers, suspendedWorkers },
      workers: {
        total: workers, active: activeWorkers, online: onlineWorkers, verified: verifiedWorkers,
        pendingVerification, rejected: rejectedWorkers, suspended: suspendedWorkers,
      },
      bookings,
      reports: { open: openReports, total: totalReports },
      reviews: { total: totalReviews, reported: reportedReviews },
      categories: { total: totalCategories, active: activeCategories },
      revenue: {
        volumePaise: revenue.volumePaise, netVolumePaise: revenue.netVolumePaise, platformRevenuePaise: revenue.platformRevenuePaise,
        pendingPayoutPaise: revenue.payouts.pendingPaise, successfulPayments: revenue.payments.successful,
      },
      definitions: { onlineWindowMinutes: ONLINE_WINDOW_MINUTES, activeWindowDays: ACTIVE_WINDOW_DAYS },
      generatedAt: new Date(),
    },
  });
});

// @desc    Bookings per day/month, split by status
// @route   GET /api/admin/analytics/bookings-trend?range=7d|30d|90d|12m
// @access  Private (admin)
export const getBookingTrend = asyncHandler(async (req, res) => {
  const { keys, format, start, unit } = buildBuckets(req.query.range);

  const rows = await Booking.aggregate([
    { $match: { createdAt: { $gte: start } } },
    {
      $group: {
        _id: { bucket: { $dateToString: { format, date: "$createdAt", timezone: DEFAULT_TZ } }, status: "$status" },
        count: { $sum: 1 },
      },
    },
  ]);

  const series = new Map(keys.map((k) => [k, { date: k, total: 0, pending: 0, accepted: 0, completed: 0, cancelled: 0 }]));
  for (const r of rows) {
    const point = series.get(r._id.bucket);
    if (!point) continue;
    point[r._id.status] = r.count;
    point.total += r.count;
  }
  const data = [...series.values()];
  res.json({ success: true, unit, total: data.reduce((n, p) => n + p.total, 0), data });
});

// @desc    New customers/workers per day/month plus running total of all users
// @route   GET /api/admin/analytics/user-growth?range=7d|30d|90d|12m
// @access  Private (admin)
export const getUserGrowth = asyncHandler(async (req, res) => {
  const { keys, format, start, unit } = buildBuckets(req.query.range);
  const group = [
    { $match: { createdAt: { $gte: start } } },
    { $group: { _id: { $dateToString: { format, date: "$createdAt", timezone: DEFAULT_TZ } }, count: { $sum: 1 } } },
  ];

  const [customerRows, workerRows, customersBefore, workersBefore] = await Promise.all([
    User.aggregate([{ $match: { role: "customer" } }, ...group]),
    Worker.aggregate(group),
    User.countDocuments({ role: "customer", createdAt: { $lt: start } }),
    Worker.countDocuments({ createdAt: { $lt: start } }),
  ]);

  const c = new Map(customerRows.map((r) => [r._id, r.count]));
  const w = new Map(workerRows.map((r) => [r._id, r.count]));
  let running = customersBefore + workersBefore;
  const data = keys.map((k) => {
    const customers = c.get(k) || 0;
    const workers = w.get(k) || 0;
    running += customers + workers;
    return { date: k, customers, workers, newUsers: customers + workers, totalUsers: running };
  });
  res.json({ success: true, unit, data });
});

// @desc    Most popular categories (bookings first, then searches)
// @route   GET /api/admin/analytics/popular-categories?limit=8
// @access  Private (admin)
export const getPopularCategories = asyncHandler(async (req, res) => {
  const limit = Math.min(20, Math.max(1, parseInt(req.query.limit, 10) || 8));
  const [bookingAgg, workerAgg, categories] = await Promise.all([
    Booking.aggregate([
      { $group: { _id: "$category", bookings: { $sum: 1 }, completed: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } } } },
    ]),
    Worker.aggregate([{ $group: { _id: "$occupation", workers: { $sum: 1 } } }]),
    Category.find().lean(),
  ]);

  const map = new Map();
  const row = (name) => {
    if (!map.has(name)) map.set(name, { name, bookings: 0, completed: 0, workers: 0, searches: 0 });
    return map.get(name);
  };
  categories.forEach((c) => (row(c.name).searches = c.searchCount || 0));
  bookingAgg.forEach((b) => Object.assign(row(b._id), { bookings: b.bookings, completed: b.completed }));
  workerAgg.forEach((w) => (row(w._id).workers = w.workers));

  const data = [...map.values()]
    .sort((a, b) => b.bookings - a.bookings || b.searches - a.searches || b.workers - a.workers)
    .slice(0, limit);
  res.json({ success: true, data });
});

// @desc    Latest sign-ups across customers and workers
// @route   GET /api/admin/recent/registrations?limit=8
// @access  Private (admin)
export const getRecentRegistrations = asyncHandler(async (req, res) => {
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 8));
  const [customers, workers] = await Promise.all([
    User.find({ role: "customer" }).sort({ createdAt: -1 }).limit(limit).select("fullName mobile email isSuspended createdAt").lean(),
    Worker.find().sort({ createdAt: -1 }).limit(limit)
      .select("fullName mobile occupation district isVerified verificationStatus isSuspended createdAt").lean(),
  ]);

  const registrations = [
    ...customers.map((u) => ({ ...u, type: "customer" })),
    ...workers.map((w) => ({ ...w, type: "worker" })),
  ]
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, limit);
  res.json({ success: true, registrations });
});

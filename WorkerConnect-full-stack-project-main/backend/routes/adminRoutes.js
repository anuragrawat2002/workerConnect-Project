import express from "express";
import rateLimit from "express-rate-limit";
import { body } from "express-validator";
import { protect, requireRole } from "../middleware/authMiddleware.js";
import { validate } from "../middleware/validateMiddleware.js";
import { adminLogin, adminMe } from "../controllers/admin/authController.js";
import {
  getStats, getBookingTrend, getUserGrowth, getPopularCategories, getRecentRegistrations,
} from "../controllers/admin/statsController.js";
import {
  listUsers, listWorkers, listVerifications, verifyWorker, rejectWorker,
  suspendUser, reactivateUser, suspendWorker, reactivateWorker, deleteUser, deleteWorker,
  listCategories, createCategory, updateCategory, deleteCategory,
} from "../controllers/admin/manageController.js";
import {
  listBookings, listReports, updateReport, listReviews, deleteReview, dismissReviewReport, listLogs,
} from "../controllers/admin/moderationController.js";

import {
  getPaymentSummary, listPayments, getPaymentDetail, refundPayment, syncPayment, runReconcile,
  listPayouts, approve, markPaid, transfer, getDestination, setLinkedAccount, getPlatformSettings, putPlatformSettings,
} from "../controllers/admin/paymentAdminController.js";

const router = express.Router();

// Stricter brute-force protection than the global API limiter; only failed attempts count
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.ADMIN_LOGIN_RATE_LIMIT_MAX) || 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: "Too many admin login attempts. Try again in 15 minutes." },
});

router.post(
  "/auth/login",
  loginLimiter,
  [
    body("mobile").notEmpty().withMessage("Mobile number is required"),
    body("password").notEmpty().withMessage("Password is required"),
  ],
  validate,
  adminLogin
);

// ---- Everything below requires a valid admin token ----
router.use(protect, requireRole("admin"));

router.get("/me", adminMe);

// Dashboard
router.get("/stats", getStats);
router.get("/analytics/bookings-trend", getBookingTrend);
router.get("/analytics/user-growth", getUserGrowth);
router.get("/analytics/popular-categories", getPopularCategories);
router.get("/recent/registrations", getRecentRegistrations);

// Customers
router.get("/users", listUsers);
router.put("/users/:id/suspend", suspendUser);
router.put("/users/:id/reactivate", reactivateUser);
router.delete("/users/:id", deleteUser);

// Workers + verification
router.get("/workers", listWorkers);
router.get("/verifications", listVerifications);
router.put("/workers/:id/verify", verifyWorker);
router.put("/workers/:id/approve", verifyWorker); // kept for backwards compatibility
router.put(
  "/workers/:id/reject",
  [body("reason").trim().notEmpty().withMessage("Please give a reason so the worker knows what to fix")],
  validate,
  rejectWorker
);
router.put("/workers/:id/suspend", suspendWorker);
router.put("/workers/:id/reactivate", reactivateWorker);
router.put("/workers/:id/reinstate", reactivateWorker); // kept for backwards compatibility
router.delete("/workers/:id", deleteWorker);

// Categories
router.get("/categories", listCategories);
router.post("/categories", [body("name").trim().notEmpty().withMessage("Category name is required")], validate, createCategory);
router.put("/categories/:id", updateCategory);
router.delete("/categories/:id", deleteCategory);

// Bookings, reports, reviews, logs
router.get("/bookings", listBookings);
router.get("/reports", listReports);
router.put(
  "/reports/:id",
  [body("status").isIn(["open", "in_review", "resolved", "dismissed"]).withMessage("Invalid status")],
  validate,
  updateReport
);
router.get("/reviews", listReviews);
router.put("/reviews/:id/dismiss-report", dismissReviewReport);
router.delete("/reviews/:id", deleteReview);
router.get("/logs", listLogs);

// Payments, payouts, commission settings
router.get("/payments/summary", getPaymentSummary);
router.post("/payments/reconcile", runReconcile);
router.get("/payments", listPayments);
router.get("/payments/:id", getPaymentDetail);
router.post("/payments/:id/refund", refundPayment);
router.post("/payments/:id/sync", syncPayment);
router.get("/payouts", listPayouts);
router.put("/payouts/:id/approve", approve);
router.put("/payouts/:id/mark-paid", markPaid);
router.post("/payouts/:id/transfer", transfer);
router.get("/payouts/:id/destination", getDestination);
router.put("/workers/:id/linked-account", setLinkedAccount);
router.get("/settings", getPlatformSettings);
router.put("/settings", putPlatformSettings);

export default router;

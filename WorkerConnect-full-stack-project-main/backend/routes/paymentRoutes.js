import express from "express";
import { body } from "express-validator";
import rateLimit from "express-rate-limit";
import { getPaymentConfig, getPricePreview, getQuote, postOrder, postVerify, postSync, getMyPayments } from "../controllers/paymentController.js";
import { protect, requireRole } from "../middleware/authMiddleware.js";
import { validate } from "../middleware/validateMiddleware.js";

const router = express.Router();

// Tighter limit on endpoints that call Razorpay
const payLimiter = rateLimit({ windowMs: 5 * 60 * 1000, max: Number(process.env.PAYMENT_RATE_LIMIT_MAX) || 30, standardHeaders: true, legacyHeaders: false, message: { success: false, message: "Too many payment requests. Please wait a few minutes." } });

router.get("/config", getPaymentConfig);
router.get("/preview", getPricePreview);

router.use(protect, requireRole("customer"));
router.get("/my", getMyPayments);
router.get("/quote/:bookingId", getQuote);
router.post("/orders", payLimiter, [body("bookingId").notEmpty().withMessage("bookingId is required")], validate, postOrder);
router.post(
  "/verify",
  payLimiter,
  [
    body("razorpay_order_id").isString().notEmpty(),
    body("razorpay_payment_id").isString().notEmpty(),
    body("razorpay_signature").isString().notEmpty(),
  ],
  validate,
  postVerify
);
router.post("/sync", payLimiter, [body("razorpay_order_id").isString().notEmpty()], validate, postSync);

export default router;

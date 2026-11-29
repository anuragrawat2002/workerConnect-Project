import express from "express";
import { body } from "express-validator";
import { createReport } from "../controllers/reportController.js";
import { protect, requireRole } from "../middleware/authMiddleware.js";
import { validate } from "../middleware/validateMiddleware.js";

const router = express.Router();

router.post(
  "/",
  protect,
  requireRole("customer", "worker"),
  [
    body("targetType").isIn(["worker", "customer", "review", "booking"]).withMessage("Invalid report target"),
    body("targetId").notEmpty().withMessage("targetId is required"),
    body("category")
      .optional()
      .isIn(["fake_profile", "abusive_behavior", "fraud", "poor_service", "payment_issue", "inappropriate_review", "other"])
      .withMessage("Invalid report category"),
    body("description").optional().isLength({ max: 1500 }).withMessage("Description is too long"),
  ],
  validate,
  createReport
);

export default router;

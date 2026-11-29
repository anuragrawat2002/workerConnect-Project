import express from "express";
import { body } from "express-validator";
import { createBooking, getMyBookings, updateBookingStatus, getCancellationPreview } from "../controllers/bookingController.js";
import { protect, requireRole } from "../middleware/authMiddleware.js";
import { validate } from "../middleware/validateMiddleware.js";

const router = express.Router();

router.use(protect);

router.post(
  "/",
  requireRole("customer"),
  [
    body("workerId").notEmpty().withMessage("workerId is required"),
    body("scheduledDate").notEmpty().withMessage("Please choose a date"),
    body("address").trim().notEmpty().withMessage("Address is required"),
  ],
  validate,
  createBooking
);

router.get("/", requireRole("customer", "worker"), getMyBookings);

router.get("/:id/cancellation-preview", requireRole("customer", "worker"), getCancellationPreview);

router.put(
  "/:id/status",
  requireRole("customer", "worker"),
  [body("status").isIn(["accepted", "completed", "cancelled"]).withMessage("Invalid status")],
  validate,
  updateBookingStatus
);

export default router;

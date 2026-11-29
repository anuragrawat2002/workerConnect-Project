import express from "express";
import { listNotifications, markAllRead } from "../controllers/notificationController.js";
import { protect, requireRole } from "../middleware/authMiddleware.js";

const router = express.Router();
router.use(protect, requireRole("customer", "worker"));
router.get("/", listNotifications);
router.put("/read-all", markAllRead);

export default router;

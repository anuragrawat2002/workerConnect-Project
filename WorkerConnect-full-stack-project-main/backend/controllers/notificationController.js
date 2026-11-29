import Notification from "../models/Notification.js";
import { asyncHandler } from "../middleware/errorMiddleware.js";

const scope = (req) => ({ recipient: req.userId, recipientType: req.userType === "worker" ? "worker" : "customer" });

// @route GET /api/notifications
export const listNotifications = asyncHandler(async (req, res) => {
  const [notifications, unread] = await Promise.all([
    Notification.find(scope(req)).sort({ createdAt: -1 }).limit(30),
    Notification.countDocuments({ ...scope(req), isRead: false }),
  ]);
  res.json({ success: true, unread, notifications });
});

// @route PUT /api/notifications/read-all
export const markAllRead = asyncHandler(async (req, res) => {
  await Notification.updateMany({ ...scope(req), isRead: false }, { $set: { isRead: true } });
  res.json({ success: true });
});

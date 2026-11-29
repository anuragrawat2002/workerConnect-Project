import Notification from "../models/Notification.js";

// In-app notification. Never throws - a failed notification must not break a payment flow.
export const notify = (recipient, recipientType, { type = "info", title, message = "", link = "" }) =>
  Notification.create({ recipient, recipientType, type, title, message, link }).catch((e) =>
    console.error("Notification failed:", e.message)
  );

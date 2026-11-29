import ActivityLog from "../models/ActivityLog.js";

// Writes an audit entry. Never throws - logging must not break the request that triggered it.
export const logActivity = ({
  actor = null, actorType = "system", actorName = "",
  action, entityType = "", entityId = null, message = "", meta, req = null,
}) =>
  ActivityLog.create({
    actor, actorType, actorName, action, entityType, entityId, message, meta,
    ip: req?.ip || "",
  }).catch((err) => console.error("Activity log failed:", err.message));

// Convenience for authenticated requests: actor is taken from req.user / req.userType
export const logFromReq = (req, action, { entityType = "", entityId = null, message = "", meta } = {}) =>
  logActivity({
    actor: req.userId || null,
    actorType: req.userType === "worker" ? "worker" : req.user?.role === "admin" ? "admin" : "customer",
    actorName: req.user?.fullName || "",
    action, entityType, entityId, message, meta, req,
  });

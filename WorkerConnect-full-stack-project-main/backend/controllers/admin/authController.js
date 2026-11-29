import User from "../../models/User.js";
import { generateToken } from "../../utils/generateToken.js";
import { logActivity } from "../../utils/activityLog.js";
import { asyncHandler } from "../../middleware/errorMiddleware.js";

// @desc    Admin sign-in (separate from the public login; only role="admin" users can use it)
// @route   POST /api/admin/auth/login
// @access  Public (rate limited)
export const adminLogin = asyncHandler(async (req, res) => {
  const { mobile, password } = req.body;
  const admin = await User.findOne({ mobile: String(mobile).trim(), role: "admin" }).select("+password");

  const valid = admin && (await admin.comparePassword(password));
  if (!valid) {
    logActivity({
      actorType: "system", action: "admin.login_failed",
      message: `Failed admin login attempt for ${String(mobile).slice(0, 20)}`, req,
    });
    // Same message for "no such admin" and "wrong password" so accounts can't be enumerated
    return res.status(401).json({ success: false, message: "Invalid admin credentials" });
  }
  if (admin.isSuspended) {
    return res.status(403).json({ success: false, message: "This admin account is suspended" });
  }

  await User.updateOne({ _id: admin._id }, { lastLoginAt: new Date() });
  logActivity({
    actor: admin._id, actorType: "admin", actorName: admin.fullName, action: "admin.login",
    entityType: "admin", entityId: admin._id, message: "Admin signed in", req,
  });

  admin.password = undefined;
  res.json({ success: true, token: generateToken(admin._id, "admin"), admin });
});

// @desc    Current admin (used to restore the session on page reload)
// @route   GET /api/admin/me
// @access  Private (admin)
export const adminMe = asyncHandler(async (req, res) => {
  res.json({ success: true, admin: req.user });
});

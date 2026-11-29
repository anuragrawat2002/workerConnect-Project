import Worker from "../models/Worker.js";
import User from "../models/User.js";
import { generateToken } from "../utils/generateToken.js";
import { uploadToCloudinary } from "../config/cloudinary.js";
import { asyncHandler } from "../middleware/errorMiddleware.js";
import { logActivity } from "../utils/activityLog.js";
import { isValidCategory } from "../utils/categories.js";

// @desc    Register a new worker
// @route   POST /api/auth/register/worker
// @access  Public
export const registerWorker = asyncHandler(async (req, res) => {
  const {
    fullName, mobile, email, password, occupation, experience,
    dailyWage, hourlyWage, address, district, state, pincode,
    latitude, longitude, availability, workingHours,
    languagesSpoken, description, skills,
  } = req.body;

  const existing = await Worker.findOne({ mobile });
  if (existing) {
    return res.status(400).json({ success: false, message: "Mobile number already registered" });
  }
  if (!(await isValidCategory(occupation))) {
    return res.status(400).json({ success: false, message: "Selected occupation is not available" });
  }

  let profilePhotoUrl = "";
  if (req.file) {
    const result = await uploadToCloudinary(req.file.buffer, "workerconnect/profiles");
    profilePhotoUrl = result.secure_url;
  }

  const worker = await Worker.create({
    fullName, mobile, email, password, occupation,
    experience, dailyWage, hourlyWage, address, district, state, pincode,
    location: { type: "Point", coordinates: [Number(longitude), Number(latitude)] },
    availability, workingHours,
    languagesSpoken: Array.isArray(languagesSpoken) ? languagesSpoken : (languagesSpoken ? languagesSpoken.split(",").map(s => s.trim()) : []),
    description,
    skills: Array.isArray(skills) ? skills : (skills ? skills.split(",").map(s => s.trim()) : []),
    profilePhoto: profilePhotoUrl,
  });

  logActivity({
    actor: worker._id, actorType: "worker", actorName: worker.fullName, action: "auth.register",
    entityType: "worker", entityId: worker._id, message: `New worker registered (${worker.occupation})`, req,
  });

  const token = generateToken(worker._id, "worker");
  res.status(201).json({ success: true, token, user: worker, userType: "worker" });
});

// @desc    Register a new customer
// @route   POST /api/auth/register/customer
// @access  Public
export const registerCustomer = asyncHandler(async (req, res) => {
  const { fullName, mobile, email, password } = req.body;

  const existing = await User.findOne({ mobile });
  if (existing) {
    return res.status(400).json({ success: false, message: "Mobile number already registered" });
  }

  const user = await User.create({ fullName, mobile, email, password });
  logActivity({
    actor: user._id, actorType: "customer", actorName: user.fullName, action: "auth.register",
    entityType: "customer", entityId: user._id, message: "New customer registered", req,
  });

  const token = generateToken(user._id, "customer");
  res.status(201).json({ success: true, token, user, userType: "customer" });
});

// @desc    Login (worker or customer) using mobile + password
// @route   POST /api/auth/login
// @access  Public
export const login = asyncHandler(async (req, res) => {
  const { mobile, password, userType } = req.body; // userType: "worker" | "customer"

  const Model = userType === "worker" ? Worker : User;
  const account = await Model.findOne({ mobile }).select("+password");

  if (!account || !(await account.comparePassword(password))) {
    return res.status(401).json({ success: false, message: "Invalid mobile number or password" });
  }
  if (account.role === "admin") {
    // Admins have their own portal and their own (shorter-lived) tokens
    return res.status(403).json({ success: false, message: "Admin accounts must sign in through the admin portal" });
  }
  if (account.isSuspended) {
    return res.status(403).json({ success: false, message: "This account has been suspended" });
  }

  const kind = userType === "worker" ? "worker" : "customer";
  const now = new Date();
  await Model.updateOne({ _id: account._id }, kind === "worker" ? { lastActiveAt: now } : { lastLoginAt: now });
  logActivity({
    actor: account._id, actorType: kind, actorName: account.fullName, action: "auth.login",
    entityType: kind, entityId: account._id, message: `${kind === "worker" ? "Worker" : "Customer"} logged in`, req,
  });

  const token = generateToken(account._id, kind);
  account.password = undefined;
  res.json({ success: true, token, user: account, userType: userType === "worker" ? "worker" : "customer" });
});

// @desc    Get currently logged-in account
// @route   GET /api/auth/me
// @access  Private
export const getMe = asyncHandler(async (req, res) => {
  res.json({ success: true, user: req.user, userType: req.userType });
});

// NOTE: OTP login and forgot-password flows require an SMS/email provider
// (e.g. Twilio, MSG91, or SendGrid). Wire up your provider's API key in .env
// and generate/verify a 6-digit OTP stored with a short TTL (e.g. in Redis or
// a Mongo collection with a TTL index) before enabling these in production.
export const requestOtp = asyncHandler(async (req, res) => {
  res.status(501).json({ success: false, message: "OTP provider not configured. Add Twilio/MSG91 credentials to enable." });
});

export const forgotPassword = asyncHandler(async (req, res) => {
  res.status(501).json({ success: false, message: "Email/SMS provider not configured. Add SendGrid/Twilio credentials to enable." });
});

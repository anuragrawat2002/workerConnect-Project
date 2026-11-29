import mongoose from "mongoose";
import Payout from "../models/Payout.js";
import Worker from "../models/Worker.js";
import { asyncHandler } from "../middleware/errorMiddleware.js";
import { ApiError } from "../utils/ApiError.js";
import { encrypt, encryptionAvailable } from "../utils/cryptoBox.js";
import { getPagination, paged } from "../utils/helpers.js";
import { logFromReq } from "../utils/activityLog.js";

// @desc    Worker earnings summary + history
// @route   GET /api/workers/me/earnings?page=
// @access  Private (worker)
export const getEarnings = asyncHandler(async (req, res) => {
  const worker = new mongoose.Types.ObjectId(req.userId);
  const { page, limit, skip } = getPagination(req.query, 10, 50);

  const [rows, total, history] = await Promise.all([
    Payout.aggregate([
      { $match: { worker } },
      { $group: { _id: "$status", jobs: { $sum: 1 }, amount: { $sum: "$amountPaise" }, paid: { $sum: "$paidAmountPaise" }, service: { $sum: "$servicePaise" }, commission: { $sum: "$deductedFromWorkerPaise" } } },
    ]),
    Payout.countDocuments({ worker }),
    Payout.find({ worker }).sort({ createdAt: -1 }).skip(skip).limit(limit)
      .populate("booking", "category scheduledDate unit quantity")
      .populate("customer", "fullName")
      .select("-approvedBy -paidBy -transferError"),
  ]);

  const by = Object.fromEntries(rows.map((r) => [r._id, r]));
  const sum = (statuses, field) => statuses.reduce((n, s) => n + (by[s]?.[field] || 0), 0);
  const earned = ["pending", "approved", "processing", "paid", "failed"]; // jobs that are completed

  res.json({
    success: true,
    summary: {
      completedJobs: sum(earned, "jobs"),
      totalServiceValuePaise: sum(earned, "service"),
      platformCommissionPaise: sum(earned, "commission"), // deducted from the worker's share
      totalEarningsPaise: sum(earned, "amount"),
      pendingPayoutPaise: sum(["pending", "approved", "processing", "failed"], "amount"),
      paidOutPaise: sum(["paid"], "paid"),
      heldPaise: sum(["awaiting_completion"], "amount"), // paid by customer, job not finished yet
    },
    ...paged(total, page, limit),
    history,
  });
});

const UPI = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z]{2,32}$/;
const IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;

// @desc    Where should my payouts be sent? (masked)
// @route   GET /api/workers/me/payout-details
export const getPayoutDetails = asyncHandler(async (req, res) => {
  const w = await Worker.findById(req.userId).select("+payoutDetails");
  const d = w?.payoutDetails || {};
  res.json({
    success: true,
    bankStorageEnabled: encryptionAvailable(),
    details: { method: d.method || "", upiId: d.upiId || "", accountHolderName: d.accountHolderName || "", bankAccountLast4: d.bankAccountLast4 || "", ifsc: d.ifsc || "", updatedAt: d.updatedAt || null },
  });
});

// @route PUT /api/workers/me/payout-details
export const updatePayoutDetails = asyncHandler(async (req, res) => {
  const { method, upiId, accountHolderName, bankAccountNumber, ifsc } = req.body;
  let details;
  if (method === "upi") {
    if (!UPI.test(String(upiId || "").trim())) throw new ApiError(400, "Enter a valid UPI ID (for example name@bank)");
    details = { method: "upi", upiId: String(upiId).trim(), accountHolderName: String(accountHolderName || "").trim().slice(0, 80), bankAccountEnc: "", bankAccountLast4: "", ifsc: "" };
  } else if (method === "bank") {
    const acc = String(bankAccountNumber || "").replace(/\s/g, "");
    const code = String(ifsc || "").trim().toUpperCase();
    if (String(accountHolderName || "").trim().length < 2) throw new ApiError(400, "Enter the account holder name");
    if (!/^\d{9,18}$/.test(acc)) throw new ApiError(400, "Enter a valid bank account number (9-18 digits)");
    if (!IFSC.test(code)) throw new ApiError(400, "Enter a valid IFSC code");
    details = { method: "bank", upiId: "", accountHolderName: String(accountHolderName).trim().slice(0, 80), bankAccountEnc: encrypt(acc), bankAccountLast4: acc.slice(-4), ifsc: code };
  } else {
    throw new ApiError(400, "Choose UPI or bank account");
  }
  await Worker.updateOne({ _id: req.userId }, { $set: { payoutDetails: { ...details, updatedAt: new Date() } } });
  logFromReq(req, "worker.payout_details_updated", { entityType: "worker", entityId: req.userId, message: `Updated payout details (${method})` });
  res.json({ success: true, message: "Payout details saved" });
});

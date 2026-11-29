import Setting from "../models/Setting.js";
import { ApiError } from "./ApiError.js";

export const DEFAULT_SETTINGS = {
  commission: {
    commissionPercent: 10, // % of the service price kept by WorkerConnect
    fixedFeePaise: 0, // optional flat fee per booking, in paise
    taxPercent: 0, // tax charged on the platform fee (e.g. 18 for GST), 0 = none
    feeMode: "deduct_from_worker", // or "add_to_customer"
  },
  policy: {
    fullRefundHoursBefore: 24, // customer cancels >= this many hours before the job -> full refund
    lateCancelRefundPercent: 50, // customer cancels later than that -> this % is refunded
    payoutHoldHours: 24, // worker payout becomes eligible this long after the job is completed
    requirePaymentBeforeCompletion: true, // worker cannot mark a job completed until the customer has paid
  },
};

const num = (v, name, min, max, integer = false) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max || (integer && !Number.isInteger(n))) {
    throw new ApiError(400, `${name} must be ${integer ? "a whole number " : "a number "}between ${min} and ${max}`);
  }
  return n;
};

const clean = (patch, current) => {
  const next = { commission: { ...current.commission }, policy: { ...current.policy } };
  const c = patch.commission || {};
  if (c.commissionPercent !== undefined) next.commission.commissionPercent = num(c.commissionPercent, "Commission %", 0, 50);
  if (c.fixedFeePaise !== undefined) next.commission.fixedFeePaise = num(c.fixedFeePaise, "Fixed fee", 0, 100000, true);
  if (c.taxPercent !== undefined) next.commission.taxPercent = num(c.taxPercent, "Tax %", 0, 28);
  if (c.feeMode !== undefined) {
    if (!["deduct_from_worker", "add_to_customer"].includes(c.feeMode)) throw new ApiError(400, "Invalid fee mode");
    next.commission.feeMode = c.feeMode;
  }
  const p = patch.policy || {};
  if (p.fullRefundHoursBefore !== undefined) next.policy.fullRefundHoursBefore = num(p.fullRefundHoursBefore, "Full-refund window (hours)", 0, 720, true);
  if (p.lateCancelRefundPercent !== undefined) next.policy.lateCancelRefundPercent = num(p.lateCancelRefundPercent, "Late-cancellation refund %", 0, 100);
  if (p.payoutHoldHours !== undefined) next.policy.payoutHoldHours = num(p.payoutHoldHours, "Payout hold (hours)", 0, 720, true);
  if (p.requirePaymentBeforeCompletion !== undefined) next.policy.requirePaymentBeforeCompletion = Boolean(p.requirePaymentBeforeCompletion);
  return next;
};

export const getSettings = async () => {
  const doc = await Setting.findOne({ key: "platform" }).lean();
  const v = doc?.value || {};
  return { commission: { ...DEFAULT_SETTINGS.commission, ...v.commission }, policy: { ...DEFAULT_SETTINGS.policy, ...v.policy } };
};

export const updateSettings = async (patch, adminId) => {
  const current = await getSettings();
  const next = clean(patch, current);
  await Setting.updateOne({ key: "platform" }, { $set: { value: next, updatedBy: adminId } }, { upsert: true });
  return { before: current, after: next };
};

import { ApiError } from "./ApiError.js";

// ALL money in this module is an integer number of paise (1 INR = 100 paise).
// Prices, commission and totals are computed here on the server - never taken from the client.

export const MIN_ORDER_PAISE = 100; // Razorpay minimum is INR 1

export const computeServicePaise = (worker, unit = "day", quantity = 1) => {
  const rate = unit === "hour" ? worker.hourlyWage : worker.dailyWage;
  if (!rate || rate <= 0) {
    throw new ApiError(400, unit === "hour" ? "This worker has not set an hourly rate" : "This worker has not set a daily rate");
  }
  return Math.round(rate * 100) * quantity;
};

// The agreed price of a booking: the amount stored at booking time, else (legacy bookings) the worker's current rate.
export const bookingServicePaise = (booking, worker) =>
  booking.serviceAmountPaise > 0 ? booking.serviceAmountPaise : computeServicePaise(worker, booking.unit || "day", booking.quantity || 1);

// settings.commission = { commissionPercent, fixedFeePaise, taxPercent, feeMode }
//   feeMode "deduct_from_worker": customer pays the service price (+tax); the platform fee is taken out of the worker's share.
//   feeMode "add_to_customer":    customer pays service price + platform fee (+tax); the worker keeps 100% of the service price.
export const calculatePricing = ({ servicePaise, discountPaise = 0, settings }) => {
  const { commissionPercent, fixedFeePaise, taxPercent, feeMode } = settings.commission;
  if (!Number.isInteger(servicePaise) || servicePaise <= 0) throw new ApiError(400, "Invalid service amount");

  const platformFeePaise = Math.min(servicePaise, Math.round((servicePaise * commissionPercent) / 100) + fixedFeePaise);
  const taxPaise = Math.round((platformFeePaise * taxPercent) / 100); // tax is charged on the platform fee only
  const addFee = feeMode === "add_to_customer";
  const gross = servicePaise + (addFee ? platformFeePaise : 0) + taxPaise;
  const discount = Math.min(Math.max(0, Math.round(discountPaise)), gross); // platform-funded: never reduces the worker's share
  const totalPaise = gross - discount;

  return {
    servicePaise,
    platformFeePercent: commissionPercent,
    fixedFeePaise,
    platformFeePaise,
    taxPercent,
    taxPaise,
    discountPaise: discount,
    feeMode,
    totalPaise,
    workerPayablePaise: servicePaise - (addFee ? 0 : platformFeePaise),
  };
};

export const formatRupees = (paise) =>
  `\u20B9${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

// Human-readable breakdown sent to the UI so the customer sees exactly what is charged (no hidden charges)
export const buildBreakdown = (p, workerName = "the worker") => {
  const lines = [{ key: "service", label: "Service price", amountPaise: p.servicePaise }];
  if (p.feeMode === "add_to_customer") {
    const pct = p.platformFeePercent ? `${p.platformFeePercent}%` : "";
    const fixed = p.fixedFeePaise ? formatRupees(p.fixedFeePaise) : "";
    lines.push({ key: "platform_fee", label: `WorkerConnect platform fee${pct || fixed ? ` (${[pct, fixed].filter(Boolean).join(" + ")})` : ""}`, amountPaise: p.platformFeePaise });
  }
  if (p.taxPaise > 0) lines.push({ key: "tax", label: `Tax (${p.taxPercent}% on platform fee)`, amountPaise: p.taxPaise });
  if (p.discountPaise > 0) lines.push({ key: "discount", label: "Discount", amountPaise: -p.discountPaise });
  lines.push({ key: "total", label: "Total payable", amountPaise: p.totalPaise });

  const platformReceives = p.totalPaise - p.workerPayablePaise;
  const text =
    p.feeMode === "add_to_customer"
      ? `You pay ${formatRupees(p.totalPaise)} to WorkerConnect. ${workerName} receives the full service price of ${formatRupees(p.workerPayablePaise)} after the job is completed. WorkerConnect keeps ${formatRupees(platformReceives)} (platform fee${p.taxPaise ? " and tax" : ""}). There are no other charges.`
      : `You pay ${formatRupees(p.totalPaise)} to WorkerConnect. ${workerName} receives ${formatRupees(p.workerPayablePaise)} after the job is completed. WorkerConnect keeps ${formatRupees(platformReceives)} (${p.platformFeePercent}% commission${p.fixedFeePaise ? ` + ${formatRupees(p.fixedFeePaise)}` : ""} deducted from the worker's earnings${p.taxPaise ? ", plus tax" : ""}). There are no other charges.`;

  return { lines, workerReceivesPaise: p.workerPayablePaise, platformReceivesPaise: platformReceives, explanation: text };
};

// What each party keeps after refunds - proportional to the amount retained
export const netSettlement = (pricing, amountPaise, refundedPaise = 0) => {
  const retainedPaise = Math.max(0, amountPaise - refundedPaise);
  const ratio = amountPaise > 0 ? retainedPaise / amountPaise : 0;
  const fully = retainedPaise === 0;
  return {
    retainedPaise,
    servicePaise: fully ? 0 : Math.round(pricing.servicePaise * ratio),
    platformFeePaise: fully ? 0 : Math.round(pricing.platformFeePaise * ratio),
    taxPaise: fully ? 0 : Math.round(pricing.taxPaise * ratio),
    workerPayablePaise: fully ? 0 : Math.round(pricing.workerPayablePaise * ratio),
  };
};

// Cancellation policy -> percentage of the paid amount that goes back to the customer
export const cancellationRefundPercent = ({ booking, by, policy, now = new Date() }) => {
  if (by !== "customer") return 100; // worker / admin / system cancellations always refund fully
  if (booking.status === "pending") return 100; // worker hasn't accepted yet
  const hoursUntil = (new Date(booking.scheduledDate).getTime() - now.getTime()) / 3600000;
  return hoursUntil >= policy.fullRefundHoursBefore ? 100 : policy.lateCancelRefundPercent;
};

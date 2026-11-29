import Payment from "../models/Payment.js";
import Payout from "../models/Payout.js";
import { buildBuckets, DEFAULT_TZ } from "./dates.js";

// Every number here is computed from verified payments (isPaid) and real payouts in MongoDB. Amounts in paise.
const dateFilter = (from, to, field = "createdAt") => {
  const f = from && !Number.isNaN(new Date(from).getTime()) ? new Date(from) : null;
  const t = to && !Number.isNaN(new Date(to).getTime()) ? new Date(to) : null;
  return f || t ? { [field]: { ...(f && { $gte: f }), ...(t && { $lte: t }) } } : {};
};

// fraction of a payment that was NOT refunded (processed refunds only)
const retained = { $divide: [{ $subtract: ["$amountPaise", "$refundedPaise"] }, "$amountPaise"] };
const net = (field) => ({ $sum: { $multiply: [field, retained] } });

export const revenueSummary = async ({ from, to } = {}) => {
  const range = dateFilter(from, to);
  const [paid, statusCounts, refundCount, payoutRows, duplicates] = await Promise.all([
    Payment.aggregate([
      { $match: { isPaid: true, isDuplicate: { $ne: true }, ...range } },
      {
        $group: {
          _id: null,
          count: { $sum: 1 },
          volumePaise: { $sum: "$amountPaise" },
          refundedPaise: { $sum: "$refundedPaise" },
          pendingRefundPaise: { $sum: { $subtract: ["$refundReservedPaise", "$refundedPaise"] } },
          commissionPaise: net("$pricing.platformFeePaise"),
          taxPaise: net("$pricing.taxPaise"),
          discountPaise: net("$pricing.discountPaise"),
          workerPayablePaise: net("$pricing.workerPayablePaise"),
        },
      },
    ]),
    Payment.aggregate([{ $match: range }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
    Payment.aggregate([{ $match: range }, { $unwind: "$refunds" }, { $match: { "refunds.status": "processed" } }, { $count: "n" }]),
    Payout.aggregate([{ $group: { _id: "$status", amount: { $sum: "$amountPaise" }, paid: { $sum: "$paidAmountPaise" }, n: { $sum: 1 } } }]),
    Payment.countDocuments({ isDuplicate: true, ...range }),
  ]);

  const p = paid[0] || {};
  const round = (n) => Math.round(n || 0);
  const by = Object.fromEntries(payoutRows.map((r) => [r._id, r]));
  const amt = (...s) => s.reduce((n, k) => n + (by[k]?.amount || 0), 0);
  const counts = Object.fromEntries(statusCounts.map((r) => [r._id, r.n]));

  const commission = round(p.commissionPaise);
  const discount = round(p.discountPaise);
  return {
    payments: {
      successful: p.count || 0,
      failed: counts.failed || 0,
      open: (counts.created || 0) + (counts.pending || 0),
      duplicates,
      byStatus: counts,
    },
    volumePaise: p.volumePaise || 0, // gross collected from customers
    refundedPaise: p.refundedPaise || 0,
    pendingRefundPaise: p.pendingRefundPaise || 0,
    refundCount: refundCount[0]?.n || 0,
    netVolumePaise: (p.volumePaise || 0) - (p.refundedPaise || 0),
    commissionPaise: commission, // WorkerConnect's commission/fee after refunds
    platformRevenuePaise: commission - discount, // commission minus platform-funded discounts
    taxCollectedPaise: round(p.taxPaise), // tax held for the government - not revenue
    workerPayablePaise: round(p.workerPayablePaise), // total owed to workers after refunds
    payouts: {
      paidPaise: by.paid?.paid || 0,
      pendingPaise: amt("pending", "approved", "processing", "failed"), // job done, not yet paid
      awaitingCompletionPaise: amt("awaiting_completion"), // paid by customer, job not finished (held)
      byStatus: Object.fromEntries(payoutRows.map((r) => [r._id, { count: r.n, amountPaise: r.amount }])),
    },
  };
};

export const revenueTrend = async (range = "30d") => {
  const { keys, format, start, unit } = buildBuckets(range);
  const rows = await Payment.aggregate([
    { $match: { isPaid: true, isDuplicate: { $ne: true }, paidAt: { $gte: start } } },
    {
      $group: {
        _id: { $dateToString: { format, date: "$paidAt", timezone: DEFAULT_TZ } },
        payments: { $sum: 1 },
        volumePaise: { $sum: "$amountPaise" },
        commissionPaise: net("$pricing.platformFeePaise"),
      },
    },
  ]);
  const map = new Map(rows.map((r) => [r._id, r]));
  return {
    unit,
    data: keys.map((k) => ({ date: k, payments: map.get(k)?.payments || 0, volumePaise: map.get(k)?.volumePaise || 0, commissionPaise: Math.round(map.get(k)?.commissionPaise || 0) })),
  };
};

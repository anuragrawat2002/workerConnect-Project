import React from "react";

const MAP = {
  unpaid: ["Payment pending", "bg-amber-100 text-amber-700"],
  pending: ["Payment pending", "bg-amber-100 text-amber-700"],
  paid: ["Paid", "bg-green-100 text-green-700"],
  refund_pending: ["Refund in progress", "bg-blue-100 text-blue-700"],
  partially_refunded: ["Partly refunded", "bg-blue-100 text-blue-700"],
  refunded: ["Refunded", "bg-slate-200 text-slate-600"],
  failed: ["Failed", "bg-red-100 text-red-600"],
  created: ["Not completed", "bg-amber-100 text-amber-700"],
};

const PaymentStatusBadge = ({ status }) => {
  const [label, cls] = MAP[status] || [status, "bg-slate-200 text-slate-600"];
  return <span className={`badge whitespace-nowrap ${cls}`}>{label}</span>;
};

export default PaymentStatusBadge;

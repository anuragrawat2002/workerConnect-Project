import React from "react";

const STYLES = {
  pending: "bg-amber-100 text-amber-700",
  accepted: "bg-blue-100 text-blue-700",
  completed: "bg-green-100 text-green-700",
  cancelled: "bg-slate-200 text-slate-600",
};

const BookingStatusBadge = ({ status }) => (
  <span className={`badge capitalize ${STYLES[status] || STYLES.cancelled}`}>{status}</span>
);

export default BookingStatusBadge;

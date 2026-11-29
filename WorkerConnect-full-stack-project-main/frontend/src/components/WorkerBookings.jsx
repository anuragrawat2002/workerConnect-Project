import React, { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { getMyBookings, updateBookingStatus } from "../services/bookingService";
import { usePaymentConfig } from "../hooks/usePaymentConfig";
import { formatDate, formatPaise } from "../utils/format";
import BookingStatusBadge from "./BookingStatusBadge";
import PaymentStatusBadge from "./PaymentStatusBadge";

// Booking requests received by the logged-in worker, with accept / complete / cancel actions
const WorkerBookings = () => {
  const config = usePaymentConfig();
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = () =>
    getMyBookings()
      .then(({ data }) => setBookings(data.bookings))
      .catch(() => {})
      .finally(() => setLoading(false));

  useEffect(() => { load(); }, []);

  const act = async (b, status) => {
    let reason;
    if (status === "cancelled") {
      const paidNote = b.paymentStatus === "paid" ? " The customer will be refunded in full." : "";
      reason = window.prompt(`Reason (optional).${paidNote}`);
      if (reason === null) return;
    }
    try {
      await updateBookingStatus(b._id, status, reason || "");
      toast.success(`Booking ${status}`);
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || "Action failed");
    }
  };

  const mustWaitForPayment = (b) => config?.requirePaymentBeforeCompletion && b.paymentStatus !== "paid";

  return (
    <div className="glass-card p-5">
      <h2 className="font-semibold mb-3">Booking Requests</h2>
      {loading && <p className="text-sm text-slate-500">Loading...</p>}
      {!loading && bookings.length === 0 && <p className="text-sm text-slate-500">No bookings yet.</p>}
      <ul className="space-y-3">
        {bookings.map((b) => (
          <li key={b._id} className="border-b border-slate-100 dark:border-slate-700 pb-3 last:border-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-medium text-sm">{b.customer?.fullName || "Customer"} <span className="text-slate-400 font-normal">· {b.customer?.mobile}</span></p>
                <p className="text-xs text-slate-500">
                  {formatDate(b.scheduledDate)} · {b.quantity || 1} {b.unit || "day"}{(b.quantity || 1) > 1 ? "s" : ""} · {b.address}
                </p>
                <p className="text-xs text-slate-500">
                  Service {formatPaise(b.pricing?.servicePaise || b.serviceAmountPaise)}
                  {b.pricing && <> · <span className="font-semibold">You earn {formatPaise(b.pricing.workerPayablePaise)}</span> after the job</>}
                </p>
                {b.description && <p className="text-xs text-slate-500 mt-1">“{b.description}”</p>}
              </div>
              <div className="flex flex-col items-end gap-1">
                <BookingStatusBadge status={b.status} />
                {["pending", "accepted", "completed"].includes(b.status) && <PaymentStatusBadge status={b.paymentStatus || "unpaid"} />}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-2">
              {b.status === "pending" && <button onClick={() => act(b, "accepted")} className="btn-accent text-xs !px-3 !py-1.5">Accept</button>}
              {b.status === "accepted" && !mustWaitForPayment(b) && <button onClick={() => act(b, "completed")} className="btn-accent text-xs !px-3 !py-1.5">Mark Completed</button>}
              {b.status === "accepted" && mustWaitForPayment(b) && <span className="text-xs text-amber-600">Waiting for the customer to pay before you can complete this job</span>}
              {["pending", "accepted"].includes(b.status) && (
                <button onClick={() => act(b, "cancelled")} className="btn-outline text-xs !px-3 !py-1.5 text-red-500 border-red-300">
                  {b.status === "pending" ? "Decline" : "Cancel"}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default WorkerBookings;

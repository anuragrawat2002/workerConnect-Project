import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import { getMyBookings, updateBookingStatus } from "../services/bookingService";
import { getCancellationPreview, getMyPayments, syncPayment } from "../services/paymentService";
import { formatCurrency, formatDate, formatPaise } from "../utils/format";
import { usePaymentConfig } from "../hooks/usePaymentConfig";
import BookingStatusBadge from "../components/BookingStatusBadge";
import PaymentStatusBadge from "../components/PaymentStatusBadge";
import PayModal from "../components/PayModal";

const MyBookings = () => {
  const config = usePaymentConfig();
  const [bookings, setBookings] = useState([]);
  const [payments, setPayments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState(null);

  const load = () =>
    Promise.all([getMyBookings(), getMyPayments()])
      .then(([b, p]) => { setBookings(b.data.bookings); setPayments(p.data.payments); })
      .catch(() => toast.error("Could not load bookings"))
      .finally(() => setLoading(false));

  useEffect(() => { load(); }, []);

  // Re-check anything that looks "in progress" with Razorpay (e.g. the customer closed the tab right after paying)
  useEffect(() => {
    payments.filter((p) => ["created", "pending"].includes(p.status)).slice(0, 3).forEach((p) =>
      syncPayment(p.razorpayOrderId).then((r) => { if (r.data.status === "paid") load(); }).catch(() => {})
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payments.length]);

  const cancel = async (b) => {
    let message = "Cancel this booking?";
    try {
      const { data } = await getCancellationPreview(b._id);
      if (data.preview.paid) {
        message = data.preview.percent === 100
          ? `Cancel this booking? You will get a full refund of ${formatPaise(data.preview.refundPaise)}.`
          : `Cancel this booking? Because it is close to the job date only ${data.preview.percent}% (${formatPaise(data.preview.refundPaise)}) is refundable.`;
      }
    } catch { /* fall back to the generic message */ }
    if (!window.confirm(message)) return;
    try {
      const { data } = await updateBookingStatus(b._id, "cancelled", "Cancelled by customer");
      toast.success(data.refund?.refundPaise ? `Booking cancelled. Refund of ${formatPaise(data.refund.refundPaise)} initiated.` : "Booking cancelled");
      if (data.refund?.error) toast.error("Your refund could not be started automatically. Our team will process it shortly.");
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || "Could not cancel");
    }
  };

  const unpaid = (b) => ["pending", "accepted"].includes(b.status) && ["unpaid", "pending"].includes(b.paymentStatus);

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-4">
      <h1 className="text-2xl font-bold">My Bookings</h1>
      {loading && <p className="text-slate-500">Loading...</p>}
      {!loading && bookings.length === 0 && (
        <div className="glass-card p-8 text-center text-slate-500">
          You haven't booked anyone yet. <Link to="/search" className="text-primary font-semibold">Find a worker</Link>
        </div>
      )}
      {bookings.map((b) => (
        <div key={b._id} className="glass-card p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <Link to={`/worker/${b.worker?._id}`} className="font-semibold hover:text-primary">{b.worker?.fullName || "Worker removed"}</Link>
              <span className="text-slate-400 text-sm"> · {b.category}</span>
              <p className="text-xs text-slate-500 mt-1">
                {formatDate(b.scheduledDate)} · {b.quantity || 1} {b.unit || "day"}{(b.quantity || 1) > 1 ? "s" : ""} · {b.address}
              </p>
              <p className="text-xs text-slate-500">
                {b.pricing?.totalPaise ? `Total ${formatPaise(b.pricing.totalPaise)}` : `Service price ${b.serviceAmountPaise ? formatPaise(b.serviceAmountPaise) : formatCurrency(b.estimatedAmount)}`}
              </p>
              {b.status === "cancelled" && b.cancelledBy && <p className="text-xs text-slate-400 mt-1">Cancelled by {b.cancelledBy}</p>}
            </div>
            <div className="flex flex-col items-end gap-1">
              <BookingStatusBadge status={b.status} />
              <PaymentStatusBadge status={b.paymentStatus || "unpaid"} />
            </div>
          </div>
          {(unpaid(b) || ["pending", "accepted"].includes(b.status)) && (
            <div className="flex flex-wrap gap-3">
              {unpaid(b) && config?.enabled && <button onClick={() => setPaying(b._id)} className="btn-primary text-sm !py-2">Pay now</button>}
              <button onClick={() => cancel(b)} className="text-sm text-red-500 hover:underline">Cancel booking</button>
            </div>
          )}
        </div>
      ))}

      {payments.length > 0 && (
        <div className="glass-card p-5">
          <h2 className="font-semibold mb-3">Payment history</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs uppercase text-slate-500"><th className="py-2">Date</th><th>Worker</th><th>Amount</th><th>Method</th><th>Status</th></tr></thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p._id} className="border-t border-slate-100 dark:border-slate-700/60">
                    <td className="py-2 whitespace-nowrap">{formatDate(p.createdAt)}</td>
                    <td>{p.worker?.fullName || "-"}<span className="text-xs text-slate-400"> · {p.booking?.category}</span></td>
                    <td>{formatPaise(p.amountPaise)}{p.refundedPaise > 0 && <span className="block text-xs text-slate-400">refunded {formatPaise(p.refundedPaise)}</span>}</td>
                    <td className="capitalize">{p.method || "-"}</td>
                    <td><PaymentStatusBadge status={p.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {paying && <PayModal bookingId={paying} onClose={() => setPaying(null)} onPaid={load} />}
    </div>
  );
};

export default MyBookings;

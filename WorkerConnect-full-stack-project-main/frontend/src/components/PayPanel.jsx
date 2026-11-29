import React, { useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { FaLock } from "react-icons/fa";
import PriceBreakdown from "./PriceBreakdown";
import { useAuth } from "../context/AuthContext";
import { usePaymentConfig } from "../hooks/usePaymentConfig";
import { createOrder, getQuote, syncPayment, verifyPayment } from "../services/paymentService";
import { loadCheckout } from "../utils/razorpay";
import { formatPaise } from "../utils/format";

const errText = (err, fallback) => err.response?.data?.message || err.message || fallback;

// Payment summary + "Pay" button for an existing booking.
// Flow: server-side quote -> server creates the Razorpay order -> Checkout -> backend verifies signature AND asks Razorpay.
// The UI never decides that a payment succeeded: only the backend's verify response does.
const PayPanel = ({ bookingId, onPaid, onLater }) => {
  const { user } = useAuth();
  const config = usePaymentConfig();
  const [quote, setQuote] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const closed = useRef(false);

  useEffect(() => {
    getQuote(bookingId).then(({ data }) => setQuote(data)).catch((e) => setError(errText(e, "Could not load the payment summary")));
  }, [bookingId]);

  const finish = async (resp, order) => {
    try {
      const { data } = await verifyPayment(resp);
      if (data.status === "paid") {
        toast.success("Payment successful!");
        onPaid?.();
      } else if (data.status === "failed") {
        toast.error("Payment failed. You can try again.");
      } else {
        toast("Confirming your payment...", { icon: "⏳" });
        const s = await syncPayment(order.orderId).then((r) => r.data.status).catch(() => "pending");
        if (s === "paid") { toast.success("Payment successful!"); onPaid?.(); }
        else toast("Payment is still processing. Check My Bookings in a minute.", { icon: "ℹ️" });
      }
    } catch (err) {
      toast.error(errText(err, "Could not verify the payment"));
      // The money may have moved even though verification failed: ask the server to re-check with Razorpay
      syncPayment(order.orderId).then((r) => { if (r.data.status === "paid") { toast.success("Payment confirmed"); onPaid?.(); } }).catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  const pay = async () => {
    setBusy(true);
    try {
      const { data } = await createOrder(bookingId);
      const order = data.order;
      await loadCheckout();
      const rzp = new window.Razorpay({
        key: order.keyId || import.meta.env.VITE_RAZORPAY_KEY_ID, // public key id only
        order_id: order.orderId,
        amount: order.amountPaise,
        currency: order.currency,
        name: "WorkerConnect",
        description: "Payment for your booking",
        prefill: { name: user?.fullName, email: user?.email || undefined, contact: user?.mobile },
        theme: { color: "#2563EB" },
        handler: (resp) => finish(resp, order),
        modal: {
          ondismiss: () => {
            // Customer closed Checkout: they may have paid a moment earlier - let the server check with Razorpay
            if (closed.current) return;
            syncPayment(order.orderId).then((r) => {
              if (r.data.status === "paid") { toast.success("Payment confirmed"); onPaid?.(); }
              else toast("Payment not completed. You can pay any time from My Bookings.", { icon: "ℹ️" });
            }).catch(() => {}).finally(() => setBusy(false));
          },
        },
      });
      rzp.on("payment.failed", (r) => toast.error(r.error?.description || "Payment failed. Please try another method."));
      rzp.open();
    } catch (err) {
      toast.error(errText(err, "Could not start the payment"));
      setBusy(false);
    }
  };

  useEffect(() => () => { closed.current = true; }, []);

  if (error) return <p className="text-sm text-red-500">{error}</p>;
  if (!quote || !config) return <p className="text-sm text-slate-500">Loading payment summary...</p>;
  if (!config.enabled) return <p className="text-sm text-slate-500">Online payments are not enabled yet. Please contact the worker to settle payment.</p>;

  return (
    <div className="space-y-4">
      <PriceBreakdown lines={quote.lines} explanation={quote.explanation} />
      <button onClick={pay} disabled={busy} className="btn-primary w-full">
        <FaLock /> {busy ? "Opening payment..." : `Pay ${formatPaise(quote.pricing.totalPaise)} securely`}
      </button>
      {onLater && <button onClick={onLater} disabled={busy} className="w-full text-sm text-slate-500 hover:text-slate-700">Pay later</button>}
      <p className="text-[11px] text-slate-400 text-center">
        Payments are processed by Razorpay{config.mode === "test" ? " (TEST MODE - no real money)" : ""}. We never see or store your card, UPI PIN or bank details.
      </p>
    </div>
  );
};

export default PayPanel;

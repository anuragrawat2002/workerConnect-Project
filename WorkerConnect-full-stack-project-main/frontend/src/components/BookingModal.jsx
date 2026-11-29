import React, { useEffect, useState } from "react";
import toast from "react-hot-toast";
import Modal from "./Modal";
import PayPanel from "./PayPanel";
import PriceBreakdown from "./PriceBreakdown";
import { createBooking } from "../services/bookingService";
import { getPricePreview } from "../services/paymentService";
import { formatCurrency } from "../utils/format";

const today = () => new Date().toISOString().slice(0, 10);

const BookingModal = ({ worker, onClose, onBooked }) => {
  const [form, setForm] = useState({ scheduledDate: today(), address: "", description: "", unit: "day", quantity: 1 });
  const [submitting, setSubmitting] = useState(false);
  const [preview, setPreview] = useState(null);
  const [previewError, setPreviewError] = useState("");
  const [bookingId, setBookingId] = useState(null);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const hasHourly = worker.hourlyWage > 0;
  const max = form.unit === "hour" ? 24 : 30;

  // The price shown here comes from the server (same code that will charge the customer)
  useEffect(() => {
    const q = Math.min(max, Math.max(1, Number(form.quantity) || 1));
    getPricePreview({ workerId: worker._id, unit: form.unit, quantity: q })
      .then(({ data }) => { setPreview(data); setPreviewError(""); })
      .catch((e) => { setPreview(null); setPreviewError(e.response?.data?.message || "Price unavailable"); });
  }, [worker._id, form.unit, form.quantity, max]);

  const submit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const { data } = await createBooking({ workerId: worker._id, ...form, quantity: Number(form.quantity) });
      toast.success("Booking request sent!");
      onBooked?.();
      setBookingId(data.booking._id);
    } catch (err) {
      toast.error(err.response?.data?.errors?.[0]?.message || err.response?.data?.message || "Could not create booking");
    } finally {
      setSubmitting(false);
    }
  };

  if (bookingId) {
    return (
      <Modal title="Booking sent - pay to confirm" onClose={onClose}>
        <p className="text-sm text-slate-500 mb-4">Your request was sent to {worker.fullName}. Pay now so the booking is confirmed - the money is held by WorkerConnect and only released to the worker after the job is done.</p>
        <PayPanel bookingId={bookingId} onPaid={() => { onBooked?.(); onClose(); }} onLater={onClose} />
      </Modal>
    );
  }

  return (
    <Modal title={`Book ${worker.fullName}`} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <p className="text-sm text-slate-500">
          {worker.occupation} · {formatCurrency(worker.dailyWage)}/day{hasHourly ? ` · ${formatCurrency(worker.hourlyWage)}/hour` : ""}. The worker will accept or decline your request.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-sm font-semibold">Hire by</label>
            <select value={form.unit} onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value, quantity: 1 }))} className="input-field text-sm mt-1">
              <option value="day">Day</option>
              {hasHourly && <option value="hour">Hour</option>}
            </select>
          </div>
          <div>
            <label className="text-sm font-semibold">How many {form.unit}s</label>
            <input type="number" min={1} max={max} value={form.quantity} onChange={set("quantity")} className="input-field text-sm mt-1" />
          </div>
        </div>
        <div>
          <label className="text-sm font-semibold">Date needed *</label>
          <input type="date" min={today()} value={form.scheduledDate} onChange={set("scheduledDate")} required className="input-field text-sm mt-1" />
        </div>
        <div>
          <label className="text-sm font-semibold">Work address *</label>
          <input value={form.address} onChange={set("address")} required maxLength={300} placeholder="House no, street, area" className="input-field text-sm mt-1" />
        </div>
        <div>
          <label className="text-sm font-semibold">What do you need done?</label>
          <textarea value={form.description} onChange={set("description")} rows={2} maxLength={1000} className="input-field text-sm mt-1" />
        </div>
        {preview && <PriceBreakdown lines={preview.lines} explanation={preview.explanation} />}
        {previewError && <p className="text-xs text-red-500">{previewError}</p>}
        <button type="submit" disabled={submitting || !preview} className="btn-primary w-full">{submitting ? "Sending..." : "Send Booking Request"}</button>
      </form>
    </Modal>
  );
};

export default BookingModal;

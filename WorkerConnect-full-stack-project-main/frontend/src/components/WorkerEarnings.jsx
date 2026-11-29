import React, { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { getEarnings, getPayoutDetails, savePayoutDetails } from "../services/paymentService";
import { formatDate, formatPaise } from "../utils/format";

const STATUS = {
  awaiting_completion: ["Held until job is done", "bg-slate-200 text-slate-600"],
  pending: ["Awaiting payout", "bg-amber-100 text-amber-700"],
  approved: ["Approved", "bg-blue-100 text-blue-700"],
  processing: ["Transfer in progress", "bg-blue-100 text-blue-700"],
  paid: ["Paid out", "bg-green-100 text-green-700"],
  failed: ["Payout delayed", "bg-red-100 text-red-600"],
  cancelled: ["Refunded to customer", "bg-slate-200 text-slate-600"],
};

const Card = ({ label, value, hint }) => (
  <div className="rounded-xl bg-slate-50 dark:bg-slate-700/40 p-3">
    <p className="text-lg font-bold">{value}</p>
    <p className="text-xs text-slate-500">{label}</p>
    {hint && <p className="text-[11px] text-slate-400">{hint}</p>}
  </div>
);

const PayoutDetailsForm = () => {
  const [state, setState] = useState(null);
  const [form, setForm] = useState({ method: "upi", upiId: "", accountHolderName: "", bankAccountNumber: "", ifsc: "" });
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => {
    getPayoutDetails().then(({ data }) => {
      setState(data);
      if (data.details.method) setForm((f) => ({ ...f, method: data.details.method, upiId: data.details.upiId, accountHolderName: data.details.accountHolderName, ifsc: data.details.ifsc }));
    }).catch(() => {});
  }, []);

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await savePayoutDetails(form);
      toast.success("Payout details saved");
      setForm((f) => ({ ...f, bankAccountNumber: "" }));
      const { data } = await getPayoutDetails();
      setState(data);
    } catch (err) {
      toast.error(err.response?.data?.message || "Could not save");
    } finally {
      setSaving(false);
    }
  };

  if (!state) return null;
  const d = state.details;
  return (
    <form onSubmit={save} className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-3">
      <h3 className="font-semibold text-sm">Where should we send your earnings?</h3>
      {d.method && (
        <p className="text-xs text-slate-500">
          Currently: {d.method === "upi" ? `UPI ${d.upiId}` : `Bank account ending ${d.bankAccountLast4} (${d.ifsc})`}
        </p>
      )}
      <div className="flex gap-4 text-sm">
        <label className="flex items-center gap-1"><input type="radio" checked={form.method === "upi"} onChange={() => setForm((f) => ({ ...f, method: "upi" }))} /> UPI</label>
        {state.bankStorageEnabled && <label className="flex items-center gap-1"><input type="radio" checked={form.method === "bank"} onChange={() => setForm((f) => ({ ...f, method: "bank" }))} /> Bank account</label>}
      </div>
      {form.method === "upi" ? (
        <input value={form.upiId} onChange={set("upiId")} placeholder="yourname@bank" required className="input-field text-sm" />
      ) : (
        <div className="grid sm:grid-cols-3 gap-2">
          <input value={form.accountHolderName} onChange={set("accountHolderName")} placeholder="Account holder name" required className="input-field text-sm" />
          <input value={form.bankAccountNumber} onChange={set("bankAccountNumber")} placeholder="Account number" inputMode="numeric" required className="input-field text-sm" />
          <input value={form.ifsc} onChange={set("ifsc")} placeholder="IFSC code" required className="input-field text-sm uppercase" />
        </div>
      )}
      <button type="submit" disabled={saving} className="btn-outline text-sm !py-2">{saving ? "Saving..." : "Save payout details"}</button>
    </form>
  );
};

const WorkerEarnings = () => {
  const [data, setData] = useState(null);
  const [page, setPage] = useState(1);

  useEffect(() => { getEarnings({ page, limit: 8 }).then(({ data }) => setData(data)).catch(() => {}); }, [page]);
  if (!data) return null;
  const s = data.summary;

  return (
    <div className="glass-card p-5 space-y-4">
      <h2 className="font-semibold">Earnings & payouts</h2>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card label="Completed jobs" value={s.completedJobs} />
        <Card label="Total service value" value={formatPaise(s.totalServiceValuePaise)} />
        <Card label="Platform commission deducted" value={formatPaise(s.platformCommissionPaise)} />
        <Card label="Your total earnings" value={formatPaise(s.totalEarningsPaise)} />
        <Card label="Pending payout" value={formatPaise(s.pendingPayoutPaise)} hint="Job done, payout on the way" />
        <Card label="Paid out" value={formatPaise(s.paidOutPaise)} />
        <Card label="Held (job not finished)" value={formatPaise(s.heldPaise)} hint="Customer has paid" />
      </div>

      <PayoutDetailsForm />

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs uppercase text-slate-500"><th className="py-2">Job</th><th>Service</th><th>Commission</th><th>You earn</th><th>Status</th></tr></thead>
          <tbody>
            {data.history.length === 0 && <tr><td colSpan={5} className="py-4 text-slate-500">No earnings yet. They appear here once a customer pays for a booking.</td></tr>}
            {data.history.map((h) => (
              <tr key={h._id} className="border-t border-slate-100 dark:border-slate-700/60">
                <td className="py-2">{h.booking?.category || "Job"}<span className="block text-xs text-slate-400">{h.customer?.fullName} · {formatDate(h.booking?.scheduledDate || h.createdAt)}</span></td>
                <td>{formatPaise(h.servicePaise)}</td>
                <td>{h.deductedFromWorkerPaise ? `−${formatPaise(h.deductedFromWorkerPaise)}` : "₹0"}</td>
                <td className="font-semibold">{formatPaise(h.amountPaise)}</td>
                <td>
                  <span className={`badge whitespace-nowrap ${STATUS[h.status]?.[1]}`}>{STATUS[h.status]?.[0] || h.status}</span>
                  {h.status === "paid" && h.reference && <span className="block text-[11px] text-slate-400">Ref {h.reference} · {formatDate(h.paidAt)}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.pages > 1 && (
        <div className="flex justify-between text-sm text-slate-500">
          <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="disabled:opacity-40">← Previous</button>
          <span>Page {page} of {data.pages}</span>
          <button disabled={page >= data.pages} onClick={() => setPage(page + 1)} className="disabled:opacity-40">Next →</button>
        </div>
      )}
    </div>
  );
};

export default WorkerEarnings;

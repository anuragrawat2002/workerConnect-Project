import React, { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { FaCheckCircle, FaTimesCircle } from "react-icons/fa";
import { PageHeader, Loading, ErrorBox } from "../../components/admin/ui";
import adminApi, { errMsg } from "../../services/adminApi";
import { useAdminQuery } from "../../hooks/useAdminQuery";
import { formatPaise } from "../../utils/format";

const Row = ({ ok, label, hint }) => (
  <li className="flex items-start gap-2 text-sm">
    {ok ? <FaCheckCircle className="text-green-500 mt-0.5 shrink-0" /> : <FaTimesCircle className="text-red-500 mt-0.5 shrink-0" />}
    <span><span className="font-medium">{label}</span>{hint && <span className="block text-xs text-slate-400">{hint}</span>}</span>
  </li>
);

const Settings = () => {
  const { data, loading, error, reload } = useAdminQuery("/admin/settings");
  const [c, setC] = useState(null);
  const [p, setP] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!data) return;
    setC({ ...data.settings.commission, fixedFee: data.settings.commission.fixedFeePaise / 100 });
    setP({ ...data.settings.policy });
  }, [data]);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!c || !p) return null;
  const i = data.integration;
  const apiBase = (import.meta.env.VITE_API_URL || `${window.location.origin}/api`).replace(/\/$/, "");

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data: r } = await adminApi.put("/admin/settings", {
        commission: { commissionPercent: Number(c.commissionPercent), fixedFeePaise: Math.round(Number(c.fixedFee) * 100), taxPercent: Number(c.taxPercent), feeMode: c.feeMode },
        policy: { fullRefundHoursBefore: Number(p.fullRefundHoursBefore), lateCancelRefundPercent: Number(p.lateCancelRefundPercent), payoutHoldHours: Number(p.payoutHoldHours), requirePaymentBeforeCompletion: p.requirePaymentBeforeCompletion },
      });
      toast.success(r.note);
      reload({ silent: true });
    } catch (err) { toast.error(errMsg(err)); } finally { setSaving(false); }
  };

  const num = (obj, set, k, props = {}) => (
    <input type="number" step="any" value={obj[k]} onChange={(e) => set({ ...obj, [k]: e.target.value })} className="input-field text-sm mt-1" required {...props} />
  );
  // Example so the admin immediately sees the effect of the numbers
  const example = (() => {
    const svc = 100000;
    const fee = Math.min(svc, Math.round((svc * Number(c.commissionPercent || 0)) / 100) + Math.round(Number(c.fixedFee || 0) * 100));
    const tax = Math.round((fee * Number(c.taxPercent || 0)) / 100);
    const add = c.feeMode === "add_to_customer";
    return { total: svc + (add ? fee : 0) + tax, worker: svc - (add ? 0 : fee), fee };
  })();

  return (
    <>
      <PageHeader title="Payment settings" subtitle="Commission, cancellation policy and Razorpay status. Changes apply to bookings paid from now on - past payments keep the rate they were charged at." />
      <div className="grid gap-4 lg:grid-cols-3">
        <form onSubmit={save} className="lg:col-span-2 space-y-4">
          <div className="glass-card p-5 space-y-4">
            <h3 className="font-semibold">Platform commission</h3>
            <div className="grid sm:grid-cols-3 gap-3">
              <label className="text-sm font-semibold">Commission %{num(c, setC, "commissionPercent", { min: 0, max: 50 })}</label>
              <label className="text-sm font-semibold">Fixed fee per booking (₹){num(c, setC, "fixedFee", { min: 0, max: 1000 })}</label>
              <label className="text-sm font-semibold">Tax % on platform fee{num(c, setC, "taxPercent", { min: 0, max: 28 })}</label>
            </div>
            <label className="text-sm font-semibold block">Who pays the platform fee?
              <select value={c.feeMode} onChange={(e) => setC({ ...c, feeMode: e.target.value })} className="input-field text-sm mt-1">
                <option value="deduct_from_worker">Deducted from the worker's earnings (customer pays the service price)</option>
                <option value="add_to_customer">Added on top for the customer (worker keeps 100% of the service price)</option>
              </select>
            </label>
            <p className="text-sm rounded-lg bg-slate-50 dark:bg-slate-700/40 p-3">
              Example for a ₹1,000 service: customer pays <b>{formatPaise(example.total)}</b>, worker receives <b>{formatPaise(example.worker)}</b>, WorkerConnect earns <b>{formatPaise(example.fee)}</b>.
            </p>
          </div>

          <div className="glass-card p-5 space-y-4">
            <h3 className="font-semibold">Cancellation, refunds & payouts</h3>
            <div className="grid sm:grid-cols-3 gap-3">
              <label className="text-sm font-semibold">Full refund if cancelled ≥ (hours before){num(p, setP, "fullRefundHoursBefore", { min: 0, max: 720 })}</label>
              <label className="text-sm font-semibold">Refund % for later cancellations{num(p, setP, "lateCancelRefundPercent", { min: 0, max: 100 })}</label>
              <label className="text-sm font-semibold">Payout hold after completion (hours){num(p, setP, "payoutHoldHours", { min: 0, max: 720 })}</label>
            </div>
            <p className="text-xs text-slate-500">Worker or admin cancellations and cancellations before the worker accepts are always refunded in full.</p>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={p.requirePaymentBeforeCompletion} onChange={(e) => setP({ ...p, requirePaymentBeforeCompletion: e.target.checked })} /> Workers can only mark a job completed after the customer has paid online</label>
          </div>
          <button disabled={saving} className="btn-primary">{saving ? "Saving..." : "Save settings"}</button>
        </form>

        <div className="space-y-4">
          <div className="glass-card p-5 space-y-3">
            <h3 className="font-semibold">Razorpay status</h3>
            <ul className="space-y-3">
              <Row ok={i.configured} label={i.configured ? `API keys set (${i.mode} mode)` : "API keys missing"} hint={i.configured ? i.keyIdHint : "Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET on the backend"} />
              <Row ok={i.webhookSecretSet} label="Webhook secret" hint="RAZORPAY_WEBHOOK_SECRET on the backend" />
              <Row ok={i.reconciler} label="Automatic reconciliation" hint="Heals missed webhooks every few minutes" />
              <Row ok={i.bankStorageEnabled} label="Encrypted bank-account storage" hint="PAYOUT_ENCRYPTION_KEY (workers can still use UPI without it)" />
              <Row ok={i.routeEnabled} label={i.routeEnabled ? "Razorpay Route enabled" : "Razorpay Route off (manual payouts)"} hint="Needs Route activation on your Razorpay account" />
            </ul>
            {i.mode === "live" && <p className="text-xs text-red-500">LIVE mode: real money is being processed.</p>}
          </div>
          <div className="glass-card p-5 text-sm space-y-2">
            <h3 className="font-semibold">Webhook URL</h3>
            <p className="font-mono text-xs break-all bg-slate-50 dark:bg-slate-700/40 rounded p-2 select-all">{apiBase}/webhooks/razorpay</p>
            <p className="text-xs text-slate-500">In Razorpay Dashboard → Settings → Webhooks add this URL, use your webhook secret, and enable: payment.authorized, payment.captured, payment.failed, order.paid, refund.created, refund.processed, refund.failed{i.routeEnabled ? ", transfer.processed, transfer.failed" : ""}.</p>
          </div>
        </div>
      </div>
    </>
  );
};

export default Settings;

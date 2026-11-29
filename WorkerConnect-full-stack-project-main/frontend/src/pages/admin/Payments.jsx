import React, { useState, useEffect } from "react";
import { useOutletContext } from "react-router-dom";
import toast from "react-hot-toast";
import {
  FaRupeeSign, FaCoins, FaPercent, FaUserCheck, FaMoneyCheckAlt, FaHourglassHalf, FaUndo, FaCheckCircle, FaTimesCircle, FaLock, FaSyncAlt,
} from "react-icons/fa";
import { ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from "recharts";
import {
  PageHeader, StatCard, StatusBadge, Tabs, Pagination, Loading, ErrorBox, Empty, SearchInput, TableCard, th, td, rowCls,
} from "../../components/admin/ui";
import Modal from "../../components/Modal";
import PriceBreakdown from "../../components/PriceBreakdown";
import adminApi, { errMsg } from "../../services/adminApi";
import { useAdminQuery } from "../../hooks/useAdminQuery";
import { useDebounce } from "../../hooks/useDebounce";
import { formatBucket, formatDateTime, formatPaise } from "../../utils/format";

const RANGES = [{ value: "7d", label: "7 days" }, { value: "30d", label: "30 days" }, { value: "90d", label: "90 days" }, { value: "12m", label: "12 months" }];
const STATUSES = ["created", "pending", "paid", "failed", "refund_pending", "partially_refunded", "refunded", "duplicate"];
const AXIS = { fontSize: 11, fill: "#94a3b8" };

const Field = ({ label, children }) => <div className="text-sm"><p className="text-xs text-slate-400">{label}</p><div className="break-all">{children}</div></div>;

const PaymentDetail = ({ id, onClose, onChanged }) => {
  const { data, loading, error, reload } = useAdminQuery(`/admin/payments/${id}`);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const refund = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body = { reason };
      if (amount !== "") body.amountPaise = Math.round(Number(amount) * 100);
      const { data: r } = await adminApi.post(`/admin/payments/${id}/refund`, body);
      toast.success(`Refund ${r.status === "processed" ? "processed" : "initiated"} (${formatPaise(r.amountPaise)})`);
      setAmount(""); setReason("");
      reload({ silent: true }); onChanged();
    } catch (err) { toast.error(errMsg(err)); } finally { setBusy(false); }
  };
  const sync = async () => {
    try { const { data: r } = await adminApi.post(`/admin/payments/${id}/sync`); toast.success(`Razorpay says: ${r.status}`); reload({ silent: true }); onChanged(); }
    catch (err) { toast.error(errMsg(err)); }
  };

  const p = data?.payment;
  const canRefund = p && ["paid", "refund_pending", "partially_refunded"].includes(p.status);
  return (
    <Modal title="Payment details" onClose={onClose} width="max-w-2xl">
      {loading && !data ? <Loading /> : error ? <ErrorBox message={error} onRetry={reload} /> : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={p.status} />
            {p.isDuplicate && <StatusBadge status="failed" label="duplicate payment" />}
            <span className="text-sm text-slate-500">{formatDateTime(p.createdAt)}</span>
            {["created", "pending", "failed"].includes(p.status) && <button onClick={sync} className="btn-outline text-xs !py-1 ml-auto"><FaSyncAlt /> Check with Razorpay</button>}
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Customer">{p.customer?.fullName} · {p.customer?.mobile}</Field>
            <Field label="Worker">{p.worker?.fullName} · {p.worker?.occupation}</Field>
            <Field label="Razorpay order id">{p.razorpayOrderId}</Field>
            <Field label="Razorpay payment id">{p.razorpayPaymentId || "-"}</Field>
            <Field label="Method">{p.method || "-"}</Field>
            <Field label="Paid at">{p.paidAt ? formatDateTime(p.paidAt) : "-"}</Field>
            {p.failureReason && <Field label="Failure reason">{p.failureReason}</Field>}
          </div>

          <div>
            <p className="text-sm font-semibold mb-2">Commission snapshot (rates at the time of payment)</p>
            <PriceBreakdown lines={[
              { key: "service", label: "Service price", amountPaise: p.pricing.servicePaise },
              { key: "fee", label: `Platform fee (${p.pricing.platformFeePercent}%${p.pricing.fixedFeePaise ? ` + ${formatPaise(p.pricing.fixedFeePaise)}` : ""}, ${p.pricing.feeMode === "add_to_customer" ? "added to customer" : "deducted from worker"})`, amountPaise: p.pricing.platformFeePaise },
              ...(p.pricing.taxPaise ? [{ key: "tax", label: `Tax (${p.pricing.taxPercent}%)`, amountPaise: p.pricing.taxPaise }] : []),
              { key: "worker", label: "Worker payable", amountPaise: p.pricing.workerPayablePaise },
              { key: "total", label: "Customer paid", amountPaise: p.amountPaise },
            ]} />
          </div>

          <div>
            <p className="text-sm font-semibold mb-2">Refunds ({formatPaise(p.refundedPaise)} processed)</p>
            {p.refunds?.length ? (
              <ul className="space-y-2 text-sm">
                {p.refunds.map((r) => (
                  <li key={r._id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 dark:bg-slate-700/40 px-3 py-2">
                    <span>{formatPaise(r.amountPaise)} · {r.initiatedBy} · {r.reason || "-"}</span>
                    <span className="flex items-center gap-2"><span className="text-xs text-slate-400">{r.razorpayRefundId}</span><StatusBadge status={r.status === "processed" ? "resolved" : r.status === "failed" ? "failed" : "pending"} label={r.status} /></span>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-slate-500">No refunds.</p>}
          </div>

          {data.payout && (
            <div className="text-sm rounded-lg border border-slate-200 dark:border-slate-700 p-3">
              <p className="font-semibold mb-1">Worker payout</p>
              <p>{formatPaise(data.payout.amountPaise)} · <StatusBadge status={data.payout.status} />{data.payout.reference ? <span className="text-xs text-slate-400"> ref {data.payout.reference}</span> : null}</p>
              {data.payout.clawbackPaise > 0 && <p className="text-red-500 text-xs mt-1">Clawback needed: {formatPaise(data.payout.clawbackPaise)} was paid out before a refund.</p>}
            </div>
          )}

          {canRefund && (
            <form onSubmit={refund} className="rounded-xl border border-red-200 dark:border-red-500/30 p-4 space-y-3">
              <p className="text-sm font-semibold flex items-center gap-2"><FaUndo /> Issue a refund via Razorpay</p>
              <div className="grid sm:grid-cols-3 gap-2">
                <input type="number" min="1" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount ₹ (blank = full balance)" className="input-field text-sm" />
                <input value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} placeholder="Reason (required)" className="input-field text-sm sm:col-span-2" />
              </div>
              <button disabled={busy} className="bg-red-500 hover:bg-red-600 text-white font-semibold px-4 py-2 rounded-xl text-sm disabled:opacity-50">{busy ? "Working..." : "Refund"}</button>
              <p className="text-xs text-slate-500">Refunds can't exceed the paid amount and are blocked once the worker payout has been sent. A refund is only shown as completed after Razorpay confirms it.</p>
            </form>
          )}
        </div>
      )}
    </Modal>
  );
};

const Payments = () => {
  const { refreshStats } = useOutletContext();
  const [range, setRange] = useState("30d");
  const [status, setStatus] = useState("");
  const [worker, setWorker] = useState("");
  const [customer, setCustomer] = useState("");
  const [booking, setBooking] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState(null);
  const [recon, setRecon] = useState(false);
  const w = useDebounce(worker), c = useDebounce(customer), b = useDebounce(booking);
  useEffect(() => setPage(1), [status, w, c, b, from, to]);

  const iso = (d, end) => (d ? new Date(`${d}T${end ? "23:59:59" : "00:00:00"}`).toISOString() : undefined);
  const dates = { from: iso(from), to: iso(to, true) };
  const summary = useAdminQuery("/admin/payments/summary", { range, ...dates }, { interval: 60000 });
  const list = useAdminQuery("/admin/payments", { status: status || undefined, worker: w || undefined, customer: c || undefined, booking: b || undefined, page, ...dates });
  const refresh = () => { summary.reload({ silent: true }); list.reload({ silent: true }); refreshStats(); };

  const reconcile = async () => {
    setRecon(true);
    try { const { data } = await adminApi.post("/admin/payments/reconcile"); toast.success(`Reconciled: ${data.summary.synced} synced, ${data.summary.refundsRetried} refunds retried`); refresh(); }
    catch (err) { toast.error(errMsg(err)); } finally { setRecon(false); }
  };

  const s = summary.data?.summary;
  const chart = (summary.data?.trend.data || []).map((d) => ({ ...d, volume: d.volumePaise / 100, commission: d.commissionPaise / 100 }));

  return (
    <>
      <PageHeader title="Payments & revenue" subtitle="Verified Razorpay transactions from MongoDB. Revenue is calculated from paid payments after refunds.">
        <button onClick={reconcile} disabled={recon} className="btn-outline text-sm !py-2"><FaSyncAlt /> {recon ? "Checking..." : "Reconcile with Razorpay"}</button>
      </PageHeader>

      <div className="flex flex-wrap items-center gap-2 mb-4 text-sm">
        <span className="text-slate-500">Date range</span>
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From" className="input-field text-sm !w-auto" />
        <span>to</span>
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To" className="input-field text-sm !w-auto" />
        {(from || to) && <button onClick={() => { setFrom(""); setTo(""); }} className="text-primary text-xs">Clear</button>}
      </div>

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4 mb-6">
        <StatCard label="Total payment volume" value={s && formatPaise(s.volumePaise)} icon={FaRupeeSign} hint={s && `Net of refunds ${formatPaise(s.netVolumePaise)}`} />
        <StatCard label="Platform revenue" value={s && formatPaise(s.platformRevenuePaise)} icon={FaCoins} tone="green" hint="Commission after refunds" />
        <StatCard label="Commission earned" value={s && formatPaise(s.commissionPaise)} icon={FaPercent} tone="green" hint={s && `Tax collected ${formatPaise(s.taxCollectedPaise)}`} />
        <StatCard label="Worker payable" value={s && formatPaise(s.workerPayablePaise)} icon={FaUserCheck} tone="blue" hint="Owed to workers after refunds" />
        <StatCard label="Total payouts" value={s && formatPaise(s.payouts.paidPaise)} icon={FaMoneyCheckAlt} tone="blue" to="/admin/payouts" />
        <StatCard label="Pending payouts" value={s && formatPaise(s.payouts.pendingPaise)} icon={FaHourglassHalf} tone="amber" to="/admin/payouts" hint={s && `Held until jobs finish ${formatPaise(s.payouts.awaitingCompletionPaise)}`} />
        <StatCard label="Total refunds" value={s && formatPaise(s.refundedPaise)} icon={FaUndo} tone="red" hint={s && `${s.refundCount} refunds · ${formatPaise(s.pendingRefundPaise)} in progress`} />
        <StatCard label="Successful / failed" value={s && `${s.payments.successful} / ${s.payments.failed}`} icon={FaCheckCircle} tone="slate" hint={s && `${s.payments.open} open · ${s.payments.duplicates} duplicates`} />
      </div>

      <div className="glass-card p-5 mb-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div><h3 className="font-semibold">Revenue trend</h3><p className="text-xs text-slate-500">Payment volume and commission by payment date (₹)</p></div>
          <Tabs tabs={RANGES} value={range} onChange={setRange} />
        </div>
        <div style={{ height: 260 }}>
          {summary.loading && !summary.data ? <Loading /> : (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chart} margin={{ top: 5, right: 0, left: -8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b844" vertical={false} />
                <XAxis dataKey="date" tickFormatter={formatBucket} tick={AXIS} minTickGap={16} />
                <YAxis tick={AXIS} />
                <Tooltip labelFormatter={formatBucket} formatter={(v) => `₹${Number(v).toLocaleString("en-IN")}`} contentStyle={{ borderRadius: 12, fontSize: 12 }} cursor={{ fill: "#94a3b822" }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="volume" name="Payment volume" fill="#2563EB" radius={[4, 4, 0, 0]} />
                <Line dataKey="commission" name="Commission" stroke="#22C55E" strokeWidth={2} dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="input-field text-sm !w-auto">
          <option value="">All statuses</option>
          {STATUSES.map((x) => <option key={x} value={x}>{x.replace(/_/g, " ")}</option>)}
        </select>
        <SearchInput value={worker} onChange={setWorker} placeholder="Worker name / mobile" />
        <SearchInput value={customer} onChange={setCustomer} placeholder="Customer name / mobile" />
        <SearchInput value={booking} onChange={setBooking} placeholder="Booking ID / order_ / pay_ id" />
      </div>

      <TableCard>
        {list.loading && !list.data ? <Loading /> : list.error ? <ErrorBox message={list.error} onRetry={list.reload} /> : !list.data.payments.length ? <Empty>No payments match these filters.</Empty> : (
          <table className="w-full text-sm">
            <thead><tr><th className={th}>Date</th><th className={th}>Booking</th><th className={th}>Customer</th><th className={th}>Worker</th><th className={th}>Amount</th><th className={th}>Fee</th><th className={th}>Worker gets</th><th className={th}>Status</th><th className={th} /></tr></thead>
            <tbody>
              {list.data.payments.map((p) => (
                <tr key={p._id} className={rowCls}>
                  <td className={`${td} whitespace-nowrap text-slate-500`}>{formatDateTime(p.createdAt)}</td>
                  <td className={td}><p>{p.booking?.category}</p><p className="text-[11px] text-slate-400">…{String(p.booking?._id || p.booking).slice(-8)}</p></td>
                  <td className={td}>{p.customer?.fullName}</td>
                  <td className={td}>{p.worker?.fullName}</td>
                  <td className={`${td} font-semibold`}>{formatPaise(p.amountPaise)}{p.refundedPaise > 0 && <span className="block text-[11px] font-normal text-slate-400">−{formatPaise(p.refundedPaise)} refunded</span>}</td>
                  <td className={td}>{formatPaise(p.pricing?.platformFeePaise)}</td>
                  <td className={td}>{formatPaise(p.pricing?.workerPayablePaise)}</td>
                  <td className={td}><StatusBadge status={p.status} />{p.isDuplicate && <span className="block text-[11px] text-red-500">duplicate</span>}</td>
                  <td className={td}><button onClick={() => setDetail(p._id)} className="text-primary text-xs font-semibold">Details</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {list.data && <Pagination page={list.data.page} pages={list.data.pages} total={list.data.total} onPage={setPage} />}
      </TableCard>

      {detail && <PaymentDetail id={detail} onClose={() => setDetail(null)} onChanged={refresh} />}
    </>
  );
};

export default Payments;

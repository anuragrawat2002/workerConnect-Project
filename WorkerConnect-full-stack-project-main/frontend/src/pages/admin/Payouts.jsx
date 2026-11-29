import React, { useState, useEffect } from "react";
import { useOutletContext } from "react-router-dom";
import toast from "react-hot-toast";
import { FaEye, FaCheck, FaMoneyCheckAlt, FaExchangeAlt } from "react-icons/fa";
import { PageHeader, StatusBadge, Tabs, Pagination, Loading, ErrorBox, Empty, SearchInput, TableCard, th, td, rowCls } from "../../components/admin/ui";
import Modal from "../../components/Modal";
import ReasonModal from "../../components/admin/ReasonModal";
import adminApi, { errMsg } from "../../services/adminApi";
import { useAdminQuery } from "../../hooks/useAdminQuery";
import { useDebounce } from "../../hooks/useDebounce";
import { formatDate, formatDateTime, formatPaise } from "../../utils/format";

const TABS = [
  { value: "eligible", label: "Ready to pay" },
  { value: "approved", label: "Approved" },
  { value: "processing", label: "Processing" },
  { value: "failed", label: "Failed" },
  { value: "paid", label: "Paid" },
  { value: "awaiting_completion", label: "Held" },
  { value: "cancelled", label: "Cancelled" },
  { value: "", label: "All" },
];

const Destination = ({ payout, routeEnabled, onClose, onChanged }) => {
  const { data, loading, error } = useAdminQuery(`/admin/payouts/${payout._id}/destination`);
  const [acc, setAcc] = useState("");
  useEffect(() => { if (data) setAcc(data.destination.linkedAccountId); }, [data]);
  const d = data?.destination;

  const saveAcc = async () => {
    try { await adminApi.put(`/admin/workers/${payout.worker._id}/linked-account`, { accountId: acc }); toast.success("Linked account saved"); onChanged(); }
    catch (err) { toast.error(err.response?.data?.errors?.[0]?.message || errMsg(err)); }
  };

  return (
    <Modal title={`Send ${formatPaise(payout.amountPaise)} to ${payout.worker?.fullName}`} onClose={onClose}>
      {loading ? <Loading /> : error ? <ErrorBox message={error} /> : (
        <div className="space-y-4 text-sm">
          <p className="text-xs text-slate-500">Viewing these details is recorded in the activity log.</p>
          {!d.method ? <p className="text-red-500">The worker has not added payout details yet. Ask them to add a UPI ID or bank account in their dashboard.</p> : d.method === "upi" ? (
            <div><p className="text-xs text-slate-400">UPI ID</p><p className="font-mono text-base select-all">{d.upiId}</p></div>
          ) : (
            <div className="space-y-1">
              <p><span className="text-xs text-slate-400">Account holder</span><br />{d.accountHolderName}</p>
              <p><span className="text-xs text-slate-400">Account number</span><br /><span className="font-mono text-base select-all">{d.bankAccountNumber}</span></p>
              <p><span className="text-xs text-slate-400">IFSC</span><br /><span className="font-mono select-all">{d.ifsc}</span></p>
            </div>
          )}
          <p className="text-xs text-slate-500">Worker mobile: {d.mobile}</p>
          {routeEnabled && (
            <div className="border-t border-slate-200 dark:border-slate-700 pt-3">
              <p className="font-semibold mb-1">Razorpay Route linked account</p>
              <div className="flex gap-2"><input value={acc} onChange={(e) => setAcc(e.target.value)} placeholder="acc_XXXXXXXXXXXXXX" className="input-field text-sm" /><button onClick={saveAcc} className="btn-outline text-sm !py-2">Save</button></div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
};

const Payouts = () => {
  const { refreshStats } = useOutletContext();
  const [tab, setTab] = useState("eligible");
  const [worker, setWorker] = useState("");
  const [page, setPage] = useState(1);
  const [dest, setDest] = useState(null);
  const [paying, setPaying] = useState(null);
  const [method, setMethod] = useState("upi");
  const q = useDebounce(worker);
  useEffect(() => setPage(1), [tab, q]);

  const params = { worker: q || undefined, page, ...(tab === "eligible" ? { eligible: "true" } : tab ? { status: tab } : {}) };
  const { data, loading, error, reload } = useAdminQuery("/admin/payouts", params);
  const refresh = () => { reload({ silent: true }); refreshStats(); };

  const act = async (fn, ok) => { try { await fn(); toast.success(ok); refresh(); } catch (err) { toast.error(errMsg(err)); throw err; } };
  // after approving, jump to the Approved tab where the "Mark paid" step lives
  const approve = (p) => act(() => adminApi.put(`/admin/payouts/${p._id}/approve`), "Payout approved").then(() => setTab("approved")).catch(() => {});
  const transfer = (p) => act(() => adminApi.post(`/admin/payouts/${p._id}/transfer`), "Transfer started").catch(() => {});
  const markPaid = (p, ref) => act(() => adminApi.put(`/admin/payouts/${p._id}/mark-paid`, { reference: ref, method }), "Payout marked as paid");

  return (
    <>
      <PageHeader title="Worker payouts" subtitle="Money held for workers. Payouts become eligible after the job is completed and the hold period passes." />
      <div className="rounded-xl bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-300 text-sm p-4 mb-4">
        {data?.routeEnabled
          ? "Razorpay Route is enabled: approve a payout, then use “Transfer via Route” (the worker needs a linked account). You can still pay manually."
          : "Manual payouts: view the worker's payment details, send the money from your bank / UPI app, then click “Mark paid” and enter the transaction reference. Nothing is shown as paid until you do."}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <Tabs tabs={TABS} value={tab} onChange={setTab} />
        <SearchInput value={worker} onChange={setWorker} placeholder="Worker name / mobile" />
      </div>

      <TableCard>
        {loading && !data ? <Loading /> : error ? <ErrorBox message={error} onRetry={reload} /> : !data.payouts.length ? <Empty>No payouts here.</Empty> : (
          <table className="w-full text-sm">
            <thead><tr><th className={th}>Worker</th><th className={th}>Job</th><th className={th}>Amount</th><th className={th}>Status</th><th className={th}>Eligible</th><th className={th}>Actions</th></tr></thead>
            <tbody>
              {data.payouts.map((p) => (
                <tr key={p._id} className={rowCls}>
                  <td className={td}><p className="font-medium">{p.worker?.fullName}</p><p className="text-xs text-slate-400">{p.worker?.mobile}</p></td>
                  <td className={td}><p>{p.booking?.category}</p><p className="text-xs text-slate-400">{p.customer?.fullName} · {formatDate(p.booking?.scheduledDate)}</p></td>
                  <td className={`${td} font-semibold`}>{formatPaise(p.amountPaise)}<span className="block text-[11px] font-normal text-slate-400">fee {formatPaise(p.platformFeePaise)}</span></td>
                  <td className={td}>
                    <StatusBadge status={p.status} />
                    {p.status === "paid" && <p className="text-[11px] text-slate-400 mt-1">{p.mode} · ref {p.reference}<br />{formatDateTime(p.paidAt)}</p>}
                    {p.status === "failed" && p.transferError && <p className="text-[11px] text-red-500 mt-1 max-w-[180px]">{p.transferError}</p>}
                    {p.clawbackPaise > 0 && <p className="text-[11px] text-red-500 mt-1">Clawback {formatPaise(p.clawbackPaise)}</p>}
                  </td>
                  <td className={`${td} text-xs text-slate-500 whitespace-nowrap`}>{p.eligibleAt ? (p.isEligible ? "Now" : formatDateTime(p.eligibleAt)) : "-"}</td>
                  <td className={td}>
                    <div className="flex flex-wrap items-center gap-2">
                      {!["cancelled"].includes(p.status) && <button onClick={() => setDest(p)} title="Payment details" aria-label="Payment details" className="text-slate-500"><FaEye /></button>}
                      {p.isEligible && <button onClick={() => approve(p)} className="btn-accent text-xs !px-3 !py-1"><FaCheck /> Approve</button>}
                      {p.status === "approved" && <button onClick={() => { setMethod("upi"); setPaying(p); }} className="btn-primary text-xs !px-3 !py-1"><FaMoneyCheckAlt /> Mark paid</button>}
                      {data.routeEnabled && ["approved", "failed"].includes(p.status) && p.amountPaise > 0 && <button onClick={() => transfer(p)} className="btn-outline text-xs !px-3 !py-1"><FaExchangeAlt /> Transfer via Route</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {data && <Pagination page={data.page} pages={data.pages} total={data.total} onPage={setPage} />}
      </TableCard>

      {dest && <Destination payout={dest} routeEnabled={data?.routeEnabled} onClose={() => setDest(null)} onChanged={refresh} />}
      {paying && (
        <ReasonModal
          title={`Mark ${formatPaise(paying.amountPaise)} as paid to ${paying.worker?.fullName}`}
          description="Enter the bank / UPI transaction reference (UTR) of the transfer you made. The worker is notified and this cannot be undone."
          label="Transaction reference" required textarea={false} confirmText="Mark as paid"
          onSubmit={(ref) => markPaid(paying, ref)} onClose={() => setPaying(null)}
        />
      )}
    </>
  );
};

export default Payouts;

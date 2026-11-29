import React, { useState, useEffect } from "react";
import { useOutletContext } from "react-router-dom";
import toast from "react-hot-toast";
import { PageHeader, Tabs, Pagination, Loading, ErrorBox, Empty, StatusBadge } from "../../components/admin/ui";
import ReasonModal from "../../components/admin/ReasonModal";
import adminApi, { errMsg } from "../../services/adminApi";
import { useAdminQuery } from "../../hooks/useAdminQuery";
import { formatDateTime } from "../../utils/format";

const LABELS = {
  fake_profile: "Fake profile", abusive_behavior: "Abusive behaviour", fraud: "Fraud / scam", poor_service: "Poor service",
  payment_issue: "Payment issue", inappropriate_review: "Inappropriate review", other: "Other",
};

const Reports = () => {
  const { refreshStats } = useOutletContext();
  const [status, setStatus] = useState("pending");
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState(null); // { kind, report, next? }
  useEffect(() => setPage(1), [status]);

  const { data, loading, error, reload } = useAdminQuery("/admin/reports", { status, page });
  const c = data?.counts;

  const refresh = () => { reload({ silent: true }); refreshStats(); };
  const call = async (fn, okMsg) => {
    try { await fn(); toast.success(okMsg); refresh(); } catch (err) { toast.error(errMsg(err)); throw err; }
  };

  const setStatusOf = (r, next, note) => call(() => adminApi.put(`/admin/reports/${r._id}`, { status: next, adminNote: note }), `Marked ${next.replace("_", " ")}`);
  const suspendTarget = (r, reason) =>
    call(() => adminApi.put(`/admin/${r.targetType === "worker" ? "workers" : "users"}/${r.target}/suspend`, { reason }), "Account suspended");
  const deleteReview = (r) => call(() => adminApi.delete(`/admin/reviews/${r.target}`), "Review removed");

  return (
    <>
      <PageHeader title="Reports & complaints" subtitle="Complaints filed by customers and workers, plus flagged reviews." />
      <div className="mb-4">
        <Tabs
          value={status}
          onChange={setStatus}
          tabs={[
            { value: "pending", label: "Needs action", count: c && c.open + c.in_review },
            { value: "open", label: "Open", count: c?.open },
            { value: "in_review", label: "In review", count: c?.in_review },
            { value: "resolved", label: "Resolved", count: c?.resolved },
            { value: "dismissed", label: "Dismissed", count: c?.dismissed },
          ]}
        />
      </div>

      {loading && !data ? <Loading /> : error ? <ErrorBox message={error} onRetry={reload} /> : !data.reports.length ? (
        <div className="glass-card"><Empty>No reports here.</Empty></div>
      ) : (
        <div className="space-y-3">
          {data.reports.map((r) => {
            const open = r.status === "open" || r.status === "in_review";
            const t = r.targetInfo;
            return (
              <div key={r._id} className="glass-card p-5">
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <span className="badge bg-red-100 text-red-600">{LABELS[r.category] || r.category}</span>
                  <StatusBadge status={r.status} />
                  <StatusBadge status={r.targetType} label={`on ${r.targetType}`} />
                  <span className="text-xs text-slate-400 ml-auto">{formatDateTime(r.createdAt)}</span>
                </div>
                <p className="text-sm"><span className="font-semibold">{r.reporterName || "Unknown"}</span> <span className="text-slate-400">({r.reporterType})</span> reported <span className="font-semibold">{t.label}</span></p>
                {t.sub && <p className="text-xs text-slate-400">{t.sub}</p>}
                {r.description && <p className="text-sm mt-2 bg-slate-50 dark:bg-slate-700/40 rounded-lg p-3">{r.description}</p>}
                {r.adminNote && <p className="text-xs mt-2 text-slate-500">Admin note: {r.adminNote}</p>}

                <div className="flex flex-wrap gap-2 mt-3">
                  {r.status === "open" && <button onClick={() => setStatusOf(r, "in_review").catch(() => {})} className="btn-outline text-xs !px-3 !py-1.5">Start review</button>}
                  {open && <button onClick={() => setDialog({ kind: "resolved", report: r })} className="btn-accent text-xs !px-3 !py-1.5">Resolve</button>}
                  {open && <button onClick={() => setDialog({ kind: "dismissed", report: r })} className="btn-outline text-xs !px-3 !py-1.5">Dismiss</button>}
                  {!open && <button onClick={() => setStatusOf(r, "open").catch(() => {})} className="btn-outline text-xs !px-3 !py-1.5">Reopen</button>}
                  {t.exists && ["worker", "customer"].includes(r.targetType) && !t.suspended && (
                    <button onClick={() => setDialog({ kind: "suspend", report: r })} className="btn-outline text-xs !px-3 !py-1.5 text-amber-600 border-amber-300">Suspend {r.targetType}</button>
                  )}
                  {t.exists && r.targetType === "review" && (
                    <button onClick={() => setDialog({ kind: "deleteReview", report: r })} className="btn-outline text-xs !px-3 !py-1.5 text-red-500 border-red-300">Delete review</button>
                  )}
                </div>
              </div>
            );
          })}
          <div className="glass-card"><Pagination page={data.page} pages={data.pages} total={data.total} onPage={setPage} /></div>
        </div>
      )}

      {dialog && ["resolved", "dismissed"].includes(dialog.kind) && (
        <ReasonModal
          title={dialog.kind === "resolved" ? "Resolve report" : "Dismiss report"}
          description={dialog.kind === "dismissed" ? "Use this when the report is invalid. A flagged review will become visible again." : "Add a note describing the action taken."}
          label="Admin note (optional)" confirmText={dialog.kind === "resolved" ? "Resolve" : "Dismiss"}
          onSubmit={(note) => setStatusOf(dialog.report, dialog.kind, note)} onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "suspend" && (
        <ReasonModal
          title={`Suspend ${dialog.report.targetInfo.label}`} label="Reason" confirmText="Suspend" danger
          description="You can mark the report resolved afterwards."
          onSubmit={(reason) => suspendTarget(dialog.report, reason)} onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "deleteReview" && (
        <ReasonModal
          title="Delete this review?" collect={false} confirmText="Delete review" danger
          description="The review is removed, the worker's rating is recalculated and open reports about it are resolved."
          onSubmit={() => deleteReview(dialog.report)} onClose={() => setDialog(null)}
        />
      )}
    </>
  );
};

export default Reports;

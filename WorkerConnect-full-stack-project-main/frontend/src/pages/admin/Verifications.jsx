import React, { useState, useEffect } from "react";
import { useOutletContext } from "react-router-dom";
import toast from "react-hot-toast";
import { FaCheck, FaTimes, FaIdCard, FaMapMarkerAlt } from "react-icons/fa";
import { PageHeader, Tabs, Pagination, Loading, ErrorBox, Empty, StatusBadge, SearchInput } from "../../components/admin/ui";
import ReasonModal from "../../components/admin/ReasonModal";
import adminApi, { errMsg } from "../../services/adminApi";
import { useAdminQuery } from "../../hooks/useAdminQuery";
import { useDebounce } from "../../hooks/useDebounce";
import { formatDate, formatCurrency } from "../../utils/format";

const Verifications = () => {
  const { stats, refreshStats } = useOutletContext();
  const [status, setStatus] = useState("pending");
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState("");
  const [rejecting, setRejecting] = useState(null);
  const q = useDebounce(keyword);

  useEffect(() => setPage(1), [status, q]);
  const { data, loading, error, reload } = useAdminQuery("/admin/verifications", { status, page, keyword: q || undefined, limit: 12 });

  const done = () => { reload({ silent: true }); refreshStats(); };

  const verify = async (w) => {
    try {
      await adminApi.put(`/admin/workers/${w._id}/verify`);
      toast.success(`${w.fullName} verified`);
      done();
    } catch (err) { toast.error(errMsg(err)); }
  };

  const reject = async (w, reason) => {
    try {
      await adminApi.put(`/admin/workers/${w._id}/reject`, { reason });
      toast.success(`${w.fullName} rejected`);
      done();
    } catch (err) { toast.error(errMsg(err)); throw err; }
  };

  return (
    <>
      <PageHeader title="Worker verification" subtitle="Review new worker profiles before they get the verified badge." />
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <Tabs
          value={status}
          onChange={setStatus}
          tabs={[
            { value: "pending", label: "Pending", count: stats?.workers.pendingVerification },
            { value: "rejected", label: "Rejected", count: stats?.workers.rejected },
            { value: "verified", label: "Verified", count: stats?.workers.verified },
          ]}
        />
        <SearchInput value={keyword} onChange={setKeyword} placeholder="Search name, mobile, occupation" />
      </div>

      {loading && !data ? <Loading /> : error ? <ErrorBox message={error} onRetry={reload} /> : !data.workers.length ? (
        <div className="glass-card"><Empty>{status === "pending" ? "No pending verification requests 🎉" : `No ${status} workers.`}</Empty></div>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {data.workers.map((w) => (
              <div key={w._id} className="glass-card p-5 flex flex-col gap-3">
                <div className="flex items-start gap-3">
                  <img
                    src={w.profilePhoto || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(w.fullName)}`}
                    alt="" className="w-14 h-14 rounded-xl object-cover bg-slate-100"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold truncate">{w.fullName}</p>
                    <p className="text-sm text-slate-500">{w.occupation} · {w.experience} yrs · {formatCurrency(w.dailyWage)}/day</p>
                    <p className="text-xs text-slate-400">{w.mobile}{w.email ? ` · ${w.email}` : ""}</p>
                  </div>
                  <StatusBadge status={w.verificationStatus} />
                </div>
                <p className="text-xs text-slate-500 flex items-start gap-1"><FaMapMarkerAlt className="mt-0.5 shrink-0" /> {w.address}, {w.district}, {w.state} - {w.pincode}</p>
                {w.description && <p className="text-sm text-slate-600 dark:text-slate-300 line-clamp-3">{w.description}</p>}
                {w.skills?.length > 0 && <div className="flex flex-wrap gap-1">{w.skills.slice(0, 6).map((s) => <span key={s} className="badge bg-primary/10 text-primary">{s}</span>)}</div>}
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Applied {formatDate(w.createdAt)}</span>
                  {w.governmentId
                    ? <a href={w.governmentId} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-primary font-semibold"><FaIdCard /> View ID</a>
                    : <span>No ID uploaded</span>}
                </div>
                {w.verificationStatus === "rejected" && w.verificationNote && (
                  <p className="text-xs bg-red-50 dark:bg-red-500/10 text-red-600 rounded-lg px-3 py-2">Rejected: {w.verificationNote}</p>
                )}
                <div className="flex gap-2 pt-1">
                  {w.verificationStatus !== "verified" && (
                    <button onClick={() => verify(w)} className="btn-accent text-sm flex-1 !py-2"><FaCheck /> Verify</button>
                  )}
                  {w.verificationStatus !== "rejected" && (
                    <button onClick={() => setRejecting(w)} className="btn-outline text-sm flex-1 !py-2 text-red-500 border-red-300">
                      <FaTimes /> {w.verificationStatus === "verified" ? "Revoke" : "Reject"}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          <div className="glass-card mt-4"><Pagination page={data.page} pages={data.pages} total={data.total} onPage={setPage} /></div>
        </>
      )}

      {rejecting && (
        <ReasonModal
          title={`Reject ${rejecting.fullName}`}
          description="The worker will see this reason on their dashboard and can fix the issue and request verification again."
          label="Reason" required confirmText="Reject" danger
          onSubmit={(reason) => reject(rejecting, reason)}
          onClose={() => setRejecting(null)}
        />
      )}
    </>
  );
};

export default Verifications;

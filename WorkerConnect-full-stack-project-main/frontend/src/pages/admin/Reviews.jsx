import React, { useState, useEffect } from "react";
import { useOutletContext } from "react-router-dom";
import toast from "react-hot-toast";
import { FaTrash, FaCheck } from "react-icons/fa";
import { PageHeader, StatCard, Pagination, Loading, ErrorBox, Empty, SearchInput } from "../../components/admin/ui";
import ReasonModal from "../../components/admin/ReasonModal";
import StarRating from "../../components/StarRating";
import adminApi, { errMsg } from "../../services/adminApi";
import { useAdminQuery } from "../../hooks/useAdminQuery";
import { useDebounce } from "../../hooks/useDebounce";
import { FaStar, FaFlag, FaComments } from "react-icons/fa";
import { formatDateTime } from "../../utils/format";

const Reviews = () => {
  const { refreshStats } = useOutletContext();
  const [reported, setReported] = useState("");
  const [rating, setRating] = useState("");
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(1);
  const [deleting, setDeleting] = useState(null);
  const q = useDebounce(keyword);
  useEffect(() => setPage(1), [reported, rating, q]);

  const { data, loading, error, reload } = useAdminQuery("/admin/reviews", { reported: reported || undefined, rating: rating || undefined, keyword: q || undefined, page });
  const refresh = () => { reload({ silent: true }); refreshStats(); };

  const dismiss = async (r) => {
    try { await adminApi.put(`/admin/reviews/${r._id}/dismiss-report`); toast.success("Flag cleared - review is visible again"); refresh(); }
    catch (err) { toast.error(errMsg(err)); }
  };
  const remove = async (r) => {
    try { await adminApi.delete(`/admin/reviews/${r._id}`); toast.success("Review removed"); refresh(); }
    catch (err) { toast.error(errMsg(err)); throw err; }
  };

  return (
    <>
      <PageHeader title="Reviews" subtitle="All customer reviews. Flagged reviews are hidden from public profiles until you decide." />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
        <StatCard label="Total reviews" value={data?.summary.total} icon={FaComments} />
        <StatCard label="Flagged" value={data?.summary.reported} icon={FaFlag} tone="red" />
        <StatCard label="Average rating" value={data ? data.summary.averageRating || "–" : undefined} icon={FaStar} tone="amber" />
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <SearchInput value={keyword} onChange={setKeyword} placeholder="Search review text" />
        <select value={reported} onChange={(e) => setReported(e.target.value)} className="input-field text-sm !w-auto">
          <option value="">All reviews</option>
          <option value="true">Flagged only</option>
          <option value="false">Not flagged</option>
        </select>
        <select value={rating} onChange={(e) => setRating(e.target.value)} className="input-field text-sm !w-auto">
          <option value="">Any rating</option>
          {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} stars</option>)}
        </select>
      </div>

      {loading && !data ? <Loading /> : error ? <ErrorBox message={error} onRetry={reload} /> : !data.reviews.length ? (
        <div className="glass-card"><Empty>No reviews match.</Empty></div>
      ) : (
        <div className="space-y-3">
          {data.reviews.map((r) => (
            <div key={r._id} className="glass-card p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm"><span className="font-semibold">{r.customer?.fullName || "Deleted customer"}</span> <span className="text-slate-400">reviewed</span> <span className="font-semibold">{r.worker?.fullName || "Deleted worker"}</span>{r.worker && <span className="text-slate-400"> ({r.worker.occupation})</span>}</p>
                <div className="flex items-center gap-2">
                  {r.isReported && <span className="badge bg-red-100 text-red-600">Flagged</span>}
                  <StarRating value={r.rating} readOnly size="text-sm" />
                </div>
              </div>
              <p className="text-sm mt-2 text-slate-600 dark:text-slate-300">{r.comment || <em className="text-slate-400">No comment</em>}</p>
              {r.isReported && r.reportReason && <p className="text-xs text-red-500 mt-1">Report reason: {r.reportReason}</p>}
              <div className="flex items-center justify-between mt-3">
                <span className="text-xs text-slate-400">{formatDateTime(r.createdAt)} · {r.likes?.length || 0} likes</span>
                <div className="flex gap-2">
                  {r.isReported && <button onClick={() => dismiss(r)} className="btn-outline text-xs !px-3 !py-1.5"><FaCheck /> Keep review</button>}
                  <button onClick={() => setDeleting(r)} className="btn-outline text-xs !px-3 !py-1.5 text-red-500 border-red-300"><FaTrash /> Delete</button>
                </div>
              </div>
            </div>
          ))}
          <div className="glass-card"><Pagination page={data.page} pages={data.pages} total={data.total} onPage={setPage} /></div>
        </div>
      )}

      {deleting && (
        <ReasonModal
          title="Delete this review?" collect={false} confirmText="Delete review" danger
          description="This permanently removes the review and recalculates the worker's rating."
          onSubmit={() => remove(deleting)} onClose={() => setDeleting(null)}
        />
      )}
    </>
  );
};

export default Reviews;

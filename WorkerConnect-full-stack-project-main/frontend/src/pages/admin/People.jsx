import React, { useState, useEffect } from "react";
import { useOutletContext } from "react-router-dom";
import toast from "react-hot-toast";
import { FaBan, FaUndo, FaTrash, FaCheck } from "react-icons/fa";
import {
  PageHeader, Tabs, Pagination, Loading, ErrorBox, Empty, StatusBadge, SearchInput, TableCard, th, td, rowCls,
} from "../../components/admin/ui";
import ReasonModal from "../../components/admin/ReasonModal";
import adminApi, { errMsg } from "../../services/adminApi";
import { useAdminQuery } from "../../hooks/useAdminQuery";
import { useDebounce } from "../../hooks/useDebounce";
import { useCategories } from "../../hooks/useCategories";
import { formatDate, timeAgo } from "../../utils/format";

const People = () => {
  const { stats, refreshStats } = useOutletContext();
  const categories = useCategories();
  const [tab, setTab] = useState("workers");
  const [page, setPage] = useState(1);
  const [keyword, setKeyword] = useState("");
  const [status, setStatus] = useState("");
  const [verification, setVerification] = useState("");
  const [category, setCategory] = useState("");
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [dialog, setDialog] = useState(null); // { kind: "suspend" | "delete", person }
  const q = useDebounce(keyword);

  const isWorkers = tab === "workers";
  useEffect(() => setPage(1), [tab, q, status, verification, category, onlineOnly]);
  useEffect(() => { setStatus(""); setVerification(""); setCategory(""); setOnlineOnly(false); setKeyword(""); }, [tab]);

  const { data, loading, error, reload } = useAdminQuery(isWorkers ? "/admin/workers" : "/admin/users", {
    page, keyword: q || undefined, status: status || undefined,
    ...(isWorkers && { verification: verification || undefined, category: category || undefined, online: onlineOnly || undefined }),
  });
  const rows = (isWorkers ? data?.workers : data?.users) || [];
  const base = isWorkers ? "/admin/workers" : "/admin/users";

  const run = async (fn, okMsg) => {
    try {
      await fn();
      toast.success(okMsg);
      reload({ silent: true });
      refreshStats();
    } catch (err) {
      toast.error(errMsg(err));
      throw err;
    }
  };

  const suspend = (p, reason) => run(() => adminApi.put(`${base}/${p._id}/suspend`, { reason }), `${p.fullName} suspended`);
  const reactivate = (p) => run(() => adminApi.put(`${base}/${p._id}/reactivate`), `${p.fullName} reactivated`).catch(() => {});
  const verify = (p) => run(() => adminApi.put(`/admin/workers/${p._id}/verify`), `${p.fullName} verified`).catch(() => {});
  const remove = (p) => run(() => adminApi.delete(`${base}/${p._id}`), `${p.fullName} deleted`);

  return (
    <>
      <PageHeader title="Users & workers" subtitle="Search accounts, verify workers, suspend or reactivate access." />

      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: "workers", label: "Workers", count: stats?.users.workers },
            { value: "customers", label: "Customers", count: stats?.users.customers },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <SearchInput value={keyword} onChange={setKeyword} placeholder="Search name, mobile, email" />
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="input-field text-sm !w-auto">
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </select>
          {isWorkers && (
            <>
              <select value={verification} onChange={(e) => setVerification(e.target.value)} className="input-field text-sm !w-auto">
                <option value="">Any verification</option>
                <option value="pending">Pending</option>
                <option value="verified">Verified</option>
                <option value="rejected">Rejected</option>
              </select>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className="input-field text-sm !w-auto">
                <option value="">All categories</option>
                {categories.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
              </select>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={onlineOnly} onChange={(e) => setOnlineOnly(e.target.checked)} /> Online now</label>
            </>
          )}
        </div>
      </div>

      <TableCard>
        {loading && !data ? <Loading /> : error ? <ErrorBox message={error} onRetry={reload} /> : !rows.length ? <Empty>No {tab} match these filters.</Empty> : (
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className={th}>Name</th>
                {isWorkers && <th className={th}>Occupation</th>}
                <th className={th}>Contact</th>
                <th className={th}>Status</th>
                {isWorkers && <th className={th}>Verification</th>}
                <th className={th}>Bookings</th>
                <th className={th}>{isWorkers ? "Last seen" : "Joined"}</th>
                <th className={th}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p._id} className={rowCls}>
                  <td className={td}><p className="font-medium">{p.fullName}</p>{p.isSuspended && p.suspensionReason && <p className="text-xs text-red-500 max-w-[200px] truncate" title={p.suspensionReason}>{p.suspensionReason}</p>}</td>
                  {isWorkers && <td className={td}>{p.occupation}</td>}
                  <td className={td}><p>{p.mobile}</p><p className="text-xs text-slate-400">{p.email}</p></td>
                  <td className={td}>
                    {p.isSuspended ? <StatusBadge status="suspended" /> : isWorkers && p.isOnline ? <StatusBadge status="online" /> : <StatusBadge status="active" />}
                  </td>
                  {isWorkers && <td className={td}><StatusBadge status={p.verificationStatus} /></td>}
                  <td className={td}>{p.bookingCount}{isWorkers && <span className="text-xs text-slate-400"> ({p.completedCount} done)</span>}</td>
                  <td className={`${td} text-slate-400 whitespace-nowrap`}>{isWorkers ? timeAgo(p.lastActiveAt) : formatDate(p.createdAt)}</td>
                  <td className={td}>
                    <div className="flex items-center gap-3 text-base">
                      {isWorkers && p.verificationStatus !== "verified" && (
                        <button onClick={() => verify(p)} title="Verify" aria-label="Verify" className="text-green-600"><FaCheck /></button>
                      )}
                      {p.isSuspended
                        ? <button onClick={() => reactivate(p)} title="Reactivate" aria-label="Reactivate" className="text-accent"><FaUndo /></button>
                        : <button onClick={() => setDialog({ kind: "suspend", person: p })} title="Suspend" aria-label="Suspend" className="text-amber-500"><FaBan /></button>}
                      <button onClick={() => setDialog({ kind: "delete", person: p })} title="Delete" aria-label="Delete" className="text-red-500"><FaTrash /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {data && <Pagination page={data.page} pages={data.pages} total={data.total} onPage={setPage} />}
      </TableCard>

      {dialog?.kind === "suspend" && (
        <ReasonModal
          title={`Suspend ${dialog.person.fullName}`}
          description="They will be signed out of API access immediately and cannot log in until reactivated."
          label="Reason (optional)" confirmText="Suspend" danger
          onSubmit={(reason) => suspend(dialog.person, reason)}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "delete" && (
        <ReasonModal
          title={`Delete ${dialog.person.fullName}?`}
          description="This permanently deletes the account and cancels their open bookings. This cannot be undone. Consider suspending instead."
          collect={false} confirmText="Delete permanently" danger
          onSubmit={() => remove(dialog.person)}
          onClose={() => setDialog(null)}
        />
      )}
    </>
  );
};

export default People;

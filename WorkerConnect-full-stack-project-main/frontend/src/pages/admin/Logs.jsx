import React, { useState, useEffect } from "react";
import { FaSyncAlt } from "react-icons/fa";
import { PageHeader, Pagination, Loading, ErrorBox, Empty, StatusBadge, SearchInput, TableCard, th, td, rowCls } from "../../components/admin/ui";
import { useAdminQuery } from "../../hooks/useAdminQuery";
import { useDebounce } from "../../hooks/useDebounce";
import { formatDateTime } from "../../utils/format";

const GROUPS = ["auth", "booking", "review", "report", "worker", "admin"];

const Logs = () => {
  const [group, setGroup] = useState("");
  const [actorType, setActorType] = useState("");
  const [keyword, setKeyword] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [page, setPage] = useState(1);
  const q = useDebounce(keyword);
  useEffect(() => setPage(1), [group, actorType, q, from, to]);

  const { data, loading, error, reload } = useAdminQuery("/admin/logs", {
    group: group || undefined, actorType: actorType || undefined, keyword: q || undefined, page,
    from: from ? new Date(`${from}T00:00:00`).toISOString() : undefined,
    to: to ? new Date(`${to}T23:59:59`).toISOString() : undefined,
  });

  return (
    <>
      <PageHeader title="System activity logs" subtitle="Audit trail of sign-ins, bookings, reviews, reports and every admin action.">
        <button onClick={() => reload()} className="btn-outline text-sm !py-2"><FaSyncAlt /> Refresh</button>
      </PageHeader>

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <SearchInput value={keyword} onChange={setKeyword} placeholder="Search message, name or action" />
        <select value={group} onChange={(e) => setGroup(e.target.value)} className="input-field text-sm !w-auto">
          <option value="">All events</option>
          {GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
        <select value={actorType} onChange={(e) => setActorType(e.target.value)} className="input-field text-sm !w-auto">
          <option value="">Any actor</option>
          {["customer", "worker", "admin", "system"].map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" className="input-field text-sm !w-auto" />
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" className="input-field text-sm !w-auto" />
      </div>

      <TableCard>
        {loading && !data ? <Loading /> : error ? <ErrorBox message={error} onRetry={reload} /> : !data.logs.length ? <Empty>No activity matches.</Empty> : (
          <table className="w-full text-sm">
            <thead><tr><th className={th}>Time</th><th className={th}>Actor</th><th className={th}>Event</th><th className={th}>Details</th><th className={th}>IP</th></tr></thead>
            <tbody>
              {data.logs.map((l) => (
                <tr key={l._id} className={rowCls}>
                  <td className={`${td} whitespace-nowrap text-slate-500`}>{formatDateTime(l.createdAt)}</td>
                  <td className={td}><div className="flex items-center gap-2"><StatusBadge status={l.actorType} />{l.actorName && <span className="truncate max-w-[140px]">{l.actorName}</span>}</div></td>
                  <td className={td}><code className="text-xs bg-slate-100 dark:bg-slate-700 rounded px-1.5 py-0.5">{l.action}</code></td>
                  <td className={td}>{l.message}</td>
                  <td className={`${td} text-xs text-slate-400`}>{l.ip}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {data && <Pagination page={data.page} pages={data.pages} total={data.total} onPage={setPage} />}
      </TableCard>
    </>
  );
};

export default Logs;

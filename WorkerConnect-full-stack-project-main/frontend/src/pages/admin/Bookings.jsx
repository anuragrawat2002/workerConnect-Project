import React, { useState, useEffect } from "react";
import { useOutletContext } from "react-router-dom";
import { PageHeader, Tabs, Pagination, Loading, ErrorBox, Empty, StatusBadge, TableCard, th, td, rowCls } from "../../components/admin/ui";
import { useAdminQuery } from "../../hooks/useAdminQuery";
import { useCategories } from "../../hooks/useCategories";
import { formatCurrency, formatDate, formatDateTime } from "../../utils/format";

const Bookings = () => {
  const { stats } = useOutletContext();
  const categories = useCategories();
  const [status, setStatus] = useState("");
  const [category, setCategory] = useState("");
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [status, category]);

  const { data, loading, error, reload } = useAdminQuery("/admin/bookings", { status: status || undefined, category: category || undefined, page }, { interval: 60000 });
  const b = stats?.bookings;

  return (
    <>
      <PageHeader title="Bookings" subtitle="Every booking request made on the platform." />
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <Tabs
          value={status}
          onChange={setStatus}
          tabs={[
            { value: "", label: "All", count: b?.total },
            { value: "pending", label: "Pending", count: b?.pending },
            { value: "accepted", label: "Accepted", count: b?.accepted },
            { value: "completed", label: "Completed", count: b?.completed },
            { value: "cancelled", label: "Cancelled", count: b?.cancelled },
          ]}
        />
        <select value={category} onChange={(e) => setCategory(e.target.value)} className="input-field text-sm !w-auto">
          <option value="">All categories</option>
          {categories.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
        </select>
      </div>

      <TableCard>
        {loading && !data ? <Loading /> : error ? <ErrorBox message={error} onRetry={reload} /> : !data.bookings.length ? <Empty>No bookings found.</Empty> : (
          <table className="w-full text-sm">
            <thead><tr>
              <th className={th}>Customer</th><th className={th}>Worker</th><th className={th}>Category</th>
              <th className={th}>Scheduled</th><th className={th}>Amount</th><th className={th}>Status</th><th className={th}>Booked on</th>
            </tr></thead>
            <tbody>
              {data.bookings.map((x) => (
                <tr key={x._id} className={rowCls}>
                  <td className={td}><p>{x.customer?.fullName || <em className="text-slate-400">deleted</em>}</p><p className="text-xs text-slate-400">{x.customer?.mobile}</p></td>
                  <td className={td}><p>{x.worker?.fullName || <em className="text-slate-400">deleted</em>}</p><p className="text-xs text-slate-400">{x.worker?.mobile}</p></td>
                  <td className={td}>{x.category}</td>
                  <td className={td}>{formatDate(x.scheduledDate)}</td>
                  <td className={td}>{formatCurrency(x.estimatedAmount)}</td>
                  <td className={td}>
                    <StatusBadge status={x.status} />
                    {x.status === "cancelled" && x.cancelledBy && <p className="text-[11px] text-slate-400 mt-1">by {x.cancelledBy}</p>}
                  </td>
                  <td className={`${td} text-slate-400 whitespace-nowrap`}>{formatDateTime(x.createdAt)}</td>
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

export default Bookings;

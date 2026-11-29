import React, { useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import {
  FaUsers, FaHardHat, FaUser, FaUserCheck, FaWifi, FaUserClock, FaClipboardList, FaHourglassHalf,
  FaCheckCircle, FaClipboardCheck, FaTimesCircle, FaFlag, FaStar, FaSyncAlt, FaRupeeSign, FaCoins, FaMoneyCheckAlt,
} from "react-icons/fa";
import {
  ResponsiveContainer, BarChart, Bar, ComposedChart, Line, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend,
} from "recharts";
import { PageHeader, StatCard, StatusBadge, Tabs, Loading, ErrorBox, Empty, th, td, rowCls } from "../../components/admin/ui";
import { useAdminQuery } from "../../hooks/useAdminQuery";
import { formatBucket, formatDate, formatCurrency, formatPaise, timeAgo } from "../../utils/format";

const COLORS = { pending: "#F59E0B", accepted: "#3B82F6", completed: "#22C55E", cancelled: "#EF4444", customers: "#2563EB", workers: "#8B5CF6", total: "#0F172A" };
const AXIS = { fontSize: 11, fill: "#94a3b8" };
const tooltipStyle = { borderRadius: 12, border: "1px solid #e2e8f0", fontSize: 12 };

const RANGES = [
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
  { value: "12m", label: "12 months" },
];

const Section = ({ title, children, cols = "grid-cols-2 lg:grid-cols-4" }) => (
  <section className="mb-6">
    <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">{title}</h2>
    <div className={`grid gap-3 ${cols}`}>{children}</div>
  </section>
);

const ChartCard = ({ title, subtitle, state, hasData, children, height = 288 }) => (
  <div className="glass-card p-5">
    <h3 className="font-semibold">{title}</h3>
    {subtitle && <p className="text-xs text-slate-500 mb-3">{subtitle}</p>}
    <div style={{ height }} className={subtitle ? "" : "mt-3"}>
      {state.loading && !state.data ? <Loading /> : state.error ? <ErrorBox message={state.error} onRetry={state.reload} /> : !hasData ? <Empty>No data in this period yet.</Empty> : children}
    </div>
  </div>
);

const CategoryTooltip = ({ active, payload }) => {
  if (!active || !payload?.length) return null;
  const c = payload[0].payload;
  return (
    <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 rounded-xl p-3 text-xs shadow">
      <p className="font-semibold mb-1">{c.name}</p>
      <p>Bookings: {c.bookings} ({c.completed} completed)</p>
      <p>Workers: {c.workers}</p>
      <p>Searches: {c.searches}</p>
    </div>
  );
};

const Overview = () => {
  const { stats, refreshStats } = useOutletContext();
  const [range, setRange] = useState("30d");

  const trend = useAdminQuery("/admin/analytics/bookings-trend", { range });
  const growth = useAdminQuery("/admin/analytics/user-growth", { range });
  const cats = useAdminQuery("/admin/analytics/popular-categories", { limit: 8 });
  const recentBookings = useAdminQuery("/admin/bookings", { limit: 8 }, { interval: 60000 });
  const recentRegs = useAdminQuery("/admin/recent/registrations", { limit: 8 }, { interval: 60000 });
  const pending = useAdminQuery("/admin/verifications", { status: "pending", limit: 5 }, { interval: 60000 });

  const refreshAll = () => {
    refreshStats();
    [trend, growth, cats, recentBookings, recentRegs, pending].forEach((q) => q.reload({ silent: true }));
  };

  const b = stats?.bookings;
  const pie = b
    ? ["pending", "accepted", "completed", "cancelled"].map((k) => ({ name: k, value: b[k] })).filter((d) => d.value > 0)
    : [];

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle={stats ? `Live from MongoDB · updated ${timeAgo(stats.generatedAt)}` : "Loading live data..."}
      >
        <button onClick={refreshAll} className="btn-outline text-sm !py-2"><FaSyncAlt /> Refresh</button>
      </PageHeader>

      <Section title="Users" cols="grid-cols-1 sm:grid-cols-3">
        <StatCard label="Total registered users" value={stats?.users.total} icon={FaUsers} />
        <StatCard label="Total workers" value={stats?.users.workers} icon={FaHardHat} tone="blue" />
        <StatCard label="Total customers" value={stats?.users.customers} icon={FaUser} tone="green" />
      </Section>

      <Section title="Workers" cols="grid-cols-1 sm:grid-cols-3">
        <StatCard label="Active workers" value={stats?.workers.active} icon={FaUserCheck} tone="green"
          hint={stats && `Seen in last ${stats.definitions.activeWindowDays} days, not suspended`} />
        <StatCard label="Online workers" value={stats?.workers.online} icon={FaWifi} tone="blue"
          hint={stats && `Seen in last ${stats.definitions.onlineWindowMinutes} min, not offline`} />
        <StatCard label="Verification requests" value={stats?.workers.pendingVerification} icon={FaUserClock} tone="amber"
          hint="Waiting for review" to="/admin/verifications" />
      </Section>

      <Section title="Bookings" cols="grid-cols-2 lg:grid-cols-5">
        <StatCard label="Total bookings" value={b?.total} icon={FaClipboardList} to="/admin/bookings" />
        <StatCard label="Pending" value={b?.pending} icon={FaHourglassHalf} tone="amber" />
        <StatCard label="Accepted" value={b?.accepted} icon={FaClipboardCheck} tone="blue" />
        <StatCard label="Completed" value={b?.completed} icon={FaCheckCircle} tone="green" />
        <StatCard label="Cancelled" value={b?.cancelled} icon={FaTimesCircle} tone="red" />
      </Section>

      <Section title="Payments" cols="grid-cols-1 sm:grid-cols-4">
        <StatCard label="Payment volume" value={stats && formatPaise(stats.revenue.volumePaise)} icon={FaRupeeSign} to="/admin/payments" hint={stats && `${stats.revenue.successfulPayments} successful payments`} />
        <StatCard label="Net of refunds" value={stats && formatPaise(stats.revenue.netVolumePaise)} icon={FaMoneyCheckAlt} tone="blue" to="/admin/payments" />
        <StatCard label="Platform revenue" value={stats && formatPaise(stats.revenue.platformRevenuePaise)} icon={FaCoins} tone="green" to="/admin/payments" />
        <StatCard label="Pending worker payouts" value={stats && formatPaise(stats.revenue.pendingPayoutPaise)} icon={FaHourglassHalf} tone="amber" to="/admin/payouts" />
      </Section>

      <Section title="Moderation" cols="grid-cols-1 sm:grid-cols-3">
        <StatCard label="Open reports & complaints" value={stats?.reports.open} icon={FaFlag} tone="red" to="/admin/reports" />
        <StatCard label="Reviews flagged" value={stats?.reviews.reported} icon={FaStar} tone="amber" to="/admin/reviews"
          hint={stats && `${stats.reviews.total} reviews in total`} />
        <StatCard label="Suspended accounts" value={stats && stats.users.suspendedCustomers + stats.users.suspendedWorkers} icon={FaUser} tone="slate" to="/admin/people" />
      </Section>

      {/* Charts */}
      <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Trends</h2>
        <Tabs tabs={RANGES} value={range} onChange={setRange} />
      </div>

      <div className="grid gap-4 xl:grid-cols-3 mb-4">
        <div className="xl:col-span-2">
          <ChartCard title="Booking trends" subtitle="New bookings by status" state={trend} hasData={trend.data?.total > 0}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={trend.data?.data} margin={{ top: 5, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b844" vertical={false} />
                <XAxis dataKey="date" tickFormatter={formatBucket} tick={AXIS} minTickGap={16} />
                <YAxis allowDecimals={false} tick={AXIS} />
                <Tooltip labelFormatter={formatBucket} contentStyle={tooltipStyle} cursor={{ fill: "#94a3b822" }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {["completed", "accepted", "pending", "cancelled"].map((k) => (
                  <Bar key={k} dataKey={k} stackId="b" fill={COLORS[k]} name={k[0].toUpperCase() + k.slice(1)} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        </div>
        <ChartCard title="Booking status" subtitle="All-time split" state={{ data: stats, loading: !stats }} hasData={pie.length > 0}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={pie} dataKey="value" nameKey="name" innerRadius={55} outerRadius={90} paddingAngle={2}>
                {pie.map((d) => <Cell key={d.name} fill={COLORS[d.name]} />)}
              </Pie>
              <Tooltip contentStyle={tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 12 }} formatter={(v) => v[0].toUpperCase() + v.slice(1)} />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      <div className="grid gap-4 xl:grid-cols-3 mb-6">
        <div className="xl:col-span-2">
          <ChartCard title="User growth" subtitle="New sign-ups (bars) and total registered users (line)" state={growth} hasData={growth.data?.data?.length > 0}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={growth.data?.data} margin={{ top: 5, right: 0, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b844" vertical={false} />
                <XAxis dataKey="date" tickFormatter={formatBucket} tick={AXIS} minTickGap={16} />
                <YAxis yAxisId="new" allowDecimals={false} tick={AXIS} />
                <YAxis yAxisId="total" orientation="right" allowDecimals={false} tick={AXIS} width={44} />
                <Tooltip labelFormatter={formatBucket} contentStyle={tooltipStyle} cursor={{ fill: "#94a3b822" }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar yAxisId="new" dataKey="customers" stackId="u" fill={COLORS.customers} name="New customers" />
                <Bar yAxisId="new" dataKey="workers" stackId="u" fill={COLORS.workers} name="New workers" />
                <Line yAxisId="total" dataKey="totalUsers" stroke="#F59E0B" strokeWidth={2} dot={false} name="Total users" />
              </ComposedChart>
            </ResponsiveContainer>
          </ChartCard>
        </div>
        <ChartCard title="Popular categories" subtitle="By number of bookings" state={cats} hasData={cats.data?.data?.length > 0}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={cats.data?.data} layout="vertical" margin={{ top: 0, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b844" horizontal={false} />
              <XAxis type="number" allowDecimals={false} tick={AXIS} />
              <YAxis type="category" dataKey="name" tick={AXIS} width={92} />
              <Tooltip content={<CategoryTooltip />} cursor={{ fill: "#94a3b822" }} />
              <Bar dataKey="bookings" fill={COLORS.customers} radius={[0, 6, 6, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* Recent activity */}
      <div className="grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2 glass-card overflow-x-auto">
          <div className="flex items-center justify-between p-4 pb-0">
            <h3 className="font-semibold">Recent bookings</h3>
            <Link to="/admin/bookings" className="text-xs text-primary font-semibold">View all</Link>
          </div>
          {recentBookings.loading && !recentBookings.data ? <Loading /> : recentBookings.error ? <ErrorBox message={recentBookings.error} onRetry={recentBookings.reload} /> : !recentBookings.data?.bookings.length ? <Empty>No bookings yet.</Empty> : (
            <table className="w-full text-sm mt-2">
              <thead><tr><th className={th}>Customer</th><th className={th}>Worker</th><th className={th}>Category</th><th className={th}>Amount</th><th className={th}>Status</th><th className={th}>Booked</th></tr></thead>
              <tbody>
                {recentBookings.data.bookings.map((x) => (
                  <tr key={x._id} className={rowCls}>
                    <td className={td}>{x.customer?.fullName || <em className="text-slate-400">deleted</em>}</td>
                    <td className={td}>{x.worker?.fullName || <em className="text-slate-400">deleted</em>}</td>
                    <td className={td}>{x.category}</td>
                    <td className={td}>{formatCurrency(x.estimatedAmount)}</td>
                    <td className={td}><StatusBadge status={x.status} /></td>
                    <td className={`${td} text-slate-400 whitespace-nowrap`}>{timeAgo(x.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="space-y-4">
          <div className="glass-card p-4">
            <h3 className="font-semibold mb-2">Recent registrations</h3>
            {recentRegs.loading && !recentRegs.data ? <Loading /> : !recentRegs.data?.registrations.length ? <Empty>No sign-ups yet.</Empty> : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-700/60">
                {recentRegs.data.registrations.map((r) => (
                  <li key={`${r.type}-${r._id}`} className="py-2 flex items-center justify-between gap-2 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium truncate">{r.fullName}</p>
                      <p className="text-xs text-slate-400 truncate">{r.type === "worker" ? r.occupation : "Customer"} · {timeAgo(r.createdAt)}</p>
                    </div>
                    <StatusBadge status={r.type} />
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="glass-card p-4">
            <div className="flex items-center justify-between mb-2">
              <h3 className="font-semibold">Verification requests</h3>
              <Link to="/admin/verifications" className="text-xs text-primary font-semibold">Review</Link>
            </div>
            {pending.loading && !pending.data ? <Loading /> : !pending.data?.workers.length ? <Empty>All caught up 🎉</Empty> : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-700/60">
                {pending.data.workers.map((w) => (
                  <li key={w._id} className="py-2 text-sm">
                    <p className="font-medium">{w.fullName}</p>
                    <p className="text-xs text-slate-400">{w.occupation} · applied {formatDate(w.createdAt)}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </>
  );
};

export default Overview;

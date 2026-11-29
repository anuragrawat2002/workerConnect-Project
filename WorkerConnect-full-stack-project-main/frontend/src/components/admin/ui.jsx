import React from "react";
import { Link } from "react-router-dom";
import { FaChevronLeft, FaChevronRight } from "react-icons/fa";

export const PageHeader = ({ title, subtitle, children }) => (
  <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
    <div>
      <h1 className="text-2xl font-bold">{title}</h1>
      {subtitle && <p className="text-sm text-slate-500 mt-1">{subtitle}</p>}
    </div>
    {children && <div className="flex items-center gap-2">{children}</div>}
  </div>
);

const TONES = {
  primary: "bg-primary/10 text-primary",
  green: "bg-green-100 text-green-600 dark:bg-green-500/15",
  amber: "bg-amber-100 text-amber-600 dark:bg-amber-500/15",
  red: "bg-red-100 text-red-500 dark:bg-red-500/15",
  blue: "bg-blue-100 text-blue-600 dark:bg-blue-500/15",
  slate: "bg-slate-200 text-slate-600 dark:bg-slate-600/40 dark:text-slate-300",
};

export const StatCard = ({ label, value, icon: Icon, tone = "primary", hint, to }) => {
  const body = (
    <div className="glass-card p-4 flex items-center gap-3 h-full hover:shadow-lg transition-shadow">
      {Icon && (
        <div className={`w-11 h-11 rounded-xl flex items-center justify-center text-lg shrink-0 ${TONES[tone]}`}>
          <Icon />
        </div>
      )}
      <div className="min-w-0">
        <p className="text-2xl font-bold leading-tight">{value ?? "–"}</p>
        <p className="text-xs text-slate-500 truncate">{label}</p>
        {hint && <p className="text-[11px] text-slate-400 truncate">{hint}</p>}
      </div>
    </div>
  );
  return to ? <Link to={to} className="block">{body}</Link> : body;
};

const BADGE = {
  pending: "bg-amber-100 text-amber-700",
  open: "bg-amber-100 text-amber-700",
  in_review: "bg-blue-100 text-blue-700",
  accepted: "bg-blue-100 text-blue-700",
  completed: "bg-green-100 text-green-700",
  resolved: "bg-green-100 text-green-700",
  verified: "bg-green-100 text-green-700",
  active: "bg-green-100 text-green-700",
  online: "bg-green-100 text-green-700",
  cancelled: "bg-slate-200 text-slate-600",
  dismissed: "bg-slate-200 text-slate-600",
  rejected: "bg-red-100 text-red-600",
  suspended: "bg-red-100 text-red-600",
  created: "bg-amber-100 text-amber-700",
  failed: "bg-red-100 text-red-600",
  refund_pending: "bg-blue-100 text-blue-700",
  partially_refunded: "bg-blue-100 text-blue-700",
  refunded: "bg-slate-200 text-slate-600",
  approved: "bg-blue-100 text-blue-700",
  processing: "bg-blue-100 text-blue-700",
  awaiting_completion: "bg-slate-200 text-slate-600",
  customer: "bg-primary/10 text-primary",
  worker: "bg-violet-100 text-violet-700",
  admin: "bg-slate-800 text-white",
  system: "bg-slate-200 text-slate-600",
};

export const StatusBadge = ({ status, label }) => (
  <span className={`badge whitespace-nowrap ${BADGE[status] || BADGE.system}`}>
    {label || String(status).replace(/_/g, " ")}
  </span>
);

export const Pagination = ({ page, pages, total, onPage }) => {
  if (!total) return null;
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-slate-500 border-t border-slate-100 dark:border-slate-700">
      <span>{total} result{total === 1 ? "" : "s"}</span>
      <div className="flex items-center gap-2">
        <button disabled={page <= 1} onClick={() => onPage(page - 1)} className="p-2 rounded-lg border border-slate-200 dark:border-slate-600 disabled:opacity-40" aria-label="Previous page"><FaChevronLeft /></button>
        <span>Page {page} of {pages}</span>
        <button disabled={page >= pages} onClick={() => onPage(page + 1)} className="p-2 rounded-lg border border-slate-200 dark:border-slate-600 disabled:opacity-40" aria-label="Next page"><FaChevronRight /></button>
      </div>
    </div>
  );
};

export const Tabs = ({ tabs, value, onChange }) => (
  <div className="flex flex-wrap gap-1 bg-slate-100 dark:bg-slate-800 rounded-xl p-1 w-fit max-w-full overflow-x-auto">
    {tabs.map((t) => (
      <button
        key={t.value}
        onClick={() => onChange(t.value)}
        className={`px-3.5 py-1.5 rounded-lg text-sm font-semibold whitespace-nowrap transition ${
          value === t.value ? "bg-white dark:bg-slate-700 shadow" : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-200"
        }`}
      >
        {t.label}
        {t.count !== undefined && <span className="ml-1.5 text-xs opacity-70">{t.count}</span>}
      </button>
    ))}
  </div>
);

export const Loading = ({ text = "Loading..." }) => (
  <div className="p-10 text-center text-sm text-slate-500">{text}</div>
);

export const ErrorBox = ({ message, onRetry }) => (
  <div className="p-6 text-center text-sm text-red-500">
    {message} {onRetry && <button onClick={onRetry} className="underline ml-1">Retry</button>}
  </div>
);

export const Empty = ({ children = "Nothing to show." }) => (
  <div className="p-10 text-center text-sm text-slate-500">{children}</div>
);

// Wrapper for tables: horizontal scroll on small screens
export const TableCard = ({ children }) => <div className="glass-card overflow-x-auto">{children}</div>;
export const th = "p-3 text-left font-semibold text-xs uppercase tracking-wide text-slate-500";
export const td = "p-3 align-middle";
export const rowCls = "border-t border-slate-100 dark:border-slate-700/60";

export const SearchInput = ({ value, onChange, placeholder = "Search..." }) => (
  <input
    value={value}
    onChange={(e) => onChange(e.target.value)}
    placeholder={placeholder}
    className="input-field text-sm sm:w-64"
  />
);

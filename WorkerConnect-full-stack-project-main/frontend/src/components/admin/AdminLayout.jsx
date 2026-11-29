import React, { useState, useEffect, useCallback } from "react";
import { NavLink, Outlet, Link, useLocation } from "react-router-dom";
import {
  FaChartPie, FaUserCheck, FaUsers, FaClipboardList, FaThList, FaFlag, FaStar, FaHistory,
  FaBars, FaTimes, FaMoon, FaSun, FaSignOutAlt, FaExternalLinkAlt, FaRupeeSign, FaMoneyCheckAlt, FaCog,
} from "react-icons/fa";
import { useAdminAuth } from "../../context/AdminAuthContext";
import { useTheme } from "../../context/ThemeContext";
import adminApi from "../../services/adminApi";

const NAV = [
  { to: "/admin", label: "Overview", icon: FaChartPie, end: true },
  { to: "/admin/verifications", label: "Verifications", icon: FaUserCheck, badge: (s) => s?.workers.pendingVerification },
  { to: "/admin/people", label: "Users & Workers", icon: FaUsers },
  { to: "/admin/bookings", label: "Bookings", icon: FaClipboardList },
  { to: "/admin/categories", label: "Categories", icon: FaThList },
  { to: "/admin/payments", label: "Payments & Revenue", icon: FaRupeeSign },
  { to: "/admin/payouts", label: "Worker Payouts", icon: FaMoneyCheckAlt },
  { to: "/admin/reports", label: "Reports", icon: FaFlag, badge: (s) => s?.reports.open },
  { to: "/admin/reviews", label: "Reviews", icon: FaStar, badge: (s) => s?.reviews.reported },
  { to: "/admin/logs", label: "Activity Logs", icon: FaHistory },
  { to: "/admin/settings", label: "Payment Settings", icon: FaCog },
];

const AdminLayout = () => {
  const { admin, logout } = useAdminAuth();
  const { dark, toggleTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const [stats, setStats] = useState(null);
  const location = useLocation();

  // Headline stats live here so the sidebar badges and the Overview cards share one source.
  // They refresh every 60s and after any moderation action (pages call refreshStats()).
  const refreshStats = useCallback(
    () => adminApi.get("/admin/stats").then(({ data }) => setStats(data.stats)).catch(() => {}),
    []
  );
  useEffect(() => {
    refreshStats();
    const t = setInterval(refreshStats, 60 * 1000);
    return () => clearInterval(t);
  }, [refreshStats]);

  useEffect(() => setOpen(false), [location.pathname]);

  return (
    <div className="min-h-screen lg:flex bg-background dark:bg-slate-900">
      {/* Mobile top bar */}
      <div className="lg:hidden sticky top-0 z-40 flex items-center justify-between px-4 py-3 bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700">
        <span className="font-extrabold text-primary">WorkerConnect Admin</span>
        <button onClick={() => setOpen(!open)} aria-label="Toggle menu" className="text-xl">{open ? <FaTimes /> : <FaBars />}</button>
      </div>

      {/* Sidebar */}
      <aside
        className={`${open ? "block" : "hidden"} lg:flex lg:flex-col lg:w-64 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen bg-white dark:bg-slate-800 border-r border-slate-200 dark:border-slate-700`}
      >
        <div className="hidden lg:flex items-center gap-2 px-5 py-5 font-extrabold text-lg text-primary">
          <span className="bg-primary text-white rounded-lg w-8 h-8 flex items-center justify-center text-sm">WC</span>
          Admin Console
        </div>
        <nav className="flex-1 overflow-y-auto px-3 py-2 space-y-1">
          {NAV.map(({ to, label, icon: Icon, end, badge }) => {
            const count = badge?.(stats);
            return (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ${
                    isActive ? "bg-primary text-white" : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"
                  }`
                }
              >
                <Icon className="shrink-0" />
                <span className="flex-1">{label}</span>
                {count > 0 && <span className="text-[11px] font-bold bg-red-500 text-white rounded-full px-2 py-0.5">{count}</span>}
              </NavLink>
            );
          })}
        </nav>
        <div className="px-4 py-4 border-t border-slate-100 dark:border-slate-700 space-y-3 text-sm">
          <div className="flex items-center justify-between">
            <div className="min-w-0">
              <p className="font-semibold truncate">{admin?.fullName}</p>
              <p className="text-xs text-slate-400">Administrator</p>
            </div>
            <button onClick={toggleTheme} aria-label="Toggle dark mode" className="p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-700">
              {dark ? <FaSun /> : <FaMoon />}
            </button>
          </div>
          <div className="flex items-center justify-between">
            <Link to="/" className="flex items-center gap-1 text-slate-500 hover:text-primary"><FaExternalLinkAlt className="text-xs" /> View site</Link>
            <button onClick={logout} className="flex items-center gap-1 text-red-500 hover:text-red-600"><FaSignOutAlt /> Logout</button>
          </div>
        </div>
      </aside>

      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8">
        <Outlet context={{ stats, refreshStats }} />
      </main>
    </div>
  );
};

export default AdminLayout;

import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { FaBell } from "react-icons/fa";
import { getNotifications, markNotificationsRead } from "../services/paymentService";
import { timeAgo } from "../utils/format";

// In-app notifications (payment, refund, payout and booking updates)
const NotificationBell = () => {
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  const load = () => getNotifications().then(({ data }) => { setItems(data.notifications); setUnread(data.unread); }).catch(() => {});

  useEffect(() => {
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && unread > 0) markNotificationsRead().then(() => setUnread(0)).catch(() => {});
  };

  return (
    <div className="relative" ref={ref}>
      <button onClick={toggle} aria-label="Notifications" className="relative p-2 rounded-full hover:bg-slate-200/50 dark:hover:bg-slate-700/50">
        <FaBell />
        {unread > 0 && <span className="absolute -top-0.5 -right-0.5 bg-red-500 text-white text-[10px] font-bold rounded-full min-w-[16px] h-4 px-1 flex items-center justify-center">{unread > 9 ? "9+" : unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-80 max-h-96 overflow-y-auto rounded-xl bg-white dark:bg-slate-800 shadow-2xl border border-slate-200 dark:border-slate-700 z-50">
          {items.length === 0 && <p className="p-4 text-sm text-slate-500">No notifications yet.</p>}
          {items.map((n) => (
            <Link key={n._id} to={n.link || "#"} onClick={() => setOpen(false)} className={`block px-4 py-3 border-b border-slate-100 dark:border-slate-700/60 last:border-0 hover:bg-slate-50 dark:hover:bg-slate-700/40 ${n.isRead ? "" : "bg-primary/5"}`}>
              <p className="text-sm font-semibold">{n.title}</p>
              <p className="text-xs text-slate-500">{n.message}</p>
              <p className="text-[11px] text-slate-400 mt-1">{timeAgo(n.createdAt)}</p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
};

export default NotificationBell;

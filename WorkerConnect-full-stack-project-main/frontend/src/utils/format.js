export const formatCurrency = (amount) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(amount || 0);

export const formatDistance = (km) => {
  if (km == null) return "";
  return km < 1 ? `${Math.round(km * 1000)} m away` : `${km.toFixed(1)} km away`;
};

export const buildWhatsAppLink = (mobile, workerName) => {
  const cleaned = mobile.replace(/\D/g, "");
  const message = encodeURIComponent(`Hi ${workerName}, I found your profile on WorkerConnect and would like to hire you.`);
  return `https://wa.me/${cleaned}?text=${message}`;
};

export const buildCallLink = (mobile) => `tel:${mobile}`;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "2026-11-28" -> "28 Nov", "2026-11" -> "Nov 26" (parsed manually so timezones can't shift the label)
export const formatBucket = (key = "") => {
  const [y, m, d] = key.split("-");
  return d ? `${Number(d)} ${MONTHS[Number(m) - 1]}` : `${MONTHS[Number(m) - 1]} ${String(y).slice(2)}`;
};

export const formatDate = (d) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "-");

export const formatDateTime = (d) =>
  d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "-";

export const timeAgo = (d) => {
  if (!d) return "-";
  const secs = Math.max(0, (Date.now() - new Date(d).getTime()) / 1000);
  if (secs < 60) return "just now";
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`;
  if (secs < 86400) return `${Math.floor(secs / 3600)}h ago`;
  if (secs < 86400 * 30) return `${Math.floor(secs / 86400)}d ago`;
  return formatDate(d);
};

// Money from the payment system is always an integer number of paise
export const formatPaise = (paise = 0) =>
  `\u20B9${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

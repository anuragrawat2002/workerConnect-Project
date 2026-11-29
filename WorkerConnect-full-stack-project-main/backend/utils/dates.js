// Date helpers for dashboard charts. Buckets are built in a fixed timezone so
// "per day" matches what the admin sees on the wall clock (default: India).
export const DEFAULT_TZ = process.env.ADMIN_TIMEZONE || "Asia/Kolkata";

const parts = (ts, tz) => {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
  const out = {};
  for (const p of fmt.formatToParts(new Date(ts))) out[p.type] = p.value;
  return out;
};

export const dayKey = (ts, tz = DEFAULT_TZ) => {
  const p = parts(ts, tz);
  return `${p.year}-${p.month}-${p.day}`;
};

const tzOffsetMs = (ts, tz) => {
  const p = parts(ts, tz);
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - Math.floor(ts / 1000) * 1000;
};

// Instant at which the given YYYY-MM-DD starts in the timezone
export const startOfDayInTz = (key, tz = DEFAULT_TZ) => {
  const [y, m, d] = key.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d);
  return new Date(guess - tzOffsetMs(guess, tz));
};

// range: "7d" | "30d" | "90d" | "12m"
// Returns the ordered bucket keys, the $dateToString format and the start instant of the first bucket.
export const buildBuckets = (range = "30d", tz = DEFAULT_TZ) => {
  const now = Date.now();
  if (range === "12m") {
    const p = parts(now, tz);
    let y = +p.year, m = +p.month;
    const keys = [];
    for (let i = 0; i < 12; i++) {
      keys.unshift(`${y}-${String(m).padStart(2, "0")}`);
      m -= 1;
      if (m === 0) { m = 12; y -= 1; }
    }
    return { unit: "month", format: "%Y-%m", keys, start: startOfDayInTz(`${keys[0]}-01`, tz), tz };
  }
  const days = { "7d": 7, "30d": 30, "90d": 90 }[range] || 30;
  const keys = [];
  for (let i = days - 1; i >= 0; i--) keys.push(dayKey(now - i * 86400000, tz));
  const unique = [...new Set(keys)];
  return { unit: "day", format: "%Y-%m-%d", keys: unique, start: startOfDayInTz(unique[0], tz), tz };
};

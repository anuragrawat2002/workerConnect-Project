import { useCallback, useEffect, useRef, useState } from "react";
import adminApi from "../services/adminApi";

// GET helper for admin pages: refetches when path/params change, ignores stale responses.
export const useAdminQuery = (path, params = {}, { interval } = {}) => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const requestId = useRef(0);
  const key = JSON.stringify(params);

  const load = useCallback(
    async ({ silent = false } = {}) => {
      const id = ++requestId.current;
      if (!silent) setLoading(true);
      try {
        const res = await adminApi.get(path, { params: JSON.parse(key) });
        if (id === requestId.current) { setData(res.data); setError(null); }
      } catch (err) {
        if (id === requestId.current) setError(err.response?.data?.message || "Failed to load data");
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    },
    [path, key]
  );

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!interval) return undefined;
    const t = setInterval(() => load({ silent: true }), interval);
    return () => clearInterval(t);
  }, [interval, load]);

  return { data, loading, error, reload: load };
};

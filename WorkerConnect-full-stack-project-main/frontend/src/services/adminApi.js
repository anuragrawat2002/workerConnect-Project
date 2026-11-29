import axios from "axios";

// The admin console is a separate session: its own token key, its own axios instance.
// Logging in as admin never touches the customer/worker session (and vice versa).
export const ADMIN_TOKEN_KEY = "wc_admin_token";

const adminApi = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "/api",
  headers: { "Content-Type": "application/json" },
});

adminApi.interceptors.request.use((config) => {
  const token = localStorage.getItem(ADMIN_TOKEN_KEY);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// An expired / revoked admin token drops the session everywhere in the console
adminApi.interceptors.response.use(
  (res) => res,
  (error) => {
    const status = error.response?.status;
    const isLogin = error.config?.url?.includes("/auth/login");
    if ((status === 401 || status === 403) && !isLogin) {
      localStorage.removeItem(ADMIN_TOKEN_KEY);
      window.dispatchEvent(new Event("wc-admin-logout"));
    }
    return Promise.reject(error);
  }
);

export const errMsg = (err, fallback = "Something went wrong") => err.response?.data?.message || fallback;

export default adminApi;

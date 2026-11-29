import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import adminApi, { ADMIN_TOKEN_KEY } from "../services/adminApi";

const AdminAuthContext = createContext(null);

export const AdminAuthProvider = ({ children }) => {
  const [admin, setAdmin] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!localStorage.getItem(ADMIN_TOKEN_KEY)) {
      setLoading(false);
      return;
    }
    adminApi
      .get("/admin/me")
      .then(({ data }) => setAdmin(data.admin))
      .catch(() => localStorage.removeItem(ADMIN_TOKEN_KEY))
      .finally(() => setLoading(false));
  }, []);

  // Fired by the axios interceptor when the token expires or is revoked
  useEffect(() => {
    const onLogout = () => setAdmin(null);
    window.addEventListener("wc-admin-logout", onLogout);
    return () => window.removeEventListener("wc-admin-logout", onLogout);
  }, []);

  const login = useCallback(async (mobile, password) => {
    const { data } = await adminApi.post("/admin/auth/login", { mobile, password });
    localStorage.setItem(ADMIN_TOKEN_KEY, data.token);
    setAdmin(data.admin);
  }, []);

  const logout = useCallback(() => {
    localStorage.removeItem(ADMIN_TOKEN_KEY);
    setAdmin(null);
  }, []);

  return (
    <AdminAuthContext.Provider value={{ admin, loading, login, logout }}>{children}</AdminAuthContext.Provider>
  );
};

export const useAdminAuth = () => useContext(AdminAuthContext);

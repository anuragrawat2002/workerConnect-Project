import React, { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { FaShieldAlt } from "react-icons/fa";
import { useAdminAuth } from "../../context/AdminAuthContext";

const AdminLogin = () => {
  const { admin, loading, login } = useAdminAuth();
  const [mobile, setMobile] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  if (!loading && admin) return <Navigate to="/admin" replace />;

  const onSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await login(mobile.trim(), password);
      navigate(location.state?.from || "/admin", { replace: true });
    } catch (err) {
      setError(err.response?.data?.errors?.[0]?.message || err.response?.data?.message || "Login failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-900 via-slate-800 to-primary-dark p-4">
      <form onSubmit={onSubmit} className="w-full max-w-sm bg-white dark:bg-slate-800 rounded-xl2 shadow-2xl p-8 space-y-4">
        <div className="text-center">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-primary text-white flex items-center justify-center text-xl mb-3"><FaShieldAlt /></div>
          <h1 className="text-xl font-bold">Admin Sign In</h1>
          <p className="text-sm text-slate-500">Authorised personnel only</p>
        </div>
        {error && <p role="alert" className="text-sm text-red-500 bg-red-50 dark:bg-red-500/10 rounded-lg px-3 py-2">{error}</p>}
        <div>
          <label className="text-sm font-semibold" htmlFor="admin-mobile">Mobile number</label>
          <input id="admin-mobile" value={mobile} onChange={(e) => setMobile(e.target.value)} required autoComplete="username" className="input-field text-sm mt-1" />
        </div>
        <div>
          <label className="text-sm font-semibold" htmlFor="admin-password">Password</label>
          <input id="admin-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" className="input-field text-sm mt-1" />
        </div>
        <button type="submit" disabled={submitting} className="btn-primary w-full">{submitting ? "Signing in..." : "Sign in"}</button>
      </form>
    </div>
  );
};

export default AdminLogin;

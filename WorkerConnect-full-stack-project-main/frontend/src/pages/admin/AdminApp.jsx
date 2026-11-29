import React from "react";
import { Routes, Route, Navigate } from "react-router-dom";
import { AdminAuthProvider } from "../../context/AdminAuthContext";
import AdminRoute from "../../components/admin/AdminRoute";
import AdminLayout from "../../components/admin/AdminLayout";
import AdminLogin from "./AdminLogin";
import Overview from "./Overview";
import Verifications from "./Verifications";
import People from "./People";
import Bookings from "./Bookings";
import Categories from "./Categories";
import Reports from "./Reports";
import Reviews from "./Reviews";
import Logs from "./Logs";
import Payments from "./Payments";
import Payouts from "./Payouts";
import Settings from "./Settings";

// The whole admin console lives under /admin/* with its own session and layout
// (no public navbar/footer). Every route except /admin/login requires an admin session.
const AdminApp = () => (
  <AdminAuthProvider>
    <Routes>
      <Route path="login" element={<AdminLogin />} />
      <Route element={<AdminRoute><AdminLayout /></AdminRoute>}>
        <Route index element={<Overview />} />
        <Route path="verifications" element={<Verifications />} />
        <Route path="people" element={<People />} />
        <Route path="bookings" element={<Bookings />} />
        <Route path="categories" element={<Categories />} />
        <Route path="reports" element={<Reports />} />
        <Route path="reviews" element={<Reviews />} />
        <Route path="payments" element={<Payments />} />
        <Route path="payouts" element={<Payouts />} />
        <Route path="logs" element={<Logs />} />
        <Route path="settings" element={<Settings />} />
      </Route>
      <Route path="*" element={<Navigate to="/admin" replace />} />
    </Routes>
  </AdminAuthProvider>
);

export default AdminApp;

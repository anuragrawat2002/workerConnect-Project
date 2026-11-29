import React, { Suspense, lazy } from "react";
import { Routes, Route } from "react-router-dom";
import Navbar from "./components/Navbar";
import Footer from "./components/Footer";
import ProtectedRoute from "./components/ProtectedRoute";

import Home from "./pages/Home";
import SearchResults from "./pages/SearchResults";
import WorkerProfile from "./pages/WorkerProfile";
import WorkerRegister from "./pages/WorkerRegister";
import CustomerRegister from "./pages/CustomerRegister";
import Login from "./pages/Login";
import WorkerDashboard from "./pages/WorkerDashboard";
import MyBookings from "./pages/MyBookings";
// Admin console (and its chart library) is only downloaded when someone opens /admin
const AdminApp = lazy(() => import("./pages/admin/AdminApp"));
import NotFound from "./pages/NotFound";

const PublicApp = () => (
  <div className="flex flex-col min-h-screen">
    <Navbar />
    <main className="flex-1">
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/search" element={<SearchResults />} />
        <Route path="/worker/:id" element={<WorkerProfile />} />
        <Route path="/register/worker" element={<WorkerRegister />} />
        <Route path="/register/customer" element={<CustomerRegister />} />
        <Route path="/login" element={<Login />} />
        <Route
          path="/worker/dashboard"
          element={
            <ProtectedRoute allow={["worker"]}>
              <WorkerDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/my-bookings"
          element={
            <ProtectedRoute allow={["customer"]}>
              <MyBookings />
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </main>
    <Footer />
  </div>
);

// /admin/* is a completely separate app shell with its own auth session
const App = () => (
  <Routes>
    <Route
      path="/admin/*"
      element={
        <Suspense fallback={<div className="min-h-screen flex items-center justify-center text-slate-500">Loading...</div>}>
          <AdminApp />
        </Suspense>
      }
    />
    <Route path="/*" element={<PublicApp />} />
  </Routes>
);

export default App;

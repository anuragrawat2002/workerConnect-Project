import api from "./api";

export const getPaymentConfig = () => api.get("/payments/config");
export const getPricePreview = (params) => api.get("/payments/preview", { params });
export const getQuote = (bookingId) => api.get(`/payments/quote/${bookingId}`);
// The server calculates the amount - only the booking id is sent
export const createOrder = (bookingId) => api.post("/payments/orders", { bookingId });
export const verifyPayment = (payload) => api.post("/payments/verify", payload, { validateStatus: (s) => s === 200 || s === 202 });
export const syncPayment = (orderId) => api.post("/payments/sync", { razorpay_order_id: orderId });
export const getMyPayments = () => api.get("/payments/my");
export const getCancellationPreview = (bookingId) => api.get(`/bookings/${bookingId}/cancellation-preview`);

export const getEarnings = (params) => api.get("/workers/me/earnings", { params });
export const getPayoutDetails = () => api.get("/workers/me/payout-details");
export const savePayoutDetails = (data) => api.put("/workers/me/payout-details", data);

export const getNotifications = () => api.get("/notifications");
export const markNotificationsRead = () => api.put("/notifications/read-all");

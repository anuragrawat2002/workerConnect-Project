import api from "./api";

export const createBooking = (data) => api.post("/bookings", data);
export const getMyBookings = (params) => api.get("/bookings", { params });
export const updateBookingStatus = (id, status, reason) => api.put(`/bookings/${id}/status`, { status, reason });

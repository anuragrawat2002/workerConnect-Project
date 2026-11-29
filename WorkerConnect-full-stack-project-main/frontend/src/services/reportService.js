import api from "./api";

// targetType: "worker" | "customer" | "review" | "booking"
export const createReport = (data) => api.post("/reports", data);

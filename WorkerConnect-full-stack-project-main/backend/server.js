import dotenv from "dotenv";
import { connectDB } from "./config/db.js";
import app from "./app.js";
import { startReconciler } from "./utils/paymentService.js";
import { isRazorpayConfigured } from "./utils/razorpay.js";

dotenv.config();
connectDB();

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`WorkerConnect API running on port ${PORT} [${process.env.NODE_ENV || "development"}]`);
  if (!isRazorpayConfigured()) console.warn("Razorpay keys are not set - online payments are disabled.");
  else startReconciler(); // periodically heals payments whose webhook / browser callback never arrived
});

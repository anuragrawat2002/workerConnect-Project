// Loads Razorpay Checkout (https://checkout.razorpay.com/v1/checkout.js) once, on demand.
// Only the PUBLIC key id is used in the browser; the secret never leaves the backend.
let loading = null;

export const loadCheckout = () => {
  if (window.Razorpay) return Promise.resolve();
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { loading = null; reject(new Error("Could not load Razorpay Checkout. Check your internet connection.")); };
    document.body.appendChild(s);
  });
  return loading;
};

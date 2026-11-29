import { useEffect, useState } from "react";
import { getPaymentConfig } from "../services/paymentService";

let cache = null;

// { enabled, mode, requirePaymentBeforeCompletion, feeMode } - enabled=false when the server has no Razorpay keys
export const usePaymentConfig = () => {
  const [config, setConfig] = useState(cache);
  useEffect(() => {
    if (cache) return;
    getPaymentConfig().then(({ data }) => { cache = data; setConfig(data); }).catch(() => setConfig({ enabled: false }));
  }, []);
  return config;
};

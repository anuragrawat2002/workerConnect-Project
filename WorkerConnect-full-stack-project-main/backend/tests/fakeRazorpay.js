import crypto from "crypto";

// A faithful in-memory stand-in for the Razorpay SDK (same method names / response shapes as razorpay-node 2.x).
// Tests drive "what the customer did at Razorpay" with simulatePayment(); the app talks to it through the normal SDK interface.
export class FakeRazorpay {
  constructor({ keySecret }) {
    this.keySecret = keySecret;
    this.seq = 0;
    this.store = { orders: new Map(), payments: new Map(), refunds: new Map(), transfers: new Map() };
    this.calls = { capture: 0, refund: 0, transfer: 0, orderCreate: 0 };
    this.refundStatus = "processed"; // what Razorpay answers to a refund request
    this.failRefund = false; // simulate Razorpay being unavailable for refunds
    this.transferStatus = "created";
    this.failTransfer = false;

    const id = (prefix) => `${prefix}_${String(++this.seq).padStart(6, "0")}FAKE`;
    const err = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode, error: { code: "BAD_REQUEST_ERROR", description: message } });

    this.orders = {
      create: async ({ amount, currency, receipt, notes }) => {
        this.calls.orderCreate++;
        const o = { id: id("order"), entity: "order", amount, amount_paid: 0, currency, receipt, notes, status: "created" };
        this.store.orders.set(o.id, o);
        return { ...o };
      },
      fetch: async (oid) => ({ ...this.store.orders.get(oid) }),
      fetchPayments: async (oid) => ({ entity: "collection", items: [...this.store.payments.values()].filter((p) => p.order_id === oid).map((p) => ({ ...p })) }),
    };

    this.payments = {
      fetch: async (pid) => {
        const p = this.store.payments.get(pid);
        if (!p) throw err("The id provided does not exist", 400);
        return { ...p };
      },
      capture: async (pid, amount, currency) => {
        this.calls.capture++;
        const p = this.store.payments.get(pid);
        if (!p || p.status !== "authorized") throw err("This payment has already been captured");
        if (p.amount !== amount) throw err("Capture amount must be equal to the amount authorized");
        p.status = "captured";
        return { ...p };
      },
      refund: async (pid, { amount, notes, receipt, speed }) => {
        this.calls.refund++;
        if (this.failRefund) throw err("Razorpay is temporarily unavailable", 500);
        const p = this.store.payments.get(pid);
        if (!p || p.status === "failed") throw err("Payment cannot be refunded");
        const refundedSoFar = [...this.store.refunds.values()].filter((r) => r.payment_id === pid && r.status !== "failed").reduce((n, r) => n + r.amount, 0);
        if (refundedSoFar + amount > p.amount) throw err("The refund amount provided is greater than amount captured");
        const r = { id: id("rfnd"), entity: "refund", payment_id: pid, amount, currency: "INR", notes: notes || {}, receipt, speed_requested: speed, status: this.refundStatus };
        this.store.refunds.set(r.id, r);
        return { ...r };
      },
      transfer: async (pid, { transfers }) => {
        this.calls.transfer++;
        if (this.failTransfer) throw err("Insufficient balance for transfer", 400);
        const items = transfers.map((t) => {
          const tr = { id: id("trf"), entity: "transfer", source: pid, recipient: t.account, amount: t.amount, currency: t.currency, notes: t.notes || {}, status: this.transferStatus };
          this.store.transfers.set(tr.id, tr);
          return { ...tr };
        });
        return { entity: "collection", count: items.length, items };
      },
      fetchTransfer: async (pid) => ({ entity: "collection", items: [...this.store.transfers.values()].filter((t) => t.source === pid).map((t) => ({ ...t })) }),
    };
    this.refunds = {
      fetch: async (rid) => ({ ...this.store.refunds.get(rid) }),
    };
    this.transfers = {
      fetch: async (tid) => ({ ...this.store.transfers.get(tid) }),
    };
  }

  // --- test controls ---
  // What the customer did inside Razorpay Checkout. Returns the Razorpay payment id.
  simulatePayment(orderId, { status = "captured", method = "upi", amount } = {}) {
    const order = this.store.orders.get(orderId);
    const p = {
      id: `pay_${String(++this.seq).padStart(6, "0")}FAKE`, entity: "payment", order_id: orderId,
      amount: amount ?? order.amount, currency: order.currency, status, method, created_at: Math.floor(Date.now() / 1000) + this.seq,
      ...(status === "failed" ? { error_code: "BAD_REQUEST_ERROR", error_description: "Payment failed: insufficient funds" } : {}),
    };
    this.store.payments.set(p.id, p);
    if (status === "captured") order.status = "paid";
    return p.id;
  }
  sign(orderId, paymentId, secret = this.keySecret) {
    return crypto.createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex");
  }
  setPaymentStatus(pid, status) { this.store.payments.get(pid).status = status; }
  setRefundStatus(rid, status) { this.store.refunds.get(rid).status = status; }
  setTransferStatus(tid, status) { this.store.transfers.get(tid).status = status; }
}

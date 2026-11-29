import crypto from "crypto";
import Payment from "../models/Payment.js";
import WebhookEvent from "../models/WebhookEvent.js";
import { ApiError } from "../utils/ApiError.js";
import { logActivity } from "../utils/activityLog.js";
import { getRazorpay, verifyWebhookSignature } from "../utils/razorpay.js";
import { reconcileWithRazorpay, applyRefundEntity, applyTransferEntity } from "../utils/paymentService.js";

const entity = (event, key) => event.payload?.[key]?.entity;

// Every handler re-reads the object from Razorpay's API instead of trusting the payload, and every state change
// is an idempotent conditional update - so duplicates, retries and out-of-order events are harmless.
const handleEvent = async (event) => {
  switch (event.event) {
    case "payment.authorized":
    case "payment.captured":
    case "payment.failed":
    case "order.paid": {
      const rp = entity(event, "payment");
      if (!rp?.order_id) return;
      const payment = await Payment.findOne({ razorpayOrderId: rp.order_id });
      if (!payment) return; // an order that doesn't belong to WorkerConnect
      await reconcileWithRazorpay(payment, rp.id);
      return;
    }
    case "refund.created":
    case "refund.processed":
    case "refund.failed": {
      const r = entity(event, "refund");
      if (!r?.id) return;
      await applyRefundEntity(await getRazorpay().refunds.fetch(r.id));
      return;
    }
    case "transfer.processed":
    case "transfer.failed": {
      const t = entity(event, "transfer");
      if (!t?.id) return;
      await applyTransferEntity(await getRazorpay().transfers.fetch(t.id));
      return;
    }
    default:
      return; // events we don't act on are acknowledged so Razorpay stops retrying
  }
};

// @route POST /api/webhooks/razorpay   (mounted with express.raw() BEFORE express.json())
export const razorpayWebhook = async (req, res) => {
  if (!process.env.RAZORPAY_WEBHOOK_SECRET) {
    console.error("RAZORPAY_WEBHOOK_SECRET is not set - rejecting webhook");
    return res.status(503).json({ success: false, message: "Webhook not configured" });
  }
  const signature = req.get("x-razorpay-signature");
  if (!verifyWebhookSignature(req.body, signature)) {
    logActivity({ actorType: "system", action: "webhook.signature_invalid", message: "Rejected a webhook with an invalid signature", req });
    return res.status(400).json({ success: false, message: "Invalid signature" });
  }

  let event;
  try {
    event = JSON.parse(req.body.toString("utf8"));
  } catch {
    return res.status(400).json({ success: false, message: "Invalid payload" });
  }
  const eventId = req.get("x-razorpay-event-id") || crypto.createHash("sha256").update(req.body).digest("hex");

  // Idempotency: the first delivery claims the event id; repeats are acknowledged and skipped
  try {
    await WebhookEvent.create({ eventId, event: event.event });
  } catch (e) {
    if (e.code !== 11000) return res.status(500).json({ success: false });
    const reclaimed = await WebhookEvent.findOneAndUpdate(
      { eventId, $or: [{ status: "failed" }, { status: "processing", createdAt: { $lt: new Date(Date.now() - 2 * 60000) } }] },
      { $set: { status: "processing" }, $inc: { attempts: 1 } }
    );
    if (!reclaimed) return res.status(200).json({ success: true, duplicate: true });
  }

  try {
    await handleEvent(event);
    await WebhookEvent.updateOne({ eventId }, { $set: { status: "processed", error: "" } });
    return res.status(200).json({ success: true });
  } catch (err) {
    // Permanent problems (mismatches) are acknowledged; temporary ones (Razorpay/API/DB down) return 500 so Razorpay retries
    const permanent = err instanceof ApiError && err.statusCode < 500;
    await WebhookEvent.updateOne({ eventId }, { $set: { status: permanent ? "processed" : "failed", error: String(err.message).slice(0, 300) } });
    logActivity({ actorType: "system", action: "webhook.error", message: `Webhook ${event.event} failed: ${err.message}`.slice(0, 300) });
    return res.status(permanent ? 200 : 500).json({ success: !permanent ? false : true });
  }
};

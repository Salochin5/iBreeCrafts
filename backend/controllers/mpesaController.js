import crypto from "crypto";
import asyncHandler from "express-async-handler";
import Order from "../models/orderModel.js";
import Product from "../models/productModel.js";
import { mpesaConfig, MPESA_CURRENCY } from "../config/settings.js";
import { getStoreSettings } from "../services/storeSettings.js";
import { alertPaidOrder, sendTelegram } from "../utils/telegram.js";
import {
 mpesaReady,
 stkPush,
 stkQuery,
 readCallback,
 normalizeKenyanPhone,
 mpesaAmount,
 failureMessage,
} from "../utils/mpesa.js";
import { emailOrderPaid } from "../services/customerEmails.js";
import {
 alert,
 badRequest,
 isOwner,
 loadOrderToPay,
 outOfStock,
 physicalLines,
 reserveStock,
} from "./orderController.js";

// A prompt stays open on the phone for about a minute. Until it has ended
// (or this long has passed) no second prompt is sent for the same order.
export const PROMPT_WAIT_MS = 90 * 1000;
// Ask Safaricom about a prompt at most this often. Daraja turns away
// queries that come too fast (HTTP 429), so stay well apart.
export const QUERY_EVERY_MS = 20 * 1000;
// After a refused or failed query, wait this long before asking again,
// or as long as Safaricom's Retry-After says (up to five minutes).
export const QUERY_AFTER_ERROR_MS = 60 * 1000;
const MAX_QUERY_WAIT_MS = 5 * 60 * 1000;
const MAX_PROMPTS_PER_ORDER = 10;

const latest = (order) => order.mpesaRequests?.at(-1) ?? null;

const isOpen = (r) =>
 r && r.state === "pending" && Date.now() - new Date(r.requestedAt).getTime() < PROMPT_WAIT_MS;

// What the buyer's page needs to know about the newest prompt.
const promptStatus = (order) => {
 const r = latest(order);
 if (!r) return null;
 return {
  state: r.state,
  phone: r.phone,
  amount: r.amount,
  requestedAt: r.requestedAt,
  waiting: isOpen(r),
  message: r.state === "failed" ? failureMessage(r.resultCode, r.resultDesc) : null,
 };
};

const reply = (order) => {
 const json = order.toJSON();
 delete json.mpesaRequests;
 return { order: json, mpesa: promptStatus(order) };
};

const requireMpesa = (res, order, settings) => {
 if (order.paymentMethod !== "M-Pesa") badRequest(res, "This order is not paid with M-Pesa");
 if (!settings.paymentMethods.mpesa || !mpesaReady()) {
  badRequest(res, "M-Pesa is not available right now");
 }
 if (order.currency !== MPESA_CURRENCY) {
  badRequest(res, `M-Pesa only takes ${MPESA_CURRENCY} orders`);
 }
};

const setRequest = (order, checkoutRequestId, fields) =>
 Order.updateOne(
  { _id: order._id, "mpesaRequests.checkoutRequestId": checkoutRequestId },
  { $set: Object.fromEntries(Object.entries(fields).map(([k, v]) => [`mpesaRequests.$.${k}`, v])) }
 );

/**
 * Mark the order paid by one M-Pesa prompt that Safaricom has confirmed.
 * Safe to call more than once and from the callback and the buyer's check at
 * the same time: only one call marks the order paid.
 */
const confirmPaid = async (order, request, { receipt, phone }) => {
 await setRequest(order, request.checkoutRequestId, {
  state: "paid",
  resultCode: 0,
  ...(receipt ? { receipt } : {}),
  checkedAt: new Date(),
 });

 let updated;
 try {
  updated = await Order.findOneAndUpdate(
   { _id: order._id, isPaid: false },
   {
    $set: {
     isPaid: true,
     paidAt: new Date(),
     // A prompt paid after the buyer switched method still pays the order.
     paymentMethod: "M-Pesa",
     paymentResult: {
      id: request.checkoutRequestId,
      method: "mpesa",
      status: "COMPLETED",
      receipt: receipt ?? undefined,
      phone: phone ?? request.phone,
      update_time: new Date().toISOString(),
     },
    },
   },
   { returnDocument: "after" }
  ).populate("user", "name email");
 } catch (error) {
  if (error.code !== 11000) throw error;
 }

 if (!updated) {
  const now = await Order.findById(order._id);
  if (now?.paymentResult?.id !== request.checkoutRequestId) {
   // A second prompt was paid after the first: the buyer paid twice.
   const note =
    `REFUND NEEDED: M-Pesa payment ${receipt ?? request.checkoutRequestId} ` +
    `(KES ${request.amount} from ${phone ?? request.phone}) for order ${order._id}, ` +
    "which was already paid.";
   console.error(note);
   sendTelegram(`⚠️ ${note}`).catch(() => {});
  }
  return now;
 }

 // The money is in. Take stock; if some ran out meanwhile, tell the shop
 // so it can source the item or refund the buyer.
 const short = await reserveStock(physicalLines(updated));
 if (short) {
  const note =
   `Order ${updated._id} is paid by M-Pesa but ${short.name} ran out of stock. ` +
   "Source it or refund the buyer. Stock was not changed.";
  console.error(note);
  sendTelegram(`⚠️ ${note}`).catch(() => {});
 }
 alert(alertPaidOrder, updated);
 emailOrderPaid(updated._id);
 return updated;
};

// How long to leave Safaricom alone after a query went wrong.
const waitAfterError = (error) => {
 const seconds = Number(error.response?.headers?.["retry-after"]);
 const asked = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : QUERY_AFTER_ERROR_MS;
 return Math.min(Math.max(asked, QUERY_EVERY_MS), MAX_QUERY_WAIT_MS);
};

// Ask Safaricom how the newest prompt ended and act on it.
const checkWithSafaricom = async (order) => {
 const r = latest(order);
 if (!r || r.state !== "pending") return order;
 const checked = r.checkedAt ? new Date(r.checkedAt).getTime() : 0;
 if (Date.now() - checked < QUERY_EVERY_MS) return order;

 // Claim this check so two polls don't both ask.
 const claimed = await Order.updateOne(
  {
   _id: order._id,
   mpesaRequests: {
    $elemMatch: { checkoutRequestId: r.checkoutRequestId, state: "pending", checkedAt: r.checkedAt ?? null },
   },
  },
  { $set: { "mpesaRequests.$.checkedAt": new Date() } }
 );
 if (claimed.modifiedCount !== 1) return Order.findById(order._id);

 let result;
 try {
  result = await stkQuery(r.checkoutRequestId);
 } catch (error) {
  const wait = waitAfterError(error);
  console.error(`M-Pesa query failed: ${error.message}. Next check in ${Math.round(wait / 1000)}s.`);
  // A check counts as made QUERY_EVERY_MS before the next one is due.
  await setRequest(order, r.checkoutRequestId, {
   checkedAt: new Date(Date.now() + wait - QUERY_EVERY_MS),
  });
  return Order.findById(order._id);
 }
 if (result.state === "paid") return confirmPaid(order, r, {});
 if (result.state === "failed") {
  await setRequest(order, r.checkoutRequestId, {
   state: "failed",
   resultCode: result.resultCode,
   resultDesc: result.resultDesc,
  });
 }
 return Order.findById(order._id);
};

// @desc Send an M-Pesa payment prompt to the buyer's phone
// @route POST /api/orders/:id/mpesa
// @access Private (owner only)
export const startMpesaPayment = asyncHandler(async (req, res) => {
 const order = await loadOrderToPay(req, res);
 const settings = await getStoreSettings();
 requireMpesa(res, order, settings);

 const phone = normalizeKenyanPhone(req.body?.phone);
 if (!phone) badRequest(res, "Enter a Safaricom number, e.g. 0712 345 678");

 if (isOpen(latest(order))) {
  badRequest(res, "A payment request is already on its way to your phone. Check it, or wait a minute.");
 }
 if ((order.mpesaRequests?.length ?? 0) >= MAX_PROMPTS_PER_ORDER) {
  badRequest(res, "Too many payment requests for this order. Contact the shop.");
 }

 // Refuse early if stock has already run out.
 const physical = physicalLines(order);
 const products = await Product.find({ _id: { $in: physical.map((i) => i.product) } });
 const stockById = new Map(products.map((p) => [p._id.toString(), p.countInStock]));
 const short = physical.find((i) => (stockById.get(i.product.toString()) ?? 0) < i.qty);
 if (short) outOfStock(res, short.name);

 const amount = mpesaAmount(order.totalPrice);
 let sent;
 try {
  sent = await stkPush({
   phone,
   amount,
   reference: order._id.toString().slice(-8).toUpperCase(),
   description: "Order payment",
  });
 } catch (error) {
  console.error(`M-Pesa request failed: ${error.response?.data?.errorMessage ?? error.message}`);
  res.status(502);
  throw new Error("Could not send the M-Pesa request. Check the number and try again.");
 }

 const updated = await Order.findOneAndUpdate(
  { _id: order._id, isPaid: false },
  {
   $push: {
    mpesaRequests: {
     checkoutRequestId: sent.checkoutRequestId,
     merchantRequestId: sent.merchantRequestId,
     phone,
     amount,
     requestedAt: new Date(),
     state: "pending",
    },
   },
  },
  { returnDocument: "after" }
 );
 if (!updated) badRequest(res, "Order is already paid");
 res.status(201).json(reply(updated));
});

// @desc How the newest M-Pesa prompt stands (asks Safaricom if still open)
// @route POST /api/orders/:id/mpesa/check
// @access Private (owner or admin)
export const checkMpesaPayment = asyncHandler(async (req, res) => {
 const order = await Order.findById(req.params.id);
 if (!order) {
  res.status(404);
  throw new Error("Order Not Found");
 }
 if (!req.user.isAdmin && !isOwner(order, req.user)) {
  res.status(403);
  throw new Error("Not authorized to view this order");
 }
 if (order.paymentMethod !== "M-Pesa") badRequest(res, "This order is not paid with M-Pesa");
 const now = order.isPaid ? order : await checkWithSafaricom(order);
 res.json(reply(now));
});

const sameSecret = (given, expected) => {
 const a = Buffer.from(String(given ?? ""));
 const b = Buffer.from(String(expected ?? ""));
 return a.length === b.length && b.length > 0 && crypto.timingSafeEqual(a, b);
};

// @desc Safaricom's result for a prompt. The secret in the path proves the
//       callback URL came from us; the order is still only marked paid once
//       our own query to Safaricom agrees and the amount matches.
// @route POST /api/mpesa/callback/:secret
// @access Public (Safaricom)
export const mpesaCallback = async (req, res) => {
 const ack = () => res.json({ ResultCode: 0, ResultDesc: "Accepted" });
 if (!sameSecret(req.params.secret, mpesaConfig().callbackSecret)) {
  return res.status(404).json({ message: "Not Found" });
 }
 try {
  const cb = readCallback(req.body);
  if (!cb) return ack();
  const order = await Order.findOne({ "mpesaRequests.checkoutRequestId": cb.checkoutRequestId });
  const request = order?.mpesaRequests.find((r) => r.checkoutRequestId === cb.checkoutRequestId);
  if (!request || request.state === "paid") return ack();

  if (cb.resultCode !== 0) {
   await setRequest(order, request.checkoutRequestId, {
    state: "failed",
    resultCode: cb.resultCode,
    resultDesc: cb.resultDesc,
    checkedAt: new Date(),
   });
   return ack();
  }

  if (cb.amount !== request.amount) {
   console.error(
    `M-Pesa callback for order ${order._id} says KES ${cb.amount}, expected ${request.amount}: ignored`
   );
   return ack();
  }
  const check = await stkQuery(request.checkoutRequestId);
  if (check.state !== "paid") {
   console.error(`M-Pesa callback for order ${order._id} not confirmed by query (${check.state})`);
   return ack();
  }
  await confirmPaid(order, request, { receipt: cb.receipt, phone: cb.phone });
 } catch (error) {
  console.error(`M-Pesa callback failed: ${error.message}`);
 }
 return ack();
};

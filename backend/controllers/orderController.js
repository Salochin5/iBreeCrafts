import fs from "fs/promises";
import path from "path";
import asyncHandler from "express-async-handler";
import mongoose from "mongoose";
import Order, { ORDER_STATUSES } from "../models/orderModel.js";
import Product from "../models/productModel.js";
import DownloadLog from "../models/downloadLogModel.js";
import { privateUploadDir } from "../config/settings.js";
import { getStoreSettings, publicStoreSettings } from "../services/storeSettings.js";
import { toCents, fromCents, convertCents, orderCharge } from "../utils/money.js";
import { alertNewOrder, alertPaidOrder, alertPaymentReported, alertPaymentMethodChanged } from "../utils/telegram.js";
import { PROMPT_WAIT_MS } from "./mpesaController.js";
import { emailOrderPlaced, emailOrderPaid, emailOrderStatus } from "../services/customerEmails.js";
import { signDownloadToken, verifyDownloadToken } from "../utils/downloadToken.js";
import {
 createPayPalOrder,
 fetchPayPalOrder,
 capturePayPalOrder,
 checkPayPalOrder,
 checkPayPalCapture,
 paypalIssue,
} from "../utils/paypal.js";

const MAX_ORDER_LINES = 100;
export const PAYMENT_METHODS = { PayPal: "paypal", Manual: "manual", "M-Pesa": "mpesa" };

export const badRequest = (res, message) => {
 res.status(400);
 throw new Error(message);
};

const isNonEmptyString = (v) => typeof v === "string" && v.trim() !== "";

export const isOwner = (order, user) => {
 const ownerId = order.user?._id ?? order.user;
 return ownerId != null && ownerId.toString() === user._id.toString();
};

const lineType = (item) => item.type ?? "physical";
export const physicalLines = (order) => order.orderItems.filter((i) => lineType(i) === "physical");

// Fire and forget: an alert must never hold up or fail the response.
export const alert = (send, order, user) => {
 const o = order.toObject ? order.toObject() : order;
 send({ ...o, user: user ?? o.user }).catch(() => {});
};

// Price order lines from the database. Shared by order creation and the
// quote, so both always agree. Refuses (400) bad lines; prices sent by the
// browser are never read. All maths is in whole cents.
//
// With delivery areas set, a shipped order pays its area's fee. The quote
// may leave the area out (the cart page); then delivery is "pending" and not
// in the total. Creating an order needs one (requireZone).
const priceOrder = async (res, orderItems, settings, zoneName, { requireZone = false } = {}) => {
 if (!Array.isArray(orderItems) || orderItems.length === 0) {
  badRequest(res, "No order items");
 }
 if (orderItems.length > MAX_ORDER_LINES) {
  badRequest(res, "Too many order items");
 }

 // Validate lines and merge duplicates of the same product.
 const qtyByProduct = new Map();
 for (const item of orderItems) {
  const productId = item?.product;
  const qty = Number(item?.qty);
  if (typeof productId !== "string" || !mongoose.isValidObjectId(productId)) {
   badRequest(res, "Unknown product in order");
  }
  if (!Number.isInteger(qty) || qty < 1) {
   badRequest(res, "Quantity must be a whole number of at least 1");
  }
  qtyByProduct.set(productId, (qtyByProduct.get(productId) ?? 0) + qty);
 }

 const products = await Product.find({
  _id: { $in: [...qtyByProduct.keys()] },
  isPublished: { $ne: false },
 });
 const productById = new Map(products.map((p) => [p._id.toString(), p]));

 const lines = [];
 let itemsCents = 0;
 for (const [productId, qty] of qtyByProduct) {
  const product = productById.get(productId);
  if (!product) {
   badRequest(res, "Unknown product in order");
  }
  const type = product.type ?? "physical";
  if (type === "external") {
   badRequest(res, `${product.name} is sold on ${product.externalLabel || "another site"}, not here`);
  }
  if (type === "digital" && qty !== 1) {
   badRequest(res, `${product.name} is a download: one per order`);
  }
  if (type === "physical" && qty > product.countInStock) {
   badRequest(res, `Not enough stock for ${product.name}`);
  }
  const priceCents = toCents(product.price);
  itemsCents += priceCents * qty;
  lines.push({
   product: product._id,
   name: product.name,
   image: product.image,
   price: fromCents(priceCents),
   qty,
   type,
   lineTotal: fromCents(priceCents * qty),
  });
 }

 const requiresShipping = lines.some((l) => l.type === "physical");
 const { taxRate, freeShippingThreshold, shippingPrice, deliveryZones = [] } = settings;
 let deliveryZone = null;
 let deliveryPending = false;
 if (requiresShipping && deliveryZones.length > 0) {
  const wanted = typeof zoneName === "string" ? zoneName.trim().toLowerCase() : "";
  deliveryZone = wanted ? deliveryZones.find((z) => z.name.toLowerCase() === wanted) : null;
  if (wanted && !deliveryZone) badRequest(res, "We don't deliver to that area; choose one from the list");
  if (!deliveryZone && requireZone) badRequest(res, "Choose your delivery area");
  deliveryPending = !deliveryZone;
 }
 const thresholdCents = toCents(freeShippingThreshold);
 const shippingCents =
  !requiresShipping || deliveryPending || (thresholdCents > 0 && itemsCents >= thresholdCents)
   ? 0
   : toCents(deliveryZone ? deliveryZone.fee : shippingPrice);
 const taxCents = Math.round(itemsCents * taxRate);
 const totalCents = itemsCents + shippingCents + taxCents;

 return {
  orderItems: lines,
  requiresShipping,
  currency: settings.displayCurrency,
  itemsPrice: fromCents(itemsCents),
  taxPrice: fromCents(taxCents),
  shippingPrice: deliveryPending ? null : fromCents(shippingCents),
  totalPrice: fromCents(totalCents),
  deliveryZone,
  deliveryPending,
  // Exactly what M-Pesa will be asked for: whole shillings, rounded up.
  mpesa: settings.paymentMethods.mpesa
   ? { currency: "KES", amount: Math.ceil(totalCents / 100) }
   : null,
  // Exactly what PayPal will be asked for.
  charge: {
   currency: settings.chargeCurrency,
   rate: settings.exchangeRate,
   // No rate means PayPal is off and nothing is charged in another currency.
   amount: settings.exchangeRate
    ? fromCents(convertCents(totalCents, settings.exchangeRate))
    : null,
  },
 };
};

// @desc Price a cart with the same code that creates orders. Nothing is saved.
// @route POST /api/orders/quote
// @access Public
const quoteOrder = asyncHandler(async (req, res) => {
 res.json(
  await priceOrder(res, req.body?.orderItems, await getStoreSettings(), req.body?.deliveryZone)
 );
});

export const cleanAddress = (res, shippingAddress) => {
 if (
  !shippingAddress ||
  !["address", "city", "postalCode", "country"].every(
   (k) => isNonEmptyString(shippingAddress[k]) && shippingAddress[k].length <= 200
  )
 ) {
  badRequest(res, "A full shipping address is required");
 }
 return {
  address: shippingAddress.address,
  city: shippingAddress.city,
  postalCode: shippingAddress.postalCode,
  country: shippingAddress.country,
 };
};

export const cleanContact = (res, contact) => {
 const name = contact?.name;
 const email = contact?.email;
 const whatsapp = typeof contact?.whatsapp === "string" ? contact.whatsapp.replace(/[\s()-]/g, "") : "";
 if (!isNonEmptyString(name) || name.length > 100) badRequest(res, "Your name is required");
 if (typeof email !== "string" || email.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
  badRequest(res, "A valid email address is required");
 }
 if (!/^\+?\d{7,15}$/.test(whatsapp)) {
  badRequest(res, "A WhatsApp number with country code is required, e.g. +254712345678");
 }
 return { name: name.trim(), email: email.trim().toLowerCase(), whatsapp };
};

// @desc Create new order. Prices always come from the database; any prices
//       in the request body are ignored.
// @route POST /api/orders
// @access Private
const addOrderItems = asyncHandler(async (req, res) => {
 const { orderItems, shippingAddress, paymentMethod, contact, deliveryZone } = req.body ?? {};
 const settings = await getStoreSettings();

 const quote = await priceOrder(res, orderItems, settings, deliveryZone, { requireZone: true });

 const methodKey = PAYMENT_METHODS[paymentMethod];
 const available = publicStoreSettings(settings).paymentMethods;
 if (!methodKey || !available[methodKey]) {
  badRequest(res, "Choose an available payment method");
 }

 const details = {};
 if (quote.requiresShipping) {
  details.shippingAddress = cleanAddress(res, shippingAddress);
 } else {
  details.contact = cleanContact(res, contact);
 }

 // eslint-disable-next-line no-unused-vars
 const { charge, mpesa, orderItems: lines, deliveryZone: zone, deliveryPending, ...totals } = quote;
 const order = await Order.create({
  ...totals,
  ...(zone ? { deliveryZone: zone } : {}),
  ...details,
  orderItems: lines.map(({ lineTotal, ...line }) => line), // eslint-disable-line no-unused-vars
  user: req.user._id,
  paymentMethod,
  chargeCurrency: charge.currency,
  exchangeRate: charge.rate,
  chargeTotal: charge.amount,
 });

 alert(alertNewOrder, order, req.user);
 emailOrderPlaced(order._id);
 res.status(201).json(order);
});

// For a paid order: what happens next for service lines.
const afterPayment = async (order, settings) => {
 if (!order.isPaid) return null;
 const serviceLines = order.orderItems.filter((i) => lineType(i) === "service");
 if (serviceLines.length === 0) return null;
 const products = await Product.find({ _id: { $in: serviceLines.map((l) => l.product) } });
 const noteById = new Map(products.map((p) => [p._id.toString(), p.serviceNote]));
 return {
  serviceNotes: serviceLines.map((l) => ({
   name: l.name,
   note: noteById.get(l.product.toString()) || settings.serviceFollowUp,
  })),
 };
};

// @desc Get order by ID
// @route GET /api/orders/:id
// @access Private (owner or admin)
const getOrderById = asyncHandler(async (req, res) => {
 const order = await Order.findById(req.params.id).populate("user", "name email");

 if (!order) {
  res.status(404);
  throw new Error("Order Not Found");
 }
 if (!req.user.isAdmin && !isOwner(order, req.user)) {
  res.status(403);
  throw new Error("Not authorized to view this order");
 }

 const json = order.toJSON();
 json.afterPayment = await afterPayment(order, await getStoreSettings());
 res.json(json);
});

// Loads the order for a payment step: it must exist, belong to the caller
// and be unpaid.
export const loadOrderToPay = async (req, res) => {
 const order = await Order.findById(req.params.id);
 if (!order) {
  res.status(404);
  throw new Error("Order Not Found");
 }
 if (!isOwner(order, req.user)) {
  res.status(403);
  throw new Error("Not authorized to pay for this order");
 }
 if (order.isPaid) {
  badRequest(res, "Order is already paid");
 }
 return order;
};

const CAPTURE_LOCK_MS = 2 * 60 * 1000;
const lockIsFree = () => ({
 $or: [
  { captureStartedAt: null },
  { captureStartedAt: { $lt: new Date(Date.now() - CAPTURE_LOCK_MS) } },
 ],
});

export const outOfStock = (res, name, charged = false) => {
 res.status(409);
 throw new Error(
  `Sorry, ${name ?? "an item in this order"} is no longer in stock.` +
   (charged ? "" : " You have not been charged.")
 );
};

// Take stock for every physical line, only where enough is left. On a short
// line, put back what was taken and return that line; otherwise null.
export const reserveStock = async (items) => {
 const taken = [];
 for (const item of items) {
  const { modifiedCount } = await Product.updateOne(
   { _id: item.product, countInStock: { $gte: item.qty } },
   { $inc: { countInStock: -item.qty } }
  );
  if (modifiedCount !== 1) {
   await releaseStock(taken);
   return item;
  }
  taken.push(item);
 }
 return null;
};

export const releaseStock = async (items) => {
 for (const item of items) {
  await Product.updateOne({ _id: item.product }, { $inc: { countInStock: item.qty } });
 }
};

const requirePayPalOrder = (res, order, settings) => {
 if (order.paymentMethod !== "PayPal") {
  badRequest(res, "This order is not paid with PayPal");
 }
 if (!settings.paymentMethods.paypal) {
  badRequest(res, "PayPal is not available right now");
 }
};

// @desc Create the PayPal order for this order's stored charge total
// @route POST /api/orders/:id/paypal
// @access Private (owner only)
const createPayPalOrderForOrder = asyncHandler(async (req, res) => {
 const order = await loadOrderToPay(req, res);
 const settings = await getStoreSettings();
 requirePayPalOrder(res, order, settings);

 // Refuse early if stock has already run out (re-checked at capture).
 const physical = physicalLines(order);
 const products = await Product.find({ _id: { $in: physical.map((i) => i.product) } });
 const stockById = new Map(products.map((p) => [p._id.toString(), p.countInStock]));
 const short = physical.find((i) => (stockById.get(i.product.toString()) ?? 0) < i.qty);
 if (short) outOfStock(res, short.name);

 const charge = orderCharge(order, settings.chargeCurrency);
 let paypalOrder;
 try {
  paypalOrder = await createPayPalOrder({
   amount: charge.amount,
   currency: charge.currency,
   customId: order._id.toString(),
  });
 } catch (error) {
  console.error(`PayPal order creation failed: ${error.message}`);
  res.status(502);
  throw new Error("Could not start the PayPal payment");
 }

 const saved = await Order.findOneAndUpdate(
  { _id: order._id, isPaid: false, ...lockIsFree() },
  { $set: { paypalOrderId: paypalOrder.id } }
 );
 if (!saved) {
  badRequest(res, "This order is already being paid");
 }

 res.status(201).json({ id: paypalOrder.id });
});

// @desc Capture the approved PayPal order, after re-checking stock
// @route POST /api/orders/:id/paypal/capture
// @access Private (owner only)
const capturePayPalOrderForOrder = asyncHandler(async (req, res) => {
 const order = await loadOrderToPay(req, res);
 const settings = await getStoreSettings();
 requirePayPalOrder(res, order, settings);
 const charge = orderCharge(order, settings.chargeCurrency);

 const paypalOrderId = order.paypalOrderId;
 if (!paypalOrderId) {
  badRequest(res, "Start the PayPal payment first");
 }
 const sentId = req.body?.paypalOrderId;
 if (sentId !== undefined && sentId !== paypalOrderId) {
  badRequest(res, "PayPal order does not belong to this order");
 }
 if (await Order.exists({ _id: { $ne: order._id }, "paymentResult.id": paypalOrderId })) {
  badRequest(res, "This payment has already been used");
 }

 // Only one capture per order at a time.
 const locked = await Order.findOneAndUpdate(
  { _id: order._id, isPaid: false, paypalOrderId, ...lockIsFree() },
  { $set: { captureStartedAt: new Date() } }
 );
 if (!locked) {
  badRequest(res, "This order is already being paid");
 }
 const unlock = () => Order.updateOne({ _id: order._id }, { $unset: { captureStartedAt: 1 } });

 const physical = physicalLines(order);
 let stockTaken = false;
 try {
  // 1. Re-check and take stock. If it ran out, refuse: PayPal is never
  //    asked to capture, so no money is taken.
  const short = await reserveStock(physical);
  if (short) outOfStock(res, short.name);
  stockTaken = true;

  // 2. The approved PayPal order must match the stored charge and currency.
  let paypalOrder;
  try {
   paypalOrder = await fetchPayPalOrder(paypalOrderId);
  } catch (error) {
   console.error(`PayPal verification failed: ${error.message}`);
   res.status(502);
   throw new Error("Could not verify payment with PayPal");
  }
  const problem = checkPayPalOrder(paypalOrder, charge.amount, charge.currency);
  if (problem) badRequest(res, problem);

  // 3. Capture.
  let capture;
  try {
   capture = await capturePayPalOrder(paypalOrderId, `capture-${order._id}-${paypalOrderId}`);
  } catch (error) {
   const issue = paypalIssue(error);
   console.error(`PayPal capture failed: ${error.message} (${issue})`);
   if (error.response?.status === 422) {
    res.status(422);
    throw Object.assign(
     new Error(
      issue === "INSTRUMENT_DECLINED"
       ? "Your payment method was declined. Please try another."
       : `PayPal could not take the payment (${issue ?? "unprocessable"})`
     ),
     { issue }
    );
   }
   res.status(502);
   throw new Error("Could not complete the payment with PayPal");
  }

  const captureProblem = checkPayPalCapture(capture, charge.amount, charge.currency);
  if (captureProblem) {
   console.error(
    `REFUND NEEDED: PayPal order ${paypalOrderId} for order ${order._id} was ` +
     `captured but does not match: ${captureProblem}`
   );
   badRequest(res, captureProblem);
  }

  // 4. Mark paid. Conditional, and paymentResult.id is unique.
  let updatedOrder;
  try {
   updatedOrder = await Order.findOneAndUpdate(
    { _id: order._id, isPaid: false },
    {
     $set: {
      isPaid: true,
      paidAt: new Date(),
      paymentResult: {
       id: capture.id,
       method: "paypal",
       status: capture.status,
       update_time:
        capture.purchase_units?.[0]?.payments?.captures?.[0]?.update_time ??
        capture.update_time,
       email_address: capture.payer?.email_address,
      },
     },
     $unset: { captureStartedAt: 1 },
    },
    { returnDocument: "after" }
   );
  } catch (error) {
   if (error.code === 11000) {
    console.error(`REFUND NEEDED: PayPal order ${paypalOrderId} already paid another order`);
    badRequest(res, "This payment has already been used");
   }
   throw error;
  }
  if (!updatedOrder) {
   badRequest(res, "Order is already paid");
  }

  stockTaken = false; // kept: the order is paid
  alert(alertPaidOrder, updatedOrder, req.user);
  emailOrderPaid(updatedOrder._id);
  res.json(updatedOrder);
 } finally {
  if (stockTaken) await releaseStock(physical);
  await unlock();
 }
});

// @desc Mark a "WhatsApp or bank transfer" order paid, with a note
// @route POST /api/orders/:id/mark-paid
// @access Private/Admin
const markOrderPaid = asyncHandler(async (req, res) => {
 const order = await Order.findById(req.params.id).populate("user", "name email");
 if (!order) {
  res.status(404);
  throw new Error("Order Not Found");
 }
 if (order.paymentMethod !== "Manual") {
  badRequest(res, "Only WhatsApp or bank transfer orders are marked paid by hand");
 }
 if (order.isPaid) badRequest(res, "Order is already paid");
 const note = req.body?.note;
 if (!isNonEmptyString(note) || note.length > 500) {
  badRequest(res, "Add a note (up to 500 characters), e.g. the transfer reference");
 }

 // Take stock for physical lines; if it is short, restock first.
 const physical = physicalLines(order);
 const short = await reserveStock(physical);
 if (short) outOfStock(res, short.name, true);

 const updatedOrder = await Order.findOneAndUpdate(
  { _id: order._id, isPaid: false },
  {
   $set: {
    isPaid: true,
    paidAt: new Date(),
    paymentResult: {
     method: "manual",
     status: "COMPLETED",
     note: note.trim(),
     markedBy: req.user._id,
     update_time: new Date().toISOString(),
    },
   },
  },
  { returnDocument: "after" }
 ).populate("user", "name email");
 if (!updatedOrder) {
  await releaseStock(physical);
  badRequest(res, "Order is already paid");
 }

 alert(alertPaidOrder, updatedOrder);
 emailOrderPaid(updatedOrder._id);
 res.json(updatedOrder);
});

// @desc Retired: the browser used to report payments itself.
// @route PUT /api/orders/:id/pay
// @access none
const retiredPayRoute = (req, res) => {
 res.status(410).json({
  message: "This payment route has been retired; use the PayPal checkout",
 });
};

// ---- Digital downloads ----

const forbidden = (res, message) => {
 res.status(403);
 throw new Error(message);
};

// The paid order, digital line and product behind a download, for this user.
const loadDownload = async (res, { orderId, itemId, user }) => {
 if (!mongoose.isValidObjectId(orderId) || !mongoose.isValidObjectId(itemId)) {
  res.status(404);
  throw new Error("Download not found");
 }
 const order = await Order.findById(orderId);
 if (!order) {
  res.status(404);
  throw new Error("Download not found");
 }
 if (!isOwner(order, user)) forbidden(res, "Only the buyer can download this file");
 if (!order.isPaid) forbidden(res, "The download is available once the order is paid");

 const item = order.orderItems.id(itemId);
 if (!item || lineType(item) !== "digital") {
  res.status(404);
  throw new Error("Download not found");
 }
 const product = await Product.findById(item.product);
 if (!product?.digitalFile?.storedName) {
  res.status(410);
  throw new Error("This file is no longer available. Please contact us.");
 }
 return { order, item, product };
};

// @desc A short-lived signed link to download a digital line of a paid order
// @route POST /api/orders/:id/items/:itemId/download
// @access Private (buyer only)
const createDownloadLink = asyncHandler(async (req, res) => {
 const { order, item } = await loadDownload(res, {
  orderId: req.params.id,
  itemId: req.params.itemId,
  user: req.user,
 });
 const token = signDownloadToken({ orderId: order._id, itemId: item._id, userId: req.user._id });
 res.status(201).json({ url: `/api/downloads/${token}` });
});

// @desc Download a file through a signed link (same logged-in buyer only)
// @route GET /api/downloads/:token
// @access Private (buyer only)
const downloadFile = asyncHandler(async (req, res) => {
 let claims;
 try {
  claims = verifyDownloadToken(req.params.token);
 } catch {
  forbidden(res, "This download link has expired or is not valid. Open your order to get a new one.");
 }
 if (claims.userId !== req.user._id.toString()) {
  forbidden(res, "Only the buyer can download this file");
 }

 const { order, item, product } = await loadDownload(res, {
  orderId: claims.orderId,
  itemId: claims.itemId,
  user: req.user,
 });

 const dir = path.resolve(privateUploadDir());
 const filePath = path.resolve(dir, product.digitalFile.storedName);
 if (path.dirname(filePath) !== dir) forbidden(res, "Download not found");
 try {
  await fs.access(filePath);
 } catch {
  res.status(410);
  throw new Error("This file is no longer available. Please contact us.");
 }

 await DownloadLog.create({
  user: req.user._id,
  order: order._id,
  product: product._id,
  orderItem: item._id,
  fileName: product.digitalFile.originalName,
  ip: req.ip,
  userAgent: req.get("user-agent")?.slice(0, 300),
 });

 res.set("Cache-Control", "private, no-store");
 res.download(filePath, product.digitalFile.originalName || "download");
});

// @desc Update order to delivered
// @route PUT /api/orders/:id/deliver
// @access Private/Admin
const updateOrderToDelivered = asyncHandler(async (req, res) => {
 const order = await Order.findById(req.params.id);

 if (order) {
  if (!order.isPaid) badRequest(res, "Mark the order paid first");
  order.isDelivered = true;
  order.deliveredAt = Date.now();
  if (order.requiresShipping !== false && order.status !== "delivered") {
   order.status = "delivered";
   order.tracking = [...(order.tracking ?? []), { status: "delivered", at: new Date(), by: req.user._id }];
  }

  const tracked = order.isModified("tracking");
  const updatedOrder = await order.save();
  if (tracked) emailOrderStatus(updatedOrder._id);

  res.json(updatedOrder);
 } else {
  res.status(404);
  throw new Error("Order Not Found");
 }
});

// @desc Move a paid, shipped order along: processing -> shipped -> arrived ->
//       out for delivery -> delivered. Never backwards. A note and an
//       expected date are optional; the buyer sees both.
// @route PUT /api/orders/:id/status
// @access Private/Admin
const updateOrderStatus = asyncHandler(async (req, res) => {
 const { status, note, expectedBy } = req.body ?? {};
 const order = await Order.findById(req.params.id);
 if (!order) {
  res.status(404);
  throw new Error("Order Not Found");
 }
 if (order.requiresShipping === false) badRequest(res, "Nothing in this order ships, so it has no tracking");
 if (!order.isPaid) badRequest(res, "Mark the order paid first");
 if (!ORDER_STATUSES.includes(status)) badRequest(res, "Unknown status");
 const current = ORDER_STATUSES.indexOf(order.status);
 if (ORDER_STATUSES.indexOf(status) < current) {
  badRequest(res, "An order can't go back a step");
 }
 const cleanNote = typeof note === "string" ? note.trim() : "";
 if (cleanNote.length > 500) badRequest(res, "Keep the note under 500 characters");

 if (expectedBy !== undefined) {
  if (expectedBy === null || expectedBy === "") {
   order.expectedBy = undefined;
  } else {
   const date = new Date(expectedBy);
   if (typeof expectedBy !== "string" || Number.isNaN(date.getTime())) badRequest(res, "Expected date is not a date");
   order.expectedBy = date;
  }
 }
 if (status !== order.status || cleanNote) {
  order.tracking = [
   ...(order.tracking ?? []),
   { status, at: new Date(), by: req.user._id, ...(cleanNote ? { note: cleanNote } : {}) },
  ];
 }
 const tracked = status !== order.status || Boolean(cleanNote);
 order.status = status;
 if (status === "delivered" && !order.isDelivered) {
  order.isDelivered = true;
  order.deliveredAt = Date.now();
 }
 const saved = await order.save();
 // The buyer hears about each new step or note, not about a date change alone.
 if (tracked) emailOrderStatus(saved._id);
 res.json(saved);
});

// @desc Get logged in user orders
// @route GET /api/orders/myorders
// @access Private
const getMyOrders = asyncHandler(async (req, res) => {
 const orders = await Order.find({ user: req.user._id });
 res.json(orders);
});

// @desc Get all orders
// @route GET /api/orders
// @access Private/Admin
const getOrders = asyncHandler(async (req, res) => {
 const orders = await Order.find({}).populate("user", "id name").sort({ createdAt: -1 });
 res.json(orders);
});

// @desc Pay another way: the buyer switches an unpaid order's payment method
// @route PUT /api/orders/:id/payment-method
// @access Private (owner)
const changePaymentMethod = asyncHandler(async (req, res) => {
 const order = await loadOrderToPay(req, res);
 const settings = await getStoreSettings();
 const paymentMethod = req.body?.paymentMethod;
 const methodKey = PAYMENT_METHODS[paymentMethod];
 if (!methodKey || !publicStoreSettings(settings).paymentMethods[methodKey]) {
  badRequest(res, "Choose an available payment method");
 }
 if (paymentMethod === order.paymentMethod) return res.json(order);
 const capturing = order.captureStartedAt && Date.now() - order.captureStartedAt.getTime() < CAPTURE_LOCK_MS;
 if (capturing) badRequest(res, "Your PayPal payment is going through; wait a moment before changing it");
 const prompting = (order.mpesaRequests ?? []).some(
  (r) => r.state === "pending" && Date.now() - new Date(r.requestedAt).getTime() < PROMPT_WAIT_MS
 );
 if (prompting) badRequest(res, "An M-Pesa prompt is still open on your phone; finish or cancel it first");

 const from = order.paymentMethod;
 const rate = settings.exchangeRate;
 const updated = await Order.findOneAndUpdate(
  { _id: order._id, isPaid: false },
  {
   $set: {
    paymentMethod,
    chargeCurrency: settings.chargeCurrency,
    exchangeRate: rate,
    chargeTotal: rate ? fromCents(convertCents(toCents(order.totalPrice), rate)) : null,
   },
   $unset: { paypalOrderId: 1 },
  },
  { returnDocument: "after" }
 ).populate("user", "name email");
 if (!updated) badRequest(res, "Order is already paid");
 alert((o) => alertPaymentMethodChanged(o, from), updated);
 res.json(updated);
});

// @desc "I've sent the payment": the buyer tells the shop to check its account
// @route POST /api/orders/:id/payment-sent
// @access Private (owner)
const reportManualPayment = asyncHandler(async (req, res) => {
 const order = await loadOrderToPay(req, res);
 if (order.paymentMethod !== "Manual") {
  badRequest(res, "Only WhatsApp or bank transfer payments are reported this way");
 }
 const note = req.body?.note ?? "";
 if (typeof note !== "string" || note.length > 300) badRequest(res, "Keep the note under 300 characters");
 if (order.paymentReportedAt && Date.now() - order.paymentReportedAt.getTime() < 10 * 60 * 1000) {
  return res.json(order);
 }
 const updated = await Order.findOneAndUpdate(
  { _id: order._id, isPaid: false },
  { $set: { paymentReportedAt: new Date(), paymentReportNote: note.trim() || undefined } },
  { returnDocument: "after" }
 ).populate("user", "name email");
 if (!updated) badRequest(res, "Order is already paid");
 alert(alertPaymentReported, updated);
 res.json(updated);
});

export {
 quoteOrder,
 changePaymentMethod,
 reportManualPayment,
 addOrderItems,
 getOrderById,
 createPayPalOrderForOrder,
 capturePayPalOrderForOrder,
 markOrderPaid,
 retiredPayRoute,
 createDownloadLink,
 downloadFile,
 updateOrderToDelivered,
 updateOrderStatus,
 getMyOrders,
 getOrders,
};

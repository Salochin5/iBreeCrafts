import asyncHandler from "express-async-handler";
import mongoose from "mongoose";
import Order from "../models/orderModel.js";
import Product from "../models/productModel.js";
import { pricingConfig, paypalConfig } from "../config/settings.js";
import {
 createPayPalOrder,
 fetchPayPalOrder,
 capturePayPalOrder,
 checkPayPalOrder,
 checkPayPalCapture,
 paypalIssue,
} from "../utils/paypal.js";

const MAX_ORDER_LINES = 100;

const badRequest = (res, message) => {
 res.status(400);
 throw new Error(message);
};

const isNonEmptyString = (v) => typeof v === "string" && v.trim() !== "";

const fromCents = (cents) => Math.round(cents) / 100;

const isOwner = (order, user) => {
 const ownerId = order.user?._id ?? order.user;
 return ownerId != null && ownerId.toString() === user._id.toString();
};

// Price order lines from the database. Shared by order creation and the
// quote, so both always agree. Refuses (400) bad lines; prices sent by the
// browser are never read.
const priceOrder = async (res, orderItems) => {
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

 const products = await Product.find({ _id: { $in: [...qtyByProduct.keys()] } });
 const productById = new Map(products.map((p) => [p._id.toString(), p]));

 const lines = [];
 let itemsCents = 0;
 for (const [productId, qty] of qtyByProduct) {
  const product = productById.get(productId);
  if (!product) {
   badRequest(res, "Unknown product in order");
  }
  if (qty > product.countInStock) {
   badRequest(res, `Not enough stock for ${product.name}`);
  }
  const priceCents = Math.round(product.price * 100);
  itemsCents += priceCents * qty;
  lines.push({
   product: product._id,
   name: product.name,
   image: product.image,
   price: fromCents(priceCents),
   qty,
   lineTotal: fromCents(priceCents * qty),
  });
 }

 const { taxRate, freeShippingThreshold, shippingPrice } = pricingConfig();
 const shippingCents =
  itemsCents >= Math.round(freeShippingThreshold * 100)
   ? 0
   : Math.round(shippingPrice * 100);
 const taxCents = Math.round(itemsCents * taxRate);
 const totalCents = itemsCents + shippingCents + taxCents;

 return {
  orderItems: lines,
  itemsPrice: fromCents(itemsCents),
  taxPrice: fromCents(taxCents),
  shippingPrice: fromCents(shippingCents),
  totalPrice: fromCents(totalCents),
 };
};

// @desc Price a cart with the same code that creates orders. Nothing is saved.
// @route POST /api/orders/quote
// @access Public
const quoteOrder = asyncHandler(async (req, res) => {
 const quote = await priceOrder(res, req.body?.orderItems);
 res.json({ ...quote, currency: paypalConfig().currency });
});

// @desc Create new order. Prices always come from the database; any prices
//       in the request body are ignored.
// @route POST /api/orders
// @access Private
const addOrderItems = asyncHandler(async (req, res) => {
 const { orderItems, shippingAddress, paymentMethod } = req.body ?? {};

 const quote = await priceOrder(res, orderItems);

 if (
  !shippingAddress ||
  !["address", "city", "postalCode", "country"].every((k) =>
   isNonEmptyString(shippingAddress[k])
  )
 ) {
  badRequest(res, "A full shipping address is required");
 }
 if (!isNonEmptyString(paymentMethod)) {
  badRequest(res, "Payment method is required");
 }

 const order = await Order.create({
  ...quote,
  orderItems: quote.orderItems.map(({ lineTotal, ...line }) => line),
  user: req.user._id,
  shippingAddress: {
   address: shippingAddress.address,
   city: shippingAddress.city,
   postalCode: shippingAddress.postalCode,
   country: shippingAddress.country,
  },
  paymentMethod,
 });

 res.status(201).json(order);
});

// @desc Get order by ID
// @route GET /api/orders/:id
// @access Private (owner or admin)
const getOrderById = asyncHandler(async (req, res) => {
 const order = await Order.findById(req.params.id).populate(
  "user",
  "name email"
 );

 if (!order) {
  res.status(404);
  throw new Error("Order Not Found");
 }
 if (!req.user.isAdmin && !isOwner(order, req.user)) {
  res.status(403);
  throw new Error("Not authorized to view this order");
 }

 res.json(order);
});

// Loads the order for a payment step: it must exist, belong to the caller
// and be unpaid.
const loadOrderToPay = async (req, res) => {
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

const outOfStock = (res, name) => {
 res.status(409);
 throw new Error(
  `Sorry, ${name ?? "an item in this order"} is no longer in stock. You have not been charged.`
 );
};

// Take stock for every line, only where enough is left. On a short line,
// put back what was taken and return that line; otherwise null.
const reserveStock = async (items) => {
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

const releaseStock = async (items) => {
 for (const item of items) {
  await Product.updateOne(
   { _id: item.product },
   { $inc: { countInStock: item.qty } }
  );
 }
};

// @desc Create the PayPal order for this order's stored total
// @route POST /api/orders/:id/paypal
// @access Private (owner only)
const createPayPalOrderForOrder = asyncHandler(async (req, res) => {
 const order = await loadOrderToPay(req, res);

 // Refuse early if stock has already run out (re-checked at capture).
 const products = await Product.find({
  _id: { $in: order.orderItems.map((i) => i.product) },
 });
 const stockById = new Map(products.map((p) => [p._id.toString(), p.countInStock]));
 const short = order.orderItems.find(
  (i) => (stockById.get(i.product.toString()) ?? 0) < i.qty
 );
 if (short) outOfStock(res, short.name);

 let paypalOrder;
 try {
  paypalOrder = await createPayPalOrder({
   amount: order.totalPrice,
   currency: paypalConfig().currency,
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
 const { currency } = paypalConfig();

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
 const unlock = () =>
  Order.updateOne({ _id: order._id }, { $unset: { captureStartedAt: 1 } });

 let stockTaken = false;
 try {
  // 1. Re-check and take stock. If it ran out, refuse: PayPal is never
  //    asked to capture, so no money is taken.
  const short = await reserveStock(order.orderItems);
  if (short) outOfStock(res, short.name);
  stockTaken = true;

  // 2. The approved PayPal order must match the stored total and currency.
  let paypalOrder;
  try {
   paypalOrder = await fetchPayPalOrder(paypalOrderId);
  } catch (error) {
   console.error(`PayPal verification failed: ${error.message}`);
   res.status(502);
   throw new Error("Could not verify payment with PayPal");
  }
  const problem = checkPayPalOrder(paypalOrder, order.totalPrice, currency);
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

  const captureProblem = checkPayPalCapture(capture, order.totalPrice, currency);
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
  res.json(updatedOrder);
 } finally {
  if (stockTaken) await releaseStock(order.orderItems);
  await unlock();
 }
});

// @desc Retired: the browser used to report payments itself. Payments now go
//       through POST /:id/paypal and POST /:id/paypal/capture.
// @route PUT /api/orders/:id/pay
// @access none
const retiredPayRoute = (req, res) => {
 res.status(410).json({
  message: "This payment route has been retired; use the PayPal checkout",
 });
};

// @desc Update order to delivered
// @route PUT /api/orders/:id/deliver
// @access Private/Admin
const updateOrderToDelivered = asyncHandler(async (req, res) => {
 const order = await Order.findById(req.params.id);

 if (order) {
  order.isDelivered = true;
  order.deliveredAt = Date.now();

  const updatedOrder = await order.save();

  res.json(updatedOrder);
 } else {
  res.status(404);
  throw new Error("Order Not Found");
 }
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
 const orders = await Order.find({}).populate("user", "id name");
 res.json(orders);
});

export {
 quoteOrder,
 addOrderItems,
 getOrderById,
 createPayPalOrderForOrder,
 capturePayPalOrderForOrder,
 retiredPayRoute,
 updateOrderToDelivered,
 getMyOrders,
 getOrders,
};

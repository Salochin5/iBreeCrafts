import asyncHandler from "express-async-handler";
import mongoose from "mongoose";
import Order from "../models/orderModel.js";
import Product from "../models/productModel.js";
import { pricingConfig, paypalConfig } from "../config/settings.js";
import { fetchPayPalOrder, checkPayPalOrder } from "../utils/paypal.js";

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

// @desc Create new order. Prices always come from the database; any prices
//       in the request body are ignored.
// @route POST /api/orders
// @access Private
const addOrderItems = asyncHandler(async (req, res) => {
 const { orderItems, shippingAddress, paymentMethod } = req.body ?? {};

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
  });
 }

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

 const { taxRate, freeShippingThreshold, shippingPrice } = pricingConfig();
 const shippingCents =
  itemsCents >= Math.round(freeShippingThreshold * 100)
   ? 0
   : Math.round(shippingPrice * 100);
 const taxCents = Math.round(itemsCents * taxRate);
 const totalCents = itemsCents + shippingCents + taxCents;

 const order = await Order.create({
  orderItems: lines,
  user: req.user._id,
  shippingAddress: {
   address: shippingAddress.address,
   city: shippingAddress.city,
   postalCode: shippingAddress.postalCode,
   country: shippingAddress.country,
  },
  paymentMethod,
  itemsPrice: fromCents(itemsCents),
  taxPrice: fromCents(taxCents),
  shippingPrice: fromCents(shippingCents),
  totalPrice: fromCents(totalCents),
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

// @desc Update order to paid, after verifying the payment with PayPal
// @route PUT /api/orders/:id/pay
// @access Private (owner only)
const updateOrderToPaid = asyncHandler(async (req, res) => {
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

 const paypalOrderId = req.body?.id;
 if (!isNonEmptyString(paypalOrderId) || paypalOrderId.length > 64) {
  badRequest(res, "PayPal order ID is required");
 }
 if (await Order.exists({ "paymentResult.id": paypalOrderId })) {
  badRequest(res, "This payment has already been used");
 }

 let paypalOrder;
 try {
  paypalOrder = await fetchPayPalOrder(paypalOrderId);
 } catch (error) {
  console.error(`PayPal verification failed: ${error.message}`);
  res.status(502);
  throw new Error("Could not verify payment with PayPal");
 }

 const problem = checkPayPalOrder(
  paypalOrder,
  order.totalPrice,
  paypalConfig().currency
 );
 if (problem) {
  badRequest(res, problem);
 }

 // Conditional update: only one request can flip isPaid, and the unique
 // index on paymentResult.id stops a PayPal order paying two orders.
 let updatedOrder;
 try {
  updatedOrder = await Order.findOneAndUpdate(
   { _id: order._id, isPaid: false },
   {
    $set: {
     isPaid: true,
     paidAt: new Date(),
     paymentResult: {
      id: paypalOrder.id,
      status: paypalOrder.status,
      update_time: paypalOrder.update_time,
      email_address: paypalOrder.payer?.email_address,
     },
    },
   },
   { returnDocument: "after" }
  );
 } catch (error) {
  if (error.code === 11000) {
   badRequest(res, "This payment has already been used");
  }
  throw error;
 }
 if (!updatedOrder) {
  badRequest(res, "Order is already paid");
 }

 // Lower stock now that the order is paid. Clamp at zero; an oversell is
 // logged so it can be followed up (refund or restock).
 for (const item of updatedOrder.orderItems) {
  const before = await Product.findOneAndUpdate(
   { _id: item.product },
   [
    {
     $set: {
      countInStock: {
       $max: [0, { $subtract: ["$countInStock", item.qty] }],
      },
     },
    },
   ],
   { updatePipeline: true, returnDocument: "before" }
  );
  if (before && before.countInStock < item.qty) {
   console.warn(
    `Oversold product ${item.product} on order ${updatedOrder._id}: ` +
     `${item.qty} paid, ${before.countInStock} in stock`
   );
  }
 }

 res.json(updatedOrder);
});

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
 addOrderItems,
 getOrderById,
 updateOrderToPaid,
 updateOrderToDelivered,
 getMyOrders,
 getOrders,
};

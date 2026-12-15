import mongoose from "mongoose";

const orderItemSchema = new mongoose.Schema(
 {
  name: { type: String, required: true },
  qty: { type: Number, required: true },
  image: { type: String, required: true },
  price: { type: Number, required: true },
  // physical | digital | service | request (older orders: physical)
  type: { type: String, default: "physical" },
  // A catalogue product, or for type "request" the buyer's product request.
  product: {
   type: mongoose.Schema.Types.ObjectId,
   ref: "Product",
  },
  request: {
   type: mongoose.Schema.Types.ObjectId,
   ref: "ProductRequest",
  },
 },
 { id: false, toJSON: { virtuals: true } }
);

// Worked out on the server in whole cents, so the browser does no price maths.
orderItemSchema.virtual("lineTotal").get(function () {
 return (Math.round(this.price * 100) * this.qty) / 100;
});

// One M-Pesa prompt sent to the buyer's phone (STK Push) and how it ended.
// After payment, in this order. "delivered" also sets isDelivered.
export const ORDER_STATUSES = ["processing", "shipped", "arrived", "out_for_delivery", "delivered"];

const trackingSchema = new mongoose.Schema(
 {
  status: { type: String, enum: ORDER_STATUSES, required: true },
  at: { type: Date, required: true },
  note: { type: String },
  by: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
 },
 { _id: false }
);

const mpesaRequestSchema = new mongoose.Schema(
 {
  checkoutRequestId: { type: String, required: true },
  merchantRequestId: { type: String },
  phone: { type: String, required: true },
  amount: { type: Number, required: true },
  requestedAt: { type: Date, required: true },
  // pending | paid | failed
  state: { type: String, default: "pending" },
  resultCode: { type: Number },
  resultDesc: { type: String },
  receipt: { type: String },
  // Last time we asked Safaricom about it (at most every few seconds).
  checkedAt: { type: Date },
 },
 { _id: false }
);

const orderSchema = new mongoose.Schema(
 {
  user: {
   type: mongoose.Schema.Types.ObjectId,
   required: true,
   ref: "User",
  },
  orderItems: [orderItemSchema],
  // Only orders with physical items ship (and need an address).
  requiresShipping: { type: Boolean, default: true },
  shippingAddress: {
   address: { type: String },
   city: { type: String },
   postalCode: { type: String },
   country: { type: String },
  },
  // How to reach the buyer when nothing ships (digital and service orders).
  contact: {
   name: { type: String },
   email: { type: String },
   whatsapp: { type: String },
  },
  // Prices are in `currency`; PayPal charges `chargeTotal` in `chargeCurrency`
  // (totalPrice / exchangeRate, rounded to the cent). Fixed when the order is
  // placed. Older orders have none of these: one currency, rate 1.
  currency: { type: String },
  chargeCurrency: { type: String },
  exchangeRate: { type: Number },
  chargeTotal: { type: Number },
  paymentMethod: {
   type: String,
   required: true,
  },
  // The PayPal order the server created for this order (POST /:id/paypal).
  paypalOrderId: { type: String },
  // M-Pesa prompts sent for this order, newest last.
  mpesaRequests: { type: [mpesaRequestSchema], default: undefined },
  // The delivery area the buyer picked, as priced when they ordered.
  deliveryZone: {
   type: new mongoose.Schema(
    { name: String, fee: Number, minDays: Number, maxDays: Number },
    { _id: false }
   ),
   default: undefined,
  },
  // Where a shipped order is now. See ORDER_STATUSES; empty until the shop
  // first updates it (the page shows "Placed" or "Paid" until then).
  status: { type: String, enum: [...ORDER_STATUSES, null], default: null },
  tracking: { type: [trackingSchema], default: undefined },
  // The shop's own date, when it knows better than the delivery area's days.
  expectedBy: { type: Date },
  // Set while a capture is running, so two captures cannot run at once.
  captureStartedAt: { type: Date },
  // "WhatsApp or bank transfer": when the buyer said they had paid, and what
  // they added (e.g. the transfer reference). The shop still marks it paid.
  paymentReportedAt: { type: Date },
  paymentReportNote: { type: String },
  paymentResult: {
   // PayPal order ID; unique across orders so one payment can't pay twice.
   id: { type: String },
   status: { type: String },
   update_time: { type: String },
   email_address: { type: String },
   // "paypal", "mpesa" or "manual" (marked paid by an admin, with a note).
   method: { type: String },
   // M-Pesa: the receipt code the buyer gets by SMS, and the paying number.
   receipt: { type: String },
   phone: { type: String },
   note: { type: String },
   markedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  itemsPrice: {
   type: Number,
   required: true,
   default: 0.0,
  },
  taxPrice: {
   type: Number,
   required: true,
   default: 0.0,
  },
  shippingPrice: {
   type: Number,
   required: true,
   default: 0.0,
  },
  totalPrice: {
   type: Number,
   required: true,
   default: 0.0,
  },
  isPaid: {
   type: Boolean,
   required: true,
   default: false,
  },
  paidAt: {
   type: Date,
  },
  isDelivered: {
   type: Boolean,
   required: true,
   default: false,
  },
  deliveredAt: {
   type: Date,
  },
 },
 {
  timestamps: true,
  id: false,
  toJSON: { virtuals: true },
 }
);

orderSchema.index(
 { "paymentResult.id": 1 },
 {
  unique: true,
  partialFilterExpression: { "paymentResult.id": { $type: "string" } },
 }
);

orderSchema.index({ "mpesaRequests.checkoutRequestId": 1 }, { sparse: true });

const Order = mongoose.model("Order", orderSchema);

export default Order;

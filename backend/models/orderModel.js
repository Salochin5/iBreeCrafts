import mongoose from "mongoose";

const orderItemSchema = new mongoose.Schema(
 {
  name: { type: String, required: true },
  qty: { type: Number, required: true },
  image: { type: String, required: true },
  price: { type: Number, required: true },
  // physical | digital | service (older orders: physical)
  type: { type: String, default: "physical" },
  product: {
   type: mongoose.Schema.Types.ObjectId,
   required: true,
   ref: "Product",
  },
 },
 { id: false, toJSON: { virtuals: true } }
);

// Worked out on the server in whole cents, so the browser does no price maths.
orderItemSchema.virtual("lineTotal").get(function () {
 return (Math.round(this.price * 100) * this.qty) / 100;
});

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
  // Set while a capture is running, so two captures cannot run at once.
  captureStartedAt: { type: Date },
  paymentResult: {
   // PayPal order ID; unique across orders so one payment can't pay twice.
   id: { type: String },
   status: { type: String },
   update_time: { type: String },
   email_address: { type: String },
   // "paypal" or "manual" (marked paid by an admin, with a note).
   method: { type: String },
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

const Order = mongoose.model("Order", orderSchema);

export default Order;

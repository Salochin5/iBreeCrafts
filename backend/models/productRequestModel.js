import mongoose from "mongoose";

// "Get me this": a buyer pastes a link to something sold abroad, the shop
// replies with an all-in price, and the buyer accepts it as an order.
export const REQUEST_STATUSES = ["requested", "quoted", "accepted", "declined", "cancelled"];

const productRequestSchema = new mongoose.Schema(
 {
  user: { type: mongoose.Schema.Types.ObjectId, required: true, ref: "User" },
  url: { type: String, required: true },
  // Size, colour, model: whatever the buyer wants us to know.
  details: { type: String, default: "" },
  qty: { type: Number, required: true, default: 1 },
  status: { type: String, enum: REQUEST_STATUSES, default: "requested" },
  // The shop's price, all in: item price per piece plus delivery to Kenya.
  quote: {
   currency: { type: String },
   itemPrice: { type: Number },
   shipping: { type: Number },
   total: { type: Number },
   note: { type: String },
   quotedAt: { type: Date },
   validUntil: { type: Date },
   quotedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  declineReason: { type: String },
  order: { type: mongoose.Schema.Types.ObjectId, ref: "Order" },
 },
 { timestamps: true }
);

productRequestSchema.index({ user: 1, createdAt: -1 });
productRequestSchema.index({ status: 1, createdAt: -1 });

const ProductRequest = mongoose.model("ProductRequest", productRequestSchema);

export default ProductRequest;

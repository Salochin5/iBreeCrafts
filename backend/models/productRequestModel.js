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
  // Screenshots of the buyer's choices on the shop's page (colour, size...).
  // Kept in the private folder; only the buyer, the shop and Millie see them.
  screenshots: {
   type: [
    new mongoose.Schema(
     { storedName: { type: String, required: true }, mimeType: String, size: Number },
     { _id: false }
    ),
   ],
   default: undefined,
  },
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
  // Millie's draft price. The shop reviews it, and only a quote reaches the
  // buyer. Never shown to the buyer.
  draft: {
   currency: { type: String },
   itemPrice: { type: Number },
   shipping: { type: Number },
   total: { type: Number },
   // What she found: the price per item in the shop abroad, and the weight.
   sourcePrice: { type: Number },
   sourceCurrency: { type: String },
   weightKg: { type: Number },
   title: { type: String },
   note: { type: String },
   // She couldn't price it (sold out, blocked, not shipped...): see note.
   unavailable: { type: Boolean },
   draftedAt: { type: Date },
  },
  // When the store told Millie about it, and whether she answered the call.
  scout: {
   sentAt: { type: Date },
   delivered: { type: Boolean },
  },
  declineReason: { type: String },
  order: { type: mongoose.Schema.Types.ObjectId, ref: "Order" },
 },
 {
  timestamps: true,
  toJSON: {
   transform(doc, ret) {
    // The browser gets a link to each picture, never where it is kept.
    if (ret.screenshots?.length) {
     ret.screenshots = ret.screenshots.map((s, i) => ({
      url: `/api/requests/${ret._id}/screenshots/${i}`,
      size: s.size,
     }));
    } else {
     delete ret.screenshots;
    }
    return ret;
   },
  },
 }
);

productRequestSchema.index({ user: 1, createdAt: -1 });
productRequestSchema.index({ status: 1, createdAt: -1 });

const ProductRequest = mongoose.model("ProductRequest", productRequestSchema);

export default ProductRequest;

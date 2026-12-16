import mongoose from "mongoose";

export const PRODUCT_TYPES = ["physical", "digital", "service", "external"];

const reviewSchema = new mongoose.Schema(
 {
  name: { type: String, required: true },
  rating: { type: Number, required: true },
  comment: { type: String, required: true },
  user: {
   type: mongoose.Schema.Types.ObjectId,
   required: true,
   ref: "User",
  },
 },
 {
  timestamps: true,
 }
);

const productSchema = new mongoose.Schema(
 {
  user: {
   type: mongoose.Schema.Types.ObjectId,
   required: true,
   ref: "User",
  },
  name: {
   type: String,
   required: true,
  },
  image: {
   type: String,
   required: true,
  },
  brand: {
   type: String,
   required: true,
  },
  category: {
   type: String,
   required: true,
  },
  description: {
   type: String,
   required: true,
  },
  reviews: [reviewSchema],
  rating: {
   type: Number,
   required: true,
   default: 0,
  },
  numReviews: {
   type: Number,
   required: true,
   default: 0,
  },
  price: {
   type: Number,
   required: true,
   default: 0,
  },
  // Stock is only kept and checked for physical products.
  countInStock: {
   type: Number,
   required: true,
   default: 0,
  },
  type: {
   type: String,
   enum: PRODUCT_TYPES,
   default: "physical",
  },
  // Drafts are only visible to admins. Missing (older data) counts as published.
  isPublished: { type: Boolean, default: true },
  // Demo catalogue for client demos (seed:demo), replaced on each run.
  isDemo: { type: Boolean, default: false },
  // Launch products with sample pictures (seed:samples), for testing the live
  // shop. Removed with seed:clear-samples.
  isSample: { type: Boolean, default: false },
  // External: sold elsewhere (Amazon, Etsy...). No cart.
  externalUrl: { type: String, default: "" },
  externalLabel: { type: String, default: "" },
  // Service: shown on the order page once paid (else the store's default note).
  serviceNote: { type: String, default: "" },
  // Digital: a file in the private upload folder, served only through a
  // signed, short-lived link to the buyer of a paid order.
  digitalFile: {
   storedName: { type: String },
   originalName: { type: String },
   size: { type: Number },
  },
 },
 {
  timestamps: true,
  toJSON: {
   transform(doc, ret) {
    // The browser only needs to know a file is there, not where it is kept.
    if (ret.digitalFile?.storedName) {
     ret.digitalFile = {
      originalName: ret.digitalFile.originalName,
      size: ret.digitalFile.size,
     };
    } else {
     delete ret.digitalFile;
    }
    return ret;
   },
  },
 }
);

productSchema.index({ isPublished: 1 });

const Product = mongoose.model("Product", productSchema);

export default Product;

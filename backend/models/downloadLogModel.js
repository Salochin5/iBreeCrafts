import mongoose from "mongoose";

// One row per digital download, for support and abuse checks.
const downloadLogSchema = new mongoose.Schema(
 {
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  order: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true },
  product: { type: mongoose.Schema.Types.ObjectId, ref: "Product" },
  orderItem: { type: mongoose.Schema.Types.ObjectId, required: true },
  fileName: { type: String },
  ip: { type: String },
  userAgent: { type: String },
 },
 { timestamps: true }
);

const DownloadLog = mongoose.model("DownloadLog", downloadLogSchema);

export default DownloadLog;

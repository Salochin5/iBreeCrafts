import mongoose from "mongoose";

// One document (key "store") holding the settings an admin has saved.
// Validation happens in config/settings.js before anything is written.
const settingSchema = new mongoose.Schema(
 {
  key: { type: String, required: true, unique: true },
  value: { type: mongoose.Schema.Types.Mixed, required: true },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
 },
 { timestamps: true, minimize: false }
);

const Setting = mongoose.model("Setting", settingSchema);

export default Setting;

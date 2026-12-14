import fs from "fs/promises";
import path from "path";
import User from "../models/userModel.js";
import Product from "../models/productModel.js";
import Order from "../models/orderModel.js";
import { privateUploadDir } from "../config/settings.js";
import demoUsers from "./demoUsers.js";
import demoProducts, { DEMO_FILE } from "./demoProducts.js";
import offeetProducts from "./offeetProducts.js";

const isProduction = () => process.env.NODE_ENV === "production";

const firstAdmin = async () => {
 const admin = await User.findOne({ isAdmin: true }).sort({ createdAt: 1 });
 if (!admin) {
  throw new Error("No admin user yet: run `npm run create-admin` first");
 }
 return admin;
};

/**
 * Demo catalogue (every product type), marked isDemo and replaced on each
 * run. Demo users (admin@example.com etc.) are added only outside production.
 */
export const seedDemo = async () => {
 if (!isProduction()) {
  for (const u of demoUsers) {
   if (!(await User.exists({ email: u.email }))) await User.insertMany([u]);
  }
 }
 const admin = await firstAdmin();

 await fs.mkdir(privateUploadDir(), { recursive: true });
 await fs.writeFile(path.resolve(privateUploadDir(), DEMO_FILE.storedName), DEMO_FILE.content);

 await Product.deleteMany({ isDemo: true });
 const created = await Product.insertMany(
  demoProducts.map((p) => ({
   ...p,
   user: admin._id,
   ...(p.type === "digital"
    ? {
       digitalFile: {
        storedName: DEMO_FILE.storedName,
        originalName: DEMO_FILE.originalName,
        size: Buffer.byteLength(DEMO_FILE.content),
       },
      }
    : {}),
  }))
 );
 return created.length;
};

/** Offeet's services as unpublished drafts, matched by name (never duplicated). */
export const seedOffeet = async () => {
 const admin = await firstAdmin();
 for (const p of offeetProducts) {
  await Product.updateOne(
   { name: p.name, isDemo: { $ne: true } },
   { $setOnInsert: { ...p, user: admin._id } },
   { upsert: true }
  );
 }
 return offeetProducts.length;
};

const demoEmails = () => demoUsers.map((u) => u.email);

/** How much demo data is still in the database (used to block going live). */
export const demoLeftovers = async () => ({
 products: await Product.countDocuments({ isDemo: true }),
 users: await User.countDocuments({ email: { $in: demoEmails() } }),
});

/**
 * Remove the demo set: demo products, the demo users (admin@example.com etc.)
 * and the orders those users placed. Real products, users and orders stay.
 * Safe in production, since it only removes demo data.
 */
export const clearDemo = async () => {
 const users = await User.find({ email: { $in: demoEmails() } }).select("_id");
 const ids = users.map((u) => u._id);
 const orders = (await Order.deleteMany({ user: { $in: ids } })).deletedCount;
 const products = (await Product.deleteMany({ isDemo: true })).deletedCount;
 const removedUsers = (await User.deleteMany({ _id: { $in: ids } })).deletedCount;
 return { products, users: removedUsers, orders };
};

/** Wipe orders, products and users. Never in production. */
export const resetAll = async () => {
 if (isProduction()) throw new Error("Refusing to wipe the database with NODE_ENV=production");
 await Order.deleteMany();
 await Product.deleteMany();
 await User.deleteMany();
};

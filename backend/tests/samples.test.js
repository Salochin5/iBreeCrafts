// Sample launch products (npm run seed:samples) go in published with their
// pictures, never twice, and `npm run seed:clear-samples` takes them and their
// pictures out again without touching the shop's own products.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

const uploads = fs.mkdtempSync(path.join(os.tmpdir(), "samples-uploads-"));
Object.assign(process.env, { NODE_ENV: "production", JWT_SECRET: "test-secret", UPLOAD_DIR: uploads });

const { default: User } = await import("../models/userModel.js");
const { default: Product } = await import("../models/productModel.js");
const { seedSamples, clearSamples, demoLeftovers } = await import("../data/seed.js");
const { default: sampleProducts } = await import("../data/sampleProducts.js");

let mongo;
before(async () => {
 mongo = await MongoMemoryServer.create();
 await mongoose.connect(mongo.getUri());
});
after(async () => {
 await mongoose.disconnect();
 await mongo.stop();
 fs.rmSync(uploads, { recursive: true, force: true });
});

describe("sample launch products", () => {
 let admin, own;

 before(async () => {
  admin = await User.create({ name: "Rango", email: "owner@shop.test", password: "long-password-1", isAdmin: true });
  own = await Product.create({
   user: admin._id,
   name: "Mielle Rosemary Mint Scalp & Hair Strengthening Oil",
   image: "/uploads/own.jpg",
   brand: "Mielle",
   category: "Beauty",
   description: "Added by hand",
   price: 3200,
   countInStock: 10,
  });
 });

 test("go in published, priced in KES, each with its own picture", async () => {
  const { added, total } = await seedSamples();
  assert.equal(added, 15);
  assert.equal(total, 15);
  const samples = await Product.find({ isSample: true }).lean();
  assert.equal(samples.length, 15);
  for (const p of samples) {
   assert.equal(p.isPublished, true);
   assert.equal(p.type, "physical");
   assert.equal(p.countInStock, 10);
   assert.ok(p.price > 1000, `${p.name} has a KES price`);
   assert.match(p.image, /^\/uploads\/sample-[a-z0-9-]+\.webp$/);
   const file = path.join(uploads, path.basename(p.image));
   assert.ok(fs.statSync(file).size > 1000, `${p.image} was copied`);
  }
  const af1 = samples.find((p) => p.name === "Nike Air Force 1 '07");
  assert.equal(af1.price, 22300);
  assert.equal(af1.category, "Shoes");
 });

 test("a second run adds nothing and keeps edits", async () => {
  await Product.updateOne({ name: "Adidas Samba OG" }, { price: 18000 });
  const { added } = await seedSamples();
  assert.equal(added, 0);
  assert.equal(await Product.countDocuments({ isSample: true }), 15);
  assert.equal((await Product.findOne({ name: "Adidas Samba OG" })).price, 18000);
 });

 test("are not demo data, so the live shop still starts with them", async () => {
  assert.deepEqual(await demoLeftovers(), { products: 0, users: 0 });
 });

 test("clearing removes the samples and their pictures, not the shop's own products", async () => {
  assert.equal(await clearSamples(), 15);
  assert.equal(await Product.countDocuments({ isSample: true }), 0);
  assert.ok(await Product.exists({ _id: own._id }));
  for (const p of sampleProducts) {
   assert.equal(fs.existsSync(path.join(uploads, `sample-${p.imageFile}`)), false);
  }
 });
});

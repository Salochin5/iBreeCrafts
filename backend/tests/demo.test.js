// The demo set never goes live: the server refuses to start in production
// while demo products or demo users are in the database, and
// `npm run seed:clear-demo` removes them without touching real data.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

Object.assign(process.env, { NODE_ENV: "test", JWT_SECRET: "test-secret" });

const { default: User } = await import("../models/userModel.js");
const { default: Product } = await import("../models/productModel.js");
const { default: Order } = await import("../models/orderModel.js");
const { seedDemo, demoLeftovers, clearDemo } = await import("../data/seed.js");

let mongo;
before(async () => {
 mongo = await MongoMemoryServer.create();
 await mongoose.connect(mongo.getUri());
});
after(async () => {
 await mongoose.disconnect();
 await mongo.stop();
});

// Start backend/server.js in production mode and wait until it either
// listens or exits.
const startServer = () =>
 new Promise((resolve) => {
  const child = spawn(process.execPath, [path.resolve("backend/server.js")], {
   env: {
    ...process.env,
    NODE_ENV: "production",
    MONGO_URI: mongo.getUri(),
    JWT_SECRET: "test-secret",
    PORT: "0",
    STORE_NAME: "Duka Ya Majuu",
    DISPLAY_CURRENCY: "KES",
    PAYPAL_CURRENCY: "USD",
    EXCHANGE_RATE: "",
    VIEW_CURRENCIES: "",
    PAYMENT_PAYPAL: "false",
    PAYMENT_MANUAL: "true",
    PAYMENT_MPESA: "false",
    ALLOWED_ORIGINS: "https://shop.test",
   },
   stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  const done = (result) => {
   child.kill();
   resolve({ ...result, out });
  };
  child.stdout.on("data", (d) => {
   out += d;
   if (out.includes("Server running")) done({ listening: true });
  });
  child.stderr.on("data", (d) => (out += d));
  child.on("exit", (code) => done({ listening: false, code }));
 });

describe("demo data never goes live", () => {
 let admin, realProduct, realOrder, demoOrder;

 before(async () => {
  admin = await User.create({ name: "Rango", email: "owner@shop.test", password: "long-password-1", isAdmin: true });
  realProduct = await Product.create({
   user: admin._id,
   name: "Real speaker",
   image: "/images/sample.jpg",
   brand: "Acme",
   category: "Audio",
   description: "A real product",
   price: 1500,
   countInStock: 3,
  });
  await seedDemo();
  const demoUser = await User.findOne({ email: "john@example.com" });
  // Raw inserts: only the owner matters here.
  realOrder = (await Order.collection.insertOne({ user: admin._id, note: "real" })).insertedId;
  demoOrder = (await Order.collection.insertOne({ user: demoUser._id, note: "demo" })).insertedId;
 });

 test("the demo set is counted", async () => {
  const left = await demoLeftovers();
  assert.ok(left.products > 0);
  assert.equal(left.users, 3);
 });

 test("the server refuses to start in production with demo data", async () => {
  const result = await startServer();
  assert.equal(result.listening, false);
  assert.equal(result.code, 1);
  assert.match(result.out, /Demo data is still in the database/);
  assert.match(result.out, /npm run seed:clear-demo/);
 });

 test("clearing removes demo products, users and their orders only", async () => {
  const gone = await clearDemo();
  assert.ok(gone.products > 0);
  assert.equal(gone.users, 3);
  assert.equal(gone.orders, 1);

  assert.deepEqual(await demoLeftovers(), { products: 0, users: 0 });
  assert.ok(await User.exists({ _id: admin._id }));
  assert.ok(await Product.exists({ _id: realProduct._id }));
  assert.ok(await Order.exists({ _id: realOrder }));
  assert.equal(await Order.exists({ _id: demoOrder }), null);
 });

 test("the server starts in production once the demo data is gone", async () => {
  const result = await startServer();
  assert.equal(result.listening, true, result.out);
 });
});

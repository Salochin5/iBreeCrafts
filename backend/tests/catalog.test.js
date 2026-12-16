// Finding products: search across name, brand, category and description,
// and browsing by category.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import request from "supertest";
import { MongoMemoryServer } from "mongodb-memory-server";

Object.assign(process.env, {
 NODE_ENV: "test",
 JWT_SECRET: "test-secret",
 STORE_NAME: "Duka Ya Majuu",
 DISPLAY_CURRENCY: "KES",
 PAYMENT_PAYPAL: "false",
 PAYMENT_MANUAL: "true",
 ALLOWED_ORIGINS: "https://shop.test",
});

const { default: createApp } = await import("../app.js");
const { default: generateToken } = await import("../utils/generateToken.js");
const { default: User } = await import("../models/userModel.js");
const { default: Product } = await import("../models/productModel.js");

let mongo, app, adminToken;
const names = (res) => res.body.products.map((p) => p.name).sort();
const search = (query, token) => {
 const req = request(app).get("/api/products").query(query);
 return token ? req.set("Cookie", `jwt=${token}`) : req;
};

before(async () => {
 mongo = await MongoMemoryServer.create();
 await mongoose.connect(mongo.getUri());
 await Promise.all([User.init(), Product.init()]);
 app = createApp();
 const admin = await User.create({ name: "Admin", email: "admin@example.com", password: "adminpass", isAdmin: true });
 adminToken = generateToken(admin._id);
 const base = { user: admin._id, image: "/images/x.jpg", price: 100, countInStock: 3 };
 await Product.create([
  { ...base, name: "Galaxy A55", brand: "Samsung", category: "Electronics", description: "A phone", rating: 4, image: "/images/a55.jpg" },
  { ...base, name: "Buds", brand: "Samsung", category: "Electronics", description: "Wireless earphones", rating: 5, image: "/images/buds.jpg" },
  { ...base, name: "Face cream", brand: "Nivea", category: "Beauty", description: "For dry skin" },
  { ...base, name: "Kettle", brand: "Ramtons", category: " Home ", description: "1.7 litres, stainless steel" },
  { ...base, name: "Hidden phone", brand: "Samsung", category: "Secret", description: "D", isPublished: false },
  { ...base, name: "Sample name", brand: "Sample brand", category: "Sample category", description: "D" },
 ]);
});

after(async () => {
 await mongoose.disconnect();
 await mongo?.stop();
});

describe("search", () => {
 test("finds words in the brand, category and description, not only the name", async () => {
  assert.deepEqual(names(await search({ keyword: "samsung" })), ["Buds", "Galaxy A55"]);
  assert.deepEqual(names(await search({ keyword: "beauty" })), ["Face cream"]);
  assert.deepEqual(names(await search({ keyword: "stainless" })), ["Kettle"]);
  assert.deepEqual(names(await search({ keyword: "kettle" })), ["Kettle"]);
 });

 test("is still matched literally, and finds nothing for words no product has", async () => {
  assert.deepEqual(names(await search({ keyword: "1.7" })), ["Kettle"]);
  assert.deepEqual(names(await search({ keyword: ".*" })), []);
  assert.deepEqual(names(await search({ keyword: "playstation" })), []);
 });

 test("never shows drafts to shoppers", async () => {
  assert.ok(!names(await search({ keyword: "phone" })).includes("Hidden phone"));
  assert.ok(names(await search({ keyword: "phone", drafts: "1" }, adminToken)).includes("Hidden phone"));
 });
});

describe("brands", () => {
 test("lists published brands, most products first, without the sample brand", async () => {
  const res = await request(app).get("/api/products/brands");
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, [
   { name: "Samsung", count: 2 },
   { name: "Nivea", count: 1 },
   { name: "Ramtons", count: 1 },
  ]);
 });
});

describe("categories", () => {
 test("lists published categories with a count and the best-rated product's picture", async () => {
  const res = await request(app).get("/api/products/categories");
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, [
   { name: "Electronics", count: 2, image: "/images/buds.jpg" },
   { name: "Beauty", count: 1, image: "/images/x.jpg" },
   { name: "Home", count: 1, image: "/images/x.jpg" },
  ]);
 });

 test("?category= keeps one category, whatever its case, and works with a search", async () => {
  assert.deepEqual(names(await search({ category: "electronics" })), ["Buds", "Galaxy A55"]);
  assert.deepEqual(names(await search({ category: "Electronics", keyword: "galaxy" })), ["Galaxy A55"]);
  assert.deepEqual(names(await search({ category: "home" })), ["Kettle"]);
  assert.deepEqual(names(await search({ category: "Secret" })), []);
  assert.deepEqual(names(await search({ category: "Elec" })), []);
 });
});

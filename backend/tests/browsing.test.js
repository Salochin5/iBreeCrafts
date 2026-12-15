// Browsing helps: sorting and filters on the product list, similar items on a
// product page, and suggestions while typing in the search box.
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

let mongo, app, adminToken, ids;
const list = (query) => request(app).get("/api/products").query(query);
const names = (res) => res.body.products.map((p) => p.name);

before(async () => {
 mongo = await MongoMemoryServer.create();
 await mongoose.connect(mongo.getUri());
 await Promise.all([User.init(), Product.init()]);
 app = createApp();
 const admin = await User.create({ name: "Admin", email: "admin@example.com", password: "adminpass", isAdmin: true });
 adminToken = generateToken(admin._id);
 const base = { user: admin._id, image: "/images/x.jpg", brand: "B", description: "D", countInStock: 5 };
 const day = (n) => new Date(Date.UTC(2026, 0, n));
 const made = await Product.insertMany([
  { ...base, name: "Phone case", category: "Electronics", price: 500, rating: 3, numReviews: 2, createdAt: day(1) },
  { ...base, name: "Smartphone", category: "Electronics", price: 30000, rating: 5, numReviews: 9, createdAt: day(2) },
  { ...base, name: "Charger", category: "electronics ", price: 1500, rating: 4, numReviews: 1, createdAt: day(3), countInStock: 0 },
  { ...base, name: "Laptop", category: "Electronics", price: 80000, rating: 4.5, numReviews: 3, createdAt: day(4) },
  { ...base, name: "Face cream", category: "Beauty", price: 900, rating: 2, numReviews: 1, createdAt: day(5) },
  { ...base, name: "Logo design", category: "Services", price: 5000, rating: 0, createdAt: day(6), type: "service", countInStock: 0 },
  { ...base, name: "Hidden phone", category: "Electronics", price: 100, rating: 5, createdAt: day(7), isPublished: false },
 ]);
 ids = Object.fromEntries(made.map((p) => [p.name, String(p._id)]));
});

after(async () => {
 await mongoose.disconnect();
 await mongo?.stop();
});

describe("sorting and filters", () => {
 test("sorts by price, newest and rating; anything else keeps the shop's order", async () => {
  assert.deepEqual(names(await list({ category: "Electronics", sort: "price-asc" })), ["Phone case", "Charger", "Smartphone", "Laptop"]);
  assert.deepEqual(names(await list({ category: "Electronics", sort: "price-desc" })), ["Laptop", "Smartphone", "Charger", "Phone case"]);
  assert.deepEqual(names(await list({ category: "Electronics", sort: "newest" })), ["Laptop", "Charger", "Smartphone", "Phone case"]);
  assert.deepEqual(names(await list({ category: "Electronics", sort: "rating" })), ["Smartphone", "Laptop", "Charger", "Phone case"]);
  for (const sort of ["", "nonsense", "__proto__", "constructor"]) {
   assert.deepEqual(names(await list({ category: "Electronics", sort })), ["Phone case", "Smartphone", "Charger", "Laptop"], sort);
  }
 });

 test("a price range keeps prices within it, either end optional", async () => {
  assert.deepEqual(names(await list({ minPrice: "1000", maxPrice: "30000", sort: "price-asc" })), ["Charger", "Logo design", "Smartphone"]);
  assert.deepEqual(names(await list({ maxPrice: "900", sort: "price-asc" })), ["Phone case", "Face cream"]);
  assert.deepEqual(names(await list({ minPrice: "50000" })), ["Laptop"]);
  // Nonsense bounds are ignored rather than breaking the list.
  assert.equal((await list({ minPrice: "abc", maxPrice: "-5" })).body.products.length, 6);
 });

 test("in stock leaves out sold-out goods but keeps services, which have no stock", async () => {
  const res = await list({ inStock: "1", sort: "price-asc" });
  assert.deepEqual(names(res), ["Phone case", "Face cream", "Logo design", "Smartphone", "Laptop"]);
 });

 test("filters work together with search and category", async () => {
  assert.deepEqual(names(await list({ keyword: "phone", maxPrice: "1000" })), ["Phone case"]);
  assert.deepEqual(names(await list({ category: "Electronics", inStock: "1", sort: "rating" })), ["Smartphone", "Laptop", "Phone case"]);
 });
});

describe("you may also like", () => {
 test("same category first, best rated, never the product itself or drafts, filled to 4", async () => {
  const res = await request(app).get(`/api/products/${ids["Phone case"]}/similar`);
  assert.equal(res.status, 200);
  const got = res.body.map((p) => p.name);
  assert.deepEqual(got.slice(0, 3), ["Smartphone", "Laptop", "Charger"]);
  assert.equal(got.length, 4);
  assert.ok(!got.includes("Phone case") && !got.includes("Hidden phone"));
 });

 test("a draft's similar items are hidden from shoppers, like the draft", async () => {
  assert.equal((await request(app).get(`/api/products/${ids["Hidden phone"]}/similar`)).status, 404);
  const asAdmin = await request(app).get(`/api/products/${ids["Hidden phone"]}/similar`).set("Cookie", `jwt=${adminToken}`);
  assert.equal(asAdmin.status, 200);
 });
});

describe("suggestions while typing", () => {
 const suggest = (q) => request(app).get("/api/products/suggest").query({ q });

 test("names that start with the words come first; drafts never show", async () => {
  const res = await suggest("pho");
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.map((p) => p.name), ["Phone case", "Smartphone"]);
  assert.deepEqual(Object.keys(res.body[0]).sort(), ["_id", "category", "image", "name", "price"]);
 });

 test("one letter, nothing, or a pattern gives no suggestions", async () => {
  assert.deepEqual((await suggest("p")).body, []);
  assert.deepEqual((await suggest("")).body, []);
  assert.deepEqual((await suggest(".*")).body, []);
 });
});

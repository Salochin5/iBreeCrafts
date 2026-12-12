import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import mongoose from "mongoose";
import request from "supertest";
import { MongoMemoryServer } from "mongodb-memory-server";

// ---- Environment (set before the app is created) ----
const uploadTmp = fs.mkdtempSync(path.join(os.tmpdir(), "ibc-uploads-"));
Object.assign(process.env, {
 NODE_ENV: "test",
 JWT_SECRET: "test-secret",
 TAX_RATE: "0.1",
 FREE_SHIPPING_THRESHOLD: "100",
 SHIPPING_PRICE: "10",
 PAYPAL_CLIENT_ID: "test-client",
 PAYPAL_CLIENT_SECRET: "test-secret",
 PAYPAL_CURRENCY: "USD",
 UPLOAD_DIR: uploadTmp,
});

const { default: createApp } = await import("../app.js");
const { default: generateToken } = await import("../utils/generateToken.js");
const { default: User } = await import("../models/userModel.js");
const { default: Product } = await import("../models/productModel.js");
const { default: Order } = await import("../models/orderModel.js");

// ---- Fake PayPal API ----
const paypalOrders = new Map();
const paypalServer = http.createServer((req, res) => {
 const send = (status, body) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
 };
 if (req.method === "POST" && req.url === "/v1/oauth2/token") {
  const expected =
   "Basic " + Buffer.from("test-client:test-secret").toString("base64");
  if (req.headers.authorization !== expected) return send(401, {});
  return send(200, { access_token: "fake-token" });
 }
 const match = req.url.match(/^\/v2\/checkout\/orders\/([^/]+)$/);
 if (req.method === "GET" && match) {
  if (req.headers.authorization !== "Bearer fake-token") return send(401, {});
  const order = paypalOrders.get(decodeURIComponent(match[1]));
  return order ? send(200, order) : send(404, { name: "RESOURCE_NOT_FOUND" });
 }
 send(404, {});
});

const paypalOrder = (id, value, { status = "COMPLETED", currency = "USD" } = {}) => {
 paypalOrders.set(id, {
  id,
  status,
  update_time: "2026-12-13T00:00:00Z",
  payer: { email_address: "buyer@example.com" },
  purchase_units: [{ amount: { currency_code: currency, value } }],
 });
 return id;
};

// ---- Fixtures ----
let mongo;
let app;
let admin, alice, bob;
let adminToken, aliceToken, bobToken;
let mug, lamp;

const auth = (token) => ({ Authorization: `Bearer ${token}` });

const shippingAddress = {
 address: "1 Main St",
 city: "Townsville",
 postalCode: "12345",
 country: "US",
};

const placeOrder = (token, orderItems, extra = {}) =>
 request(app)
  .post("/api/orders")
  .set(auth(token))
  .send({ orderItems, shippingAddress, paymentMethod: "PayPal", ...extra });

before(async () => {
 mongo = await MongoMemoryServer.create();
 await mongoose.connect(mongo.getUri());
 await Promise.all([User.init(), Product.init(), Order.init()]);

 await new Promise((resolve) => paypalServer.listen(0, "127.0.0.1", resolve));
 process.env.PAYPAL_API_URL = `http://127.0.0.1:${paypalServer.address().port}`;

 app = createApp();

 [admin, alice, bob] = await User.create([
  { name: "Admin", email: "admin@example.com", password: "adminpass", isAdmin: true },
  { name: "Alice", email: "alice@example.com", password: "alicepass" },
  { name: "Bob", email: "bob@example.com", password: "bobpass" },
 ]);
 adminToken = generateToken(admin._id);
 aliceToken = generateToken(alice._id);
 bobToken = generateToken(bob._id);

 const base = {
  user: admin._id,
  image: "/images/x.jpg",
  brand: "B",
  category: "C",
  description: "D",
 };
 [mug, lamp] = await Product.create([
  { ...base, name: "Mug (large)", price: 25.5, countInStock: 5 },
  { ...base, name: "Lamp", price: 120, countInStock: 2 },
 ]);
});

after(async () => {
 await mongoose.disconnect();
 await mongo?.stop();
 await new Promise((resolve) => paypalServer.close(resolve));
 fs.rmSync(uploadTmp, { recursive: true, force: true });
});

// ---- Orders: server-side pricing ----
describe("POST /api/orders", () => {
 test("ignores tampered prices and computes totals from the database", async () => {
  const res = await placeOrder(
   aliceToken,
   [{ product: mug._id.toString(), qty: 2, price: 0.01, name: "Free mug" }],
   { itemsPrice: 0.02, taxPrice: 0, shippingPrice: 0, totalPrice: 0.02 }
  );
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.orderItems[0].price, 25.5);
  assert.equal(res.body.orderItems[0].name, "Mug (large)");
  assert.equal(res.body.itemsPrice, 51);
  assert.equal(res.body.shippingPrice, 10); // under the free-shipping threshold
  assert.equal(res.body.taxPrice, 5.1); // 10% of 51
  assert.equal(res.body.totalPrice, 66.1);
 });

 test("ships free at or above the threshold", async () => {
  const res = await placeOrder(aliceToken, [{ product: lamp._id.toString(), qty: 1 }]);
  assert.equal(res.status, 201);
  assert.equal(res.body.shippingPrice, 0);
  assert.equal(res.body.totalPrice, 132);
 });

 test("refuses unknown products, bad quantities and quantities above stock", async () => {
  const cases = [
   [{ product: new mongoose.Types.ObjectId().toString(), qty: 1 }],
   [{ product: "not-an-id", qty: 1 }],
   [{ product: { $gt: "" }, qty: 1 }],
   [{ product: mug._id.toString(), qty: 0 }],
   [{ product: mug._id.toString(), qty: -3 }],
   [{ product: mug._id.toString(), qty: 1.5 }],
   [{ product: mug._id.toString(), qty: 6 }],
   // duplicates are merged before the stock check: 3 + 3 > 5
   [
    { product: mug._id.toString(), qty: 3 },
    { product: mug._id.toString(), qty: 3 },
   ],
   [],
  ];
  for (const items of cases) {
   const res = await placeOrder(aliceToken, items);
   assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(items)}`);
  }
 });

 test("requires a login", async () => {
  const res = await request(app).post("/api/orders").send({});
  assert.equal(res.status, 401);
 });
});

// ---- Orders: who can see them ----
describe("GET /api/orders/:id", () => {
 test("owner and admin can read the order; another user cannot", async () => {
  const { body: order } = await placeOrder(aliceToken, [
   { product: mug._id.toString(), qty: 1 },
  ]);

  const asOwner = await request(app).get(`/api/orders/${order._id}`).set(auth(aliceToken));
  assert.equal(asOwner.status, 200);

  const asAdmin = await request(app).get(`/api/orders/${order._id}`).set(auth(adminToken));
  assert.equal(asAdmin.status, 200);

  const asBob = await request(app).get(`/api/orders/${order._id}`).set(auth(bobToken));
  assert.equal(asBob.status, 403);
  assert.equal(asBob.body.shippingAddress, undefined);
 });

 test("a malformed id is a 404, not a 500", async () => {
  const res = await request(app).get("/api/orders/nope").set(auth(aliceToken));
  assert.equal(res.status, 404);
 });
});

// ---- Payment verification ----
describe("PUT /api/orders/:id/pay", () => {
 const newOrder = async (qty = 1) => {
  const res = await placeOrder(aliceToken, [{ product: mug._id.toString(), qty }]);
  assert.equal(res.status, 201);
  return res.body; // total for qty 1: 25.50 + 10 shipping + 2.55 tax = 38.05
 };
 const pay = (orderId, token, body) =>
  request(app).put(`/api/orders/${orderId}/pay`).set(auth(token)).send(body);

 test("refuses a PayPal order ID that PayPal does not know", async () => {
  const order = await newOrder();
  const res = await pay(order._id, aliceToken, {
   id: "FAKE-123",
   status: "COMPLETED",
   payer: { email_address: "x@example.com" },
  });
  assert.equal(res.status, 400);
  const saved = await Order.findById(order._id);
  assert.equal(saved.isPaid, false);
 });

 test("refuses a payment that is short of the order total", async () => {
  const order = await newOrder();
  assert.equal(order.totalPrice, 38.05);
  const id = paypalOrder("PP-SHORT", "38.04");
  const res = await pay(order._id, aliceToken, { id });
  assert.equal(res.status, 400);
  assert.match(res.body.message, /amount/);
 });

 test("refuses the wrong currency and an uncompleted PayPal order", async () => {
  const order = await newOrder();
  const eur = paypalOrder("PP-EUR", "38.05", { currency: "EUR" });
  assert.equal((await pay(order._id, aliceToken, { id: eur })).status, 400);
  const approved = paypalOrder("PP-APPROVED", "38.05", { status: "APPROVED" });
  assert.equal((await pay(order._id, aliceToken, { id: approved })).status, 400);
 });

 test("refuses payment by someone who does not own the order", async () => {
  const order = await newOrder();
  const id = paypalOrder("PP-BOB", "38.05");
  const res = await pay(order._id, bobToken, { id });
  assert.equal(res.status, 403);
  const asAdmin = await pay(order._id, adminToken, { id });
  assert.equal(asAdmin.status, 403);
 });

 test("marks paid after verification, lowers stock, and refuses reuse", async () => {
  const stockBefore = (await Product.findById(mug._id)).countInStock;
  const order = await newOrder(2); // 51 + 10 + 5.10 = 66.10
  const id = paypalOrder("PP-GOOD", "66.10");

  const res = await pay(order._id, aliceToken, { id });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.isPaid, true);
  assert.equal(res.body.paymentResult.id, "PP-GOOD");
  assert.equal(res.body.paymentResult.email_address, "buyer@example.com");

  const stockAfter = (await Product.findById(mug._id)).countInStock;
  assert.equal(stockAfter, stockBefore - 2);

  // Paying the same order again is refused.
  assert.equal((await pay(order._id, aliceToken, { id })).status, 400);

  // The same PayPal ID cannot pay a second order with the same total.
  const other = await newOrder(2);
  const reuse = await pay(other._id, aliceToken, { id });
  assert.equal(reuse.status, 400);
  assert.match(reuse.body.message, /already been used/);
  assert.equal((await Product.findById(mug._id)).countInStock, stockAfter);
 });

 test("requires a PayPal order ID", async () => {
  const order = await newOrder();
  assert.equal((await pay(order._id, aliceToken, {})).status, 400);
  assert.equal((await pay(order._id, aliceToken, { id: { $ne: null } })).status, 400);
 });
});

// ---- Upload ----
describe("POST /api/upload", () => {
 const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(32),
 ]);
 const upload = (token, buf, filename, contentType) => {
  const req = request(app).post("/api/upload");
  if (token) req.set(auth(token));
  return req.attach("image", buf, { filename, contentType });
 };

 test("refuses uploads without a login or without admin rights", async () => {
  assert.equal((await upload(null, PNG, "a.png", "image/png")).status, 401);
  assert.equal((await upload(aliceToken, PNG, "a.png", "image/png")).status, 403);
  assert.equal(fs.readdirSync(uploadTmp).length, 0);
 });

 test("admin can upload a png, saved with a proper name", async () => {
  const res = await upload(adminToken, PNG, "photo.png", "image/png");
  assert.equal(res.status, 200, res.text);
  assert.match(res.text, /^\/uploads\/image-\d+-[0-9a-f]+\.png$/);
  assert.ok(fs.existsSync(path.join(uploadTmp, path.basename(res.text))));
 });

 test("refuses other types, fake images and files over 5 MB", async () => {
  const gif = Buffer.from("GIF89a....");
  assert.equal((await upload(adminToken, gif, "a.gif", "image/gif")).status, 400);
  const text = Buffer.from("<script>alert(1)</script>");
  assert.equal((await upload(adminToken, text, "a.png", "image/png")).status, 400);
  const big = Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]);
  assert.equal((await upload(adminToken, big, "big.png", "image/png")).status, 413);
  // Only the earlier good upload remains.
  assert.equal(fs.readdirSync(uploadTmp).length, 1);
 });
});

// ---- Users ----
describe("users", () => {
 test("user list and user detail never include password hashes", async () => {
  const list = await request(app).get("/api/users").set(auth(adminToken));
  assert.equal(list.status, 200);
  assert.ok(list.body.length >= 3);
  assert.ok(list.body.every((u) => !("password" in u)));
  const one = await request(app).get(`/api/users/${alice._id}`).set(auth(adminToken));
  assert.equal(one.body.password, undefined);
 });

 test("admin can remove admin rights", async () => {
  const promoted = await User.create({
   name: "Temp",
   email: "temp@example.com",
   password: "temppass",
   isAdmin: true,
  });
  const res = await request(app)
   .put(`/api/users/${promoted._id}`)
   .set(auth(adminToken))
   .send({ isAdmin: false });
  assert.equal(res.status, 200);
  assert.equal(res.body.isAdmin, false);
  assert.equal((await User.findById(promoted._id)).isAdmin, false);
 });

 test("emails are stored in lower case and login ignores case", async () => {
  const reg = await request(app)
   .post("/api/users")
   .send({ name: "Carol", email: "  Carol@Example.COM ", password: "carolpass" });
  assert.equal(reg.status, 201);
  assert.equal(reg.body.email, "carol@example.com");
  assert.equal(reg.body.password, undefined);

  const login = await request(app)
   .post("/api/users/login")
   .send({ email: "CAROL@example.com", password: "carolpass" });
  assert.equal(login.status, 200);
  assert.ok(login.body.token);
 });

 test("profile update without a new password keeps the old one working", async () => {
  const token = generateToken(bob._id);
  const upd = await request(app)
   .put("/api/users/profile")
   .set(auth(token))
   .send({ name: "Robert" });
  assert.equal(upd.status, 200);
  const login = await request(app)
   .post("/api/users/login")
   .send({ email: "bob@example.com", password: "bobpass" });
  assert.equal(login.status, 200);
 });

 test("login refuses non-string credentials", async () => {
  const res = await request(app)
   .post("/api/users/login")
   .send({ email: { $gt: "" }, password: { $gt: "" } });
  assert.equal(res.status, 401);
 });

 test("login is rate-limited", async () => {
  let last;
  for (let i = 0; i < 12; i++) {
   last = await request(app)
    .post("/api/users/login")
    .send({ email: "nobody@example.com", password: "wrong" });
  }
  assert.equal(last.status, 429);
 });

 test("sets helmet security headers", async () => {
  const res = await request(app).get("/api/products");
  assert.ok(res.headers["content-security-policy"]);
  assert.equal(res.headers["x-content-type-options"], "nosniff");
 });
});

// ---- Products ----
describe("products", () => {
 test("search keyword is matched literally, not as a regex", async () => {
  const paren = await request(app).get("/api/products").query({ keyword: "(large" });
  assert.equal(paren.status, 200);
  assert.equal(paren.body.products.length, 1);

  const dotStar = await request(app).get("/api/products").query({ keyword: ".*" });
  assert.equal(dotStar.status, 200);
  assert.equal(dotStar.body.products.length, 0);
 });

 test("admin can delete a product", async () => {
  const p = await Product.create({
   user: admin._id,
   name: "Temp",
   image: "/x.jpg",
   brand: "B",
   category: "C",
   description: "D",
  });
  const res = await request(app).delete(`/api/products/${p._id}`).set(auth(adminToken));
  assert.equal(res.status, 200);
  assert.equal(await Product.findById(p._id), null);
 });
});

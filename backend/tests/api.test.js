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
const uploadTmp = fs.mkdtempSync(path.join(os.tmpdir(), "store-uploads-"));
const privateTmp = fs.mkdtempSync(path.join(os.tmpdir(), "store-private-"));
const ORIGIN = "https://shop.test";
Object.assign(process.env, {
 NODE_ENV: "test",
 JWT_SECRET: "test-secret",
 TAX_RATE: "0.1",
 FREE_SHIPPING_THRESHOLD: "100",
 SHIPPING_PRICE: "10",
 PAYPAL_CLIENT_ID: "test-client",
 PAYPAL_CLIENT_SECRET: "test-secret",
 // The E0/E1 tests price and charge in one currency; the money tests switch
 // to AED/USD through the settings API.
 DISPLAY_CURRENCY: "USD",
 PAYPAL_CURRENCY: "USD",
 ALLOWED_ORIGINS: ORIGIN,
 UPLOAD_DIR: uploadTmp,
 PRIVATE_UPLOAD_DIR: privateTmp,
 TELEGRAM_BOT_TOKEN: "test-bot",
 TELEGRAM_CHAT_ID: "42",
});

const { default: createApp } = await import("../app.js");
const { default: generateToken } = await import("../utils/generateToken.js");
const { default: User } = await import("../models/userModel.js");
const { default: Product } = await import("../models/productModel.js");
const { default: Order } = await import("../models/orderModel.js");
const { default: DownloadLog } = await import("../models/downloadLogModel.js");
const { signDownloadToken } = await import("../utils/downloadToken.js");
const { clearStoreSettingsCache } = await import("../services/storeSettings.js");

// Every request that changes something must carry an allowed Origin. A fresh
// agent per call, so no cookie carries over between requests.
const api = () => request.agent(app).set("Origin", ORIGIN);

// ---- Fake PayPal API ----
// Orders are created by our server, "approved" by the test (standing in for
// the buyer in the PayPal popup), then captured by our server.
const telegram = []; // messages the Telegram mock received
const paypal = {
 orders: new Map(),
 created: 0,
 captureCalls: 0,
 declineNextCapture: false,
};
const readJson = (req) =>
 new Promise((resolve) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => resolve(raw ? JSON.parse(raw) : {}));
 });
const paypalServer = http.createServer(async (req, res) => {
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
 if (req.method === "POST" && req.url === "/bottest-bot/sendMessage") {
  telegram.push(await readJson(req));
  return send(200, { ok: true });
 }
 if (req.headers.authorization !== "Bearer fake-token") return send(401, {});

 if (req.method === "POST" && req.url === "/v2/checkout/orders") {
  const body = await readJson(req);
  const id = `PP-${++paypal.created}`;
  paypal.orders.set(id, {
   id,
   intent: body.intent,
   status: "CREATED",
   purchase_units: body.purchase_units,
  });
  return send(201, { id, status: "CREATED" });
 }
 const get = req.url.match(/^\/v2\/checkout\/orders\/([^/]+)$/);
 if (req.method === "GET" && get) {
  const order = paypal.orders.get(decodeURIComponent(get[1]));
  return order ? send(200, order) : send(404, { name: "RESOURCE_NOT_FOUND" });
 }
 const cap = req.url.match(/^\/v2\/checkout\/orders\/([^/]+)\/capture$/);
 if (req.method === "POST" && cap) {
  paypal.captureCalls++;
  const order = paypal.orders.get(decodeURIComponent(cap[1]));
  if (!order) return send(404, { name: "RESOURCE_NOT_FOUND" });
  const unprocessable = (issue) =>
   send(422, { name: "UNPROCESSABLE_ENTITY", details: [{ issue }] });
  if (paypal.declineNextCapture) {
   paypal.declineNextCapture = false;
   return unprocessable("INSTRUMENT_DECLINED");
  }
  if (order.status !== "APPROVED") return unprocessable("ORDER_NOT_APPROVED");
  order.status = "COMPLETED";
  const unit = order.purchase_units[0];
  return send(201, {
   id: order.id,
   status: "COMPLETED",
   payer: { email_address: "buyer@example.com" },
   purchase_units: [
    {
     reference_id: unit.reference_id,
     payments: {
      captures: [
       {
        id: `CAP-${order.id}`,
        status: "COMPLETED",
        amount: unit.amount,
        update_time: "2026-12-13T00:00:00Z",
       },
      ],
     },
    },
   ],
  });
 }
 send(404, {});
});

// The buyer approves in the PayPal popup. `amount` simulates an order that
// was changed on PayPal's side after we created it.
const approve = (id, amount) => {
 const order = paypal.orders.get(id);
 assert.ok(order, `no PayPal order ${id}`);
 order.status = "APPROVED";
 if (amount) order.purchase_units[0].amount = amount;
};

// ---- Fixtures ----
let mongo;
let app;
let admin, alice, bob;
let adminToken, aliceToken, bobToken;
let mug, lamp;

// Logins travel only in the httpOnly "jwt" cookie.
const auth = (token) => ({ Cookie: `jwt=${token}` });

// The Set-Cookie header for the auth cookie, if any.
const authCookie = (res) =>
 (res.headers["set-cookie"] ?? []).find((c) => c.startsWith("jwt="));

const shippingAddress = {
 address: "1 Main St",
 city: "Townsville",
 postalCode: "12345",
 country: "US",
};

const placeOrder = (token, orderItems, extra = {}) =>
 api()
  .post("/api/orders")
  .set(auth(token))
  .send({ orderItems, shippingAddress, paymentMethod: "PayPal", ...extra });

before(async () => {
 mongo = await MongoMemoryServer.create();
 await mongoose.connect(mongo.getUri());
 await Promise.all([User.init(), Product.init(), Order.init()]);

 await new Promise((resolve) => paypalServer.listen(0, "127.0.0.1", resolve));
 process.env.PAYPAL_API_URL = `http://127.0.0.1:${paypalServer.address().port}`;
 process.env.TELEGRAM_API_URL = process.env.PAYPAL_API_URL;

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
 fs.rmSync(privateTmp, { recursive: true, force: true });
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
  const res = await api().post("/api/orders").send({});
  assert.equal(res.status, 401);
 });
});

// ---- Orders: who can see them ----
describe("GET /api/orders/:id", () => {
 test("owner and admin can read the order; another user cannot", async () => {
  const { body: order } = await placeOrder(aliceToken, [
   { product: mug._id.toString(), qty: 1 },
  ]);

  const asOwner = await api().get(`/api/orders/${order._id}`).set(auth(aliceToken));
  assert.equal(asOwner.status, 200);

  const asAdmin = await api().get(`/api/orders/${order._id}`).set(auth(adminToken));
  assert.equal(asAdmin.status, 200);

  const asBob = await api().get(`/api/orders/${order._id}`).set(auth(bobToken));
  assert.equal(asBob.status, 403);
  assert.equal(asBob.body.shippingAddress, undefined);
 });

 test("a malformed id is a 404, not a 500", async () => {
  const res = await api().get("/api/orders/nope").set(auth(aliceToken));
  assert.equal(res.status, 404);
 });
});

// ---- Quote ----
describe("POST /api/orders/quote", () => {
 const quote = (orderItems) =>
  api().post("/api/orders/quote").send({ orderItems });

 test("gives the same totals as order creation, from database prices", async () => {
  const items = [
   { product: mug._id.toString(), qty: 2, price: 0.01 },
   { product: lamp._id.toString(), qty: 1, price: 0.01 },
  ];
  const q = await quote(items); // no login needed: the cart page uses it
  assert.equal(q.status, 200, JSON.stringify(q.body));
  // 51 + 120 = 171 items, free shipping, 10% tax = 17.10
  assert.equal(q.body.itemsPrice, 171);
  assert.equal(q.body.shippingPrice, 0);
  assert.equal(q.body.taxPrice, 17.1);
  assert.equal(q.body.totalPrice, 188.1);
  assert.equal(q.body.currency, "USD");
  assert.deepEqual(
   q.body.orderItems.map((l) => [l.name, l.price, l.qty, l.lineTotal]),
   [
    ["Mug (large)", 25.5, 2, 51],
    ["Lamp", 120, 1, 120],
   ]
  );

  const order = await placeOrder(aliceToken, items);
  assert.equal(order.status, 201);
  for (const k of ["itemsPrice", "shippingPrice", "taxPrice", "totalPrice"]) {
   assert.equal(order.body[k], q.body[k], k);
  }
  // Order lines carry a server-side line total too.
  assert.deepEqual(order.body.orderItems.map((l) => l.lineTotal), [51, 120]);
 });

 test("charges shipping under the threshold and merges duplicate lines", async () => {
  const id = mug._id.toString();
  const q = await quote([
   { product: id, qty: 1 },
   { product: id, qty: 1 },
  ]);
  assert.equal(q.status, 200);
  assert.equal(q.body.orderItems.length, 1);
  assert.equal(q.body.orderItems[0].qty, 2);
  assert.equal(q.body.shippingPrice, 10);
  assert.equal(q.body.totalPrice, 66.1);
 });

 test("refuses the same bad input as order creation", async () => {
  const cases = [
   undefined,
   [],
   [{ product: new mongoose.Types.ObjectId().toString(), qty: 1 }],
   [{ product: { $gt: "" }, qty: 1 }],
   [{ product: mug._id.toString(), qty: 0 }],
   [{ product: mug._id.toString(), qty: 1.5 }],
   [{ product: mug._id.toString(), qty: 99 }],
  ];
  for (const items of cases) {
   const res = await quote(items);
   assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(items)}`);
  }
 });
});

// ---- PayPal: server creates and captures ----
describe("PayPal checkout", () => {
 const newOrder = async (token, items) => {
  const res = await placeOrder(token, items);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body;
 };
 const startPayPal = (orderId, token) =>
  api().post(`/api/orders/${orderId}/paypal`).set(auth(token)).send({});
 const capture = (orderId, token, body = {}) =>
  api()
   .post(`/api/orders/${orderId}/paypal/capture`)
   .set(auth(token))
   .send(body);
 const stockOf = async (p) => (await Product.findById(p._id)).countInStock;
 const setStock = (p, n) => Product.updateOne({ _id: p._id }, { countInStock: n });

 test("creates the PayPal order from the stored total, captures, takes stock once", async () => {
  await setStock(mug, 5);
  const order = await newOrder(aliceToken, [{ product: mug._id.toString(), qty: 2 }]);
  assert.equal(order.totalPrice, 66.1); // 51 + 10 shipping + 5.10 tax

  const start = await startPayPal(order._id, aliceToken);
  assert.equal(start.status, 201, JSON.stringify(start.body));
  const pp = paypal.orders.get(start.body.id);
  assert.equal(pp.intent, "CAPTURE");
  assert.deepEqual(pp.purchase_units[0].amount, { currency_code: "USD", value: "66.10" });
  assert.equal(pp.purchase_units[0].custom_id, order._id);

  approve(start.body.id);
  const calls = paypal.captureCalls;
  const res = await capture(order._id, aliceToken, { paypalOrderId: start.body.id });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.isPaid, true);
  assert.equal(res.body.paymentResult.id, start.body.id);
  assert.equal(res.body.paymentResult.status, "COMPLETED");
  assert.equal(res.body.paymentResult.email_address, "buyer@example.com");
  assert.equal(res.body.captureStartedAt, undefined);
  assert.equal(paypal.captureCalls, calls + 1);
  assert.equal(await stockOf(mug), 3);

  // A second capture is refused before PayPal is asked again.
  const again = await capture(order._id, aliceToken);
  assert.equal(again.status, 400);
  assert.equal(paypal.captureCalls, calls + 1);
  assert.equal(await stockOf(mug), 3);
  assert.equal((await startPayPal(order._id, aliceToken)).status, 400);
 });

 test("stock gone after approval: refused with 409 and PayPal capture is never called", async () => {
  await setStock(mug, 5);
  await setStock(lamp, 2);
  const order = await newOrder(aliceToken, [
   { product: mug._id.toString(), qty: 1 },
   { product: lamp._id.toString(), qty: 2 },
  ]);
  const start = await startPayPal(order._id, aliceToken);
  assert.equal(start.status, 201);
  approve(start.body.id);

  await setStock(lamp, 1); // someone else bought a lamp meanwhile
  const calls = paypal.captureCalls;
  const res = await capture(order._id, aliceToken);
  assert.equal(res.status, 409, JSON.stringify(res.body));
  assert.match(res.body.message, /Lamp is no longer in stock/);
  assert.match(res.body.message, /not been charged/);
  assert.equal(paypal.captureCalls, calls, "PayPal capture must not be called");
  assert.equal(paypal.orders.get(start.body.id).status, "APPROVED");

  const saved = await Order.findById(order._id);
  assert.equal(saved.isPaid, false);
  assert.equal(saved.captureStartedAt, undefined);
  // The mug taken for the first line is put back.
  assert.equal(await stockOf(mug), 5);
  assert.equal(await stockOf(lamp), 1);

  // Starting a fresh PayPal payment is refused up front too.
  assert.equal((await startPayPal(order._id, aliceToken)).status, 409);
  await setStock(lamp, 2);
 });

 test("only the owner can start or capture a payment", async () => {
  await setStock(mug, 5);
  const order = await newOrder(aliceToken, [{ product: mug._id.toString(), qty: 1 }]);
  assert.equal((await startPayPal(order._id, bobToken)).status, 403);
  assert.equal((await startPayPal(order._id, adminToken)).status, 403);
  assert.equal((await api().post(`/api/orders/${order._id}/paypal`)).status, 401);

  const start = await startPayPal(order._id, aliceToken);
  approve(start.body.id);
  const calls = paypal.captureCalls;
  assert.equal((await capture(order._id, bobToken)).status, 403);
  assert.equal((await capture(order._id, adminToken)).status, 403);
  assert.equal(paypal.captureCalls, calls);
  assert.equal((await Order.findById(order._id)).isPaid, false);
 });

 test("refuses when the approved amount or currency differs, before capture", async () => {
  await setStock(mug, 5);
  const order = await newOrder(aliceToken, [{ product: mug._id.toString(), qty: 1 }]);
  assert.equal(order.totalPrice, 38.05);
  const calls = paypal.captureCalls;

  const short = await startPayPal(order._id, aliceToken);
  approve(short.body.id, { currency_code: "USD", value: "1.00" });
  const r1 = await capture(order._id, aliceToken);
  assert.equal(r1.status, 400);
  assert.match(r1.body.message, /amount/);

  const eur = await startPayPal(order._id, aliceToken);
  approve(eur.body.id, { currency_code: "EUR", value: "38.05" });
  const r2 = await capture(order._id, aliceToken);
  assert.equal(r2.status, 400);
  assert.match(r2.body.message, /currency/);

  // Not approved yet.
  await startPayPal(order._id, aliceToken);
  const r3 = await capture(order._id, aliceToken);
  assert.equal(r3.status, 400);
  assert.match(r3.body.message, /not approved/);

  assert.equal(paypal.captureCalls, calls);
  assert.equal(await stockOf(mug), 5, "stock is put back after each refusal");
  assert.equal((await Order.findById(order._id)).isPaid, false);
 });

 test("a PayPal order ID pays only one order", async () => {
  await setStock(mug, 5);
  const a = await newOrder(aliceToken, [{ product: mug._id.toString(), qty: 1 }]);
  const b = await newOrder(aliceToken, [{ product: mug._id.toString(), qty: 1 }]);
  const startA = await startPayPal(a._id, aliceToken);
  approve(startA.body.id);
  assert.equal((await capture(a._id, aliceToken)).status, 200);

  // Sending another order's PayPal ID is refused.
  await startPayPal(b._id, aliceToken);
  const wrong = await capture(b._id, aliceToken, { paypalOrderId: startA.body.id });
  assert.equal(wrong.status, 400);

  // Even if B were somehow tied to A's PayPal order, it is refused unpaid.
  await Order.updateOne({ _id: b._id }, { paypalOrderId: startA.body.id });
  const calls = paypal.captureCalls;
  const reuse = await capture(b._id, aliceToken);
  assert.equal(reuse.status, 400);
  assert.match(reuse.body.message, /already been used/);
  assert.equal(paypal.captureCalls, calls);
  assert.equal((await Order.findById(b._id)).isPaid, false);
 });

 test("two captures at once: one succeeds, stock is taken once", async () => {
  await setStock(mug, 5);
  const order = await newOrder(aliceToken, [{ product: mug._id.toString(), qty: 2 }]);
  const start = await startPayPal(order._id, aliceToken);
  approve(start.body.id);
  const results = await Promise.all([
   capture(order._id, aliceToken),
   capture(order._id, aliceToken),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 400]);
  assert.equal(await stockOf(mug), 3);
 });

 test("a declined card releases stock and can be retried", async () => {
  await setStock(mug, 5);
  const order = await newOrder(aliceToken, [{ product: mug._id.toString(), qty: 1 }]);
  const start = await startPayPal(order._id, aliceToken);
  approve(start.body.id);
  paypal.declineNextCapture = true;
  const declined = await capture(order._id, aliceToken);
  assert.equal(declined.status, 422);
  assert.equal(declined.body.issue, "INSTRUMENT_DECLINED");
  assert.equal(await stockOf(mug), 5);
  const saved = await Order.findById(order._id);
  assert.equal(saved.isPaid, false);
  assert.equal(saved.captureStartedAt, undefined);

  const retry = await capture(order._id, aliceToken);
  assert.equal(retry.status, 200);
  assert.equal(await stockOf(mug), 4);
 });

 test("capture before starting a PayPal payment is refused", async () => {
  const order = await newOrder(aliceToken, [{ product: mug._id.toString(), qty: 1 }]);
  const res = await capture(order._id, aliceToken);
  assert.equal(res.status, 400);
 });

 test("the old browser-reported pay route refuses", async () => {
  const order = await newOrder(aliceToken, [{ product: mug._id.toString(), qty: 1 }]);
  const res = await api()
   .put(`/api/orders/${order._id}/pay`)
   .set(auth(aliceToken))
   .send({ id: "PP-1", status: "COMPLETED" });
  assert.equal(res.status, 410);
  assert.equal((await Order.findById(order._id)).isPaid, false);
 });

 test("the browser gets the public client ID, never the secret", async () => {
  const res = await api().get("/api/config/paypal");
  assert.deepEqual(res.body, { clientId: "test-client", currency: "USD" });
 });
});

// ---- Login cookie ----
describe("login cookie", () => {
 test("login sets an httpOnly SameSite=Lax cookie and returns no token", async () => {
  const res = await api()
   .post("/api/users/login")
   .send({ email: "alice@example.com", password: "alicepass" });
  assert.equal(res.status, 200);
  assert.equal(res.body.token, undefined);
  assert.equal(res.body.email, "alice@example.com");
  const cookie = authCookie(res);
  assert.ok(cookie, "sets the jwt cookie");
  assert.match(cookie, /; HttpOnly/);
  assert.match(cookie, /; SameSite=Lax/);
  assert.match(cookie, /; Path=\//);
  assert.match(cookie, /; Max-Age=2592000/);
  assert.doesNotMatch(cookie, /; Secure/); // not production
 });

 test("the cookie is Secure in production", async () => {
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
   const res = await api()
    .post("/api/users/login")
    .send({ email: "alice@example.com", password: "alicepass" });
   assert.equal(res.status, 200);
   assert.match(authCookie(res), /; Secure/);
  } finally {
   process.env.NODE_ENV = before;
  }
 });

 test("the cookie logs in, session reports the user, logout clears it", async () => {
  const agent = request.agent(app).set("Origin", ORIGIN);
  const none = await agent.get("/api/users/session");
  assert.equal(none.status, 200);
  assert.deepEqual(none.body, { user: null });

  const reg = await agent
   .post("/api/users")
   .send({ name: "Dee", email: "dee@example.com", password: "deespass" });
  assert.equal(reg.status, 201);
  assert.equal(reg.body.token, undefined);
  assert.ok(authCookie(reg), "register sets the cookie");

  const session = await agent.get("/api/users/session");
  assert.equal(session.body.user.email, "dee@example.com");
  assert.equal(session.body.user.isAdmin, false);
  assert.equal((await agent.get("/api/users/profile")).status, 200);

  const upd = await agent.put("/api/users/profile").send({ name: "Deirdre" });
  assert.equal(upd.status, 200);
  assert.equal(upd.body.token, undefined);
  assert.ok(authCookie(upd), "profile update refreshes the cookie");

  const out = await agent.post("/api/users/logout");
  assert.equal(out.status, 200);
  const cleared = authCookie(out);
  assert.match(cleared, /^jwt=;/);
  assert.match(cleared, /Expires=Thu, 01 Jan 1970/);
  assert.match(cleared, /; HttpOnly/);

  assert.equal((await agent.get("/api/users/profile")).status, 401);
  assert.deepEqual((await agent.get("/api/users/session")).body, { user: null });
 });

 test("protect reads the cookie only: bearer headers and bad cookies are refused", async () => {
  const bearer = await api()
   .get("/api/users/profile")
   .set("Authorization", `Bearer ${aliceToken}`);
  assert.equal(bearer.status, 401);

  const forged = await api()
   .get("/api/users/profile")
   .set("Cookie", "jwt=not-a-token");
  assert.equal(forged.status, 401);
  const session = await api()
   .get("/api/users/session")
   .set("Cookie", "jwt=not-a-token");
  assert.deepEqual(session.body, { user: null });

  assert.equal((await api().post("/api/users/logout")).status, 200);
 });
});

// ---- Upload ----
describe("POST /api/upload", () => {
 const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(32),
 ]);
 const upload = (token, buf, filename, contentType) => {
  const req = api().post("/api/upload");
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
  const list = await api().get("/api/users").set(auth(adminToken));
  assert.equal(list.status, 200);
  assert.ok(list.body.length >= 3);
  assert.ok(list.body.every((u) => !("password" in u)));
  const one = await api().get(`/api/users/${alice._id}`).set(auth(adminToken));
  assert.equal(one.body.password, undefined);
 });

 test("admin can remove admin rights", async () => {
  const promoted = await User.create({
   name: "Temp",
   email: "temp@example.com",
   password: "temppass",
   isAdmin: true,
  });
  const res = await api()
   .put(`/api/users/${promoted._id}`)
   .set(auth(adminToken))
   .send({ isAdmin: false });
  assert.equal(res.status, 200);
  assert.equal(res.body.isAdmin, false);
  assert.equal((await User.findById(promoted._id)).isAdmin, false);
 });

 test("emails are stored in lower case and login ignores case", async () => {
  const reg = await api()
   .post("/api/users")
   .send({ name: "Carol", email: "  Carol@Example.COM ", password: "carolpass" });
  assert.equal(reg.status, 201);
  assert.equal(reg.body.email, "carol@example.com");
  assert.equal(reg.body.password, undefined);

  const login = await api()
   .post("/api/users/login")
   .send({ email: "CAROL@example.com", password: "carolpass" });
  assert.equal(login.status, 200);
  assert.ok(authCookie(login));
 });

 test("profile update without a new password keeps the old one working", async () => {
  const token = generateToken(bob._id);
  const upd = await api()
   .put("/api/users/profile")
   .set(auth(token))
   .send({ name: "Robert" });
  assert.equal(upd.status, 200);
  const login = await api()
   .post("/api/users/login")
   .send({ email: "bob@example.com", password: "bobpass" });
  assert.equal(login.status, 200);
 });

 test("login refuses non-string credentials", async () => {
  const res = await api()
   .post("/api/users/login")
   .send({ email: { $gt: "" }, password: { $gt: "" } });
  assert.equal(res.status, 401);
 });

 test("login is rate-limited", async () => {
  let last;
  for (let i = 0; i < 12; i++) {
   last = await api()
    .post("/api/users/login")
    .send({ email: "nobody@example.com", password: "wrong" });
  }
  assert.equal(last.status, 429);
 });

 test("sets helmet security headers", async () => {
  const res = await api().get("/api/products");
  assert.ok(res.headers["content-security-policy"]);
  assert.equal(res.headers["x-content-type-options"], "nosniff");
 });
});

// ---- Products ----
describe("products", () => {
 test("search keyword is matched literally, not as a regex", async () => {
  const paren = await api().get("/api/products").query({ keyword: "(large" });
  assert.equal(paren.status, 200);
  assert.equal(paren.body.products.length, 1);

  const dotStar = await api().get("/api/products").query({ keyword: ".*" });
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
  const res = await api().delete(`/api/products/${p._id}`).set(auth(adminToken));
  assert.equal(res.status, 200);
  assert.equal(await Product.findById(p._id), null);
 });
});

// =====================================================================
// E2a: a settings-driven store
// =====================================================================

const contact = { name: "Alice A", email: "alice@example.com", whatsapp: "+971501234567" };

// ---- Origin check ----
describe("origin check", () => {
 const quoteBody = () => ({ orderItems: [{ product: mug._id.toString(), qty: 1 }] });

 test("refuses requests that change something from other origins, or none", async () => {
  const none = await request(app).post("/api/orders/quote").send(quoteBody());
  assert.equal(none.status, 403);
  for (const origin of ["https://evil.offeet.shop", "https://shop.test.evil.com", "null", "http://shop.test"]) {
   const res = await request(app).post("/api/orders/quote").set("Origin", origin).send(quoteBody());
   assert.equal(res.status, 403, origin);
  }
  // Login too: refused before the password is even checked.
  const login = await request(app)
   .post("/api/users/login")
   .set("Origin", "https://client.offeet.shop")
   .send({ email: "alice@example.com", password: "alicepass" });
  assert.equal(login.status, 403);
  assert.equal(login.headers["set-cookie"], undefined);
  // An order with Alice's cookie from another origin.
  const order = await request(app)
   .post("/api/orders")
   .set("Origin", "https://evil.offeet.shop")
   .set(auth(aliceToken))
   .send({ orderItems: [{ product: mug._id.toString(), qty: 1 }], paymentMethod: "PayPal", shippingAddress });
  assert.equal(order.status, 403);
 });

 test("accepts allowed origins (or Referer when Origin is missing), and all reads", async () => {
  assert.equal((await api().post("/api/orders/quote").send(quoteBody())).status, 200);
  const viaReferer = await request(app)
   .post("/api/orders/quote")
   .set("Referer", `${ORIGIN}/cart`)
   .send(quoteBody());
  assert.equal(viaReferer.status, 200);
  assert.equal((await request(app).get("/api/products")).status, 200);
 });
});

// ---- Settings ----
describe("store settings", () => {
 test("public settings come from .env defaults and never list allowed origins", async () => {
  const res = await request(app).get("/api/settings");
  assert.equal(res.status, 200);
  assert.equal(res.body.storeName, "My Store");
  assert.equal(res.body.displayCurrency, "USD");
  assert.equal(res.body.allowedOrigins, undefined);
 });

 test("PayPal is offered only once its keys are set, and the admin sees whether they are", async () => {
  const keep = process.env.PAYPAL_CLIENT_SECRET;
  try {
   delete process.env.PAYPAL_CLIENT_SECRET;
   clearStoreSettingsCache();
   assert.equal((await request(app).get("/api/settings")).body.paymentMethods.paypal, false);
   assert.equal((await api().get("/api/settings/admin").set(auth(adminToken))).body.paypalConfigured, false);
  } finally {
   process.env.PAYPAL_CLIENT_SECRET = keep;
   clearStoreSettingsCache();
  }
  assert.equal((await request(app).get("/api/settings")).body.paymentMethods.paypal, true);
  assert.equal((await api().get("/api/settings/admin").set(auth(adminToken))).body.paypalConfigured, true);
 });

 test("only admins can read or change them, and bad values are refused", async () => {
  assert.equal((await api().get("/api/settings/admin").set(auth(aliceToken))).status, 403);
  assert.equal((await api().put("/api/settings/admin").set(auth(aliceToken)).send({ storeName: "X" })).status, 403);
  const bad = [
   { colors: { primary: "red;}body{display:none" } },
   { chargeCurrency: "AED" }, // PayPal cannot take AED
   { displayCurrency: "EUR", chargeCurrency: "EUR", exchangeRate: 3 },
   { paymentMethods: { paypal: false, manual: false } },
   { contact: { instagram: "javascript:alert(1)" } },
   { allowedOrigins: ["https://other.example"] }, // would lock the admin out
   { storeName: "" },
   { hero: { title: "x".repeat(81) } },
  ];
  for (const body of bad) {
   const res = await api().put("/api/settings/admin").set(auth(adminToken)).send(body);
   assert.equal(res.status, 400, JSON.stringify(body));
  }
 });

 test("changing settings changes the store name and currency everywhere", async () => {
  const res = await api()
   .put("/api/settings/admin")
   .set(auth(adminToken))
   .send({ storeName: "Client Co", displayCurrency: "EUR", chargeCurrency: "EUR", exchangeRate: 1 });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  try {
   const pub = await request(app).get("/api/settings");
   assert.equal(pub.body.storeName, "Client Co");
   assert.equal(pub.body.displayCurrency, "EUR");
   const q = await api().post("/api/orders/quote").send({ orderItems: [{ product: mug._id.toString(), qty: 1 }] });
   assert.equal(q.body.currency, "EUR");
   assert.deepEqual(q.body.charge, { currency: "EUR", rate: 1, amount: q.body.totalPrice });
   assert.equal((await request(app).get("/api/config/paypal")).body.currency, "EUR");
  } finally {
   await api()
    .put("/api/settings/admin")
    .set(auth(adminToken))
    .send({ storeName: "My Store", displayCurrency: "USD", chargeCurrency: "USD", exchangeRate: 1 });
  }
  assert.equal((await request(app).get("/api/settings")).body.storeName, "My Store");
 });
});

describe("home page headline", () => {
 test("an admin can set it and anyone sees it; empty clears it", async () => {
  const hero = { title: "Shop the world.", highlight: "Delivered to your door.", text: "Prices in KES." };
  const res = await api().put("/api/settings/admin").set(auth(adminToken)).send({ hero });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  try {
   assert.deepEqual((await request(app).get("/api/settings")).body.hero, hero);
  } finally {
   await api().put("/api/settings/admin").set(auth(adminToken)).send({ hero: { title: "", highlight: "", text: "" } });
  }
  assert.deepEqual((await request(app).get("/api/settings")).body.hero, { title: "", highlight: "", text: "" });
 });
});

// ---- Money: AED shown, USD charged ----
describe("display and charge currencies", () => {
 const setCurrencies = (body) => api().put("/api/settings/admin").set(auth(adminToken)).send(body);

 test("the quote converts AED to USD in cents, and PayPal is asked for exactly that", async () => {
  await Product.updateOne({ _id: mug._id }, { countInStock: 5 });
  await setCurrencies({ displayCurrency: "AED", chargeCurrency: "USD", exchangeRate: 3.6725 });
  try {
   const q = await api().post("/api/orders/quote").send({ orderItems: [{ product: mug._id.toString(), qty: 2 }] });
   assert.equal(q.status, 200);
   // 51.00 + 10.00 shipping + 5.10 tax = AED 66.10; 6610 / 3.6725 = 1799.86 -> USD 18.00
   assert.equal(q.body.currency, "AED");
   assert.equal(q.body.totalPrice, 66.1);
   assert.deepEqual(q.body.charge, { currency: "USD", rate: 3.6725, amount: 18 });

   const one = await api().post("/api/orders/quote").send({ orderItems: [{ product: mug._id.toString(), qty: 1 }] });
   // 25.50 + 10 + 2.55 = AED 38.05; 3805 / 3.6725 = 1036.08 -> USD 10.36
   assert.equal(one.body.charge.amount, 10.36);

   const order = await placeOrder(aliceToken, [{ product: mug._id.toString(), qty: 2 }]);
   assert.equal(order.status, 201);
   assert.equal(order.body.currency, "AED");
   assert.equal(order.body.chargeCurrency, "USD");
   assert.equal(order.body.exchangeRate, 3.6725);
   assert.equal(order.body.chargeTotal, 18);

   const start = await api().post(`/api/orders/${order.body._id}/paypal`).set(auth(aliceToken));
   assert.equal(start.status, 201);
   assert.deepEqual(paypal.orders.get(start.body.id).purchase_units[0].amount, {
    currency_code: "USD",
    value: "18.00",
   });

   // A later rate change does not change an order already placed.
   await setCurrencies({ exchangeRate: 4 });
   approve(start.body.id);
   const paid = await api().post(`/api/orders/${order.body._id}/paypal/capture`).set(auth(aliceToken));
   assert.equal(paid.status, 200, JSON.stringify(paid.body));
   assert.equal(paid.body.chargeTotal, 18);
  } finally {
   await setCurrencies({ displayCurrency: "USD", chargeCurrency: "USD", exchangeRate: 1 });
  }
 });
});

// ---- Product types, drafts, manual payment, downloads, reviews ----
describe("product types and manual payment", () => {
 let ebook, logo, bracelet, draft;
 const DIGITAL_NAME = "file-1-0123456789ab.pdf";
 const DIGITAL_BODY = "%PDF-1.4 test ebook";

 before(async () => {
  fs.writeFileSync(path.join(privateTmp, DIGITAL_NAME), DIGITAL_BODY);
  const base = { user: admin._id, image: "/images/x.jpg", brand: "B", category: "C", description: "D" };
  [ebook, logo, bracelet, draft] = await Product.create([
   { ...base, name: "Ebook", price: 20, type: "digital", digitalFile: { storedName: DIGITAL_NAME, originalName: "ebook.pdf", size: DIGITAL_BODY.length } },
   { ...base, name: "Logo design", price: 249, type: "service", serviceNote: "We will WhatsApp you within a day." },
   { ...base, name: "Bracelet", price: 50, type: "external", externalUrl: "https://www.etsy.com/listing/1", externalLabel: "Etsy" },
   { ...base, name: "Secret draft", price: 10, countInStock: 5, isPublished: false },
  ]);
 });

 const order = (token, items, extra = {}) =>
  api().post("/api/orders").set(auth(token)).send({ orderItems: items, paymentMethod: "Manual", contact, ...extra });
 const markPaid = (id, token, note = "Transfer ref 123") =>
  api().post(`/api/orders/${id}/mark-paid`).set(auth(token)).send({ note });
 const linkFor = (orderId, itemId, token) =>
  api().post(`/api/orders/${orderId}/items/${itemId}/download`).set(auth(token));

 test("drafts are hidden from shoppers, visible to admins, and cannot be bought", async () => {
  const list = await request(app).get("/api/products");
  assert.ok(!list.body.products.some((p) => p.name === "Secret draft"));
  assert.equal((await request(app).get(`/api/products/${draft._id}`)).status, 404);
  const asAdmin = await request(app).get("/api/products").query({ drafts: "1" }).set(auth(adminToken));
  assert.ok(asAdmin.body.products.some((p) => p.name === "Secret draft"));
  const aliceTries = await request(app).get("/api/products").query({ drafts: "1" }).set(auth(aliceToken));
  assert.ok(!aliceTries.body.products.some((p) => p.name === "Secret draft"));
  assert.equal((await request(app).get(`/api/products/${draft._id}`).set(auth(adminToken))).status, 200);
  const q = await api().post("/api/orders/quote").send({ orderItems: [{ product: draft._id.toString(), qty: 1 }] });
  assert.equal(q.status, 400);
 });

 test("external products cannot be bought here; digital is one per order; files stay private", async () => {
  const ext = await api().post("/api/orders/quote").send({ orderItems: [{ product: bracelet._id.toString(), qty: 1 }] });
  assert.equal(ext.status, 400);
  assert.match(ext.body.message, /Etsy/);
  const two = await api().post("/api/orders/quote").send({ orderItems: [{ product: ebook._id.toString(), qty: 2 }] });
  assert.equal(two.status, 400);
  const detail = await request(app).get(`/api/products/${ebook._id}`);
  assert.deepEqual(detail.body.digitalFile, { originalName: "ebook.pdf", size: DIGITAL_BODY.length });
  assert.equal((await request(app).get(`/private/${DIGITAL_NAME}`)).status, 404);
  assert.equal((await request(app).get(`/uploads/${DIGITAL_NAME}`)).status, 404);
 });

 test("no shipping without physical items: contact details are asked for instead", async () => {
  const q = await api().post("/api/orders/quote").send({ orderItems: [{ product: logo._id.toString(), qty: 1 }] });
  assert.equal(q.body.requiresShipping, false);
  assert.equal(q.body.shippingPrice, 0); // 249 is over the threshold anyway; see next line
  const cheap = await api().post("/api/orders/quote").send({ orderItems: [{ product: ebook._id.toString(), qty: 1 }] });
  assert.equal(cheap.body.shippingPrice, 0); // 20 is under the threshold, but nothing ships
  assert.equal(cheap.body.totalPrice, 22); // 20 + 10% tax

  const noContact = await order(aliceToken, [{ product: logo._id.toString(), qty: 1 }], { contact: undefined });
  assert.equal(noContact.status, 400);
  const badPhone = await order(aliceToken, [{ product: logo._id.toString(), qty: 1 }], { contact: { ...contact, whatsapp: "call me" } });
  assert.equal(badPhone.status, 400);
  const ok = await order(aliceToken, [{ product: logo._id.toString(), qty: 1 }]);
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.equal(ok.body.requiresShipping, false);
  assert.deepEqual(ok.body.contact, contact);

  // Physical items still need an address.
  const physical = await order(aliceToken, [{ product: mug._id.toString(), qty: 1 }]);
  assert.equal(physical.status, 400);
  assert.match(physical.body.message, /shipping address/);
 });

 test("a manual order is marked paid only by an admin, with a note, and alerts Telegram", async () => {
  const sent = telegram.length;
  const { body: o } = await order(aliceToken, [{ product: logo._id.toString(), qty: 1 }]);
  assert.match(telegram.at(-1)?.text ?? "", /New order/);
  assert.equal(telegram.at(-1).chat_id, "42");

  assert.equal((await markPaid(o._id, aliceToken)).status, 403);
  assert.equal((await markPaid(o._id, bobToken)).status, 403);
  assert.equal((await markPaid(o._id, adminToken, "")).status, 400);
  // PayPal routes refuse a manual order.
  assert.equal((await api().post(`/api/orders/${o._id}/paypal`).set(auth(aliceToken))).status, 400);

  const before = await api().get(`/api/orders/${o._id}`).set(auth(aliceToken));
  assert.equal(before.body.afterPayment, null);

  const paid = await markPaid(o._id, adminToken, "Bank transfer ref 9981");
  assert.equal(paid.status, 200, JSON.stringify(paid.body));
  assert.equal(paid.body.isPaid, true);
  assert.equal(paid.body.paymentResult.method, "manual");
  assert.equal(paid.body.paymentResult.note, "Bank transfer ref 9981");
  assert.equal(paid.body.paymentResult.markedBy, admin._id.toString());
  assert.equal((await markPaid(o._id, adminToken)).status, 400);
  assert.match(telegram.at(-1).text, /Paid/);
  assert.equal(telegram.length, sent + 2);

  // The service note shows once paid.
  const after = await api().get(`/api/orders/${o._id}`).set(auth(aliceToken));
  assert.deepEqual(after.body.afterPayment.serviceNotes, [
   { name: "Logo design", note: "We will WhatsApp you within a day." },
  ]);

  // A PayPal order cannot be marked paid by hand.
  const pp = await placeOrder(aliceToken, [{ product: mug._id.toString(), qty: 1 }]);
  assert.equal((await markPaid(pp.body._id, adminToken)).status, 400);
 });

 test("a manual order of a physical item takes stock when marked paid", async () => {
  await Product.updateOne({ _id: lamp._id }, { countInStock: 2 });
  const o = await order(aliceToken, [{ product: lamp._id.toString(), qty: 2 }], { contact: undefined, shippingAddress });
  assert.equal(o.status, 201);
  await Product.updateOne({ _id: lamp._id }, { countInStock: 1 });
  assert.equal((await markPaid(o.body._id, adminToken)).status, 409);
  await Product.updateOne({ _id: lamp._id }, { countInStock: 2 });
  assert.equal((await markPaid(o.body._id, adminToken)).status, 200);
  assert.equal((await Product.findById(lamp._id)).countInStock, 0);
 });

 test("the buyer can say they've sent a transfer: the shop is told, nothing is marked paid", async () => {
  const { body: o } = await order(aliceToken, [{ product: logo._id.toString(), qty: 1 }]);
  const sent = (token, body = { note: "M-Pesa to till, ref QX12" }) =>
   api().post(`/api/orders/${o._id}/payment-sent`).set(auth(token)).send(body);
  assert.equal((await sent(bobToken)).status, 403);
  assert.equal((await sent(aliceToken, { note: "x".repeat(301) })).status, 400);
  const before = telegram.length;
  const ok = await sent(aliceToken);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.isPaid, false);
  assert.ok(ok.body.paymentReportedAt);
  assert.equal(ok.body.paymentReportNote, "M-Pesa to till, ref QX12");
  await new Promise((r) => setTimeout(r, 100));
  assert.match(telegram.at(-1).text, /says they've paid[\s\S]*ref QX12/);
  // A second press within minutes doesn't ping the shop again.
  assert.equal((await sent(aliceToken)).status, 200);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(telegram.length, before + 1);
  // Only for transfer orders.
  const pp = await placeOrder(aliceToken, [{ product: mug._id.toString(), qty: 1 }]);
  assert.equal((await api().post(`/api/orders/${pp.body._id}/payment-sent`).set(auth(aliceToken)).send({})).status, 400);
 });

 test("the buyer can switch an unpaid order to another payment method", async () => {
  const pp = await placeOrder(aliceToken, [{ product: mug._id.toString(), qty: 1 }]);
  const change = (id, paymentMethod, token = aliceToken) =>
   api().put(`/api/orders/${id}/payment-method`).set(auth(token)).send({ paymentMethod });
  assert.equal((await change(pp.body._id, "Manual", bobToken)).status, 403);
  assert.equal((await change(pp.body._id, "Cash")).status, 400);
  assert.equal((await change(pp.body._id, "M-Pesa")).status, 400, "M-Pesa is off in this shop");

  const manual = await change(pp.body._id, "Manual");
  assert.equal(manual.status, 200, JSON.stringify(manual.body));
  assert.equal(manual.body.paymentMethod, "Manual");
  assert.equal(manual.body.totalPrice, pp.body.totalPrice, "the price never changes");
  await new Promise((r) => setTimeout(r, 100));
  assert.match(telegram.at(-1).text, /changed from PayPal/);
  // Now it can be marked paid by hand, and PayPal refuses it.
  assert.equal((await api().post(`/api/orders/${pp.body._id}/paypal`).set(auth(aliceToken))).status, 400);

  const back = await change(pp.body._id, "PayPal");
  assert.equal(back.status, 200);
  assert.equal(back.body.paymentMethod, "PayPal");
  assert.equal(back.body.chargeTotal, pp.body.chargeTotal);

  // Not once it's paid.
  const { body: m } = await order(aliceToken, [{ product: logo._id.toString(), qty: 1 }]);
  await markPaid(m._id, adminToken);
  assert.equal((await change(m._id, "PayPal")).status, 400);
 });

 test("digital files: no link before payment, for another user, or after expiry; downloads logged", async () => {
  const { body: o } = await order(aliceToken, [{ product: ebook._id.toString(), qty: 1 }]);
  const itemId = o.orderItems[0]._id;

  // Before payment.
  const early = await linkFor(o._id, itemId, aliceToken);
  assert.equal(early.status, 403);
  assert.match(early.body.message, /once the order is paid/);

  await markPaid(o._id, adminToken);

  // Another user (and an admin) cannot get a link to Alice's file.
  assert.equal((await linkFor(o._id, itemId, bobToken)).status, 403);
  assert.equal((await linkFor(o._id, itemId, adminToken)).status, 403);

  const link = await linkFor(o._id, itemId, aliceToken);
  assert.equal(link.status, 201, JSON.stringify(link.body));
  assert.match(link.body.url, /^\/api\/downloads\/[\w-]+\.[\w-]+\.[\w-]+$/);

  // The link is no good to anyone else, logged in or not.
  assert.equal((await request(app).get(link.body.url)).status, 401);
  assert.equal((await request(app).get(link.body.url).set(auth(bobToken))).status, 403);

  const logsBefore = await DownloadLog.countDocuments();
  const file = await request(app).get(link.body.url).set(auth(aliceToken)).buffer(true);
  assert.equal(file.status, 200);
  assert.equal(file.text ?? file.body.toString(), DIGITAL_BODY);
  assert.match(file.headers["content-disposition"], /^attachment; filename="?ebook\.pdf"?$/);
  assert.match(file.headers["cache-control"], /no-store/);
  assert.equal(await DownloadLog.countDocuments(), logsBefore + 1);
  const log = await DownloadLog.findOne().sort({ createdAt: -1 });
  assert.equal(log.user.toString(), alice._id.toString());
  assert.equal(log.order.toString(), o._id);

  // After expiry.
  const expired = signDownloadToken({ orderId: o._id, itemId, userId: alice._id }, -10);
  const late = await request(app).get(`/api/downloads/${expired}`).set(auth(aliceToken));
  assert.equal(late.status, 403);
  assert.match(late.body.message, /expired/);
  // A tampered link.
  const tampered = link.body.url.slice(0, -2) + (link.body.url.endsWith("AA") ? "BB" : "AA");
  assert.equal((await request(app).get(tampered).set(auth(aliceToken))).status, 403);
  // A download link is not a login.
  const asLogin = await request(app).get("/api/users/profile").set("Cookie", `jwt=${link.body.url.split("/").pop()}`);
  assert.equal(asLogin.status, 401);
  assert.equal(await DownloadLog.countDocuments(), logsBefore + 1);
 });

 test("reviews only from buyers with a paid order for that product", async () => {
  const review = (token, product) =>
   api().post(`/api/products/${product._id}/reviews`).set(auth(token)).send({ rating: 5, comment: "Great" });

  // Bob never ordered the ebook.
  const bobTry = await review(bobToken, ebook);
  assert.equal(bobTry.status, 403);
  assert.match(bobTry.body.message, /bought and paid/);

  // An unpaid order is not enough.
  await order(bobToken, [{ product: ebook._id.toString(), qty: 1 }]);
  assert.equal((await review(bobToken, ebook)).status, 403);
  assert.equal((await request(app).get(`/api/products/${ebook._id}`).set(auth(bobToken))).body.canReview, false);

  // Alice paid for the ebook above.
  assert.equal((await request(app).get(`/api/products/${ebook._id}`).set(auth(aliceToken))).body.canReview, true);
  assert.equal((await review(aliceToken, ebook)).status, 201);
  assert.equal((await review(aliceToken, ebook)).status, 400); // once each
  assert.equal((await request(app).get(`/api/products/${ebook._id}`).set(auth(aliceToken))).body.canReview, false);
 });

 test("a payment method that is switched off cannot be used", async () => {
  await api().put("/api/settings/admin").set(auth(adminToken)).send({ paymentMethods: { paypal: true, manual: false } });
  try {
   const res = await order(aliceToken, [{ product: logo._id.toString(), qty: 1 }]);
   assert.equal(res.status, 400);
   assert.match(res.body.message, /payment method/);
  } finally {
   await api().put("/api/settings/admin").set(auth(adminToken)).send({ paymentMethods: { paypal: true, manual: true } });
  }
 });

 test("admins can upload a digital file and attach it; others cannot", async () => {
  const up = (token) =>
   api().post("/api/upload/digital").set(auth(token)).attach("file", Buffer.from("zipdata"), "pack.zip");
  assert.equal((await up(aliceToken)).status, 403);
  const exe = await api().post("/api/upload/digital").set(auth(adminToken)).attach("file", Buffer.from("MZ"), "run.exe");
  assert.equal(exe.status, 400);
  const res = await up(adminToken);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.originalName, "pack.zip");
  assert.ok(fs.existsSync(path.join(privateTmp, res.body.storedName)));

  const draftDigital = await api().post("/api/products").set(auth(adminToken));
  assert.equal(draftDigital.body.isPublished, false);
  const p = draftDigital.body;
  const fields = { name: "Pack", price: 9, image: "/images/x.jpg", brand: "B", category: "C", description: "D", type: "digital" };
  // Publishing a digital product without its file is refused.
  const noFile = await api().put(`/api/products/${p._id}`).set(auth(adminToken)).send({ ...fields, isPublished: true });
  assert.equal(noFile.status, 400);
  const forged = await api().put(`/api/products/${p._id}`).set(auth(adminToken)).send({ ...fields, digitalFile: { storedName: "../../etc/passwd" } });
  assert.equal(forged.status, 400);
  const ok = await api()
   .put(`/api/products/${p._id}`)
   .set(auth(adminToken))
   .send({ ...fields, isPublished: true, digitalFile: res.body });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.deepEqual(ok.body.digitalFile, { originalName: "pack.zip", size: 7 });
 });
});

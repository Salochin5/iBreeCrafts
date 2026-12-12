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
// Orders are created by our server, "approved" by the test (standing in for
// the buyer in the PayPal popup), then captured by our server.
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

// ---- Quote ----
describe("POST /api/orders/quote", () => {
 const quote = (orderItems) =>
  request(app).post("/api/orders/quote").send({ orderItems });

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
  request(app).post(`/api/orders/${orderId}/paypal`).set(auth(token)).send({});
 const capture = (orderId, token, body = {}) =>
  request(app)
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
  assert.equal((await request(app).post(`/api/orders/${order._id}/paypal`)).status, 401);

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
  const res = await request(app)
   .put(`/api/orders/${order._id}/pay`)
   .set(auth(aliceToken))
   .send({ id: "PP-1", status: "COMPLETED" });
  assert.equal(res.status, 410);
  assert.equal((await Order.findById(order._id)).isPaid, false);
 });

 test("the browser gets the public client ID, never the secret", async () => {
  const res = await request(app).get("/api/config/paypal");
  assert.deepEqual(res.body, { clientId: "test-client", currency: "USD" });
 });
});

// ---- Login cookie ----
describe("login cookie", () => {
 test("login sets an httpOnly SameSite=Lax cookie and returns no token", async () => {
  const res = await request(app)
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
   const res = await request(app)
    .post("/api/users/login")
    .send({ email: "alice@example.com", password: "alicepass" });
   assert.equal(res.status, 200);
   assert.match(authCookie(res), /; Secure/);
  } finally {
   process.env.NODE_ENV = before;
  }
 });

 test("the cookie logs in, session reports the user, logout clears it", async () => {
  const agent = request.agent(app);
  const none = await agent.get("/api/users/session");
  assert.equal(none.status, 200);
  assert.deepEqual(none.body, { user: null });

  const reg = await agent
   .post("/api/users")
   .send({ name: "Dee", email: "dee@example.com", password: "deepass" });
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
  const bearer = await request(app)
   .get("/api/users/profile")
   .set("Authorization", `Bearer ${aliceToken}`);
  assert.equal(bearer.status, 401);

  const forged = await request(app)
   .get("/api/users/profile")
   .set("Cookie", "jwt=not-a-token");
  assert.equal(forged.status, 401);
  const session = await request(app)
   .get("/api/users/session")
   .set("Cookie", "jwt=not-a-token");
  assert.deepEqual(session.body, { user: null });

  assert.equal((await request(app).post("/api/users/logout")).status, 200);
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
  assert.ok(authCookie(login));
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

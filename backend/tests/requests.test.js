// "Request a product": a buyer pastes a link, the shop quotes an all-in
// price, the buyer accepts it as an order and pays by M-Pesa.
import { test, before, after, beforeEach, describe } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import mongoose from "mongoose";
import request from "supertest";
import { MongoMemoryServer } from "mongodb-memory-server";

const ORIGIN = "https://shop.test";
Object.assign(process.env, {
 NODE_ENV: "test",
 JWT_SECRET: "test-secret",
 STORE_NAME: "Duka Ya Majuu",
 DISPLAY_CURRENCY: "KES",
 PAYPAL_CURRENCY: "USD",
 EXCHANGE_RATE: "",
 VIEW_CURRENCIES: "",
 TAX_RATE: "0.16",
 SHIPPING_PRICE: "300",
 FREE_SHIPPING_THRESHOLD: "0",
 PAYMENT_PAYPAL: "false",
 PAYMENT_MANUAL: "true",
 PAYMENT_MPESA: "true",
 PRODUCT_REQUESTS: "true",
 ALLOWED_ORIGINS: ORIGIN,
 MPESA_ENV: "sandbox",
 MPESA_CONSUMER_KEY: "ck",
 MPESA_CONSUMER_SECRET: "cs",
 MPESA_SHORTCODE: "174379",
 MPESA_PASSKEY: "pass",
 MPESA_CALLBACK_URL: "https://shop.test",
 MPESA_CALLBACK_SECRET: "callback-secret-0123456789",
 TELEGRAM_BOT_TOKEN: "test-bot",
 TELEGRAM_CHAT_ID: "42",
});

const { default: createApp } = await import("../app.js");
const { default: generateToken } = await import("../utils/generateToken.js");
const { default: User } = await import("../models/userModel.js");
const { default: Order } = await import("../models/orderModel.js");
const { default: ProductRequest } = await import("../models/productRequestModel.js");
const { clearStoreSettingsCache } = await import("../services/storeSettings.js");

const api = () => request.agent(app).set("Origin", ORIGIN);
const auth = (token) => ({ Cookie: `jwt=${token}` });
const ADDRESS = { address: "Moi Avenue 1", city: "Nairobi", postalCode: "00100", country: "Kenya" };

// Fake Telegram and Daraja: every push is accepted, every query says paid.
const telegram = [];
const readJson = (req) =>
 new Promise((resolve) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => resolve(raw ? JSON.parse(raw) : {}));
 });
let pushes = 0;
const fake = http.createServer(async (req, res) => {
 const send = (status, body) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
 };
 if (req.url.startsWith("/oauth/v1/generate")) return send(200, { access_token: "t", expires_in: "3599" });
 if (req.url === "/bottest-bot/sendMessage") {
  telegram.push((await readJson(req)).text);
  return send(200, { ok: true });
 }
 const body = await readJson(req);
 if (req.url === "/mpesa/stkpush/v1/processrequest") {
  pushes++;
  return send(200, { MerchantRequestID: `MR-${pushes}`, CheckoutRequestID: `ws_CO_R${pushes}`, ResponseCode: "0" });
 }
 if (req.url === "/mpesa/stkpushquery/v1/query") {
  return send(200, { ResponseCode: "0", CheckoutRequestID: body.CheckoutRequestID, ResultCode: "0", ResultDesc: "ok" });
 }
 send(404, {});
});

let mongo, app, aliceToken, bobToken, adminToken;

const ask = (body, token = aliceToken) => api().post("/api/requests").set(auth(token)).send(body);
const quote = (id, body, token = adminToken) => api().put(`/api/requests/${id}/quote`).set(auth(token)).send(body);
const accept = (id, body = {}, token = aliceToken) =>
 api()
  .post(`/api/requests/${id}/order`)
  .set(auth(token))
  .send({ paymentMethod: "M-Pesa", shippingAddress: ADDRESS, ...body });

before(async () => {
 mongo = await MongoMemoryServer.create();
 await mongoose.connect(mongo.getUri());
 await Promise.all([User.init(), Order.init(), ProductRequest.init()]);
 await new Promise((resolve) => fake.listen(0, "127.0.0.1", resolve));
 process.env.MPESA_API_URL = `http://127.0.0.1:${fake.address().port}`;
 process.env.TELEGRAM_API_URL = process.env.MPESA_API_URL;
 app = createApp();
 const [adminUser, alice, bob] = await User.create([
  { name: "Admin", email: "admin@example.com", password: "adminpass", isAdmin: true },
  { name: "Alice", email: "alice@example.com", password: "alicepass" },
  { name: "Bob", email: "bob@example.com", password: "bobpass" },
 ]);
 adminToken = generateToken(adminUser._id);
 aliceToken = generateToken(alice._id);
 bobToken = generateToken(bob._id);
});

after(async () => {
 await mongoose.disconnect();
 await mongo?.stop();
 await new Promise((resolve) => fake.close(resolve));
});

beforeEach(() => {
 telegram.length = 0;
});

describe("Asking for a product", () => {
 test("needs a login and a real link", async () => {
  assert.equal((await api().post("/api/requests").send({ url: "https://amazon.com/x" })).status, 401);
  for (const url of ["", "amazon.com/x", "javascript:alert(1)", "ftp://x.com/a", 42]) {
   const res = await ask({ url });
   assert.equal(res.status, 400, String(url));
  }
  assert.equal((await ask({ url: "https://a.com/x", qty: 0 })).status, 400);
  assert.equal((await ask({ url: "https://a.com/x", qty: 21 })).status, 400);
  assert.equal((await ask({ url: "https://a.com/x", details: "x".repeat(1001) })).status, 400);
 });

 test("is saved, tells the shop on Telegram, and only the asker and admins see it", async () => {
  const res = await ask({ url: "https://www.amazon.com/dp/B0TEST", details: "Black, size M", qty: 2 });
  assert.equal(res.status, 201);
  assert.equal(res.body.status, "requested");
  assert.equal(res.body.qty, 2);
  await new Promise((r) => setTimeout(r, 100));
  assert.match(telegram.join("\n"), /New product request from Alice[\s\S]*2 × https:\/\/www.amazon.com\/dp\/B0TEST/);

  const id = res.body._id;
  assert.equal((await api().get(`/api/requests/${id}`).set(auth(aliceToken))).status, 200);
  assert.equal((await api().get(`/api/requests/${id}`).set(auth(bobToken))).status, 404);
  assert.equal((await api().get(`/api/requests/${id}`).set(auth(adminToken))).status, 200);

  const mine = await api().get("/api/requests/mine").set(auth(aliceToken));
  assert.ok(mine.body.some((r) => r._id === id));
  const bobs = await api().get("/api/requests/mine").set(auth(bobToken));
  assert.equal(bobs.body.length, 0);

  assert.equal((await api().get("/api/requests").set(auth(aliceToken))).status, 403);
  const all = await api().get("/api/requests?status=requested").set(auth(adminToken));
  assert.ok(all.body.some((r) => r._id === id && r.user.name === "Alice"));
 });
});

describe("The shop's waiting list", () => {
 test("counts requests waiting for a price, for admins only", async () => {
  const count = async (token = adminToken) => api().get("/api/requests/count").set(auth(token));
  assert.equal((await api().get("/api/requests/count")).status, 401);
  assert.equal((await count(aliceToken)).status, 403);
  const start = (await count()).body.waiting;
  assert.equal(typeof start, "number");

  const res = await ask({ url: "https://www.ebay.com/itm/123" }, bobToken);
  assert.equal(res.status, 201);
  assert.equal((await count()).body.waiting, start + 1);

  assert.equal((await quote(res.body._id, { itemPrice: 1000, shipping: 200 })).status, 200);
  assert.equal((await count()).body.waiting, start);
 });
});

describe("Quoting and ordering", () => {
 test("the shop quotes an all-in price and the buyer turns it into an order at exactly that price", async () => {
  const { body: req } = await ask({ url: "https://www.amazon.com/dp/B0SHOE", details: "Size 42", qty: 2 });

  assert.equal((await quote(req._id, { itemPrice: 4500 }, aliceToken)).status, 403);
  assert.equal((await quote(req._id, { itemPrice: 0 })).status, 400);
  assert.equal((await quote(req._id, { itemPrice: 4500, shipping: -1 })).status, 400);
  assert.equal((await accept(req._id)).status, 400, "nothing to accept before a quote");

  const q = await quote(req._id, { itemPrice: 4500.5, shipping: 1200, note: "Arrives in about 2 weeks" });
  assert.equal(q.status, 200);
  assert.equal(q.body.status, "quoted");
  assert.equal(q.body.quote.currency, "KES");
  assert.equal(q.body.quote.total, 10201);

  // Only the buyer can accept, with a method the shop takes and an address.
  assert.equal((await accept(req._id, {}, bobToken)).status, 404);
  assert.equal((await accept(req._id, { paymentMethod: "PayPal" })).status, 400);
  assert.equal((await accept(req._id, { shippingAddress: { city: "Nairobi" } })).status, 400);

  const res = await accept(req._id);
  assert.equal(res.status, 201);
  const order = res.body;
  assert.equal(order.totalPrice, 10201);
  assert.equal(order.itemsPrice, 9001);
  assert.equal(order.shippingPrice, 1200);
  assert.equal(order.taxPrice, 0);
  assert.equal(order.currency, "KES");
  assert.equal(order.orderItems[0].type, "request");
  assert.equal(order.orderItems[0].qty, 2);
  assert.match(order.orderItems[0].name, /^Request from amazon.com: Size 42/);
  await new Promise((r) => setTimeout(r, 100));
  assert.match(telegram.join("\n"), /New order/);

  const saved = await ProductRequest.findById(req._id);
  assert.equal(saved.status, "accepted");
  assert.equal(saved.order.toString(), order._id);

  // One quote, one order.
  assert.equal((await accept(req._id)).status, 400);
  assert.equal((await quote(req._id, { itemPrice: 1 })).status, 400);

  // The order pays by M-Pesa like any other (no stock to check).
  const push = await api().post(`/api/orders/${order._id}/mpesa`).set(auth(aliceToken)).send({ phone: "0712345678" });
  assert.equal(push.status, 201, JSON.stringify(push.body));
  await Order.updateOne({ _id: order._id }, { $set: { "mpesaRequests.$[].checkedAt": new Date(0) } });
  const check = await api().post(`/api/orders/${order._id}/mpesa/check`).set(auth(aliceToken));
  assert.equal(check.status, 200);
  assert.equal(check.body.order.isPaid, true);
 });

 test("an expired price can't be accepted until the shop quotes again", async () => {
  const { body: req } = await ask({ url: "https://www.ebay.com/itm/1" });
  await quote(req._id, { itemPrice: 1000, validDays: 1 });
  await ProductRequest.updateOne({ _id: req._id }, { $set: { "quote.validUntil": new Date(Date.now() - 1000) } });
  const mine = await api().get(`/api/requests/${req._id}`).set(auth(aliceToken));
  assert.equal(mine.body.expired, true);
  const res = await accept(req._id);
  assert.equal(res.status, 400);
  assert.match(res.body.message, /expired/);
  await quote(req._id, { itemPrice: 1100 });
  assert.equal((await accept(req._id, { paymentMethod: "Manual" })).status, 201);
 });

 test("the buyer can cancel and the shop can decline, with a reason", async () => {
  const { body: a } = await ask({ url: "https://www.ebay.com/itm/2" });
  assert.equal((await api().put(`/api/requests/${a._id}/cancel`).set(auth(bobToken))).status, 404);
  const cancelled = await api().put(`/api/requests/${a._id}/cancel`).set(auth(aliceToken));
  assert.equal(cancelled.body.status, "cancelled");
  assert.equal((await quote(a._id, { itemPrice: 10 })).status, 400);

  const { body: b } = await ask({ url: "https://www.ebay.com/itm/3" });
  const decline = (body) => api().put(`/api/requests/${b._id}/decline`).set(auth(adminToken)).send(body);
  assert.equal((await decline({ reason: "" })).status, 400);
  const res = await decline({ reason: "We can't ship batteries" });
  assert.equal(res.body.status, "declined");
  assert.equal(res.body.declineReason, "We can't ship batteries");
  assert.equal((await api().put(`/api/requests/${b._id}/cancel`).set(auth(aliceToken))).status, 400);
 });

 test("a shop can switch requests off", async () => {
  await api().put("/api/settings/admin").set(auth(adminToken)).send({ productRequests: false });
  try {
   const settings = await api().get("/api/settings");
   assert.equal(settings.body.productRequests, false);
   assert.equal((await ask({ url: "https://a.com/x" })).status, 404);
  } finally {
   await api().put("/api/settings/admin").set(auth(adminToken)).send({ productRequests: true });
   clearStoreSettingsCache();
  }
  assert.equal((await ask({ url: "https://a.com/x" })).status, 201);
 });
});

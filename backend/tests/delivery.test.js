// Delivery areas (fee and days by town) and order tracking.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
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
 TAX_RATE: "0",
 SHIPPING_PRICE: "300",
 FREE_SHIPPING_THRESHOLD: "10000",
 DELIVERY_ZONES: "Nairobi:200:1-2,Mombasa:450:2-4",
 PAYMENT_PAYPAL: "false",
 PAYMENT_MANUAL: "true",
 PAYMENT_MPESA: "false",
 ALLOWED_ORIGINS: ORIGIN,
 TELEGRAM_BOT_TOKEN: "",
});

const { default: createApp } = await import("../app.js");
const { default: generateToken } = await import("../utils/generateToken.js");
const { default: User } = await import("../models/userModel.js");
const { default: Product } = await import("../models/productModel.js");
const { default: Order } = await import("../models/orderModel.js");
const { clearStoreSettingsCache } = await import("../services/storeSettings.js");

const api = () => request.agent(app).set("Origin", ORIGIN);
const auth = (token) => ({ Cookie: `jwt=${token}` });
const ADDRESS = { address: "Moi Avenue 1", city: "Nairobi", postalCode: "00100", country: "Kenya" };

let mongo, app, aliceToken, adminToken, kettle, lesson;

const quote = (body) => api().post("/api/orders/quote").send(body);
const place = (body) =>
 api()
  .post("/api/orders")
  .set(auth(aliceToken))
  .send({ paymentMethod: "Manual", shippingAddress: ADDRESS, ...body });
const setStatus = (id, body, token = adminToken) =>
 api().put(`/api/orders/${id}/status`).set(auth(token)).send(body);
const paid = (id) => api().post(`/api/orders/${id}/mark-paid`).set(auth(adminToken)).send({ note: "M-Pesa to till" });

before(async () => {
 mongo = await MongoMemoryServer.create();
 await mongoose.connect(mongo.getUri());
 await Promise.all([User.init(), Product.init(), Order.init()]);
 app = createApp();
 const [adminUser, alice] = await User.create([
  { name: "Admin", email: "admin@example.com", password: "adminpass", isAdmin: true },
  { name: "Alice", email: "alice@example.com", password: "alicepass" },
 ]);
 adminToken = generateToken(adminUser._id);
 aliceToken = generateToken(alice._id);
 const base = { user: adminUser._id, image: "/images/x.jpg", brand: "B", category: "C", description: "D" };
 [kettle, lesson] = await Product.create([
  { ...base, name: "Kettle", price: 2500, countInStock: 50 },
  { ...base, name: "Lesson", price: 1000, countInStock: 0, type: "service" },
 ]);
});

after(async () => {
 await mongoose.disconnect();
 await mongo?.stop();
});

describe("Delivery areas", () => {
 test("the cart shows delivery as pending until an area is picked", async () => {
  const res = await quote({ orderItems: [{ product: kettle._id.toString(), qty: 1 }] });
  assert.equal(res.status, 200);
  assert.equal(res.body.deliveryPending, true);
  assert.equal(res.body.shippingPrice, null);
  assert.equal(res.body.totalPrice, 2500);
  const settings = await api().get("/api/settings");
  assert.deepEqual(
   settings.body.deliveryZones.map((z) => z.name),
   ["Nairobi", "Mombasa"]
  );
 });

 test("each area has its own fee, and free delivery still applies", async () => {
  const items = [{ product: kettle._id.toString(), qty: 1 }];
  const mombasa = await quote({ orderItems: items, deliveryZone: "mombasa" });
  assert.equal(mombasa.body.shippingPrice, 450);
  assert.equal(mombasa.body.totalPrice, 2950);
  assert.equal(mombasa.body.deliveryZone.name, "Mombasa");
  assert.equal(mombasa.body.deliveryZone.maxDays, 4);
  const big = await quote({ orderItems: [{ product: kettle._id.toString(), qty: 4 }], deliveryZone: "Nairobi" });
  assert.equal(big.body.shippingPrice, 0);
  assert.equal((await quote({ orderItems: items, deliveryZone: "Kisumu" })).status, 400);
 });

 test("an order needs an area, and keeps the area it was priced with", async () => {
  const items = [{ product: kettle._id.toString(), qty: 1 }];
  const none = await place({ orderItems: items });
  assert.equal(none.status, 400);
  assert.match(none.body.message, /delivery area/);
  const res = await place({ orderItems: items, deliveryZone: "Nairobi" });
  assert.equal(res.status, 201);
  assert.equal(res.body.shippingPrice, 200);
  assert.equal(res.body.totalPrice, 2700);
  assert.deepEqual(res.body.deliveryZone, { name: "Nairobi", fee: 200, minDays: 1, maxDays: 2 });
  // Nothing ships: no area needed.
  const service = await api()
   .post("/api/orders")
   .set(auth(aliceToken))
   .send({
    orderItems: [{ product: lesson._id.toString(), qty: 1 }],
    paymentMethod: "Manual",
    contact: { name: "Alice", email: "alice@example.com", whatsapp: "+254712345678" },
   });
  assert.equal(service.status, 201);
  assert.equal(service.body.deliveryZone, undefined);
 });

 test("the admin edits areas in settings, with checks", async () => {
  const put = (deliveryZones) =>
   api().put("/api/settings/admin").set(auth(adminToken)).send({ deliveryZones });
  try {
   assert.equal((await put([{ name: "Nakuru", fee: 300, minDays: 3, maxDays: 2 }])).status, 400);
   assert.equal((await put([{ name: "A", fee: 1, minDays: 1 }, { name: "a", fee: 2, minDays: 1 }])).status, 400);
   assert.equal((await put([{ name: "", fee: 1, minDays: 1 }])).status, 400);
   const ok = await put([{ name: "Nakuru", fee: "300", minDays: 2, maxDays: 3 }]);
   assert.equal(ok.status, 200);
   assert.deepEqual(ok.body.deliveryZones, [{ name: "Nakuru", fee: 300, minDays: 2, maxDays: 3 }]);
   // No areas: back to the flat shipping price.
   assert.equal((await put([])).status, 200);
   const flat = await quote({ orderItems: [{ product: kettle._id.toString(), qty: 1 }] });
   assert.equal(flat.body.deliveryPending, false);
   assert.equal(flat.body.shippingPrice, 300);
  } finally {
   await put([
    { name: "Nairobi", fee: 200, minDays: 1, maxDays: 2 },
    { name: "Mombasa", fee: 450, minDays: 2, maxDays: 4 },
   ]);
   clearStoreSettingsCache();
  }
 });
});

describe("Order tracking", () => {
 test("the admin moves a paid order along, forward only, and the buyer sees it", async () => {
  const { body: order } = await place({
   orderItems: [{ product: kettle._id.toString(), qty: 1 }],
   deliveryZone: "Mombasa",
  });
  assert.equal((await setStatus(order._id, { status: "shipped" })).status, 400, "not paid yet");
  await paid(order._id);
  assert.equal((await setStatus(order._id, { status: "shipped" }, aliceToken)).status, 403);
  assert.equal((await setStatus(order._id, { status: "lost" })).status, 400);

  const shipped = await setStatus(order._id, {
   status: "shipped",
   note: "On the bus to Mombasa",
   expectedBy: "2026-12-20",
  });
  assert.equal(shipped.status, 200);
  assert.equal(shipped.body.status, "shipped");
  assert.equal(shipped.body.tracking.length, 1);
  assert.equal(shipped.body.tracking[0].note, "On the bus to Mombasa");
  assert.equal(shipped.body.expectedBy.substring(0, 10), "2026-12-20");

  assert.equal((await setStatus(order._id, { status: "processing" })).status, 400);
  // Same step again with a note adds a line; without one, nothing new.
  await setStatus(order._id, { status: "shipped", note: "Delayed a day by rain" });
  await setStatus(order._id, { status: "shipped", expectedBy: "" });

  const done = await setStatus(order._id, { status: "delivered" });
  assert.equal(done.body.isDelivered, true);
  assert.equal(done.body.tracking.length, 3);
  assert.equal(done.body.expectedBy, undefined);

  const mine = await api().get(`/api/orders/${order._id}`).set(auth(aliceToken));
  assert.deepEqual(
   mine.body.tracking.map((t) => t.status),
   ["shipped", "shipped", "delivered"]
  );
 });

 test("the old Mark As Delivered button also records the step", async () => {
  const { body: order } = await place({
   orderItems: [{ product: kettle._id.toString(), qty: 1 }],
   deliveryZone: "Nairobi",
  });
  await paid(order._id);
  const res = await api().put(`/api/orders/${order._id}/deliver`).set(auth(adminToken));
  assert.equal(res.body.status, "delivered");
  assert.equal(res.body.tracking.at(-1).status, "delivered");
 });

 test("an order that isn't paid can't be marked delivered", async () => {
  const { body: order } = await place({
   orderItems: [{ product: kettle._id.toString(), qty: 1 }],
   deliveryZone: "Nairobi",
  });
  const button = await api().put(`/api/orders/${order._id}/deliver`).set(auth(adminToken));
  assert.equal(button.status, 400);
  assert.match(button.body.message, /paid first/);
  assert.equal((await setStatus(order._id, { status: "delivered" })).status, 400);

  const stored = await Order.findById(order._id);
  assert.equal(stored.isDelivered, false);
  assert.equal(stored.deliveredAt, undefined);
  assert.notEqual(stored.status, "delivered");
  assert.equal(stored.tracking?.length ?? 0, 0);
 });

 test("orders with nothing to ship have no tracking", async () => {
  const { body: order } = await api()
   .post("/api/orders")
   .set(auth(aliceToken))
   .send({
    orderItems: [{ product: lesson._id.toString(), qty: 1 }],
    paymentMethod: "Manual",
    contact: { name: "Alice", email: "alice@example.com", whatsapp: "+254712345678" },
   });
  await paid(order._id);
  const res = await setStatus(order._id, { status: "shipped" });
  assert.equal(res.status, 400);
  assert.match(res.body.message, /ships/);
 });
});

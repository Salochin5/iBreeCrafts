// Millie, the scout agent: the store tells her about each new request at
// once (signed), she sends back a draft price, and the shop reviews it.
import { test, before, after, beforeEach, describe } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import mongoose from "mongoose";
import request from "supertest";
import { MongoMemoryServer } from "mongodb-memory-server";

const ORIGIN = "https://shop.test";
const SECRET = "webhook-secret-0123456789abcdef";
const KEY = "scout-key-0123456789abcdef";
Object.assign(process.env, {
 NODE_ENV: "test",
 JWT_SECRET: "test-secret",
 STORE_NAME: "Duka Ya Majuu",
 DISPLAY_CURRENCY: "KES",
 PAYPAL_CURRENCY: "USD",
 EXCHANGE_RATE: "",
 PAYMENT_PAYPAL: "false",
 PAYMENT_MANUAL: "true",
 PRODUCT_REQUESTS: "true",
 ALLOWED_ORIGINS: ORIGIN,
 TELEGRAM_BOT_TOKEN: "test-bot",
 TELEGRAM_CHAT_ID: "42",
 SCOUT_WEBHOOK_SECRET: SECRET,
 SCOUT_API_KEY: KEY,
 REQUEST_PER_KG: "1000",
 REQUEST_MIN_FEE: "500",
 REQUEST_MARKUP_PERCENT: "10",
 REQUEST_USD_RATE: "129.5",
});

const { default: createApp } = await import("../app.js");
const { default: generateToken } = await import("../utils/generateToken.js");
const { default: User } = await import("../models/userModel.js");
const { default: ProductRequest } = await import("../models/productRequestModel.js");
const { clearStoreSettingsCache } = await import("../services/storeSettings.js");

const api = () => request.agent(app).set("Origin", ORIGIN);
const auth = (token) => ({ Cookie: `jwt=${token}` });

// Fake Millie and Telegram on one local server.
const calls = [];
const telegram = [];
let scoutStatus = 200;
const readRaw = (req) =>
 new Promise((resolve) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => resolve(raw));
 });
const fake = http.createServer(async (req, res) => {
 const raw = await readRaw(req);
 if (req.url === "/bottest-bot/sendMessage") telegram.push(JSON.parse(raw).text);
 else if (req.url === "/millie") calls.push({ headers: req.headers, raw });
 res.writeHead(req.url === "/millie" ? scoutStatus : 200, { "Content-Type": "application/json" });
 res.end("{}");
});

let mongo, app, aliceToken, adminToken;
const ask = (body = { url: "https://www.amazon.com/dp/B0SCOUT", qty: 2 }) =>
 api().post("/api/requests").set(auth(aliceToken)).send(body);
// Millie calls with no Origin and no cookie, only her key.
const draft = (id, body, key = KEY) => {
 const r = request(app).put(`/api/scout/requests/${id}/draft`);
 return (key ? r.set("Authorization", `Bearer ${key}`) : r).send(body);
};
const settle = () => new Promise((r) => setTimeout(r, 150));

before(async () => {
 mongo = await MongoMemoryServer.create();
 await mongoose.connect(mongo.getUri());
 await Promise.all([User.init(), ProductRequest.init()]);
 await new Promise((resolve) => fake.listen(0, "127.0.0.1", resolve));
 const base = `http://127.0.0.1:${fake.address().port}`;
 process.env.TELEGRAM_API_URL = base;
 process.env.SCOUT_WEBHOOK_URL = `${base}/millie`;
 app = createApp();
 const [adminUser, alice] = await User.create([
  { name: "Admin", email: "admin@example.com", password: "adminpass", isAdmin: true },
  { name: "Alice", email: "alice@example.com", password: "alicepass" },
 ]);
 adminToken = generateToken(adminUser._id);
 aliceToken = generateToken(alice._id);
});

after(async () => {
 await mongoose.disconnect();
 await mongo?.stop();
 await new Promise((resolve) => fake.close(resolve));
});

beforeEach(() => {
 calls.length = 0;
 telegram.length = 0;
 scoutStatus = 200;
 clearStoreSettingsCache();
});

describe("Telling Millie", () => {
 test("a new request goes to her at once, signed, without the buyer's details", async () => {
  const res = await ask();
  assert.equal(res.status, 201);
  await settle();
  assert.equal(calls.length, 1);
  const { headers, raw } = calls[0];
  const expected = crypto.createHmac("sha256", SECRET).update(`${headers["x-shop-timestamp"]}.${raw}`).digest("hex");
  assert.equal(headers["x-shop-signature"], `sha256=${expected}`);
  const body = JSON.parse(raw);
  assert.equal(body.event, "request.created");
  assert.equal(body.request.id, res.body._id);
  assert.equal(body.request.url, "https://www.amazon.com/dp/B0SCOUT");
  assert.equal(body.request.qty, 2);
  assert.equal(body.shop.currency, "KES");
  assert.deepEqual(body.shop.pricing, { perKg: 1000, minFee: 500, markupPercent: 10, usdRate: 129.5 });
  assert.equal(body.replyTo, `${ORIGIN}/api/scout/requests/${res.body._id}/draft`);
  assert.doesNotMatch(raw, /Alice|alice@example\.com/);
  assert.equal(res.body.scout, undefined, "the buyer doesn't see the scout");

  const saved = await ProductRequest.findById(res.body._id);
  assert.equal(saved.scout.delivered, true);
 });

 test("if she doesn't answer, the request is still saved and the admin can send it again", async () => {
  scoutStatus = 500;
  const res = await ask();
  assert.equal(res.status, 201);
  await settle();
  assert.equal((await ProductRequest.findById(res.body._id)).scout.delivered, false);

  const again = (token = adminToken) => api().post(`/api/requests/${res.body._id}/scout`).set(auth(token));
  assert.equal((await again(aliceToken)).status, 403);
  assert.equal((await again()).status, 502);
  scoutStatus = 200;
  const ok = await again();
  assert.equal(ok.status, 200);
  assert.equal(ok.body.scout.delivered, true);
  assert.equal(calls.length, 3);
 });
});

describe("Millie's draft", () => {
 test("needs her key, and comes in without an Origin", async () => {
  const { body } = await ask();
  assert.equal((await draft(body._id, { price: 20, currency: "USD" }, null)).status, 401);
  assert.equal((await draft(body._id, { price: 20, currency: "USD" }, "wrong")).status, 401);
  // A buyer's or admin's login doesn't count either.
  const cookie = await request(app).put(`/api/scout/requests/${body._id}/draft`).set(auth(adminToken)).send({ price: 1, currency: "USD" });
  assert.equal(cookie.status, 401);
  assert.equal((await draft(new mongoose.Types.ObjectId(), { price: 20, currency: "USD" })).status, 404);
 });

 test("turns her find into the shop's price: converted, marked up, rounded up, delivery by weight", async () => {
  const { body } = await ask(); // qty 2
  const res = await draft(body._id, { price: 25, currency: "USD", weightKg: 0.8, title: "Running shoes", note: "Ships in 3 days" });
  assert.equal(res.status, 200, res.text);
  // 25 × 129.5 = 3237.50, +10% = 3561.25, rounded up to 3562.
  // Delivery: 0.8 kg × 2 × 1000 = 1600 (above the 500 minimum).
  assert.deepEqual(
   { ...res.body.draft, draftedAt: undefined },
   {
    currency: "KES",
    itemPrice: 3562,
    shipping: 1600,
    total: 3562 * 2 + 1600,
    sourcePrice: 25,
    sourceCurrency: "USD",
    weightKg: 0.8,
    title: "Running shoes",
    note: "Ships in 3 days",
    unavailable: false,
    draftedAt: undefined,
   }
  );
  await settle();
  assert.match(telegram.join("\n"), /Millie priced a request[\s\S]*USD 25\.00 per item, 0\.8 kg[\s\S]*KES 3,562\.00 per item \+ KES 1,600\.00 delivery = KES 8,724\.00/);

  // Still waiting: the buyer sees no price and no draft until the shop sends one.
  const mine = await api().get(`/api/requests/${body._id}`).set(auth(aliceToken));
  assert.equal(mine.body.status, "requested");
  assert.equal(mine.body.draft, undefined);
  assert.equal(mine.body.quote?.total, undefined);
  const admin = await api().get(`/api/requests/${body._id}`).set(auth(adminToken));
  assert.equal(admin.body.draft.total, 8724);
 });

 test("uses the minimum fee with no weight, and takes prices in the shop's own currency", async () => {
  const { body } = await ask({ url: "https://www.ebay.com/itm/1", qty: 1 });
  const res = await draft(body._id, { price: 1000, currency: "kes" });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.draft.itemPrice, 1100);
  assert.equal(res.body.draft.shipping, 500);
  assert.equal(res.body.draft.weightKg, null);
 });

 test("says when it can't be priced, and refuses bad input", async () => {
  const { body } = await ask();
  for (const bad of [{}, { price: 0, currency: "USD" }, { price: 5, currency: "dollars" }, { price: 5, currency: "EUR" }, { price: 5, currency: "USD", weightKg: -1 }, { unavailable: true }]) {
   assert.equal((await draft(body._id, bad)).status, 400, JSON.stringify(bad));
  }
  const res = await draft(body._id, { unavailable: true, note: "Sold out everywhere" });
  assert.equal(res.status, 200);
  assert.equal(res.body.draft.unavailable, true);
  await settle();
  assert.match(telegram.join("\n"), /Millie couldn't price a request[\s\S]*Sold out everywhere/);
 });

 test("only while the request waits for a price, and the shop's price still goes out as usual", async () => {
  const { body } = await ask();
  assert.equal((await draft(body._id, { price: 10, currency: "USD", weightKg: 1 })).status, 200);
  const quoted = await api().put(`/api/requests/${body._id}/quote`).set(auth(adminToken)).send({ itemPrice: 1500, shipping: 1000 });
  assert.equal(quoted.status, 200);
  assert.equal(quoted.body.quote.total, 4000);
  assert.equal((await draft(body._id, { price: 10, currency: "USD" })).status, 409);
 });

 test("without a USD rate, a dollar price is refused with a clear reason", async () => {
  const save = await api()
   .put("/api/settings/admin")
   .set(auth(adminToken))
   .send({ requestPricing: { usdRate: null } });
  assert.equal(save.status, 200, save.text);
  assert.equal(save.body.requestPricing.usdRate, null);
  assert.equal(save.body.scoutConfigured, true);
  const { body } = await ask();
  const res = await draft(body._id, { price: 10, currency: "USD" });
  assert.equal(res.status, 400);
  assert.match(res.body.message, /USD rate/);
  await api().put("/api/settings/admin").set(auth(adminToken)).send({ requestPricing: { usdRate: 129.5 } });
 });
});

describe("Pricing rules in Settings", () => {
 test("admins can change them; visitors never see them", async () => {
  const bad = await api().put("/api/settings/admin").set(auth(adminToken)).send({ requestPricing: { markupPercent: 900 } });
  assert.equal(bad.status, 400);
  const ok = await api()
   .put("/api/settings/admin")
   .set(auth(adminToken))
   .send({ requestPricing: { perKg: 1200, minFee: 600, markupPercent: 15, usdRate: 130 } });
  assert.equal(ok.status, 200, ok.text);
  assert.deepEqual(ok.body.requestPricing, { perKg: 1200, minFee: 600, markupPercent: 15, usdRate: 130 });
  const pub = await api().get("/api/settings");
  assert.equal(pub.body.requestPricing, undefined);
 });
});

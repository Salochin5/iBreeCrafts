// M-Pesa (Daraja STK Push) and KES pricing. A local server stands in for
// Safaricom and Telegram.
import { test, before, after, beforeEach, describe } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import mongoose from "mongoose";
import request from "supertest";
import { MongoMemoryServer } from "mongodb-memory-server";

const ORIGIN = "https://shop.test";
const SECRET = "callback-secret-0123456789";
Object.assign(process.env, {
 NODE_ENV: "test",
 JWT_SECRET: "test-secret",
 STORE_NAME: "Duka Ya Majuu",
 DISPLAY_CURRENCY: "KES",
 PAYPAL_CURRENCY: "USD",
 EXCHANGE_RATE: "",
 VIEW_CURRENCIES: "USD:129.5,AED:35.25",
 TAX_RATE: "0.16",
 SHIPPING_PRICE: "300",
 FREE_SHIPPING_THRESHOLD: "0",
 PAYMENT_PAYPAL: "false",
 PAYMENT_MANUAL: "true",
 PAYMENT_MPESA: "true",
 ALLOWED_ORIGINS: ORIGIN,
 MPESA_ENV: "sandbox",
 MPESA_CONSUMER_KEY: "ck",
 MPESA_CONSUMER_SECRET: "cs",
 MPESA_SHORTCODE: "174379",
 MPESA_PASSKEY: "pass",
 MPESA_CALLBACK_URL: "https://shop.test",
 MPESA_CALLBACK_SECRET: SECRET,
 TELEGRAM_BOT_TOKEN: "test-bot",
 TELEGRAM_CHAT_ID: "42",
});

const { default: createApp } = await import("../app.js");
const { default: generateToken } = await import("../utils/generateToken.js");
const { default: User } = await import("../models/userModel.js");
const { default: Product } = await import("../models/productModel.js");
const { default: Order } = await import("../models/orderModel.js");
const { clearStoreSettingsCache } = await import("../services/storeSettings.js");
const { normalizeKenyanPhone, darajaTimestamp, mpesaAmount } = await import("../utils/mpesa.js");
const { QUERY_EVERY_MS, QUERY_AFTER_ERROR_MS } = await import("../controllers/mpesaController.js");

const api = () => request.agent(app).set("Origin", ORIGIN);
const auth = (token) => ({ Cookie: `jwt=${token}` });

// ---- Fake Daraja ----
const daraja = {
 pushes: [], // bodies of STK push requests
 results: new Map(), // CheckoutRequestID -> { ResultCode, ResultDesc } once ended
 queries: 0,
 refuseNextPush: false,
 tooManyQueries: null, // when set, the next query gets HTTP 429 with this Retry-After (or none)
};
const telegram = [];
const readJson = (req) =>
 new Promise((resolve) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => resolve(raw ? JSON.parse(raw) : {}));
 });
const fake = http.createServer(async (req, res) => {
 const send = (status, body) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
 };
 if (req.method === "GET" && req.url.startsWith("/oauth/v1/generate?grant_type=client_credentials")) {
  const expected = "Basic " + Buffer.from("ck:cs").toString("base64");
  if (req.headers.authorization !== expected) return send(401, {});
  return send(200, { access_token: "mpesa-token", expires_in: "3599" });
 }
 if (req.method === "POST" && req.url === "/bottest-bot/sendMessage") {
  telegram.push((await readJson(req)).text);
  return send(200, { ok: true });
 }
 if (req.headers.authorization !== "Bearer mpesa-token") return send(401, {});
 const body = await readJson(req);
 if (req.url === "/mpesa/stkpush/v1/processrequest") {
  if (daraja.refuseNextPush) {
   daraja.refuseNextPush = false;
   return send(400, { errorCode: "400.002.02", errorMessage: "Bad Request - Invalid PhoneNumber" });
  }
  daraja.pushes.push(body);
  const n = daraja.pushes.length;
  return send(200, {
   MerchantRequestID: `MR-${n}`,
   CheckoutRequestID: `ws_CO_${n}`,
   ResponseCode: "0",
   ResponseDescription: "Success. Request accepted for processing",
  });
 }
 if (req.url === "/mpesa/stkpushquery/v1/query") {
  daraja.queries++;
  if (daraja.tooManyQueries) {
   const { retryAfter } = daraja.tooManyQueries;
   daraja.tooManyQueries = null;
   if (retryAfter) res.setHeader("Retry-After", String(retryAfter));
   return send(429, { errorMessage: "Too Many Requests" });
  }
  const result = daraja.results.get(body.CheckoutRequestID);
  if (!result) {
   return send(500, { errorCode: "500.001.1001", errorMessage: "The transaction is being processed" });
  }
  return send(200, { ResponseCode: "0", CheckoutRequestID: body.CheckoutRequestID, ...result });
 }
 send(404, {});
});

// The buyer enters the PIN (or doesn't). Safaricom now answers queries.
const finish = (n, resultCode = 0, desc = "The service request is processed successfully.") =>
 daraja.results.set(`ws_CO_${n}`, { ResultCode: String(resultCode), ResultDesc: desc });

const callbackBody = (n, { resultCode = 0, amount, receipt = `RCPT${n}` } = {}) => ({
 Body: {
  stkCallback: {
   MerchantRequestID: `MR-${n}`,
   CheckoutRequestID: `ws_CO_${n}`,
   ResultCode: resultCode,
   ResultDesc: resultCode === 0 ? "The service request is processed successfully." : "Request cancelled by user",
   ...(resultCode === 0
    ? {
       CallbackMetadata: {
        Item: [
         { Name: "Amount", Value: amount },
         { Name: "MpesaReceiptNumber", Value: receipt },
         { Name: "TransactionDate", Value: 20261214171500 },
         { Name: "PhoneNumber", Value: 254712345678 },
        ],
       },
      }
    : {}),
  },
 },
});

// Safaricom calls back server to server: no Origin header.
const callback = (body, secret = SECRET) =>
 request(app).post(`/api/mpesa/callback/${secret}`).send(body);

let mongo, app, alice, bob, adminUser, aliceToken, bobToken, adminToken, phoneCase, bag;

const order = async (items, method = "M-Pesa", token = aliceToken) =>
 api()
  .post("/api/orders")
  .set(auth(token))
  .send({
   orderItems: items,
   paymentMethod: method,
   shippingAddress: { address: "Moi Avenue 1", city: "Nairobi", postalCode: "00100", country: "Kenya" },
  });

const push = (id, phone = "0712 345 678", token = aliceToken) =>
 api().post(`/api/orders/${id}/mpesa`).set(auth(token)).send({ phone });

const check = (id, token = aliceToken) => api().post(`/api/orders/${id}/mpesa/check`).set(auth(token));

// Lets the server ask Safaricom again straight away.
const allowCheck = (id) =>
 Order.updateOne({ _id: id }, { $set: { "mpesaRequests.$[].checkedAt": new Date(0) } });

before(async () => {
 mongo = await MongoMemoryServer.create();
 await mongoose.connect(mongo.getUri());
 await Promise.all([User.init(), Product.init(), Order.init()]);
 await new Promise((resolve) => fake.listen(0, "127.0.0.1", resolve));
 process.env.MPESA_API_URL = `http://127.0.0.1:${fake.address().port}`;
 process.env.TELEGRAM_API_URL = process.env.MPESA_API_URL;
 app = createApp();

 [adminUser, alice, bob] = await User.create([
  { name: "Admin", email: "admin@example.com", password: "adminpass", isAdmin: true },
  { name: "Alice", email: "alice@example.com", password: "alicepass" },
  { name: "Bob", email: "bob@example.com", password: "bobpass" },
 ]);
 adminToken = generateToken(adminUser._id);
 aliceToken = generateToken(alice._id);
 bobToken = generateToken(bob._id);
 const base = { user: adminUser._id, image: "/images/x.jpg", brand: "B", category: "C", description: "D" };
 [phoneCase, bag] = await Product.create([
  { ...base, name: "Phone case", price: 1250, countInStock: 3 },
  { ...base, name: "Tote bag", price: 999.5, countInStock: 1 },
 ]);
});

after(async () => {
 await mongoose.disconnect();
 await mongo?.stop();
 await new Promise((resolve) => fake.close(resolve));
});

beforeEach(() => {
 telegram.length = 0;
});

describe("M-Pesa helpers", () => {
 test("reads Kenyan numbers in the usual forms", () => {
  for (const n of ["0712345678", "0712 345 678", "+254712345678", "254712345678", "712345678"]) {
   assert.equal(normalizeKenyanPhone(n), "254712345678", n);
  }
  assert.equal(normalizeKenyanPhone("0110123456"), "254110123456");
  for (const n of ["0812345678", "071234567", "+971501234567", "abc", "", undefined]) {
   assert.equal(normalizeKenyanPhone(n), null, String(n));
  }
 });

 test("timestamps are Kenya time and amounts are whole shillings, rounded up", () => {
  assert.equal(darajaTimestamp(new Date("2026-12-14T21:30:05Z")), "20261215003005");
  assert.equal(mpesaAmount(1450), 1450);
  assert.equal(mpesaAmount(1450.01), 1451);
 });
});

describe("KES store settings", () => {
 test("public settings show KES, the other currencies and M-Pesa", async () => {
  const res = await api().get("/api/settings");
  assert.equal(res.status, 200);
  assert.equal(res.body.displayCurrency, "KES");
  assert.equal(res.body.storeName, "Duka Ya Majuu");
  assert.deepEqual(res.body.viewCurrencies, [
   { code: "USD", rate: 129.5 },
   { code: "AED", rate: 35.25 },
  ]);
  assert.equal(res.body.paymentMethods.mpesa, true);
  assert.equal(res.body.exchangeRate, null); // PayPal is off, so no rate is needed
 });

 test("M-Pesa needs KES, PayPal needs a rate, and other currencies are checked", async () => {
  const put = (body) => api().put("/api/settings/admin").set(auth(adminToken)).send(body);
  for (const [body, words] of [
   [{ displayCurrency: "USD" }, /M-Pesa charges in KES/],
   [{ paymentMethods: { paypal: true, manual: true, mpesa: true } }, /exchange rate/],
   [{ viewCurrencies: [{ code: "KES", rate: 1 }] }, /already the display currency/],
   [{ viewCurrencies: [{ code: "USD", rate: 0 }] }, /Rate for USD/],
   [{ viewCurrencies: [{ code: "US", rate: 1 }] }, /3-letter code/],
  ]) {
   const res = await put(body);
   assert.equal(res.status, 400, JSON.stringify(body));
   assert.match(res.body.message, words);
  }
  const ok = await put({ paymentMethods: { paypal: true, manual: true, mpesa: true }, exchangeRate: 129.5 });
  assert.equal(ok.status, 200, ok.body.message);
  assert.equal(ok.body.mpesaConfigured, true);
  // The business that runs the shop is saved and shown to visitors.
  const named = await put({ businessName: "Offeet Innovations" });
  assert.equal(named.status, 200, named.body.message);
  assert.equal((await api().get("/api/settings")).body.businessName, "Offeet Innovations");
  assert.equal((await put({ businessName: "x".repeat(101) })).status, 400);
  // Back to M-Pesa and manual only.
  const back = await put({ paymentMethods: { paypal: false, manual: true, mpesa: true }, exchangeRate: null });
  assert.equal(back.status, 200, back.body.message);
  clearStoreSettingsCache();
 });

 test("the quote gives the M-Pesa amount in whole shillings", async () => {
  const res = await api()
   .post("/api/orders/quote")
   .send({ orderItems: [{ product: bag._id.toString(), qty: 1 }] });
  assert.equal(res.status, 200);
  assert.equal(res.body.currency, "KES");
  // 999.5 + 300 shipping + 16% of 999.5 (159.92) = 1459.42
  assert.equal(res.body.totalPrice, 1459.42);
  assert.deepEqual(res.body.mpesa, { currency: "KES", amount: 1460 });
 });
});

describe("M-Pesa payment", () => {
 test("sends the prompt for the order total and marks paid once Safaricom confirms", async () => {
  const placed = await order([{ product: phoneCase._id.toString(), qty: 1 }]);
  assert.equal(placed.status, 201, placed.body.message);
  assert.equal(placed.body.totalPrice, 1750); // 1250 + 300 + 200 tax

  const sent = await push(placed.body._id);
  assert.equal(sent.status, 201, sent.body.message);
  assert.equal(sent.body.mpesa.state, "pending");
  assert.equal(sent.body.mpesa.waiting, true);
  const body = daraja.pushes.at(-1);
  assert.equal(body.Amount, 1750);
  assert.equal(body.PartyA, "254712345678");
  assert.equal(body.PhoneNumber, "254712345678");
  assert.equal(body.BusinessShortCode, "174379");
  assert.equal(body.TransactionType, "CustomerPayBillOnline");
  assert.equal(body.CallBackURL, `https://shop.test/api/mpesa/callback/${SECRET}`);
  assert.equal(
   body.Password,
   Buffer.from(`174379pass${body.Timestamp}`).toString("base64")
  );
  const n = daraja.pushes.length;

  // Still waiting for the PIN: nothing changes.
  let res = await check(placed.body._id);
  assert.equal(res.status, 200);
  assert.equal(res.body.order.isPaid, false);
  assert.equal(res.body.mpesa.state, "pending");

  // A second prompt is refused while the first is open.
  assert.equal((await push(placed.body._id)).status, 400);

  // The buyer pays; Safaricom calls back.
  finish(n);
  res = await callback(callbackBody(n, { amount: 1750 }));
  assert.equal(res.status, 200);
  assert.equal(res.body.ResultCode, 0);

  const saved = await Order.findById(placed.body._id);
  assert.equal(saved.isPaid, true);
  assert.equal(saved.paymentResult.method, "mpesa");
  assert.equal(saved.paymentResult.receipt, `RCPT${n}`);
  assert.equal(saved.paymentResult.id, `ws_CO_${n}`);
  assert.equal((await Product.findById(phoneCase._id)).countInStock, 2);

  res = await check(placed.body._id);
  assert.equal(res.body.order.isPaid, true);
  assert.equal(res.body.mpesa.state, "paid");
  assert.equal(res.body.order.mpesaRequests, undefined);
  assert.ok(telegram.some((t) => t.includes("Paid") && t.includes(`RCPT${n}`)), telegram.join("\n"));

  // A repeated callback changes nothing.
  await callback(callbackBody(n, { amount: 1750 }));
  assert.equal((await Product.findById(phoneCase._id)).countInStock, 2);
 });

 test("the buyer's check marks paid when the callback never comes", async () => {
  const placed = await order([{ product: phoneCase._id.toString(), qty: 1 }]);
  assert.equal((await push(placed.body._id, "+254 110 123 456")).status, 201);
  const n = daraja.pushes.length;
  assert.equal(daraja.pushes.at(-1).PhoneNumber, "254110123456");
  finish(n);
  await allowCheck(placed.body._id);
  const res = await check(placed.body._id);
  assert.equal(res.body.order.isPaid, true);
  assert.equal(res.body.order.paymentResult.method, "mpesa");
 });

 test("'still under processing' keeps the prompt waiting instead of failing it", async () => {
  const placed = await order([{ product: phoneCase._id.toString(), qty: 1 }]);
  await push(placed.body._id);
  const n = daraja.pushes.length;
  // Sandbox answers the query normally, with a result code for "not done yet".
  finish(n, 4999, "The transaction is still under processing");
  await allowCheck(placed.body._id);
  let res = await check(placed.body._id);
  assert.equal(res.body.order.isPaid, false);
  assert.equal(res.body.mpesa.state, "pending");
  assert.equal(res.body.mpesa.message, null);

  // The buyer then enters the PIN.
  finish(n);
  await allowCheck(placed.body._id);
  res = await check(placed.body._id);
  assert.equal(res.body.order.isPaid, true);
  // Put the phone case back for the tests below.
  await Product.updateOne({ _id: phoneCase._id }, { $inc: { countInStock: 1 } });
 });

 test("checks Safaricom at most every 20 seconds, and backs off after a refusal", async () => {
  const placed = await order([{ product: phoneCase._id.toString(), qty: 1 }]);
  await push(placed.body._id);
  const id = placed.body._id;
  const checkedAt = async () => (await Order.findById(id)).mpesaRequests.at(-1).checkedAt.getTime();
  const checkedAgo = (ms) =>
   Order.updateOne({ _id: id }, { $set: { "mpesaRequests.$[].checkedAt": new Date(Date.now() - ms) } });

  await allowCheck(id);
  let before = daraja.queries;
  await check(id);
  assert.equal(daraja.queries, before + 1);

  // Six seconds later the buyer's page asks again: Safaricom is left alone.
  await checkedAgo(6000);
  before = daraja.queries;
  let res = await check(id);
  assert.equal(daraja.queries, before);
  assert.equal(res.body.mpesa.state, "pending");

  // Safaricom turns a query away: the prompt stays waiting and the next
  // query waits a minute.
  await checkedAgo(21000);
  daraja.tooManyQueries = {};
  res = await check(id);
  assert.equal(res.body.mpesa.state, "pending");
  let due = (await checkedAt()) + QUERY_EVERY_MS - Date.now();
  assert.ok(due > QUERY_AFTER_ERROR_MS - 5000 && due <= QUERY_AFTER_ERROR_MS, `next query in ${due}ms`);
  before = daraja.queries;
  await check(id);
  assert.equal(daraja.queries, before);

  // With a Retry-After, it waits as long as Safaricom asks.
  await allowCheck(id);
  daraja.tooManyQueries = { retryAfter: 120 };
  await check(id);
  due = (await checkedAt()) + QUERY_EVERY_MS - Date.now();
  assert.ok(due > 115000 && due <= 120000, `next query in ${due}ms`);
 });

 test("a cancelled prompt is shown as failed and a new one can be sent", async () => {
  const placed = await order([{ product: phoneCase._id.toString(), qty: 1 }]);
  await push(placed.body._id);
  const n = daraja.pushes.length;
  finish(n, 1032, "Request cancelled by user");
  await callback(callbackBody(n, { resultCode: 1032 }));
  let res = await check(placed.body._id);
  assert.equal(res.body.order.isPaid, false);
  assert.equal(res.body.mpesa.state, "failed");
  assert.match(res.body.mpesa.message, /cancelled/);
  assert.equal(res.body.mpesa.waiting, false);

  res = await push(placed.body._id);
  assert.equal(res.status, 201, res.body.message);
  assert.equal(daraja.pushes.length, n + 1);
 });

 test("the callback is refused with a wrong secret and ignored when the amount is wrong", async () => {
  const placed = await order([{ product: phoneCase._id.toString(), qty: 1 }]);
  await push(placed.body._id);
  const n = daraja.pushes.length;
  finish(n);

  assert.equal((await callback(callbackBody(n, { amount: 1750 }), "wrong-secret-0123456789")).status, 404);
  assert.equal((await Order.findById(placed.body._id)).isPaid, false);

  // Says a different amount was paid: not trusted.
  await callback(callbackBody(n, { amount: 1 }));
  assert.equal((await Order.findById(placed.body._id)).isPaid, false);
 });

 test("a success callback that Safaricom's own query doesn't confirm is ignored", async () => {
  const placed = await order([{ product: phoneCase._id.toString(), qty: 1 }]);
  await push(placed.body._id);
  const n = daraja.pushes.length;
  // No finish(): the query still says "being processed".
  await callback(callbackBody(n, { amount: 1750 }));
  assert.equal((await Order.findById(placed.body._id)).isPaid, false);
 });

 test("only the owner may send a prompt, and only for an M-Pesa order", async () => {
  const placed = await order([{ product: phoneCase._id.toString(), qty: 1 }]);
  assert.equal((await push(placed.body._id, "0712345678", bobToken)).status, 403);
  assert.equal((await check(placed.body._id, bobToken)).status, 403);
  assert.equal((await check(placed.body._id, adminToken)).status, 200);

  const manual = await order([{ product: phoneCase._id.toString(), qty: 1 }], "Manual");
  assert.equal(manual.status, 201);
  const res = await push(manual.body._id);
  assert.equal(res.status, 400);
  assert.match(res.body.message, /not paid with M-Pesa/);

  const badPhone = await push(placed.body._id, "0812345678");
  assert.equal(badPhone.status, 400);
  assert.match(badPhone.body.message, /Safaricom number/);
 });

 test("a refused prompt gives a plain message", async () => {
  const placed = await order([{ product: phoneCase._id.toString(), qty: 1 }]);
  daraja.refuseNextPush = true;
  const res = await push(placed.body._id);
  assert.equal(res.status, 502);
  assert.match(res.body.message, /Could not send the M-Pesa request/);
 });

 test("PayPal can't be chosen while it is off", async () => {
  const res = await order([{ product: phoneCase._id.toString(), qty: 1 }], "PayPal");
  assert.equal(res.status, 400);
  assert.match(res.body.message, /payment method/);
 });

 test("paying twice for one order raises a refund alert, and stock is taken once", async () => {
  await Product.updateOne({ _id: bag._id }, { $set: { countInStock: 1 } });
  const placed = await order([{ product: bag._id.toString(), qty: 1 }]);
  assert.equal(placed.status, 201, placed.body.message);
  await push(placed.body._id);
  const first = daraja.pushes.length;
  // The first prompt times out on our side; the buyer asks for another.
  await Order.updateOne(
   { _id: placed.body._id },
   { $set: { "mpesaRequests.0.requestedAt": new Date(Date.now() - 5 * 60 * 1000) } }
  );
  assert.equal((await push(placed.body._id)).status, 201);
  const second = daraja.pushes.length;

  // Both end up paid.
  finish(first);
  finish(second);
  await callback(callbackBody(first, { amount: 1460 }));
  await callback(callbackBody(second, { amount: 1460 }));

  const saved = await Order.findById(placed.body._id);
  assert.equal(saved.isPaid, true);
  assert.equal(saved.paymentResult.id, `ws_CO_${first}`);
  assert.equal((await Product.findById(bag._id)).countInStock, 0);
  assert.ok(telegram.some((t) => t.includes("REFUND NEEDED")), telegram.join("\n"));
 });

 test("a paid order whose stock ran out meanwhile alerts the shop", async () => {
  await Product.updateOne({ _id: bag._id }, { $set: { countInStock: 1 } });
  const placed = await order([{ product: bag._id.toString(), qty: 1 }]);
  await push(placed.body._id);
  const n = daraja.pushes.length;
  await Product.updateOne({ _id: bag._id }, { $set: { countInStock: 0 } });
  finish(n);
  await callback(callbackBody(n, { amount: 1460 }));
  assert.equal((await Order.findById(placed.body._id)).isPaid, true);
  assert.equal((await Product.findById(bag._id)).countInStock, 0);
  assert.ok(telegram.some((t) => t.includes("ran out of stock")), telegram.join("\n"));
 });
});

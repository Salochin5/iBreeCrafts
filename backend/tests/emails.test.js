// Emails to buyers, sent through a fake email API (Resend's shape).
import { test, before, after, beforeEach, describe } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import mongoose from "mongoose";
import request from "supertest";
import { MongoMemoryServer } from "mongodb-memory-server";

// The fake provider: records every email it is asked to send.
const sent = [];
const provider = http.createServer((req, res) => {
 let body = "";
 req.on("data", (c) => (body += c));
 req.on("end", () => {
  sent.push({ path: req.url, auth: req.headers.authorization, headers: req.headers, body: JSON.parse(body || "{}") });
  res.writeHead(200, { "Content-Type": "application/json" }).end('{"id":"x"}');
 });
});
await new Promise((r) => provider.listen(0, "127.0.0.1", r));
const PROVIDER_URL = `http://127.0.0.1:${provider.address().port}`;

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
 FREE_SHIPPING_THRESHOLD: "0",
 DELIVERY_ZONES: "Nairobi:200:1-2",
 PAYMENT_PAYPAL: "false",
 PAYMENT_MANUAL: "true",
 PAYMENT_MPESA: "false",
 CONTACT_EMAIL: "help@shop.test",
 ALLOWED_ORIGINS: ORIGIN,
 TELEGRAM_BOT_TOKEN: "",
 EMAIL_PROVIDER: "resend",
 EMAIL_API_URL: PROVIDER_URL,
 EMAIL_API_KEY: "re_test",
 EMAIL_FROM: "Duka Ya Majuu <orders@shop.test>",
 PUBLIC_URL: "https://dukayamajuu.test/",
});

const { default: createApp } = await import("../app.js");
const { default: generateToken } = await import("../utils/generateToken.js");
const { default: User } = await import("../models/userModel.js");
const { default: Product } = await import("../models/productModel.js");
const { default: Order } = await import("../models/orderModel.js");
const { emailReady, parseAddress } = await import("../utils/email.js");

const api = () => request.agent(app).set("Origin", ORIGIN);
const auth = (token) => ({ Cookie: `jwt=${token}` });
const ADDRESS = { address: "Moi Avenue 1", city: "Nairobi", postalCode: "00100", country: "Kenya" };

let mongo, app, aliceToken, adminToken, kettle;

// Emails go out after the response, so wait for them.
const waitFor = async (count) => {
 for (let i = 0; i < 50 && sent.length < count; i++) await new Promise((r) => setTimeout(r, 20));
 await new Promise((r) => setTimeout(r, 50));
 return sent;
};
const place = () =>
 api()
  .post("/api/orders")
  .set(auth(aliceToken))
  .send({
   orderItems: [{ product: kettle._id.toString(), qty: 2 }],
   paymentMethod: "Manual",
   shippingAddress: ADDRESS,
   deliveryZone: "Nairobi",
  });

before(async () => {
 mongo = await MongoMemoryServer.create();
 await mongoose.connect(mongo.getUri());
 await Promise.all([User.init(), Product.init(), Order.init()]);
 app = createApp();
 const [adminUser, alice] = await User.create([
  { name: "Admin", email: "admin@example.com", password: "adminpass", isAdmin: true },
  { name: "Alice Wanjiku", email: "alice@example.com", password: "alicepass", emailVerified: true },
 ]);
 adminToken = generateToken(adminUser._id);
 aliceToken = generateToken(alice._id);
 [kettle] = await Product.create([
  {
   user: adminUser._id,
   image: "/images/x.jpg",
   brand: "B",
   category: "C",
   description: "D",
   name: "Kettle <b>Pro</b>",
   price: 2500,
   countInStock: 50,
  },
 ]);
});

beforeEach(() => {
 sent.length = 0;
});

after(async () => {
 await mongoose.disconnect();
 await mongo?.stop();
 provider.close();
});

describe("Email setup", () => {
 test("emails are on only with a known provider, a key and a valid sender", () => {
  const ok = { provider: "resend", apiUrl: "https://x", apiKey: "k", from: "Shop <a@b.co>" };
  assert.equal(emailReady(ok), true);
  assert.equal(emailReady({ ...ok, provider: "mailchimp" }), false);
  assert.equal(emailReady({ ...ok, apiKey: "" }), false);
  assert.equal(emailReady({ ...ok, from: "not an address" }), false);
  assert.deepEqual(parseAddress('"Duka" <orders@shop.co.ke>'), { name: "Duka", email: "orders@shop.co.ke" });
  assert.equal(parseAddress("a@b"), null);
 });

 test("the admin settings say whether emails are set up", async () => {
  const res = await api().get("/api/settings/admin").set(auth(adminToken));
  assert.equal(res.status, 200);
  assert.equal(res.body.emailConfigured, true);
 });
});

describe("Order emails", () => {
 test("the buyer hears when they order, when they pay and at each delivery step", async () => {
  const res = await place();
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const id = res.body._id;

  const [placed] = await waitFor(1);
  assert.equal(placed.path, "/emails");
  assert.equal(placed.auth, "Bearer re_test");
  assert.equal(placed.body.from, "Duka Ya Majuu <orders@shop.test>");
  assert.deepEqual(placed.body.to, ["alice@example.com"]);
  assert.equal(placed.body.reply_to, "help@shop.test");
  assert.equal(placed.body.subject, "Your order at Duka Ya Majuu");
  assert.match(placed.body.text, /^Hi Alice,/);
  assert.match(placed.body.text, /Message us on WhatsApp/, "manual orders say how to pay");
  assert.match(placed.body.text, /Delivery to Nairobi takes 1 to 2 days/);
  assert.match(placed.body.text, /Total: KES 5,200\.00/);
  assert.ok(placed.body.text.includes(`https://dukayamajuu.test/order/${id}`));
  assert.ok(placed.body.html.includes("Kettle &lt;b&gt;Pro&lt;/b&gt;"), "names are escaped in HTML");
  assert.ok(!placed.body.html.includes("<b>Pro</b>"));

  sent.length = 0;
  const paid = await api().post(`/api/orders/${id}/mark-paid`).set(auth(adminToken)).send({ note: "Bank" });
  assert.equal(paid.status, 200, JSON.stringify(paid.body));
  const [receipt] = await waitFor(1);
  assert.equal(receipt.body.subject, "Payment received for your Duka Ya Majuu order");
  assert.match(receipt.body.text, /We've received KES 5,200\.00 by WhatsApp or bank transfer/);

  sent.length = 0;
  const moved = await api()
   .put(`/api/orders/${id}/status`)
   .set(auth(adminToken))
   .send({ status: "shipped", note: "On the flight from Dubai", expectedBy: "2027-01-05" });
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
  const [step] = await waitFor(1);
  assert.equal(step.body.subject, "Your order is on the way");
  assert.match(step.body.text, /On the flight from Dubai/);
  assert.match(step.body.text, /Expected by 5 Jan 2027/);

  // A change of date alone sends nothing.
  sent.length = 0;
  await api().put(`/api/orders/${id}/status`).set(auth(adminToken)).send({ status: "shipped", expectedBy: "2027-01-06" });
  assert.equal((await waitFor(1)).length, 0);

  const done = await api().put(`/api/orders/${id}/deliver`).set(auth(adminToken));
  assert.equal(done.status, 200, JSON.stringify(done.body));
  const [delivered] = await waitFor(1);
  assert.equal(delivered.body.subject, "Your order has been delivered");
 });

 test("Brevo gets its own request shape", async () => {
  process.env.EMAIL_PROVIDER = "brevo";
  try {
   assert.equal((await place()).status, 201);
   const [mail] = await waitFor(1);
   assert.equal(mail.path, "/v3/smtp/email");
   assert.equal(mail.headers["api-key"], "re_test");
   assert.deepEqual(mail.body.sender, { email: "orders@shop.test", name: "Duka Ya Majuu" });
   assert.deepEqual(mail.body.to, [{ email: "alice@example.com", name: "Alice Wanjiku" }]);
   assert.deepEqual(mail.body.replyTo, { email: "help@shop.test" });
   assert.match(mail.body.textContent, /Thanks|order/);
  } finally {
   process.env.EMAIL_PROVIDER = "resend";
  }
 });

 test("with emails off, orders work and nothing is sent", async () => {
  process.env.EMAIL_API_KEY = "";
  try {
   assert.equal((await place()).status, 201);
   assert.equal((await waitFor(1)).length, 0);
  } finally {
   process.env.EMAIL_API_KEY = "re_test";
  }
 });

 test("a provider that fails does not break the order", async () => {
  process.env.EMAIL_API_URL = "http://127.0.0.1:1";
  try {
   assert.equal((await place()).status, 201);
   assert.equal((await waitFor(1)).length, 0, "the failed email went nowhere");
  } finally {
   process.env.EMAIL_API_URL = PROVIDER_URL;
  }
 });
});

describe("Request emails", () => {
 test("the buyer hears when a request is priced or declined", async () => {
  const ask = (url) =>
   api().post("/api/requests").set(auth(aliceToken)).send({ url, details: "Size 42", qty: 2 });
  const { body: shoes } = await ask("https://www.amazon.com/dp/B0SHOE");
  const q = await api()
   .put(`/api/requests/${shoes._id}/quote`)
   .set(auth(adminToken))
   .send({ itemPrice: 4500, shipping: 1200, note: "About 2 weeks", validDays: 7 });
  assert.equal(q.status, 200, JSON.stringify(q.body));
  const [priced] = await waitFor(1);
  assert.equal(priced.body.subject, "Your price from Duka Ya Majuu is ready");
  assert.match(priced.body.text, /from amazon\.com \(Size 42\)/);
  assert.match(priced.body.text, /Total: KES 10,200\.00/);
  assert.match(priced.body.text, /About 2 weeks/);
  assert.ok(priced.body.text.includes(`https://dukayamajuu.test/request/${shoes._id}`));

  sent.length = 0;
  const accepted = await api()
   .post(`/api/requests/${shoes._id}/order`)
   .set(auth(aliceToken))
   .send({ paymentMethod: "Manual", shippingAddress: ADDRESS });
  assert.equal(accepted.status, 201, JSON.stringify(accepted.body));
  const [ordered] = await waitFor(1);
  assert.equal(ordered.body.subject, "Your order at Duka Ya Majuu");

  sent.length = 0;
  const { body: bag } = await ask("https://www.ebay.com/itm/1");
  const no = await api()
   .put(`/api/requests/${bag._id}/decline`)
   .set(auth(adminToken))
   .send({ reason: "The seller does not ship to Kenya" });
  assert.equal(no.status, 200, JSON.stringify(no.body));
  const [declined] = await waitFor(1);
  assert.equal(declined.body.subject, "About your request at Duka Ya Majuu");
  assert.match(declined.body.text, /The seller does not ship to Kenya/);
 });
});

describe("Email codes", () => {
 const codeIn = (email) => email.body.text.match(/code is (\d{6})/)?.[1];
 // Let the next code go out now instead of in a minute.
 const skipWait = (email) =>
  User.updateOne({ email }, { $set: { "emailCode.sentAt": new Date(Date.now() - 61_000) } });

 test("a new buyer confirms their email with a code before sending a request", async () => {
  const buyer = api();
  const joined = await buyer
   .post("/api/users")
   .send({ name: "Brian Otieno", email: "brian@example.com", password: "brianpass" });
  assert.equal(joined.status, 201, JSON.stringify(joined.body));
  assert.equal(joined.body.emailVerified, false);
  const [welcome] = await waitFor(1);
  assert.deepEqual(welcome.body.to, ["brian@example.com"]);
  const first = codeIn(welcome);
  assert.match(welcome.body.subject, new RegExp(`^${first} is your Duka Ya Majuu code$`));

  const { body: settings } = await api().get("/api/settings");
  assert.equal(settings.emailCodes, true, "the shop tells the page codes are on");

  const blocked = await buyer.post("/api/requests").send({ url: "https://www.amazon.com/dp/B0X" });
  assert.equal(blocked.status, 403);
  assert.match(blocked.body.message, /Confirm your email first/);

  // Another code can't go out within a minute of the last one.
  const tooSoon = await buyer.post("/api/users/verify-email/send");
  assert.equal(tooSoon.status, 429);
  assert.match(tooSoon.body.message, /Wait \d+ seconds/);

  const wrong = await buyer.post("/api/users/verify-email").send({ code: first === "000000" ? "111111" : "000000" });
  assert.equal(wrong.status, 400);
  assert.match(wrong.body.message, /isn't right/);

  // A new code replaces the old one.
  await skipWait("brian@example.com");
  sent.length = 0;
  const again = await buyer.post("/api/users/verify-email/send");
  assert.equal(again.status, 200, JSON.stringify(again.body));
  const second = codeIn((await waitFor(1))[0]);
  if (first !== second) {
   const old = await buyer.post("/api/users/verify-email").send({ code: first });
   assert.equal(old.status, 400, "the first code stops working");
  }

  const ok = await buyer.post("/api/users/verify-email").send({ code: ` ${second.slice(0, 3)} ${second.slice(3)} ` });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.emailVerified, true);
  const { body: session } = await buyer.get("/api/users/session");
  assert.equal(session.user.emailVerified, true);

  const asked = await buyer.post("/api/requests").send({ url: "https://www.amazon.com/dp/B0X" });
  assert.equal(asked.status, 201, JSON.stringify(asked.body));

  // The code is never sent back to the page.
  const stored = await User.findOne({ email: "brian@example.com" }).select("+emailCode").lean();
  assert.equal(stored.emailCode, undefined, "a used code is cleared");

  // A new address has to be confirmed again.
  const moved = await buyer.put("/api/users/profile").send({ email: "brian.o@example.com", currentPassword: "brianpass" });
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
  assert.equal(moved.body.emailVerified, false);
  const blockedAgain = await buyer.post("/api/requests").send({ url: "https://www.amazon.com/dp/B0Y" });
  assert.equal(blockedAgain.status, 403);
 });

 test("a code stops working after five wrong tries or 15 minutes", async () => {
  const buyer = api();
  await buyer.post("/api/users").send({ name: "Cate", email: "cate@example.com", password: "catepass" });
  const code = codeIn((await waitFor(1))[0]);
  const wrongCode = code === "123456" ? "654321" : "123456";
  for (let i = 0; i < 5; i++) {
   assert.equal((await buyer.post("/api/users/verify-email").send({ code: wrongCode })).status, 400);
  }
  const locked = await buyer.post("/api/users/verify-email").send({ code });
  assert.equal(locked.status, 400);
  assert.match(locked.body.message, /Too many tries/);

  await skipWait("cate@example.com");
  sent.length = 0;
  await buyer.post("/api/users/verify-email/send");
  const fresh = codeIn((await waitFor(1))[0]);
  await User.updateOne({ email: "cate@example.com" }, { $set: { "emailCode.expiresAt": new Date(Date.now() - 1000) } });
  const expired = await buyer.post("/api/users/verify-email").send({ code: fresh });
  assert.equal(expired.status, 400);
  assert.match(expired.body.message, /expired/);
 });

 test("the admin never needs a code, and with emails off nobody does", async () => {
  const adminAsk = await api()
   .post("/api/requests")
   .set(auth(adminToken))
   .send({ url: "https://www.amazon.com/dp/B0ADMIN" });
  assert.equal(adminAsk.status, 201, JSON.stringify(adminAsk.body));

  const key = process.env.EMAIL_API_KEY;
  process.env.EMAIL_API_KEY = "";
  try {
   const buyer = api();
   const joined = await buyer.post("/api/users").send({ name: "Dan", email: "dan@example.com", password: "danspass" });
   assert.equal(joined.status, 201);
   const { body: settings } = await api().get("/api/settings");
   assert.equal(settings.emailCodes, false);
   const asked = await buyer.post("/api/requests").send({ url: "https://www.amazon.com/dp/B0DAN" });
   assert.equal(asked.status, 201, JSON.stringify(asked.body));
   const send = await buyer.post("/api/users/verify-email/send");
   assert.equal(send.status, 503);
   assert.equal((await waitFor(1)).length, 0);
  } finally {
   process.env.EMAIL_API_KEY = key;
  }
 });
});

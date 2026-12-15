// The admin's home page: what needs the shop today.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import request from "supertest";
import { MongoMemoryServer } from "mongodb-memory-server";

Object.assign(process.env, {
 NODE_ENV: "test",
 JWT_SECRET: "test-secret",
 DISPLAY_CURRENCY: "KES",
 PAYPAL_CURRENCY: "USD",
 EXCHANGE_RATE: "",
 VIEW_CURRENCIES: "",
 PAYMENT_PAYPAL: "false",
 PAYMENT_MANUAL: "true",
 PAYMENT_MPESA: "false",
 ALLOWED_ORIGINS: "https://shop.test",
 TELEGRAM_BOT_TOKEN: "",
});

const { default: createApp } = await import("../app.js");
const { default: generateToken } = await import("../utils/generateToken.js");
const { default: User } = await import("../models/userModel.js");
const { default: Order } = await import("../models/orderModel.js");
const { default: Product } = await import("../models/productModel.js");
const { default: ProductRequest } = await import("../models/productRequestModel.js");

const auth = (token) => ({ Cookie: `jwt=${token}` });
let mongo, app, adminToken, aliceToken, alice, admin;

const item = { name: "Kettle", qty: 2, image: "/images/x.jpg", price: 1000 };
const order = (extra) =>
 Order.create({
  user: alice._id,
  orderItems: [item],
  paymentMethod: "Manual",
  currency: "KES",
  itemsPrice: 2000,
  taxPrice: 0,
  shippingPrice: 0,
  totalPrice: 2000,
  ...extra,
 });

before(async () => {
 mongo = await MongoMemoryServer.create();
 await mongoose.connect(mongo.getUri());
 app = createApp();
 [admin, alice] = await User.create([
  { name: "Admin", email: "admin@example.com", password: "adminpass", isAdmin: true },
  { name: "Alice", email: "alice@example.com", password: "alicepass" },
 ]);
 adminToken = generateToken(admin._id);
 aliceToken = generateToken(alice._id);
});

after(async () => {
 await mongoose.disconnect();
 await mongo?.stop();
});

test("only admins see the dashboard", async () => {
 assert.equal((await request(app).get("/api/dashboard")).status, 401);
 assert.equal((await request(app).get("/api/dashboard").set(auth(aliceToken))).status, 403);
});

test("sums sales and lists what needs the shop", async () => {
 const now = new Date();
 const twoDaysAgo = new Date(now - 2 * 864e5);
 const tenDaysAgo = new Date(now - 10 * 864e5);
 await order({ isPaid: true, paidAt: now, totalPrice: 2000 });
 await order({ isPaid: true, paidAt: now, totalPrice: 500, requiresShipping: false });
 await order({ isPaid: true, paidAt: twoDaysAgo, totalPrice: 1500, isDelivered: true });
 await order({ isPaid: true, paidAt: tenDaysAgo, totalPrice: 9999, isDelivered: true });
 await order({ isPaid: true, paidAt: now, totalPrice: 7, currency: "USD", isDelivered: true });
 const reported = await order({ paymentReportedAt: now, paymentReportNote: "Ref ABC" });
 await order({});

 const base = { image: "/images/x.jpg", brand: "B", category: "C", description: "D", user: admin._id };
 await Product.create([
  { ...base, name: "Almost gone", price: 10, countInStock: 1 },
  { ...base, name: "Plenty", price: 10, countInStock: 50 },
  { ...base, name: "Ebook", price: 10, countInStock: 0, type: "digital" },
  { ...base, name: "Hidden", price: 10, countInStock: 0, isPublished: false },
 ]);
 await ProductRequest.create([
  { user: alice._id, url: "https://a.com/1", status: "requested", draft: { total: 8482, currency: "KES", draftedAt: now } },
  { user: alice._id, url: "https://a.com/2", status: "requested", draft: { unavailable: true, note: "Sold out", draftedAt: now } },
  { user: alice._id, url: "https://a.com/3", status: "requested" },
  { user: alice._id, url: "https://a.com/4", status: "quoted" },
 ]);

 const res = await request(app).get("/api/dashboard").set(auth(adminToken));
 assert.equal(res.status, 200);
 const d = res.body;
 assert.equal(d.currency, "KES");
 assert.equal(d.sales.today, 2500);
 assert.equal(d.sales.todayOrders, 2);
 assert.equal(d.sales.week, 4000);
 assert.equal(d.sales.byDay.length, 7);

 assert.equal(d.payments.toConfirm.length, 1);
 assert.equal(d.payments.toConfirm[0]._id, reported._id.toString());
 assert.equal(d.payments.toConfirm[0].paymentReportNote, "Ref ABC");
 assert.equal(d.payments.toConfirm[0].buyer, "Alice");
 assert.equal(d.payments.unpaid, 2);

 assert.equal(d.shipping.count, 1);
 assert.equal(d.shipping.oldest[0].items, 2);

 assert.equal(d.requests.waiting, 3);
 assert.equal(d.requests.draftsReady, 1);
 assert.equal(d.requests.latest.length, 3);
 const priced = d.requests.latest.find((r) => r.url === "https://a.com/1");
 assert.deepEqual(priced.draft, { total: 8482, currency: "KES", unavailable: false });

 assert.deepEqual(d.lowStock.map((p) => p.name), ["Almost gone"]);
 assert.equal(d.recentOrders.length, 5);
 // Buyer emails and addresses stay off the home page.
 assert.ok(!JSON.stringify(d).includes("alice@example.com"));
});

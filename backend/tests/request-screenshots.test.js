// Screenshots with a request: the buyer shows their choices (colour, size...)
// on the shop's page. Only the buyer, the shop and Millie can see them.
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import mongoose from "mongoose";
import request from "supertest";
import { MongoMemoryServer } from "mongodb-memory-server";

const ORIGIN = "https://shop.test";
const KEY = "scout-key-0123456789abcdef";
const privateTmp = fs.mkdtempSync(path.join(os.tmpdir(), "store-private-"));
Object.assign(process.env, {
 NODE_ENV: "test",
 JWT_SECRET: "test-secret",
 DISPLAY_CURRENCY: "KES",
 PAYPAL_CURRENCY: "USD",
 EXCHANGE_RATE: "",
 PAYMENT_PAYPAL: "false",
 PAYMENT_MANUAL: "true",
 PRODUCT_REQUESTS: "true",
 ALLOWED_ORIGINS: ORIGIN,
 PRIVATE_UPLOAD_DIR: privateTmp,
 TELEGRAM_BOT_TOKEN: "test-bot",
 TELEGRAM_CHAT_ID: "42",
 SCOUT_WEBHOOK_SECRET: "webhook-secret-0123456789abcdef",
 SCOUT_API_KEY: KEY,
});

const { default: createApp } = await import("../app.js");
const { default: generateToken } = await import("../utils/generateToken.js");
const { default: User } = await import("../models/userModel.js");
const { default: ProductRequest } = await import("../models/productRequestModel.js");

const api = () => request.agent(app).set("Origin", ORIGIN);
const auth = (token) => ({ Cookie: `jwt=${token}` });
const shotDir = path.join(privateTmp, "requests");
const shotsOnDisk = () => (fs.existsSync(shotDir) ? fs.readdirSync(shotDir) : []);

const PNG = Buffer.concat([
 Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
 Buffer.from("rest of a tiny png"),
]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("tiny jpeg")]);

const calls = [];
const telegram = [];
const fake = http.createServer((req, res) => {
 let raw = "";
 req.on("data", (c) => (raw += c));
 req.on("end", () => {
  if (req.url === "/millie") calls.push(JSON.parse(raw));
  if (req.url === "/bottest-bot/sendMessage") telegram.push(JSON.parse(raw).text);
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end("{}");
 });
});

let mongo, app, aliceToken, bobToken, adminToken;
const settle = () => new Promise((r) => setTimeout(r, 150));
const askWith = (files, fields = {}, token = aliceToken) => {
 let r = api().post("/api/requests").set(auth(token));
 const all = { url: "https://www.temu.com/goods.html?id=1", details: "Blue, size L", qty: "1", ...fields };
 for (const [k, v] of Object.entries(all)) r = r.field(k, v);
 for (const [name, body, type] of files) r = r.attach("screenshots", body, { filename: name, contentType: type });
 return r;
};

before(async () => {
 mongo = await MongoMemoryServer.create();
 await mongoose.connect(mongo.getUri());
 await new Promise((resolve) => fake.listen(0, "127.0.0.1", resolve));
 const base = `http://127.0.0.1:${fake.address().port}`;
 process.env.TELEGRAM_API_URL = base;
 process.env.SCOUT_WEBHOOK_URL = `${base}/millie`;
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
 fs.rmSync(privateTmp, { recursive: true, force: true });
});

beforeEach(() => {
 calls.length = 0;
 telegram.length = 0;
});

test("a request can carry up to 3 screenshots, seen by the buyer, the shop and Millie only", async () => {
 const res = await askWith([
  ["choices.png", PNG, "image/png"],
  ["size.jpg", JPG, "image/jpeg"],
 ]);
 assert.equal(res.status, 201, res.text);
 const id = res.body._id;
 assert.deepEqual(
  res.body.screenshots.map((s) => s.url),
  [`/api/requests/${id}/screenshots/0`, `/api/requests/${id}/screenshots/1`]
 );
 assert.ok(!JSON.stringify(res.body).includes("shot-"), "where files are kept stays private");
 assert.equal(res.body.details, "Blue, size L");
 assert.equal(shotsOnDisk().length, 2);

 const mine = await request(app).get(`/api/requests/${id}/screenshots/0`).set(auth(aliceToken));
 assert.equal(mine.status, 200);
 assert.equal(mine.headers["content-type"], "image/png");
 assert.equal(mine.headers["x-content-type-options"], "nosniff");
 assert.deepEqual(Buffer.from(mine.body), PNG);
 assert.equal((await request(app).get(`/api/requests/${id}/screenshots/1`).set(auth(adminToken))).status, 200);
 assert.equal((await request(app).get(`/api/requests/${id}/screenshots/0`).set(auth(bobToken))).status, 404);
 assert.equal((await request(app).get(`/api/requests/${id}/screenshots/0`)).status, 401);
 assert.equal((await request(app).get(`/api/requests/${id}/screenshots/2`).set(auth(adminToken))).status, 404);
 assert.equal((await request(app).get(`/api/requests/${id}/screenshots/x`).set(auth(adminToken))).status, 404);
 // Not served from any public folder.
 assert.equal((await request(app).get(`/uploads/${shotsOnDisk()[0]}`)).status, 404);

 await settle();
 assert.deepEqual(calls[0].request.screenshots, [
  `${ORIGIN}/api/scout/requests/${id}/screenshots/0`,
  `${ORIGIN}/api/scout/requests/${id}/screenshots/1`,
 ]);
 const scout = (key) => {
  const r = request(app).get(`/api/scout/requests/${id}/screenshots/1`);
  return key ? r.set("Authorization", `Bearer ${key}`) : r;
 };
 assert.equal((await scout(KEY)).status, 200);
 assert.equal((await scout("wrong-key-0123456789")).status, 401);
 assert.equal((await scout()).status, 401);
 assert.match(telegram[0], /📷 2 screenshots/);
});

test("only real pictures, at most 3, under 5 MB, and nothing is kept when the request fails", async () => {
 const before = shotsOnDisk().length;
 const fakePng = await askWith([["fake.png", Buffer.from("<script>alert(1)</script>"), "image/png"]]);
 assert.equal(fakePng.status, 400);
 assert.match(fakePng.body.message, /jpg, png or webp/);
 const svg = await askWith([["x.svg", Buffer.from("<svg/>"), "image/svg+xml"]]);
 assert.equal(svg.status, 400);
 const four = await askWith(Array.from({ length: 4 }, (_, i) => [`${i}.png`, PNG, "image/png"]));
 assert.equal(four.status, 400);
 assert.match(four.body.message, /up to 3/);
 const big = await askWith([["big.png", Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]), "image/png"]]);
 assert.equal(big.status, 400);
 assert.match(big.body.message, /under 5 MB/);
 const badLink = await askWith([["ok.png", PNG, "image/png"]], { url: "not a link" });
 assert.equal(badLink.status, 400);
 assert.equal(shotsOnDisk().length, before, "no file left behind");
 assert.equal(await ProductRequest.countDocuments(), 1);
});

test("a request without screenshots still works as before", async () => {
 const json = await api()
  .post("/api/requests")
  .set(auth(bobToken))
  .send({ url: "https://www.amazon.com/dp/B0PLAIN", qty: 1 });
 assert.equal(json.status, 201);
 assert.equal(json.body.screenshots, undefined);
 const form = await askWith([], {}, bobToken);
 assert.equal(form.status, 201);
 assert.equal(form.body.qty, 1);
 await settle();
 assert.deepEqual(calls[0].request.screenshots, []);
});

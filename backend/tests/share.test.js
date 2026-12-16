// Link previews (what WhatsApp and others show for a shared link), the
// sitemap and robots.txt.
import { test, before, after, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import express from "express";
import mongoose from "mongoose";
import request from "supertest";
import { MongoMemoryServer } from "mongodb-memory-server";

Object.assign(process.env, {
 NODE_ENV: "test",
 JWT_SECRET: "test-secret",
 STORE_NAME: "Duka Ya Majuu",
 STORE_TAGLINE: "Shop the world, delivered in Kenya",
 STORE_LOGO_URL: "/images/logo.png",
 DISPLAY_CURRENCY: "KES",
 PAYMENT_PAYPAL: "false",
 PAYMENT_MANUAL: "true",
 ALLOWED_ORIGINS: "https://shop.test",
 PUBLIC_URL: "",
});

const { default: createApp } = await import("../app.js");
const { default: User } = await import("../models/userModel.js");
const { default: Product } = await import("../models/productModel.js");
const { getStoreSettings } = await import("../services/storeSettings.js");
const { previewTags, sharePageHandler, priceText } = await import("../services/sharePreview.js");

let mongo, app, page, dir, shoes, hidden;
const INDEX = '<!DOCTYPE html>\n<html>\n <head>\n  <meta charset="utf-8" />\n </head>\n <body><div id="root"></div></body>\n</html>\n';

before(async () => {
 mongo = await MongoMemoryServer.create();
 await mongoose.connect(mongo.getUri());
 await Promise.all([User.init(), Product.init()]);
 app = createApp();
 const admin = await User.create({ name: "Admin", email: "admin@example.com", password: "adminpass", isAdmin: true });
 const base = { user: admin._id, brand: "B", category: "Shoes", countInStock: 5 };
 shoes = await Product.create({
  ...base,
  name: 'Air "Runner" <Max>',
  image: "/uploads/runner.jpg",
  description: "Light running shoes,\n  great for   Nairobi mornings.",
  price: 12500,
 });
 hidden = await Product.create({ ...base, name: "Secret", image: "https://cdn.test/s.jpg", description: "D", price: 1, isPublished: false });

 // The production page handler, on its own little app with a stand-in index.html.
 dir = await fs.mkdtemp(path.join(os.tmpdir(), "share-"));
 await fs.writeFile(path.join(dir, "index.html"), INDEX);
 page = express();
 page.get("/{*splat}", sharePageHandler(path.join(dir, "index.html"), getStoreSettings));
});

after(async () => {
 await fs.rm(dir, { recursive: true, force: true });
 await mongoose.disconnect();
 await mongo?.stop();
});

const meta = (html, key) => {
 const m = new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"`).exec(html);
 return m && m[1];
};

describe("link previews", () => {
 test("a product link shows its photo, name, price and description", async () => {
  const res = await request(page).get(`/product/${shoes._id}`);
  assert.equal(res.status, 200);
  assert.match(res.headers["content-type"], /html/);
  const html = res.text;
  assert.ok(html.includes('<div id="root"></div>'), "still the shop's page");
  assert.equal(meta(html, "og:title"), "Air &quot;Runner&quot; &lt;Max&gt; · KES 12,500");
  assert.equal(meta(html, "og:image"), "https://shop.test/uploads/runner.jpg");
  assert.equal(meta(html, "og:url"), `https://shop.test/product/${shoes._id}`);
  assert.equal(meta(html, "og:type"), "product");
  assert.equal(meta(html, "og:description"), "Light running shoes, great for Nairobi mornings.");
  assert.equal(meta(html, "product:price:amount"), "12500");
  assert.equal(meta(html, "product:price:currency"), "KES");
  assert.equal(meta(html, "twitter:card"), "summary_large_image");
  assert.ok(html.indexOf("og:title") < html.indexOf("</head>"), "tags sit in the head");
  assert.ok(!html.includes("<Max>"), "names are escaped");
 });

 test("other pages, hidden products and odd ids show the store itself", async () => {
  for (const p of ["/", "/info/terms", `/product/${hidden._id}`, "/product/not-an-id", `/product/${new mongoose.Types.ObjectId()}`]) {
   const html = (await request(page).get(p)).text;
   assert.equal(meta(html, "og:title"), "Duka Ya Majuu: Shop the world, delivered in Kenya", p);
   assert.equal(meta(html, "og:image"), "https://shop.test/images/logo.png", p);
   assert.equal(meta(html, "og:type"), "website", p);
   // The header shows the name and logo before the settings load.
   assert.equal(meta(html, "store-name"), "Duka Ya Majuu", p);
   assert.equal(meta(html, "store-logo"), "/images/logo.png", p);
   assert.ok(!html.includes("Secret"), p);
  }
 });

 test("only https or the shop's own pictures are used", () => {
  const settings = { storeName: "S", displayCurrency: "KES", logoUrl: "" };
  const tags = (image) => previewTags({ settings, base: "https://shop.test", path: "/product/1", product: { name: "X", description: "", image, price: 5 } });
  assert.equal(meta(tags("https://cdn.test/a.jpg"), "og:image"), "https://cdn.test/a.jpg");
  for (const bad of ["http://cdn.test/a.jpg", "javascript:alert(1)", "data:image/png;base64,AA", "//evil.test/a.jpg"]) {
   assert.equal(meta(tags(bad), "og:image"), null, bad);
  }
  assert.equal(priceText(1234.5, "KES"), "KES 1,234.50");
  assert.equal(priceText(99, ""), "99");
 });
});

describe("a new frontend build", () => {
 test("shows without restarting the store", async () => {
  const file = path.join(dir, "index.html");
  const first = (await request(page).get("/")).text;
  assert.ok(first.includes('<div id="root"></div>'));
  // A rebuild swaps the page for one that loads new scripts.
  await fs.writeFile(file, INDEX.replace("</head>", ' <script src="/assets/index-new.js"></script>\n </head>'));
  const later = new Date(Date.now() + 5000);
  await fs.utimes(file, later, later);
  const second = (await request(page).get("/")).text;
  assert.ok(second.includes("/assets/index-new.js"), "serves the rebuilt page");
  await fs.writeFile(file, INDEX);
 });
});

describe("search engines", () => {
 test("the sitemap lists the home page, help pages and published products only", async () => {
  const res = await request(app).get("/sitemap.xml");
  assert.equal(res.status, 200);
  assert.match(res.headers["content-type"], /xml/);
  assert.ok(res.text.includes("<loc>https://shop.test/</loc>"));
  assert.ok(res.text.includes("<loc>https://shop.test/info/returns</loc>"));
  assert.ok(res.text.includes(`<loc>https://shop.test/product/${shoes._id}</loc>`));
  assert.ok(!res.text.includes(String(hidden._id)));
 });

 test("robots.txt keeps crawlers out of private pages and points to the sitemap", async () => {
  const res = await request(app).get("/robots.txt");
  assert.equal(res.status, 200);
  assert.match(res.text, /Disallow: \/admin\//);
  assert.match(res.text, /Disallow: \/order\//);
  assert.match(res.text, /Sitemap: https:\/\/shop\.test\/sitemap\.xml/);
 });
});

// Runs the real app for the Playwright smoke test: production mode (built
// frontend, Secure cookies, CSP) on an in-memory MongoDB seeded from
// backend/data. PayPal is never called: the browser test stubs the SDK.
// M-Pesa goes to a fake Daraja below, where every prompt is paid at once.
import crypto from "node:crypto";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

Object.assign(process.env, {
 NODE_ENV: "production",
 JWT_SECRET: crypto.randomBytes(32).toString("hex"),
 PAYPAL_CLIENT_ID: "e2e-client-id",
 PAYPAL_CLIENT_SECRET: "e2e-client-secret",
 PAYPAL_API_URL: "http://127.0.0.1:9", // unreachable on purpose
 ALLOWED_ORIGINS: `http://localhost:${Number(process.env.PORT) || 5055}`,
 STORE_NAME: "Demo Store",
 CONTACT_WHATSAPP: "971500000000",
 CONTACT_EMAIL: "hello@example.com",
 DISPLAY_CURRENCY: "AED",
 PAYPAL_CURRENCY: "USD",
 EXCHANGE_RATE: "3.6725",
 SHIPPING_PRICE: "25",
 FREE_SHIPPING_THRESHOLD: "500",
 TAX_RATE: "0.05",
 PRIVATE_UPLOAD_DIR: fs.mkdtempSync(path.join(os.tmpdir(), "e2e-private-")),
 LOGIN_RATE_LIMIT: "100",
});

// ---- Fake Daraja: accepts every prompt and reports it paid ----
let pushes = 0;
const daraja = http.createServer((req, res) => {
 const send = (body) => {
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
 };
 let raw = "";
 req.on("data", (c) => (raw += c));
 req.on("end", () => {
  // Fake Millie: takes every new request and does nothing (the test drafts).
  if (req.url === "/millie") return send({ ok: true });
  if (req.url.startsWith("/oauth/v1/generate")) {
   return send({ access_token: "e2e-mpesa-token", expires_in: "3599" });
  }
  if (req.url === "/mpesa/stkpush/v1/processrequest") {
   pushes++;
   return send({
    MerchantRequestID: `E2E-MR-${pushes}`,
    CheckoutRequestID: `ws_CO_E2E_${pushes}`,
    ResponseCode: "0",
    ResponseDescription: "Success. Request accepted for processing",
   });
  }
  if (req.url === "/mpesa/stkpushquery/v1/query") {
   const { CheckoutRequestID } = JSON.parse(raw || "{}");
   return send({ ResponseCode: "0", CheckoutRequestID, ResultCode: "0", ResultDesc: "Processed" });
  }
  res.writeHead(404);
  res.end();
 });
});
await new Promise((resolve) => daraja.listen(0, "127.0.0.1", resolve));
Object.assign(process.env, {
 MPESA_API_URL: `http://127.0.0.1:${daraja.address().port}`,
 MPESA_CONSUMER_KEY: "e2e",
 MPESA_CONSUMER_SECRET: "e2e",
 MPESA_SHORTCODE: "174379",
 MPESA_PASSKEY: "e2e",
 MPESA_CALLBACK_URL: "https://shop.e2e.invalid",
 MPESA_CALLBACK_SECRET: crypto.randomBytes(16).toString("hex"),
 SCOUT_WEBHOOK_URL: `http://127.0.0.1:${daraja.address().port}/millie`,
 SCOUT_WEBHOOK_SECRET: crypto.randomBytes(16).toString("hex"),
 SCOUT_API_KEY: "e2e-scout-key",
});

const { default: createApp } = await import("../app.js");
const { default: users } = await import("../data/demoUsers.js");
const { seedDemo, seedOffeet } = await import("../data/seed.js");
const { default: User } = await import("../models/userModel.js");

const mongo = await MongoMemoryServer.create();
await mongoose.connect(mongo.getUri());

// Production mode seeds no users, so add the demo ones here (pre-hashed:
// insertMany skips the save hook), then the demo set and Offeet's drafts.
await User.insertMany(users);
await seedDemo();
await seedOffeet();

const port = Number(process.env.PORT) || 5055;
const server = createApp().listen(port, "127.0.0.1", () =>
 console.log(`e2e server on http://localhost:${port}`)
);

const stop = async () => {
 server.close();
 daraja.close();
 await mongoose.disconnect();
 await mongo.stop();
 process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

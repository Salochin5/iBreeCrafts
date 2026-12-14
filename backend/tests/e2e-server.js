// Runs the real app for the Playwright smoke test: production mode (built
// frontend, Secure cookies, CSP) on an in-memory MongoDB seeded from
// backend/data. PayPal is never called: the browser test stubs the SDK.
import crypto from "node:crypto";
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
 await mongoose.disconnect();
 await mongo.stop();
 process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

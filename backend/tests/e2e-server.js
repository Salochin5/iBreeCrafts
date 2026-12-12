// Runs the real app for the Playwright smoke test: production mode (built
// frontend, Secure cookies, CSP) on an in-memory MongoDB seeded from
// backend/data. PayPal is never called: the browser test stubs the SDK.
import crypto from "node:crypto";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

Object.assign(process.env, {
 NODE_ENV: "production",
 JWT_SECRET: crypto.randomBytes(32).toString("hex"),
 PAYPAL_CLIENT_ID: "e2e-client-id",
 PAYPAL_CLIENT_SECRET: "e2e-client-secret",
 PAYPAL_API_URL: "http://127.0.0.1:9", // unreachable on purpose
});

const { default: createApp } = await import("../app.js");
const { default: users } = await import("../data/users.js");
const { default: products } = await import("../data/products.js");
const { default: User } = await import("../models/userModel.js");
const { default: Product } = await import("../models/productModel.js");

const mongo = await MongoMemoryServer.create();
await mongoose.connect(mongo.getUri());

// users.js holds pre-hashed passwords: insertMany skips the save hook.
const created = await User.insertMany(users);
await Product.insertMany(products.map((p) => ({ ...p, user: created[0]._id })));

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

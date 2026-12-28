// Account safety: the current password, signing out other sessions, and the
// minimum password length.
import { test, before, beforeEach, after, describe } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import request from "supertest";
import { MongoMemoryServer } from "mongodb-memory-server";

const ORIGIN = "https://shop.test";
Object.assign(process.env, {
 NODE_ENV: "test",
 JWT_SECRET: "test-secret",
 ALLOWED_ORIGINS: ORIGIN,
 TELEGRAM_BOT_TOKEN: "",
 EMAIL_API_KEY: "",
 LOGIN_RATE_LIMIT: "100",
});

const { default: createApp } = await import("../app.js");
const { default: generateToken } = await import("../utils/generateToken.js");
const { default: User } = await import("../models/userModel.js");

const OLD = "old-password";
const NEW = "new-password";
let mongo, app, alice;

const browser = () => request.agent(app).set("Origin", ORIGIN);
const login = (agent, password, email = "alice@example.com") =>
 agent.post("/api/users/login").send({ email, password });
const signedIn = async (email) => {
 const agent = browser();
 assert.equal((await login(agent, OLD, email)).status, 200);
 return agent;
};
const change = (agent, body) => agent.put("/api/users/profile").send(body);
const profileStatus = async (agent) => (await agent.get("/api/users/profile")).status;

before(async () => {
 mongo = await MongoMemoryServer.create();
 await mongoose.connect(mongo.getUri());
 await User.init();
 app = createApp();
});

beforeEach(async () => {
 await User.deleteMany({});
 [alice] = await User.create([
  { name: "Alice", email: "alice@example.com", password: OLD },
  { name: "Admin", email: "admin@example.com", password: OLD, isAdmin: true },
 ]);
});

after(async () => {
 await mongoose.disconnect();
 await mongo?.stop();
});

describe("current password", () => {
 test("a new email or password is refused without the right current password", async () => {
  const agent = await signedIn();
  for (const body of [
   { email: "thief@example.com" },
   { email: "thief@example.com", currentPassword: "wrong-password" },
   { password: NEW },
   { password: NEW, currentPassword: "wrong-password" },
   { password: NEW, currentPassword: { $gt: "" } },
  ]) {
   const res = await change(agent, body);
   assert.equal(res.status, 400, JSON.stringify(body));
   assert.match(res.body.message, /current password/);
  }
  assert.equal((await User.findById(alice._id)).email, "alice@example.com");
  assert.equal((await login(browser(), NEW)).status, 401);
  assert.equal((await login(browser(), OLD)).status, 200);
 });

 test("the right one lets both through, and a new name needs none", async () => {
  const agent = await signedIn();
  assert.equal((await change(agent, { name: "Alicia", email: "Alice@example.com" })).status, 200);
  const res = await change(agent, { email: "alicia@example.com", password: NEW, currentPassword: OLD });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal((await login(browser(), NEW, "alicia@example.com")).status, 200);
 });
});

describe("other sessions", () => {
 test("a password change refuses every other session and keeps this one", async () => {
  const here = await signedIn();
  const phone = await signedIn();
  assert.equal((await change(here, { password: NEW, currentPassword: OLD })).status, 200);

  assert.equal(await profileStatus(phone), 401);
  assert.deepEqual((await phone.get("/api/users/session")).body, { user: null });
  assert.equal(await profileStatus(here), 200);

  // Each later change signs the others out again.
  const laptop = browser();
  assert.equal((await login(laptop, NEW)).status, 200);
  assert.equal((await change(here, { password: OLD, currentPassword: NEW })).status, 200);
  assert.equal(await profileStatus(laptop), 401);
  assert.equal(await profileStatus(here), 200);

  // A login from before this check existed carries no stamp: refused too.
  const old = await browser().get("/api/users/profile").set("Cookie", `jwt=${generateToken(alice._id)}`);
  assert.equal(old.status, 401);
 });

 test("changing the name or email signs nobody out", async () => {
  const here = await signedIn();
  const phone = await signedIn();
  assert.equal((await change(here, { name: "Al", email: "al@example.com", currentPassword: OLD })).status, 200);
  assert.equal(await profileStatus(phone), 200);
 });

 test("a password set by the admin signs the user out, and the stamp stays private", async () => {
  const phone = await signedIn();
  const admin = await signedIn("admin@example.com");
  const adminPhone = await signedIn("admin@example.com");
  assert.equal((await admin.put(`/api/users/${alice._id}`).send({ password: NEW })).status, 200);
  assert.equal(await profileStatus(phone), 401);
  assert.equal((await admin.get(`/api/users/${alice._id}`)).body.sessionStamp, undefined);

  // The admin's own password, from the same page: only this session stays.
  const { body: me } = await admin.get("/api/users/profile");
  assert.equal((await admin.put(`/api/users/${me._id}`).send({ password: NEW })).status, 200);
  assert.equal(await profileStatus(admin), 200);
  assert.equal(await profileStatus(adminPhone), 401);
 });
});

describe("password length", () => {
 test("the server refuses a new password under 8 characters everywhere one is set", async () => {
  const joined = await browser()
   .post("/api/users")
   .send({ name: "Bob", email: "bob@example.com", password: "1234567" });
  assert.equal(joined.status, 400);
  assert.match(joined.body.message, /at least 8 characters/);
  assert.equal(await User.countDocuments({ email: "bob@example.com" }), 0);

  const agent = await signedIn();
  const admin = await signedIn("admin@example.com");
  for (const password of ["1234567", " ", 12345678]) {
   const own = await change(agent, { password, currentPassword: OLD });
   assert.equal(own.status, 400, `profile: ${password}`);
   assert.match(own.body.message, /at least 8 characters/);
   const byAdmin = await admin.put(`/api/users/${alice._id}`).send({ password });
   assert.equal(byAdmin.status, 400, `admin: ${password}`);
  }
  assert.equal((await login(browser(), OLD)).status, 200);
  assert.equal(await profileStatus(agent), 200);
 });

 test("8 characters are enough", async () => {
  const joined = await browser()
   .post("/api/users")
   .send({ name: "Bob", email: "bob@example.com", password: "12345678" });
  assert.equal(joined.status, 201, JSON.stringify(joined.body));
 });
});

// Last: it uses up this address's tries.
test("guessing the current password is rate-limited", async () => {
 const agent = await signedIn();
 let last;
 for (let i = 0; i < 11; i++) last = await change(agent, { password: NEW, currentPassword: `guess-${i}` });
 assert.equal(last.status, 429);
});

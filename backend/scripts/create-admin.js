// One-time: create the first admin. Refuses if an admin already exists.
//   npm run create-admin -- --name "Rango" --email rango@example.com
// The password is asked for (hidden) or read from stdin when piped.
import readline from "node:readline";
import { parseArgs } from "node:util";
import mongoose from "mongoose";
import dotenv from "dotenv";
import connectDB from "../config/db.js";
import User from "../models/userModel.js";

dotenv.config({ quiet: true });

const MIN_PASSWORD = 10;

const readPassword = async () => {
 if (!process.stdin.isTTY) {
  let data = "";
  for await (const chunk of process.stdin) data += chunk;
  return data.split(/\r?\n/)[0];
 }
 const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
 // Hide what is typed.
 rl._writeToOutput = (s) => {
  if (s.includes("Password")) rl.output.write(s);
 };
 const ask = (q) => new Promise((resolve) => rl.question(q, resolve));
 const first = await ask(`Password (at least ${MIN_PASSWORD} characters): `);
 rl.output.write("\n");
 const again = await ask("Password again: ");
 rl.output.write("\n");
 rl.close();
 if (first !== again) throw new Error("Passwords do not match");
 return first;
};

const main = async () => {
 const { values } = parseArgs({ options: { name: { type: "string" }, email: { type: "string" } } });
 const name = values.name?.trim();
 const email = values.email?.trim().toLowerCase();
 if (!name || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  throw new Error('Usage: npm run create-admin -- --name "Your Name" --email you@example.com');
 }

 await connectDB();
 if (await User.exists({ isAdmin: true })) {
  throw new Error("An admin already exists. Promote other users from the admin Users screen.");
 }
 if (await User.exists({ email })) throw new Error(`A user with ${email} already exists`);

 const password = await readPassword();
 if (typeof password !== "string" || password.length < MIN_PASSWORD) {
  throw new Error(`Password must be at least ${MIN_PASSWORD} characters`);
 }
 await User.create({ name, email, password, isAdmin: true });
 console.log(`Admin ${email} created.`);
};

try {
 await main();
 await mongoose.disconnect();
 process.exit(0);
} catch (error) {
 console.error(error.message);
 await mongoose.disconnect().catch(() => {});
 process.exit(1);
}

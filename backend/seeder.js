// npm run seed:demo    demo catalogue (+ demo users outside production)
// npm run seed:offeet  Offeet's services as unpublished drafts
// npm run seed:reset   wipe orders, products and users (never in production)
// npm run seed:clear-demo  remove demo products, demo users and their orders
// npm run seed:samples  launch products with sample pictures, for testing
// npm run seed:clear-samples  remove those sample products
import mongoose from "mongoose";
import dotenv from "dotenv";
import connectDB from "./config/db.js";
import { seedDemo, seedOffeet, resetAll, clearDemo, seedSamples, clearSamples } from "./data/seed.js";

dotenv.config({ quiet: true });

const commands = {
 demo: async () => console.log(`Demo set: ${await seedDemo()} products (all named [Demo] ...)`),
 offeet: async () => console.log(`Offeet drafts: ${await seedOffeet()} services (unpublished)`),
 "clear-demo": async () => {
  const gone = await clearDemo();
  console.log(
   `Demo data removed: ${gone.products} products, ${gone.users} users, ${gone.orders} orders.`
  );
 },
 samples: async () => {
  const { added, total } = await seedSamples();
  console.log(`Sample products: ${added} added (${total - added} were already there).`);
 },
 "clear-samples": async () => console.log(`Sample products removed: ${await clearSamples()}.`),
 reset: async () => {
  await resetAll();
  console.log("Orders, products and users deleted.");
 },
};

const command = commands[process.argv[2]];
if (!command) {
 console.error(`Usage: node backend/seeder ${Object.keys(commands).join("|")}`);
 process.exit(1);
}

try {
 await connectDB();
 await command();
 await mongoose.disconnect();
 process.exit(0);
} catch (error) {
 console.error(`${error.message}`);
 process.exit(1);
}

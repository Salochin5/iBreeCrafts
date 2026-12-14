import dotenv from "dotenv";
import connectDB from "./config/db.js";
import createApp from "./app.js";
import { checkEnvStoreSettings, requireJwtSecret } from "./config/settings.js";
import { demoLeftovers } from "./data/seed.js";

dotenv.config({ quiet: true });

const start = async () => {
 // Fail fast on missing or invalid config.
 requireJwtSecret();
 checkEnvStoreSettings();

 await connectDB();

 // Never go live with the demo set (products named [Demo] and users such as
 // admin@example.com, whose password is public).
 if (process.env.NODE_ENV === "production") {
  const left = await demoLeftovers();
  if (left.products || left.users) {
   throw new Error(
    `Demo data is still in the database (${left.products} demo products, ${left.users} demo users). ` +
     "Run `npm run seed:clear-demo`, then start the store again."
   );
  }
 }

 const app = createApp();
 const PORT = process.env.PORT || 5000;
 app.listen(PORT, () =>
  console.log(`Server running in ${process.env.NODE_ENV} mode on port ${PORT}`)
 );
};

start().catch((error) => {
 console.error(`Error: ${error.message}`);
 process.exit(1);
});

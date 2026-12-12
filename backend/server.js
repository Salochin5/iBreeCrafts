import dotenv from "dotenv";
import connectDB from "./config/db.js";
import createApp from "./app.js";
import { checkEnvStoreSettings, requireJwtSecret } from "./config/settings.js";

dotenv.config({ quiet: true });

const start = async () => {
 // Fail fast on missing or invalid config.
 requireJwtSecret();
 checkEnvStoreSettings();

 await connectDB();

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

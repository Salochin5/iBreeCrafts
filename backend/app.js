import path from "path";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import cookieParser from "cookie-parser";
import { notFound, errorHandler } from "./middleware/errorMiddleware.js";
import { uploadDir, paypalConfig } from "./config/settings.js";
import originCheck from "./middleware/originCheck.js";
import { protect } from "./middleware/authMiddleware.js";
import { getStoreSettings } from "./services/storeSettings.js";
import { downloadFile } from "./controllers/orderController.js";
import { mpesaCallback } from "./controllers/mpesaController.js";
import { saveDraft, scoutScreenshot } from "./controllers/requestController.js";
import { scoutAuth } from "./utils/scout.js";
import { sharePageHandler, sitemapHandler, robotsHandler } from "./services/sharePreview.js";
import settingsRoutes from "./routes/settingsRoutes.js";

import productRoutes from "./routes/productRoutes.js";
import userRoutes from "./routes/userRoutes.js";
import orderRoutes from "./routes/orderRoutes.js";
import uploadRoutes from "./routes/uploadRoutes.js";
import requestRoutes from "./routes/requestRoutes.js";
import dashboardRoutes from "./routes/dashboardRoutes.js";

const PAYPAL = ["https://*.paypal.com", "https://*.paypalobjects.com"];

const createApp = () => {
 const app = express();

 // Behind a reverse proxy set TRUST_PROXY (e.g. "1") so rate limits see real client IPs.
 if (process.env.TRUST_PROXY) {
  const tp = process.env.TRUST_PROXY;
  app.set("trust proxy", /^\d+$/.test(tp) ? Number(tp) : tp);
 }

 app.use(
  helmet({
   contentSecurityPolicy: {
    directives: {
     defaultSrc: ["'self'"],
     scriptSrc: ["'self'", ...PAYPAL],
     styleSrc: ["'self'", "'unsafe-inline'"],
     fontSrc: ["'self'", "data:"],
     imgSrc: ["'self'", "data:", "blob:", ...PAYPAL],
     connectSrc: ["'self'", ...PAYPAL],
     frameSrc: ["'self'", ...PAYPAL],
    },
   },
  })
 );

 if (process.env.NODE_ENV === "development") {
  app.use(morgan("dev"));
 }

 app.use(express.json({ limit: "100kb" }));
 app.use(cookieParser());

 // Safaricom posts payment results here (server to server, no Origin), so it
 // comes before the origin check. The secret in the path guards it.
 app.post("/api/mpesa/callback/:secret", mpesaCallback);
 // Millie, the scout agent, sends draft prices here (server to server, no
 // Origin). Her key (SCOUT_API_KEY) guards it.
 app.put("/api/scout/requests/:id/draft", scoutAuth, saveDraft);
 app.get("/api/scout/requests/:id/screenshots/:n", scoutAuth, scoutScreenshot);

 // Anything that changes something must come from an allowed origin.
 app.use("/api", originCheck);

 app.use("/api/products", productRoutes);
 app.use("/api/users", userRoutes);
 app.use("/api/orders", orderRoutes);
 app.use("/api/upload", uploadRoutes);
 app.use("/api/requests", requestRoutes);
 app.use("/api/settings", settingsRoutes);
 app.use("/api/dashboard", dashboardRoutes);
 app.get("/api/downloads/:token", protect, downloadFile);

 // Public: the client ID is meant for the browser. The secret never leaves the server.
 app.get("/api/config/paypal", async (req, res, next) => {
  try {
   const { chargeCurrency, paymentMethods } = await getStoreSettings();
   const { clientId } = paypalConfig();
   res.json({
    clientId: paymentMethods.paypal ? clientId ?? null : null,
    currency: chargeCurrency,
   });
  } catch (error) {
   next(error);
  }
 });

 const root = path.resolve();
 app.use("/uploads", express.static(path.resolve(root, uploadDir())));

 // For search engines: every product, and what not to crawl.
 app.get("/sitemap.xml", sitemapHandler(getStoreSettings));
 app.get("/robots.txt", robotsHandler(getStoreSettings));

 if (process.env.NODE_ENV === "production") {
  const build = path.join(root, "frontend", "build");
  // index: false so the home page, too, goes through the handler below.
  app.use(express.static(build, { index: false }));
  // Every shop page is index.html with its link preview (photo, name, price).
  const sharePage = sharePageHandler(path.join(build, "index.html"), getStoreSettings);
  app.get("/{*splat}", (req, res, next) => {
   if (req.path.startsWith("/api/")) return next();
   return sharePage(req, res, next);
  });
 } else {
  app.get("/", (req, res) => {
   res.send("API is running....");
  });
 }

 app.use(notFound);
 app.use(errorHandler);

 return app;
};

export default createApp;

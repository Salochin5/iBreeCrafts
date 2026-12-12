// Central, validated config. Server-only values (secrets, paths) come from the
// environment; store settings come from the environment as defaults and can be
// overridden by an admin (see services/storeSettings.js).

const numberFromEnv = (name, fallback) => {
 const raw = process.env[name];
 if (raw === undefined || raw === "") return fallback;
 const value = Number(raw);
 if (!Number.isFinite(value) || value < 0) {
  throw new Error(`${name} must be a non-negative number, got "${raw}"`);
 }
 return value;
};

const boolFromEnv = (name, fallback) => {
 const raw = process.env[name];
 if (raw === undefined || raw === "") return fallback;
 if (/^(1|true|yes|on)$/i.test(raw)) return true;
 if (/^(0|false|no|off)$/i.test(raw)) return false;
 throw new Error(`${name} must be true or false, got "${raw}"`);
};

const env = (name, fallback = "") => process.env[name] ?? fallback;

export const paypalConfig = () => ({
 apiUrl: process.env.PAYPAL_API_URL || "https://api-m.sandbox.paypal.com",
 clientId: process.env.PAYPAL_CLIENT_ID,
 clientSecret: process.env.PAYPAL_CLIENT_SECRET,
});

export const telegramConfig = () => ({
 apiUrl: process.env.TELEGRAM_API_URL || "https://api.telegram.org",
 botToken: process.env.TELEGRAM_BOT_TOKEN || "",
 chatId: process.env.TELEGRAM_CHAT_ID || "",
});

export const uploadDir = () => process.env.UPLOAD_DIR || "uploads";

// Digital products live here. Never served statically.
export const privateUploadDir = () => process.env.PRIVATE_UPLOAD_DIR || "private";

export const digitalMaxBytes = () =>
 Math.round(numberFromEnv("DIGITAL_MAX_MB", 200) * 1024 * 1024);

export const downloadLinkTtlSeconds = () =>
 Math.max(1, Math.round(numberFromEnv("DOWNLOAD_LINK_TTL_SECONDS", 300)));

export const requireJwtSecret = () => {
 const secret = process.env.JWT_SECRET;
 if (!secret) throw new Error("JWT_SECRET is not set");
 return secret;
};

// ---- Store settings ----

// Currencies PayPal accepts with two decimals (JPY, HUF and TWD are left out
// because they have none, and all maths here is in cents).
export const PAYPAL_CURRENCIES = [
 "AUD", "BRL", "CAD", "CHF", "CNY", "CZK", "DKK", "EUR", "GBP", "HKD", "ILS",
 "MXN", "MYR", "NOK", "NZD", "PHP", "PLN", "SEK", "SGD", "THB", "USD",
];

const DEV_ORIGINS = ["http://localhost:3000", "http://localhost:5000"];

const listFromEnv = (name) =>
 env(name)
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

/** Store settings as the environment gives them (before admin overrides). */
export const envStoreSettings = () => {
 const displayCurrency = env("DISPLAY_CURRENCY", "AED").toUpperCase();
 const chargeCurrency = env("PAYPAL_CURRENCY", "USD").toUpperCase();
 const allowedOrigins = listFromEnv("ALLOWED_ORIGINS");
 return {
  storeName: env("STORE_NAME", "My Store"),
  tagline: env("STORE_TAGLINE", ""),
  logoUrl: env("STORE_LOGO_URL", ""),
  colors: {
   primary: env("STORE_PRIMARY_COLOR", ""),
   navbar: env("STORE_NAVBAR_COLOR", ""),
  },
  contact: {
   whatsapp: env("CONTACT_WHATSAPP", ""),
   email: env("CONTACT_EMAIL", ""),
   instagram: env("CONTACT_INSTAGRAM", ""),
   facebook: env("CONTACT_FACEBOOK", ""),
   tiktok: env("CONTACT_TIKTOK", ""),
   website: env("CONTACT_WEBSITE", ""),
  },
  displayCurrency,
  chargeCurrency,
  exchangeRate: numberFromEnv(
   "EXCHANGE_RATE",
   displayCurrency === chargeCurrency ? 1 : 3.6725
  ),
  taxRate: numberFromEnv("TAX_RATE", 0),
  shippingPrice: numberFromEnv("SHIPPING_PRICE", 0),
  freeShippingThreshold: numberFromEnv("FREE_SHIPPING_THRESHOLD", 0),
  allowedOrigins:
   allowedOrigins.length || process.env.NODE_ENV === "production"
    ? allowedOrigins
    : DEV_ORIGINS,
  paymentMethods: {
   paypal: boolFromEnv("PAYMENT_PAYPAL", true),
   manual: boolFromEnv("PAYMENT_MANUAL", true),
  },
  manualPaymentInstructions: env(
   "MANUAL_PAYMENT_INSTRUCTIONS",
   "Message us on WhatsApp with your order number and we will send you our bank details. Your order is confirmed once the payment arrives."
  ),
  serviceFollowUp: env(
   "SERVICE_FOLLOW_UP",
   "Thank you! We will contact you on WhatsApp or by email within one working day to get started."
  ),
 };
};

// ---- Validation (used for both .env defaults and admin edits) ----

export class SettingsError extends Error {
 constructor(message) {
  super(message);
  this.status = 400;
 }
}

const fail = (message) => {
 throw new SettingsError(message);
};

const text = (value, name, max, { required = false } = {}) => {
 if (value === undefined || value === null) value = "";
 if (typeof value !== "string") fail(`${name} must be text`);
 const v = value.trim();
 if (required && !v) fail(`${name} is required`);
 if (v.length > max) fail(`${name} must be at most ${max} characters`);
 return v;
};

const httpsUrl = (value, name) => {
 const v = text(value, name, 500);
 if (!v) return "";
 let url;
 try {
  url = new URL(v);
 } catch {
  fail(`${name} must be a full https:// link`);
 }
 if (url.protocol !== "https:") fail(`${name} must be a full https:// link`);
 return url.href;
};

const color = (value, name) => {
 const v = text(value, name, 7);
 if (v && !/^#[0-9a-fA-F]{6}$/.test(v)) fail(`${name} must be a colour like #1a2b3c`);
 return v.toLowerCase();
};

const number = (value, name, { min = 0, max = 1e9 } = {}) => {
 const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
 if (typeof n !== "number" || !Number.isFinite(n) || n < min || n > max) {
  fail(`${name} must be a number from ${min} to ${max}`);
 }
 return n;
};

export const normalizeOrigin = (value) => {
 if (typeof value !== "string") return null;
 try {
  const url = new URL(value.trim());
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  return url.origin;
 } catch {
  return null;
 }
};

/**
 * Validate a full set of store settings. Returns a clean copy; throws a
 * SettingsError (status 400) naming the first problem.
 */
export const validateStoreSettings = (s) => {
 if (!s || typeof s !== "object") fail("Settings are required");
 const logoUrl = text(s.logoUrl, "Logo", 500);
 if (logoUrl && !/^\/[^/\\]/.test(logoUrl) && !/^https:\/\//.test(logoUrl)) {
  fail("Logo must be a path on this site (/uploads/...) or an https:// link");
 }

 const whatsapp = text(s.contact?.whatsapp, "WhatsApp number", 20).replace(/[\s()+-]/g, "");
 if (whatsapp && !/^\d{7,15}$/.test(whatsapp)) {
  fail("WhatsApp number must be 7 to 15 digits, with the country code");
 }
 const email = text(s.contact?.email, "Contact email", 200);
 if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail("Contact email is not valid");

 const displayCurrency = text(s.displayCurrency, "Display currency", 3, { required: true }).toUpperCase();
 if (!/^[A-Z]{3}$/.test(displayCurrency)) fail("Display currency must be a 3-letter code");
 const chargeCurrency = text(s.chargeCurrency, "PayPal currency", 3, { required: true }).toUpperCase();
 if (!PAYPAL_CURRENCIES.includes(chargeCurrency)) {
  fail(`PayPal currency must be one of ${PAYPAL_CURRENCIES.join(", ")}`);
 }
 const exchangeRate = number(s.exchangeRate, "Exchange rate", { min: 0.000001, max: 1e6 });
 if (displayCurrency === chargeCurrency && exchangeRate !== 1) {
  fail("Exchange rate must be 1 when both currencies are the same");
 }

 if (!Array.isArray(s.allowedOrigins)) fail("Allowed origins must be a list");
 const allowedOrigins = [];
 for (const o of s.allowedOrigins) {
  const origin = normalizeOrigin(o);
  if (!origin) fail(`Allowed origin "${o}" must look like https://shop.example.com`);
  if (!allowedOrigins.includes(origin)) allowedOrigins.push(origin);
 }
 if (allowedOrigins.length > 50) fail("At most 50 allowed origins");

 const paymentMethods = {
  paypal: s.paymentMethods?.paypal === true,
  manual: s.paymentMethods?.manual === true,
 };
 if (!paymentMethods.paypal && !paymentMethods.manual) {
  fail("At least one payment method must be on");
 }

 return {
  storeName: text(s.storeName, "Store name", 60, { required: true }),
  tagline: text(s.tagline, "Tagline", 200),
  logoUrl,
  colors: {
   primary: color(s.colors?.primary, "Primary colour"),
   navbar: color(s.colors?.navbar, "Navbar colour"),
  },
  contact: {
   whatsapp,
   email,
   instagram: httpsUrl(s.contact?.instagram, "Instagram link"),
   facebook: httpsUrl(s.contact?.facebook, "Facebook link"),
   tiktok: httpsUrl(s.contact?.tiktok, "TikTok link"),
   website: httpsUrl(s.contact?.website, "Website link"),
  },
  displayCurrency,
  chargeCurrency,
  exchangeRate,
  taxRate: number(s.taxRate, "Tax rate", { max: 1 }),
  shippingPrice: number(s.shippingPrice, "Shipping price"),
  freeShippingThreshold: number(s.freeShippingThreshold, "Free shipping threshold"),
  allowedOrigins,
  paymentMethods,
  manualPaymentInstructions: text(s.manualPaymentInstructions, "Manual payment instructions", 2000),
  serviceFollowUp: text(s.serviceFollowUp, "Service follow-up note", 1000),
 };
};

/** Fail fast at startup on bad .env store settings. */
export const checkEnvStoreSettings = () => {
 const settings = validateStoreSettings(envStoreSettings());
 if (process.env.NODE_ENV === "production" && settings.allowedOrigins.length === 0) {
  throw new Error(
   "ALLOWED_ORIGINS is not set: list the site's origins, e.g. https://shop.example.com"
  );
 }
 return settings;
};

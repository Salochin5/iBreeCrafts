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

// Emails to buyers, through an email API (no SMTP): EMAIL_PROVIDER is
// "resend" or "brevo". Off until the key and sender are set.
export const EMAIL_PROVIDERS = {
 resend: "https://api.resend.com",
 brevo: "https://api.brevo.com",
};
export const emailConfig = () => {
 const provider = (process.env.EMAIL_PROVIDER || "").toLowerCase();
 return {
  provider,
  apiUrl: (process.env.EMAIL_API_URL || EMAIL_PROVIDERS[provider] || "").replace(/\/+$/, ""),
  apiKey: process.env.EMAIL_API_KEY || "",
  // "Duka Ya Majuu <orders@dukayamajuu.com>"; the domain must be verified
  // with the provider.
  from: process.env.EMAIL_FROM || "",
  // Links in emails point here, e.g. https://dukayamajuu.com
  publicUrl: (process.env.PUBLIC_URL || "").replace(/\/+$/, ""),
 };
};

// M-Pesa (Safaricom Daraja, Lipa na M-Pesa Online / STK Push). Server only.
// Callbacks reach /api/mpesa/callback/<MPESA_CALLBACK_SECRET> on MPESA_CALLBACK_URL.
export const mpesaConfig = () => {
 const live = (process.env.MPESA_ENV || "sandbox").toLowerCase() === "production";
 const shortcode = process.env.MPESA_SHORTCODE || "";
 return {
  live,
  apiUrl:
   process.env.MPESA_API_URL ||
   (live ? "https://api.safaricom.co.ke" : "https://sandbox.safaricom.co.ke"),
  consumerKey: process.env.MPESA_CONSUMER_KEY || "",
  consumerSecret: process.env.MPESA_CONSUMER_SECRET || "",
  shortcode,
  passkey: process.env.MPESA_PASSKEY || "",
  // CustomerPayBillOnline (Paybill) or CustomerBuyGoodsOnline (Till).
  transactionType: process.env.MPESA_TRANSACTION_TYPE || "CustomerPayBillOnline",
  // A Till number when it differs from the shortcode (Buy Goods); else the shortcode.
  partyB: process.env.MPESA_PARTY_B || shortcode,
  callbackUrl: (process.env.MPESA_CALLBACK_URL || "").replace(/\/+$/, ""),
  callbackSecret: process.env.MPESA_CALLBACK_SECRET || "",
 };
};

// Millie, the scout agent: the store tells her about each new request at
// SCOUT_WEBHOOK_URL (signed with SCOUT_WEBHOOK_SECRET), and she sends back a
// draft price with SCOUT_API_KEY. Off until all three are set.
export const scoutConfig = () => ({
 name: process.env.SCOUT_NAME || "Millie",
 webhookUrl: process.env.SCOUT_WEBHOOK_URL || "",
 secret: process.env.SCOUT_WEBHOOK_SECRET || "",
 apiKey: process.env.SCOUT_API_KEY || "",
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

// Currencies M-Pesa (Lipa na M-Pesa Online) charges in.
export const MPESA_CURRENCY = "KES";

const listFromEnv = (name) =>
 env(name)
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

// The one default rate we know (the AED/USD peg). Any other pair has no
// default: it is only needed when PayPal is on, and validation says so.
const defaultRate = (display, charge) => {
 if (display === charge) return 1;
 if (display === "AED" && charge === "USD") return 3.6725;
 return null;
};

// VIEW_CURRENCIES=USD:129.5,AED:35.25 -> [{ code: "USD", rate: 129.5 }, ...]
// rate = display-currency units per 1 of that currency. Display only.
const viewCurrenciesFromEnv = () =>
 listFromEnv("VIEW_CURRENCIES").map((pair) => {
  const [code, rate] = pair.split(":").map((x) => x.trim());
  const n = Number(rate);
  if (!code || !Number.isFinite(n)) {
   throw new Error(`VIEW_CURRENCIES must look like USD:129.5,AED:35.25, got "${pair}"`);
  }
  return { code: code.toUpperCase(), rate: n };
 });

// DELIVERY_ZONES=Nairobi:200:1-2,Mombasa:450:2-4
// -> [{ name: "Nairobi", fee: 200, minDays: 1, maxDays: 2 }, ...]
// When any are set, buyers pick one at checkout and pay its fee instead of
// the flat shipping price.
const deliveryZonesFromEnv = () =>
 listFromEnv("DELIVERY_ZONES").map((item) => {
  const [name, fee, days = ""] = item.split(":").map((x) => x.trim());
  const [minDays, maxDays = minDays] = days.split("-").map((x) => Number(x.trim()));
  if (!name || fee === undefined || !Number.isFinite(Number(fee)) || !Number.isFinite(minDays)) {
   throw new Error(`DELIVERY_ZONES must look like Nairobi:200:1-2,Mombasa:450:2-4, got "${item}"`);
  }
  return { name, fee: Number(fee), minDays, maxDays };
 });

/** Store settings as the environment gives them (before admin overrides). */
export const envStoreSettings = () => {
 const displayCurrency = env("DISPLAY_CURRENCY", "AED").toUpperCase();
 const chargeCurrency = env("PAYPAL_CURRENCY", "USD").toUpperCase();
 const allowedOrigins = listFromEnv("ALLOWED_ORIGINS");
 return {
  storeName: env("STORE_NAME", "My Store"),
  tagline: env("STORE_TAGLINE", ""),
  // The registered business that runs the shop, named on the Terms and
  // Privacy pages (e.g. "Offeet Innovations"). Empty leaves it out.
  businessName: env("STORE_BUSINESS_NAME", ""),
  logoUrl: env("STORE_LOGO_URL", ""),
  // The home page's big headline. Empty means the shop's built-in wording.
  hero: {
   title: env("STORE_HERO_TITLE", ""),
   highlight: env("STORE_HERO_HIGHLIGHT", ""),
   text: env("STORE_HERO_TEXT", ""),
  },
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
  exchangeRate: numberFromEnv("EXCHANGE_RATE", defaultRate(displayCurrency, chargeCurrency)),
  viewCurrencies: viewCurrenciesFromEnv(),
  deliveryZones: deliveryZonesFromEnv(),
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
   mpesa: boolFromEnv("PAYMENT_MPESA", false),
  },
  productRequests: boolFromEnv("PRODUCT_REQUESTS", true),
  // How a request's draft price is worked out (admin only, never public):
  // item price abroad, converted, plus markup; delivery by weight.
  requestPricing: {
   perKg: numberFromEnv("REQUEST_PER_KG", 0),
   minFee: numberFromEnv("REQUEST_MIN_FEE", 0),
   markupPercent: numberFromEnv("REQUEST_MARKUP_PERCENT", 0),
   // Display-currency units per 1 USD (e.g. 129.5 KES), for prices in dollars.
   usdRate: numberFromEnv("REQUEST_USD_RATE", displayCurrency === "USD" ? 1 : null),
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
  mpesa: s.paymentMethods?.mpesa === true,
 };
 if (!paymentMethods.paypal && !paymentMethods.manual && !paymentMethods.mpesa) {
  fail("At least one payment method must be on");
 }
 // The rate only matters to PayPal. Without PayPal it may be left unset.
 const rateMissing = s.exchangeRate === undefined || s.exchangeRate === null || s.exchangeRate === "";
 let exchangeRate = null;
 if (displayCurrency === chargeCurrency) {
  exchangeRate = rateMissing ? 1 : number(s.exchangeRate, "Exchange rate", { min: 0.000001, max: 1e6 });
  if (exchangeRate !== 1) fail("Exchange rate must be 1 when both currencies are the same");
 } else if (!rateMissing) {
  exchangeRate = number(s.exchangeRate, "Exchange rate", { min: 0.000001, max: 1e6 });
 } else if (paymentMethods.paypal) {
  fail(`Set the exchange rate (how many ${displayCurrency} make 1 ${chargeCurrency}) so PayPal can charge`);
 }
 if (paymentMethods.mpesa && displayCurrency !== MPESA_CURRENCY) {
  fail(`M-Pesa charges in ${MPESA_CURRENCY}: set the display currency to ${MPESA_CURRENCY} to use it`);
 }

 if (s.viewCurrencies !== undefined && !Array.isArray(s.viewCurrencies)) {
  fail("Other currencies must be a list");
 }
 const viewCurrencies = [];
 for (const v of s.viewCurrencies ?? []) {
  const code = text(v?.code, "Currency code", 3, { required: true }).toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) fail("Each other currency needs a 3-letter code, e.g. USD");
  if (code === displayCurrency) fail(`${code} is already the display currency`);
  if (viewCurrencies.some((x) => x.code === code)) fail(`${code} is listed twice`);
  viewCurrencies.push({ code, rate: number(v?.rate, `Rate for ${code}`, { min: 0.000001, max: 1e6 }) });
 }
 if (viewCurrencies.length > 5) fail("At most 5 other currencies");

 if (s.deliveryZones !== undefined && !Array.isArray(s.deliveryZones)) {
  fail("Delivery areas must be a list");
 }
 const deliveryZones = [];
 for (const z of s.deliveryZones ?? []) {
  const name = text(z?.name, "Delivery area name", 60, { required: true });
  if (deliveryZones.some((x) => x.name.toLowerCase() === name.toLowerCase())) fail(`${name} is listed twice`);
  const minDays = number(z?.minDays, `Days for ${name}`, { max: 120 });
  const maxDays = number(z?.maxDays ?? minDays, `Days for ${name}`, { max: 120 });
  if (!Number.isInteger(minDays) || !Number.isInteger(maxDays) || maxDays < minDays) {
   fail(`Days for ${name} must be whole numbers, like 1-2`);
  }
  deliveryZones.push({ name, fee: number(z?.fee, `Fee for ${name}`), minDays, maxDays });
 }
 if (deliveryZones.length > 60) fail("At most 60 delivery areas");

 return {
  storeName: text(s.storeName, "Store name", 60, { required: true }),
  tagline: text(s.tagline, "Tagline", 200),
  businessName: text(s.businessName, "Business name", 100),
  logoUrl,
  hero: {
   title: text(s.hero?.title, "Headline", 80),
   highlight: text(s.hero?.highlight, "Headline second line", 80),
   text: text(s.hero?.text, "Headline text", 300),
  },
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
  viewCurrencies,
  taxRate: number(s.taxRate, "Tax rate", { max: 1 }),
  shippingPrice: number(s.shippingPrice, "Shipping price"),
  freeShippingThreshold: number(s.freeShippingThreshold, "Free shipping threshold"),
  deliveryZones,
  allowedOrigins,
  paymentMethods,
  productRequests: s.productRequests !== false,
  requestPricing: {
   perKg: number(s.requestPricing?.perKg ?? 0, "Delivery per kg", { max: 1e7 }),
   minFee: number(s.requestPricing?.minFee ?? 0, "Minimum delivery fee", { max: 1e7 }),
   markupPercent: number(s.requestPricing?.markupPercent ?? 0, "Markup", { max: 500 }),
   usdRate:
    s.requestPricing?.usdRate === undefined || s.requestPricing?.usdRate === null || s.requestPricing?.usdRate === ""
     ? null
     : number(s.requestPricing.usdRate, `${displayCurrency} per 1 USD`, { min: 0.000001, max: 1e6 }),
  },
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

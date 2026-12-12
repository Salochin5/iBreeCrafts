// Central, validated config read from the environment.

const numberFromEnv = (name, fallback) => {
 const raw = process.env[name];
 if (raw === undefined || raw === "") return fallback;
 const value = Number(raw);
 if (!Number.isFinite(value) || value < 0) {
  throw new Error(`${name} must be a non-negative number, got "${raw}"`);
 }
 return value;
};

// Read lazily so tests (and dotenv) can set env before first use.
export const pricingConfig = () => ({
 taxRate: numberFromEnv("TAX_RATE", 0),
 freeShippingThreshold: numberFromEnv("FREE_SHIPPING_THRESHOLD", 100),
 shippingPrice: numberFromEnv("SHIPPING_PRICE", 100),
});

export const paypalConfig = () => ({
 apiUrl: process.env.PAYPAL_API_URL || "https://api-m.sandbox.paypal.com",
 clientId: process.env.PAYPAL_CLIENT_ID,
 clientSecret: process.env.PAYPAL_CLIENT_SECRET,
 currency: (process.env.PAYPAL_CURRENCY || "USD").toUpperCase(),
});

export const uploadDir = () => process.env.UPLOAD_DIR || "uploads";

export const requireJwtSecret = () => {
 const secret = process.env.JWT_SECRET;
 if (!secret) throw new Error("JWT_SECRET is not set");
 return secret;
};

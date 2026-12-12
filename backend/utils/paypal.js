import axios from "axios";
import { paypalConfig } from "../config/settings.js";

const TIMEOUT_MS = 10000;

const configured = () => {
 const config = paypalConfig();
 if (!config.clientId || !config.clientSecret) {
  throw new Error("PayPal is not configured on the server");
 }
 return config;
};

const getAccessToken = async ({ apiUrl, clientId, clientSecret }) => {
 const { data } = await axios.post(
  `${apiUrl}/v1/oauth2/token`,
  "grant_type=client_credentials",
  {
   auth: { username: clientId, password: clientSecret },
   headers: { "Content-Type": "application/x-www-form-urlencoded" },
   timeout: TIMEOUT_MS,
  }
 );
 return data.access_token;
};

const ordersUrl = (config, id = "") =>
 `${config.apiUrl}/v2/checkout/orders${id ? `/${encodeURIComponent(id)}` : ""}`;

export const toCents = (value) => Math.round(Number(value) * 100);

export const toPayPalValue = (amount) => (toCents(amount) / 100).toFixed(2);

/** PayPal's own error code (e.g. INSTRUMENT_DECLINED) from an axios error, if any. */
export const paypalIssue = (error) =>
 error.response?.data?.details?.[0]?.issue ?? error.response?.data?.name ?? null;

/**
 * Create a PayPal order (intent CAPTURE) for one amount.
 * Returns the PayPal order ({ id, status, ... }).
 */
export const createPayPalOrder = async ({ amount, currency, customId }) => {
 const config = configured();
 const token = await getAccessToken(config);
 const { data } = await axios.post(
  ordersUrl(config),
  {
   intent: "CAPTURE",
   purchase_units: [
    {
     reference_id: customId,
     custom_id: customId,
     amount: { currency_code: currency, value: toPayPalValue(amount) },
    },
   ],
  },
  {
   headers: {
    Authorization: `Bearer ${token}`,
    "PayPal-Request-Id": `create-${customId}-${Date.now()}`,
   },
   timeout: TIMEOUT_MS,
  }
 );
 return data;
};

/**
 * Fetch a PayPal order from PayPal's own server.
 * Returns the order object, or null if PayPal says it does not exist.
 * Throws on configuration or network problems.
 */
export const fetchPayPalOrder = async (paypalOrderId) => {
 const config = configured();
 const token = await getAccessToken(config);
 try {
  const { data } = await axios.get(ordersUrl(config, paypalOrderId), {
   headers: { Authorization: `Bearer ${token}` },
   timeout: TIMEOUT_MS,
  });
  return data;
 } catch (error) {
  const status = error.response?.status;
  if (status === 404 || status === 400 || status === 422) return null;
  throw error;
 }
};

/**
 * Capture an approved PayPal order. The request ID makes a retry of the same
 * capture idempotent at PayPal. Throws (axios error) if PayPal refuses.
 */
export const capturePayPalOrder = async (paypalOrderId, requestId) => {
 const config = configured();
 const token = await getAccessToken(config);
 const { data } = await axios.post(
  `${ordersUrl(config, paypalOrderId)}/capture`,
  {},
  {
   headers: {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    "PayPal-Request-Id": requestId,
    Prefer: "return=representation",
   },
   timeout: TIMEOUT_MS,
  }
 );
 return data;
};

/**
 * Check a PayPal order (before capture) against our order.
 * Returns null when it matches, otherwise the reason it does not.
 */
export const checkPayPalOrder = (
 paypalOrder,
 totalPrice,
 currency,
 expectedStatus = "APPROVED"
) => {
 if (!paypalOrder) return "PayPal order not found";
 if (paypalOrder.status !== expectedStatus) {
  return `PayPal order is not ${expectedStatus.toLowerCase()} (status ${paypalOrder.status})`;
 }
 const units = paypalOrder.purchase_units;
 if (!Array.isArray(units) || units.length !== 1) {
  return "PayPal order must have exactly one purchase unit";
 }
 const amount = units[0].amount || {};
 if (amount.currency_code !== currency) {
  return "PayPal payment currency does not match the order";
 }
 if (!Number.isFinite(Number(amount.value)) || toCents(amount.value) !== toCents(totalPrice)) {
  return "PayPal payment amount does not match the order total";
 }
 return null;
};

/**
 * Check a capture response: COMPLETED, and the completed captures add up to
 * exactly the order total in the order currency.
 */
export const checkPayPalCapture = (capture, totalPrice, currency) => {
 if (!capture || capture.status !== "COMPLETED") {
  return `PayPal capture is not completed (status ${capture?.status})`;
 }
 const units = capture.purchase_units;
 if (!Array.isArray(units) || units.length !== 1) {
  return "PayPal capture must have exactly one purchase unit";
 }
 const captures = (units[0].payments?.captures ?? []).filter(
  (c) => c.status === "COMPLETED"
 );
 if (captures.length === 0) return "PayPal capture has no completed payment";
 if (captures.some((c) => c.amount?.currency_code !== currency)) {
  return "PayPal capture currency does not match the order";
 }
 const cents = captures.reduce((sum, c) => sum + toCents(c.amount?.value), 0);
 if (cents !== toCents(totalPrice)) {
  return "PayPal capture amount does not match the order total";
 }
 return null;
};

import axios from "axios";
import { paypalConfig } from "../config/settings.js";

const TIMEOUT_MS = 10000;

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

/**
 * Fetch a PayPal order from PayPal's own server.
 * Returns the order object, or null if PayPal says it does not exist.
 * Throws on configuration or network problems.
 */
export const fetchPayPalOrder = async (paypalOrderId) => {
 const config = paypalConfig();
 if (!config.clientId || !config.clientSecret) {
  throw new Error("PayPal is not configured on the server");
 }

 const token = await getAccessToken(config);
 try {
  const { data } = await axios.get(
   `${config.apiUrl}/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}`,
   {
    headers: { Authorization: `Bearer ${token}` },
    timeout: TIMEOUT_MS,
   }
  );
  return data;
 } catch (error) {
  const status = error.response?.status;
  if (status === 404 || status === 400 || status === 422) return null;
  throw error;
 }
};

export const toCents = (value) => Math.round(Number(value) * 100);

/**
 * Check a PayPal order against our order total.
 * Returns null when it matches, otherwise the reason it does not.
 */
export const checkPayPalOrder = (paypalOrder, totalPrice, currency) => {
 if (!paypalOrder) return "PayPal order not found";
 if (paypalOrder.status !== "COMPLETED") {
  return `PayPal order is not completed (status ${paypalOrder.status})`;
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

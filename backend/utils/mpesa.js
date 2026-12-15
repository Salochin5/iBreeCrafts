// Safaricom Daraja: Lipa na M-Pesa Online (STK Push). The buyer gets a
// prompt on their phone, enters their M-Pesa PIN, and Safaricom tells us the
// result twice over: a callback to our server, and the STK query we can ask
// at any time. We never mark an order paid on the callback alone; the query
// (made from our server to Safaricom) has to agree.
import axios from "axios";
import { mpesaConfig } from "../config/settings.js";

const TIMEOUT_MS = 15000;

export class MpesaError extends Error {}

/** True when every value M-Pesa needs is set. */
export const mpesaReady = (config = mpesaConfig()) =>
 Boolean(
  config.consumerKey &&
   config.consumerSecret &&
   config.shortcode &&
   config.passkey &&
   /^https:\/\//.test(config.callbackUrl) &&
   config.callbackSecret.length >= 16
 );

const configured = () => {
 const config = mpesaConfig();
 if (!mpesaReady(config)) throw new MpesaError("M-Pesa is not configured on the server");
 return config;
};

// Access tokens last an hour; keep one until a minute before it runs out.
const tokens = new Map();
const getAccessToken = async (config) => {
 const key = `${config.apiUrl}|${config.consumerKey}`;
 const cached = tokens.get(key);
 if (cached && cached.expiresAt > Date.now()) return cached.token;
 const { data } = await axios.get(`${config.apiUrl}/oauth/v1/generate`, {
  params: { grant_type: "client_credentials" },
  auth: { username: config.consumerKey, password: config.consumerSecret },
  timeout: TIMEOUT_MS,
 });
 const ttl = (Number(data.expires_in) || 3599) * 1000;
 tokens.set(key, { token: data.access_token, expiresAt: Date.now() + ttl - 60000 });
 return data.access_token;
};

/** Daraja's timestamp: YYYYMMDDHHmmss in Kenya time (UTC+3, no DST). */
export const darajaTimestamp = (date = new Date()) =>
 new Date(date.getTime() + 3 * 3600 * 1000).toISOString().replace(/[-:T]/g, "").slice(0, 14);

const password = (config, timestamp) =>
 Buffer.from(`${config.shortcode}${config.passkey}${timestamp}`).toString("base64");

/**
 * A Kenyan mobile number as Daraja wants it (2547XXXXXXXX or 2541XXXXXXXX),
 * from 07..., 01..., +254..., 254... or 7.... Null when it isn't one.
 */
export const normalizeKenyanPhone = (value) => {
 if (typeof value !== "string") return null;
 let digits = value.replace(/[\s()+-]/g, "");
 if (!/^\d+$/.test(digits)) return null;
 if (digits.startsWith("254")) digits = digits.slice(3);
 else if (digits.startsWith("0")) digits = digits.slice(1);
 return /^[17]\d{8}$/.test(digits) ? `254${digits}` : null;
};

/** M-Pesa charges whole shillings: the order total, rounded up. */
export const mpesaAmount = (totalPrice) => Math.ceil(Math.round(Number(totalPrice) * 100) / 100);

const post = async (config, path, body) => {
 const token = await getAccessToken(config);
 const { data } = await axios.post(`${config.apiUrl}${path}`, body, {
  headers: { Authorization: `Bearer ${token}` },
  timeout: TIMEOUT_MS,
 });
 return data;
};

/**
 * Send the payment prompt to the buyer's phone.
 * Returns { merchantRequestId, checkoutRequestId }.
 */
export const stkPush = async ({ phone, amount, reference, description }) => {
 const config = configured();
 const timestamp = darajaTimestamp();
 const data = await post(config, "/mpesa/stkpush/v1/processrequest", {
  BusinessShortCode: config.shortcode,
  Password: password(config, timestamp),
  Timestamp: timestamp,
  TransactionType: config.transactionType,
  Amount: amount,
  PartyA: phone,
  PartyB: config.partyB,
  PhoneNumber: phone,
  CallBackURL: `${config.callbackUrl}/api/mpesa/callback/${config.callbackSecret}`,
  AccountReference: String(reference).slice(0, 12),
  TransactionDesc: String(description).slice(0, 13),
 });
 if (String(data.ResponseCode) !== "0" || !data.CheckoutRequestID) {
  throw new MpesaError(data.ResponseDescription || data.errorMessage || "M-Pesa refused the request");
 }
 return { merchantRequestId: data.MerchantRequestID, checkoutRequestId: data.CheckoutRequestID };
};

// Daraja answers a query on a payment still waiting for the PIN with this.
const STILL_PROCESSING = "500.001.1001";
// ...or, at times, with a normal answer whose result code means the same
// ("The transaction is still under processing"). That is not a failure.
const STILL_PROCESSING_RESULT = 4999;
const stillProcessing = (resultCode, resultDesc) =>
 resultCode === STILL_PROCESSING_RESULT || /under processing|being processed/i.test(resultDesc ?? "");

/**
 * Ask Safaricom how an STK push ended.
 * Returns { state: "paid" | "failed" | "pending", resultCode, resultDesc }.
 * Throws on configuration or network problems.
 */
export const stkQuery = async (checkoutRequestId) => {
 const config = configured();
 const timestamp = darajaTimestamp();
 let data;
 try {
  data = await post(config, "/mpesa/stkpushquery/v1/query", {
   BusinessShortCode: config.shortcode,
   Password: password(config, timestamp),
   Timestamp: timestamp,
   CheckoutRequestID: checkoutRequestId,
  });
 } catch (error) {
  const failed = error.response?.data;
  if (failed?.errorCode === STILL_PROCESSING || stillProcessing(null, failed?.errorMessage)) {
   return { state: "pending", resultCode: null, resultDesc: "Waiting for the PIN" };
  }
  throw error;
 }
 if (data.ResultCode === undefined || data.ResultCode === null || data.ResultCode === "") {
  return { state: "pending", resultCode: null, resultDesc: data.ResponseDescription ?? "" };
 }
 const resultCode = Number(data.ResultCode);
 if (stillProcessing(resultCode, data.ResultDesc)) {
  return { state: "pending", resultCode: null, resultDesc: "Waiting for the PIN" };
 }
 return {
  state: resultCode === 0 ? "paid" : "failed",
  resultCode,
  resultDesc: data.ResultDesc ?? "",
 };
};

/** Pull the fields we use out of a Daraja STK callback body. Null if it isn't one. */
export const readCallback = (body) => {
 const cb = body?.Body?.stkCallback;
 if (!cb || typeof cb.CheckoutRequestID !== "string") return null;
 const items = Array.isArray(cb.CallbackMetadata?.Item) ? cb.CallbackMetadata.Item : [];
 const meta = Object.fromEntries(items.map((i) => [i?.Name, i?.Value]));
 return {
  checkoutRequestId: cb.CheckoutRequestID,
  merchantRequestId: cb.MerchantRequestID,
  resultCode: Number(cb.ResultCode),
  resultDesc: String(cb.ResultDesc ?? ""),
  amount: meta.Amount === undefined ? null : Number(meta.Amount),
  receipt: meta.MpesaReceiptNumber ? String(meta.MpesaReceiptNumber) : null,
  phone: meta.PhoneNumber ? String(meta.PhoneNumber) : null,
 };
};

/** A short, friendly reason for a failed prompt, from Daraja's result code. */
export const failureMessage = (resultCode, resultDesc) =>
 ({
  1: "There isn't enough money on that M-Pesa account.",
  1032: "The payment was cancelled on the phone.",
  1037: "The phone didn't answer in time. Check it's on and try again.",
  2001: "The M-Pesa PIN was wrong.",
  1025: "M-Pesa couldn't send the prompt. Try again.",
  1019: "The payment took too long and expired. Try again.",
 })[resultCode] ?? (resultDesc || "M-Pesa didn't take the payment.");

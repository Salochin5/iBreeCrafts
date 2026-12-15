import crypto from "node:crypto";
import axios from "axios";
import { scoutConfig } from "../config/settings.js";

export const scoutReady = () => {
 const { webhookUrl, secret, apiKey } = scoutConfig();
 return Boolean(webhookUrl && secret && apiKey);
};

export const scoutName = () => scoutConfig().name;

/**
 * Signature Millie checks before trusting a call: HMAC-SHA256 of
 * "<timestamp>.<raw body>" with SCOUT_WEBHOOK_SECRET, as hex.
 */
export const signScoutPayload = (timestamp, body, secret = scoutConfig().secret) =>
 crypto.createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");

/**
 * Tell Millie about a request. Never throws: a slow or missing scout must not
 * hold up the buyer. Returns whether she accepted the call (2xx).
 */
export const sendToScout = async (payload) => {
 if (!scoutReady()) return false;
 const { webhookUrl, secret } = scoutConfig();
 const body = JSON.stringify(payload);
 const timestamp = String(Math.floor(Date.now() / 1000));
 try {
  await axios.post(webhookUrl, body, {
   timeout: 8000,
   headers: {
    "Content-Type": "application/json",
    "X-Shop-Timestamp": timestamp,
    "X-Shop-Signature": `sha256=${signScoutPayload(timestamp, body, secret)}`,
   },
  });
  return true;
 } catch (error) {
  console.error(`Scout call failed: ${error.message}`);
  return false;
 }
};

/** Express middleware: the caller must send "Authorization: Bearer <SCOUT_API_KEY>". */
export const scoutAuth = (req, res, next) => {
 const { apiKey } = scoutConfig();
 if (!scoutReady()) return res.status(404).json({ message: "The scout is not set up on this shop" });
 const given = /^Bearer (.+)$/.exec(req.get("authorization") ?? "")?.[1] ?? "";
 const a = crypto.createHash("sha256").update(given).digest();
 const b = crypto.createHash("sha256").update(apiKey).digest();
 if (!given || !crypto.timingSafeEqual(a, b)) return res.status(401).json({ message: "Wrong scout key" });
 next();
};

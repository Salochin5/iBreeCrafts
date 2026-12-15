import Setting from "../models/settingModel.js";
import { envStoreSettings, validateStoreSettings } from "../config/settings.js";
import { mpesaReady } from "../utils/mpesa.js";
import { emailReady } from "../utils/email.js";
import { scoutReady, scoutName } from "../utils/scout.js";

const KEY = "store";
const TTL_MS = 30 * 1000;

let cache = null; // { value, at }

// Admin-saved values over .env defaults, one level deep for the grouped ones.
const merge = (base, saved) => {
 const out = { ...base };
 for (const [k, v] of Object.entries(saved ?? {})) {
  if (v === undefined) continue;
  out[k] =
   v && typeof v === "object" && !Array.isArray(v) && base[k] && typeof base[k] === "object"
    ? { ...base[k], ...v }
    : v;
 }
 return out;
};

/** The store settings in force: .env defaults overridden by what an admin saved. */
export const getStoreSettings = async () => {
 if (cache && Date.now() - cache.at < TTL_MS) return cache.value;
 const doc = await Setting.findOne({ key: KEY }).lean();
 const value = validateStoreSettings(merge(envStoreSettings(), doc?.value));
 cache = { value, at: Date.now() };
 return value;
};

export const saveStoreSettings = async (input, userId) => {
 const value = validateStoreSettings(merge(await getStoreSettings(), input));
 await Setting.findOneAndUpdate(
  { key: KEY },
  { $set: { value, updatedBy: userId } },
  { upsert: true }
 );
 cache = { value, at: Date.now() };
 return value;
};

export const clearStoreSettingsCache = () => {
 cache = null;
};

/**
 * What any visitor may see (no allowed-origins list, no request pricing
 * rules). M-Pesa shows only once its keys are set.
 */
export const publicStoreSettings = (s) => {
 const { allowedOrigins, requestPricing, ...rest } = s; // eslint-disable-line no-unused-vars
 return {
  ...rest,
  paymentMethods: { ...rest.paymentMethods, mpesa: rest.paymentMethods.mpesa && mpesaReady() },
 };
};

/** Settings for the admin page, with whether the server has M-Pesa keys. */
export const adminStoreSettings = (s) => ({
 ...s,
 mpesaConfigured: mpesaReady(),
 emailConfigured: emailReady(),
 scoutConfigured: scoutReady(),
 scoutName: scoutName(),
});

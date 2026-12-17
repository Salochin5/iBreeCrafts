import path from "path";
import asyncHandler from "express-async-handler";
import ProductRequest from "../models/productRequestModel.js";
import Order from "../models/orderModel.js";
import { getStoreSettings, publicStoreSettings } from "../services/storeSettings.js";
import { toCents, fromCents, convertCents, formatMoney as money } from "../utils/money.js";
import { alertNewOrder, sendTelegram } from "../utils/telegram.js";
import { sendToScout, scoutReady, scoutName } from "../utils/scout.js";
import { emailConfig } from "../config/settings.js";
import { emailOrderPlaced, emailRequestQuoted, emailRequestDeclined } from "../services/customerEmails.js";
import { alert, badRequest, cleanAddress, isOwner, PAYMENT_METHODS } from "./orderController.js";
import { removeFiles, screenshotDir } from "../middleware/requestScreenshots.js";
import { needsEmailCode } from "../services/emailCode.js";

const MAX_OPEN_PER_USER = 20;
const MAX_QTY = 20;
const DEFAULT_VALID_DAYS = 7;
const OPEN = ["requested", "quoted"];
// Order lines for requests show this picture (the shop never copies images
// from other sites).
const REQUEST_IMAGE = "/images/request.svg";

const notFound = (res) => {
 res.status(404);
 throw new Error("Request not found");
};

const requireEnabled = async (res) => {
 const settings = await getStoreSettings();
 if (!settings.productRequests) {
  res.status(404);
  throw new Error("This shop does not take product requests");
 }
 return settings;
};

const cleanUrl = (res, value) => {
 if (typeof value !== "string" || value.length > 2000) badRequest(res, "Paste the link to the product");
 let url;
 try {
  url = new URL(value.trim());
 } catch {
  badRequest(res, "Paste the full link to the product, starting with https://");
 }
 if (url.protocol !== "https:" && url.protocol !== "http:") {
  badRequest(res, "Paste the full link to the product, starting with https://");
 }
 return url.href;
};

const loadRequest = async (req, res) => {
 const request = await ProductRequest.findById(req.params.id).populate("user", "name email");
 if (!request) notFound(res);
 if (!req.user.isAdmin && !isOwner(request, req.user)) notFound(res);
 return request;
};

const expired = (request) =>
 request.quote?.validUntil && new Date(request.quote.validUntil).getTime() < Date.now();

// Millie's draft and the scout's call are for the shop's eyes only.
const json = (request, user) => {
 const out = request.toJSON();
 out.expired = request.status === "quoted" && Boolean(expired(request));
 if (!user?.isAdmin) {
  delete out.draft;
  delete out.scout;
 }
 return out;
};


const publicBase = (settings) => emailConfig().publicUrl || settings.allowedOrigins[0] || "";

// Where Millie sends her draft back to.
const draftUrl = (settings, id) => `${publicBase(settings)}/api/scout/requests/${id}/draft`;

/**
 * Tell Millie about a request straight away, and note whether she took the
 * call. She gets the link and what the shop needs to price it, never the
 * buyer's name or contact details.
 */
const askScout = async (request, settings) => {
 if (!scoutReady()) return request;
 const delivered = await sendToScout({
  event: "request.created",
  request: {
   id: String(request._id),
   url: request.url,
   details: request.details,
   qty: request.qty,
   createdAt: request.createdAt,
   // The buyer's choices on the shop's page. Fetched with her key.
   screenshots: (request.screenshots ?? []).map(
    (_, i) => `${publicBase(settings)}/api/scout/requests/${request._id}/screenshots/${i}`
   ),
  },
  shop: {
   name: settings.storeName,
   currency: settings.displayCurrency,
   pricing: settings.requestPricing,
  },
  replyTo: draftUrl(settings, request._id),
 });
 return (
  (await ProductRequest.findByIdAndUpdate(
   request._id,
   { $set: { scout: { sentAt: new Date(), delivered } } },
   { returnDocument: "after" }
  ).populate("user", "name email")) ?? request
 );
};

// A short line name: the site, then what the buyer asked for.
const lineName = (request) => {
 const host = new URL(request.url).hostname.replace(/^www\./, "");
 const what = request.details ? `: ${request.details.replace(/\s+/g, " ")}` : "";
 const name = `Request from ${host}${what}`;
 return name.length > 120 ? `${name.slice(0, 117)}...` : name;
};

// @desc Ask the shop to get a product from abroad
// @route POST /api/requests
// @access Private
export const createRequest = asyncHandler(async (req, res) => {
 try {
  await saveNewRequest(req, res);
 } catch (error) {
  // Nothing was saved, so the screenshots that came with it go too.
  await removeFiles(req.files);
  throw error;
 }
});

const saveNewRequest = async (req, res) => {
 const settings = await requireEnabled(res);
 if (needsEmailCode(req.user)) {
  res.status(403);
  throw new Error("Confirm your email first: we'll send you a 6-digit code");
 }
 const url = cleanUrl(res, req.body?.url);
 const details = typeof req.body?.details === "string" ? req.body.details.trim() : "";
 if (details.length > 1000) badRequest(res, "Keep the details under 1000 characters");
 const qty = Number(req.body?.qty ?? 1);
 if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) {
  badRequest(res, `Quantity must be a whole number from 1 to ${MAX_QTY}`);
 }
 const open = await ProductRequest.countDocuments({ user: req.user._id, status: { $in: OPEN } });
 if (open >= MAX_OPEN_PER_USER) {
  badRequest(res, "You have many open requests. Wait for replies, or cancel some first.");
 }

 const screenshots = (req.files ?? []).map((f) => ({
  storedName: f.filename,
  mimeType: f.mimetype,
  size: f.size,
 }));
 const request = await ProductRequest.create({
  user: req.user._id,
  url,
  details,
  qty,
  ...(screenshots.length ? { screenshots } : {}),
 });
 // Millie starts on it now, not in a nightly batch.
 askScout(request, settings).catch((error) => console.error(`Scout call failed: ${error.message}`));
 const shots = screenshots.length;
 sendTelegram(
  `🔎 New product request from ${req.user.name}\n${qty} × ${url}` +
   (details ? `\n${details}` : "") +
   (shots ? `\n📷 ${shots} screenshot${shots === 1 ? "" : "s"} of their choices` : "") +
   `\nRequest ${request._id}`
 ).catch(() => {});
 res.status(201).json(json(request, req.user));
};

const sendScreenshot = (request, req, res) => {
 const n = Number(req.params.n);
 const shot = Number.isInteger(n) ? request.screenshots?.[n] : null;
 if (!shot) {
  res.status(404);
  throw new Error("Screenshot not found");
 }
 res.set({
  "Content-Type": shot.mimeType,
  "Content-Disposition": "inline",
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "private, max-age=3600",
 });
 res.sendFile(path.join(path.resolve(screenshotDir()), path.basename(shot.storedName)));
};

// @desc One of a request's screenshots
// @route GET /api/requests/:id/screenshots/:n
// @access Private (owner or admin)
export const getScreenshot = asyncHandler(async (req, res) => {
 sendScreenshot(await loadRequest(req, res), req, res);
});

// @desc One of a request's screenshots, for Millie
// @route GET /api/scout/requests/:id/screenshots/:n
// @access Millie (SCOUT_API_KEY)
export const scoutScreenshot = asyncHandler(async (req, res) => {
 const request = await ProductRequest.findById(req.params.id);
 if (!request) notFound(res);
 sendScreenshot(request, req, res);
});

// @desc The caller's requests, newest first
// @route GET /api/requests/mine
// @access Private
export const getMyRequests = asyncHandler(async (req, res) => {
 const requests = await ProductRequest.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(100);
 res.json(requests.map((r) => json(r, req.user)));
});

// @desc All requests, newest first (?status=requested to filter)
// @route GET /api/requests
// @access Private/Admin
export const getRequests = asyncHandler(async (req, res) => {
 const status = req.query.status;
 const filter = typeof status === "string" && OPEN.concat(["accepted", "declined", "cancelled"]).includes(status)
  ? { status }
  : {};
 const requests = await ProductRequest.find(filter)
  .populate("user", "name email")
  .sort({ createdAt: -1 })
  .limit(500);
 res.json(requests.map((r) => json(r, req.user)));
});

// @desc How many requests wait for a price, for the admin's badge
// @route GET /api/requests/count
// @access Private/Admin
export const getRequestCount = asyncHandler(async (req, res) => {
 res.json({ waiting: await ProductRequest.countDocuments({ status: "requested" }) });
});

// @desc One request
// @route GET /api/requests/:id
// @access Private (owner or admin)
export const getRequestById = asyncHandler(async (req, res) => {
 res.json(json(await loadRequest(req, res), req.user));
});

// @desc Give (or change) the all-in price
// @route PUT /api/requests/:id/quote
// @access Private/Admin
export const quoteRequest = asyncHandler(async (req, res) => {
 const settings = await getStoreSettings();
 const request = await loadRequest(req, res);
 if (!OPEN.includes(request.status)) badRequest(res, `This request is ${request.status}`);

 const money = (value, name) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 1e8) badRequest(res, `${name} must be a number of 0 or more`);
  return toCents(n);
 };
 const itemCents = money(req.body?.itemPrice, "Price per item");
 if (itemCents === 0) badRequest(res, "Price per item must be more than 0");
 const shippingCents = money(req.body?.shipping ?? 0, "Delivery");
 const days = Number(req.body?.validDays ?? DEFAULT_VALID_DAYS);
 if (!Number.isInteger(days) || days < 1 || days > 60) badRequest(res, "Valid for 1 to 60 days");
 const note = typeof req.body?.note === "string" ? req.body.note.trim() : "";
 if (note.length > 1000) badRequest(res, "Keep the note under 1000 characters");

 const updated = await ProductRequest.findOneAndUpdate(
  { _id: request._id, status: { $in: OPEN } },
  {
   $set: {
    status: "quoted",
    quote: {
     currency: settings.displayCurrency,
     itemPrice: fromCents(itemCents),
     shipping: fromCents(shippingCents),
     total: fromCents(itemCents * request.qty + shippingCents),
     note,
     quotedAt: new Date(),
     validUntil: new Date(Date.now() + days * 24 * 3600 * 1000),
     quotedBy: req.user._id,
    },
   },
  },
  { returnDocument: "after" }
 ).populate("user", "name email");
 if (!updated) badRequest(res, "This request changed meanwhile; reload it");
 emailRequestQuoted(updated._id);
 res.json(json(updated, req.user));
});

// @desc Say no to a request, with a reason the buyer sees
// @route PUT /api/requests/:id/decline
// @access Private/Admin
export const declineRequest = asyncHandler(async (req, res) => {
 const request = await loadRequest(req, res);
 const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
 if (!reason || reason.length > 500) badRequest(res, "Tell the buyer why (up to 500 characters)");
 const updated = await ProductRequest.findOneAndUpdate(
  { _id: request._id, status: { $in: OPEN } },
  { $set: { status: "declined", declineReason: reason } },
  { returnDocument: "after" }
 ).populate("user", "name email");
 if (!updated) badRequest(res, `This request is ${request.status}`);
 emailRequestDeclined(updated._id);
 res.json(json(updated, req.user));
});

// @desc Send a request to Millie again (if the first call failed, or to re-check)
// @route POST /api/requests/:id/scout
// @access Private/Admin
export const rescoutRequest = asyncHandler(async (req, res) => {
 const settings = await getStoreSettings();
 if (!scoutReady()) badRequest(res, `${scoutName()} is not set up on this shop`);
 const request = await loadRequest(req, res);
 if (request.status !== "requested") badRequest(res, `This request is ${request.status}`);
 const updated = await askScout(request, settings);
 if (!updated.scout?.delivered) {
  res.status(502);
  throw new Error(`${scoutName()} didn't answer. Check that she is running, then try again.`);
 }
 res.json(json(updated, req.user));
});

const clean = (res, value, name, max) => {
 if (value === undefined || value === null) return "";
 if (typeof value !== "string") badRequest(res, `${name} must be text`);
 const v = value.trim();
 if (v.length > max) badRequest(res, `${name} must be at most ${max} characters`);
 return v;
};

/**
 * Millie's draft: the price per item she found abroad (in USD or the shop's
 * currency) and the weight per item. The shop's rules turn it into a price:
 * item converted, plus markup, rounded up to a whole unit; delivery is
 * weight × qty × rate per kg, at least the minimum fee.
 */
export const priceDraft = ({ price, currency, weightKg }, qty, settings) => {
 const { perKg, minFee, markupPercent, usdRate } = settings.requestPricing;
 const shop = settings.displayCurrency;
 let rate;
 if (currency === shop) rate = 1;
 else if (currency === "USD" && usdRate) rate = usdRate;
 else return { error: currency === "USD" ? `Set the USD rate in Settings first` : `Send the price in USD or ${shop}` };
 const roundUp = (cents) => Math.ceil(Math.round(cents) / 100) * 100;
 const itemCents = roundUp(toCents(price) * rate * (1 + markupPercent / 100));
 const byWeight = weightKg ? toCents(weightKg * qty * perKg) : 0;
 const shippingCents = roundUp(Math.max(toCents(minFee), byWeight));
 return {
  currency: shop,
  itemPrice: fromCents(itemCents),
  shipping: fromCents(shippingCents),
  total: fromCents(itemCents * qty + shippingCents),
 };
};

// @desc Millie's draft price for a request (the shop still reviews and sends it)
// @route PUT /api/scout/requests/:id/draft
// @access Scout key
export const saveDraft = asyncHandler(async (req, res) => {
 const settings = await getStoreSettings();
 const request = await ProductRequest.findById(req.params.id);
 if (!request) notFound(res);
 if (request.status !== "requested") {
  res.status(409);
  throw new Error(`This request is ${request.status}; the shop has already dealt with it`);
 }
 const body = req.body ?? {};
 const title = clean(res, body.title, "Title", 200);
 const note = clean(res, body.note, "Note", 1000);
 let draft;
 if (body.unavailable === true) {
  if (!note) badRequest(res, "Say why it can't be priced in the note");
  draft = { unavailable: true, title, note, draftedAt: new Date() };
 } else {
  const price = Number(body.price);
  if (!Number.isFinite(price) || price <= 0 || price > 1e7) badRequest(res, "price must be a number above 0");
  const currency = typeof body.currency === "string" ? body.currency.trim().toUpperCase() : "";
  if (!/^[A-Z]{3}$/.test(currency)) badRequest(res, "currency must be a 3-letter code, e.g. USD");
  let weightKg = null;
  if (body.weightKg !== undefined && body.weightKg !== null && body.weightKg !== "") {
   weightKg = Number(body.weightKg);
   if (!Number.isFinite(weightKg) || weightKg < 0 || weightKg > 1000) badRequest(res, "weightKg must be 0 to 1000");
  }
  const priced = priceDraft({ price, currency, weightKg }, request.qty, settings);
  if (priced.error) badRequest(res, priced.error);
  draft = {
   ...priced,
   sourcePrice: price,
   sourceCurrency: currency,
   weightKg,
   title,
   note,
   unavailable: false,
   draftedAt: new Date(),
  };
 }
 const updated = await ProductRequest.findOneAndUpdate(
  { _id: request._id, status: "requested" },
  { $set: { draft } },
  { returnDocument: "after" }
 );
 if (!updated) {
  res.status(409);
  throw new Error("The shop dealt with this request meanwhile");
 }
 const who = scoutName();
 const head = `${request.qty} × ${request.url}` + (title ? `\n${title}` : "");
 sendTelegram(
  draft.unavailable
   ? `🤖 ${who} couldn't price a request\n${head}\n${note}\nRequest ${request._id}`
   : `🤖 ${who} priced a request\n${head}\n` +
     `Found: ${money(draft.sourcePrice, draft.sourceCurrency)} per item` +
     (draft.weightKg != null ? `, ${draft.weightKg} kg` : ", no weight") +
     `\nDraft: ${money(draft.itemPrice, draft.currency)} per item + ${money(draft.shipping, draft.currency)} delivery = ${money(draft.total, draft.currency)}` +
     (note ? `\n${note}` : "") +
     `\nCheck it and press Send price in Admin > Requests. Request ${request._id}`
 ).catch(() => {});
 res.json({ id: String(updated._id), status: updated.status, draft: updated.draft });
});

// @desc The buyer no longer wants it
// @route PUT /api/requests/:id/cancel
// @access Private (owner)
export const cancelRequest = asyncHandler(async (req, res) => {
 const request = await loadRequest(req, res);
 if (!isOwner(request, req.user)) notFound(res);
 const updated = await ProductRequest.findOneAndUpdate(
  { _id: request._id, status: { $in: OPEN } },
  { $set: { status: "cancelled" } },
  { returnDocument: "after" }
 );
 if (!updated) badRequest(res, `This request is ${request.status}`);
 res.json(json(updated, req.user));
});

// @desc Accept the quote: creates an order at exactly the quoted price
// @route POST /api/requests/:id/order
// @access Private (owner)
export const orderRequest = asyncHandler(async (req, res) => {
 const settings = await requireEnabled(res);
 const request = await loadRequest(req, res);
 if (!isOwner(request, req.user)) notFound(res);
 if (request.status !== "quoted") badRequest(res, "There is no price to accept yet");
 if (expired(request)) badRequest(res, "This price has expired. Ask the shop for a new one.");
 if (request.quote.currency !== settings.displayCurrency) {
  badRequest(res, "The shop changed its currency. Ask for a new price.");
 }

 const { paymentMethod } = req.body ?? {};
 const methodKey = PAYMENT_METHODS[paymentMethod];
 if (!methodKey || !publicStoreSettings(settings).paymentMethods[methodKey]) {
  badRequest(res, "Choose an available payment method");
 }
 const shippingAddress = cleanAddress(res, req.body?.shippingAddress);

 // Claim the request first, so one quote makes one order.
 const claimed = await ProductRequest.findOneAndUpdate(
  { _id: request._id, status: "quoted", "quote.quotedAt": request.quote.quotedAt },
  { $set: { status: "accepted" } }
 );
 if (!claimed) badRequest(res, "This request changed meanwhile; reload it");

 const itemCents = toCents(request.quote.itemPrice);
 const shippingCents = toCents(request.quote.shipping);
 const totalCents = itemCents * request.qty + shippingCents;
 let order;
 try {
  order = await Order.create({
   user: req.user._id,
   orderItems: [
    {
     name: lineName(request),
     qty: request.qty,
     image: REQUEST_IMAGE,
     price: fromCents(itemCents),
     type: "request",
     request: request._id,
    },
   ],
   requiresShipping: true,
   shippingAddress,
   paymentMethod,
   currency: request.quote.currency,
   itemsPrice: fromCents(itemCents * request.qty),
   shippingPrice: fromCents(shippingCents),
   taxPrice: 0, // the quote is all in
   totalPrice: fromCents(totalCents),
   chargeCurrency: settings.chargeCurrency,
   exchangeRate: settings.exchangeRate,
   chargeTotal: settings.exchangeRate ? fromCents(convertCents(totalCents, settings.exchangeRate)) : null,
  });
 } catch (error) {
  await ProductRequest.updateOne({ _id: request._id }, { $set: { status: "quoted" } });
  throw error;
 }
 await ProductRequest.updateOne({ _id: request._id }, { $set: { order: order._id } });
 alert(alertNewOrder, order, req.user);
 emailOrderPlaced(order._id);
 res.status(201).json(order);
});

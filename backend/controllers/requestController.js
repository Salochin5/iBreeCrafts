import asyncHandler from "express-async-handler";
import ProductRequest from "../models/productRequestModel.js";
import Order from "../models/orderModel.js";
import { getStoreSettings, publicStoreSettings } from "../services/storeSettings.js";
import { toCents, fromCents, convertCents } from "../utils/money.js";
import { alertNewOrder, sendTelegram } from "../utils/telegram.js";
import { emailOrderPlaced, emailRequestQuoted, emailRequestDeclined } from "../services/customerEmails.js";
import { alert, badRequest, cleanAddress, isOwner, PAYMENT_METHODS } from "./orderController.js";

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

const json = (request) => {
 const out = request.toJSON();
 out.expired = request.status === "quoted" && Boolean(expired(request));
 return out;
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
 await requireEnabled(res);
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

 const request = await ProductRequest.create({ user: req.user._id, url, details, qty });
 sendTelegram(
  `🔎 New product request from ${req.user.name}\n${qty} × ${url}` +
   (details ? `\n${details}` : "") +
   `\nRequest ${request._id}`
 ).catch(() => {});
 res.status(201).json(json(request));
});

// @desc The caller's requests, newest first
// @route GET /api/requests/mine
// @access Private
export const getMyRequests = asyncHandler(async (req, res) => {
 const requests = await ProductRequest.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(100);
 res.json(requests.map(json));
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
 res.json(requests.map(json));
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
 res.json(json(await loadRequest(req, res)));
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
 res.json(json(updated));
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
 res.json(json(updated));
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
 res.json(json(updated));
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

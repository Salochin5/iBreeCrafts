// Emails to buyers: order placed, paid, moved along, and request priced or
// declined. All fire and forget: a failed email never breaks the request.
import Order from "../models/orderModel.js";
import ProductRequest from "../models/productRequestModel.js";
import { emailConfig } from "../config/settings.js";
import { getStoreSettings } from "./storeSettings.js";
import { emailReady, sendEmail } from "../utils/email.js";
import { formatMoney as money } from "../utils/money.js";

const STATUS_TEXT = {
 processing: "being prepared",
 shipped: "on the way",
 arrived: "in the country",
 out_for_delivery: "out for delivery",
 delivered: "delivered",
};
const METHOD_TEXT = {
 "M-Pesa": "M-Pesa",
 PayPal: "PayPal or card",
 Manual: "WhatsApp or bank transfer",
};

const esc = (value) =>
 String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const day = (value) =>
 new Date(value).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Nairobi" });
const days = ({ minDays, maxDays }) => (minDays === maxDays ? `${minDays}` : `${minDays} to ${maxDays}`);
const firstName = (name) => String(name ?? "").trim().split(/\s+/)[0] || "there";

const siteUrl = (settings) => emailConfig().publicUrl || settings.allowedOrigins?.[0] || "";

// One simple layout: greeting, paragraphs, an optional list and button.
// `paragraphs` are plain text; `rows` are [left, right] plain text pairs.
const render = ({ settings, name, title, paragraphs, rows = [], button }) => {
 const store = settings.storeName;
 const contact = [
  settings.contact?.whatsapp ? `WhatsApp +${settings.contact.whatsapp}` : "",
  settings.contact?.email || "",
 ]
  .filter(Boolean)
  .join(" · ");
 const text = [
  `Hi ${firstName(name)},`,
  "",
  ...paragraphs.flatMap((p) => [p, ""]),
  ...rows.map(([l, r]) => `${l}${r ? `: ${r}` : ""}`),
  ...(rows.length ? [""] : []),
  ...(button ? [`${button.label}: ${button.url}`, ""] : []),
  store,
  ...(contact ? [contact] : []),
 ].join("\n");
 const html = `<!doctype html><html><body style="margin:0;background:#f4f6f8;font-family:Arial,Helvetica,sans-serif;color:#222">
<div style="max-width:560px;margin:0 auto;padding:24px">
<p style="font-size:18px;font-weight:bold;margin:0 0 16px">${esc(store)}</p>
<div style="background:#fff;border-radius:8px;padding:24px">
<h1 style="font-size:20px;margin:0 0 16px">${esc(title)}</h1>
<p>Hi ${esc(firstName(name))},</p>
${paragraphs.map((p) => `<p style="white-space:pre-line">${esc(p)}</p>`).join("\n")}
${
 rows.length
  ? `<table style="width:100%;border-collapse:collapse;margin:16px 0">${rows
     .map(
      ([l, r]) =>
       `<tr><td style="padding:6px 0;border-bottom:1px solid #eee">${esc(l)}</td><td style="padding:6px 0;border-bottom:1px solid #eee;text-align:right">${esc(r)}</td></tr>`
     )
     .join("")}</table>`
  : ""
}
${
 button
  ? `<p style="margin:24px 0 8px"><a href="${esc(button.url)}" style="background:#1f7a4d;color:#fff;text-decoration:none;padding:12px 20px;border-radius:6px;display:inline-block">${esc(button.label)}</a></p>`
  : ""
}
</div>
<p style="font-size:12px;color:#666;margin-top:16px">${esc(store)}${contact ? ` · ${esc(contact)}` : ""}</p>
</div></body></html>`;
 return { html, text };
};

const loadOrder = (id) => Order.findById(id).populate("user", "name email").lean();

const recipient = (order) => {
 const email = order.user?.email || order.contact?.email;
 return email ? { to: email, name: order.user?.name || order.contact?.name } : null;
};

const orderRows = (order) => [
 ...order.orderItems.map((i) => [`${i.qty} × ${i.name}`, money(i.price * i.qty, order.currency)]),
 ...(order.requiresShipping !== false
  ? [[order.deliveryZone ? `Delivery to ${order.deliveryZone.name}` : "Delivery", money(order.shippingPrice, order.currency)]]
  : []),
 ...(order.taxPrice ? [["Tax", money(order.taxPrice, order.currency)]] : []),
 ["Total", money(order.totalPrice, order.currency)],
];

const send = async (who, subject, body, settings) => {
 const { html, text } = render({ settings, name: who.name, ...body });
 return sendEmail({ to: who.to, toName: who.name, subject, html, text, replyTo: settings.contact?.email });
};

// Runs fn only when email is set up, and never lets it throw.
const quietly = (fn) => async (id) => {
 if (!emailReady()) return false;
 try {
  return await fn(id);
 } catch (error) {
  console.error(`Customer email skipped: ${error.message}`);
  return false;
 }
};

export const emailOrderPlaced = quietly(async (orderId) => {
 const [order, settings] = await Promise.all([loadOrder(orderId), getStoreSettings()]);
 const who = order && recipient(order);
 if (!who) return false;
 const url = siteUrl(settings);
 const pay = {
  "M-Pesa": "To pay, open your order and tap Pay: we send an M-Pesa prompt to your phone.",
  PayPal: "To pay, open your order and use the PayPal button.",
  Manual: `How to pay:\n${settings.manualPaymentInstructions}\nPlease quote your order number ${order._id}.`,
 }[order.paymentMethod];
 const arrives =
  order.deliveryZone && `Delivery to ${order.deliveryZone.name} takes ${days(order.deliveryZone)} days after payment.`;
 return send(
  who,
  `Your order at ${settings.storeName}`,
  {
   title: "Thanks for your order",
   paragraphs: [`We've got your order ${order._id}.`, pay, arrives].filter(Boolean),
   rows: orderRows(order),
   button: url && { label: "See your order", url: `${url}/order/${order._id}` },
  },
  settings
 );
});

export const emailOrderPaid = quietly(async (orderId) => {
 const [order, settings] = await Promise.all([loadOrder(orderId), getStoreSettings()]);
 const who = order && recipient(order);
 if (!who || !order.isPaid) return false;
 const url = siteUrl(settings);
 const receipt = order.paymentResult?.receipt ? ` (M-Pesa receipt ${order.paymentResult.receipt})` : "";
 const next = [];
 if (order.requiresShipping !== false) {
  next.push(
   order.deliveryZone
    ? `We'll let you know as it moves. Expect it in ${days(order.deliveryZone)} days.`
    : "We'll let you know as it moves."
  );
 }
 if (order.orderItems.some((i) => i.type === "digital")) next.push("Your download is ready on your order page.");
 if (order.orderItems.some((i) => i.type === "service") && settings.serviceFollowUp) next.push(settings.serviceFollowUp);
 return send(
  who,
  `Payment received for your ${settings.storeName} order`,
  {
   title: "Payment received",
   paragraphs: [
    `We've received ${money(order.totalPrice, order.currency)} by ${METHOD_TEXT[order.paymentMethod] ?? order.paymentMethod}${receipt}.`,
    ...next,
   ],
   rows: orderRows(order),
   button: url && { label: "See your order", url: `${url}/order/${order._id}` },
  },
  settings
 );
});

export const emailOrderStatus = quietly(async (orderId) => {
 const [order, settings] = await Promise.all([loadOrder(orderId), getStoreSettings()]);
 const who = order && recipient(order);
 const last = order?.tracking?.at(-1);
 if (!who || !last) return false;
 const url = siteUrl(settings);
 const state = STATUS_TEXT[last.status] ?? last.status;
 return send(
  who,
  last.status === "delivered" ? "Your order has been delivered" : `Your order is ${state}`,
  {
   title: last.status === "delivered" ? "Delivered" : `Your order is ${state}`,
   paragraphs: [
    last.status === "delivered"
     ? `Your order ${order._id} has been delivered. Thank you for shopping with us.`
     : `Your order ${order._id} is now ${state}.`,
    last.note,
    order.expectedBy && last.status !== "delivered" ? `Expected by ${day(order.expectedBy)}.` : "",
   ].filter(Boolean),
   button: url && { label: "Track your order", url: `${url}/order/${order._id}` },
  },
  settings
 );
});

const loadRequest = (id) => ProductRequest.findById(id).populate("user", "name email").lean();
const site = (url) => {
 try {
  return new URL(url).hostname.replace(/^www\./, "");
 } catch {
  return "abroad";
 }
};

export const emailRequestQuoted = quietly(async (requestId) => {
 const [request, settings] = await Promise.all([loadRequest(requestId), getStoreSettings()]);
 if (!request?.user?.email || !request.quote) return false;
 const q = request.quote;
 const url = siteUrl(settings);
 return send(
  { to: request.user.email, name: request.user.name },
  `Your price from ${settings.storeName} is ready`,
  {
   title: "Your price is ready",
   paragraphs: [
    `Here's our price for the item you asked for from ${site(request.url)}${request.details ? ` (${request.details})` : ""}.`,
    q.note,
    `The price holds until ${day(q.validUntil)}. Accept it on our site to order and pay.`,
   ].filter(Boolean),
   rows: [
    [`${request.qty} × item, delivered to Kenya`, money(q.itemPrice * request.qty, q.currency)],
    ["Delivery to you", money(q.shipping, q.currency)],
    ["Total", money(q.total, q.currency)],
   ],
   button: url && { label: "See the price", url: `${url}/request/${request._id}` },
  },
  settings
 );
});

export const emailRequestDeclined = quietly(async (requestId) => {
 const [request, settings] = await Promise.all([loadRequest(requestId), getStoreSettings()]);
 if (!request?.user?.email) return false;
 const url = siteUrl(settings);
 return send(
  { to: request.user.email, name: request.user.name },
  `About your request at ${settings.storeName}`,
  {
   title: "We can't get this one",
   paragraphs: [
    `Sorry, we can't get the item you asked for from ${site(request.url)}.`,
    request.declineReason,
    "You're welcome to ask for something else.",
   ].filter(Boolean),
   button: url && { label: "Ask for something else", url: `${url}/request` },
  },
  settings
 );
});

/** The 6-digit code a buyer types to confirm their email. Returns true when sent. */
export const emailVerifyCode = async (user, code) => {
 const settings = await getStoreSettings();
 const { html, text } = render({
  settings,
  name: user.name,
  title: "Your code",
  paragraphs: [
   `Your ${settings.storeName} code is ${code}`,
   "Type it on the page that asked for it. It works for 15 minutes.",
   "If you didn't ask for this, you can ignore this email.",
  ],
 });
 return sendEmail({ to: user.email, toName: user.name, subject: `${code} is your ${settings.storeName} code`, html, text });
};

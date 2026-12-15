import axios from "axios";
import { telegramConfig } from "../config/settings.js";

const money = (amount, currency) => `${currency} ${Number(amount).toFixed(2)}`;

const describe = (order) => {
 const lines = order.orderItems.map((i) => `• ${i.qty} × ${i.name}`).join("\n");
 const who = order.contact?.name || order.user?.name || "";
 const charge =
  order.paymentMethod === "PayPal" &&
  order.chargeTotal != null &&
  order.chargeCurrency &&
  order.chargeCurrency !== order.currency
   ? ` (${money(order.chargeTotal, order.chargeCurrency)} via PayPal)`
   : "";
 return (
  `Order ${order._id}${who ? ` from ${who}` : ""}\n` +
  `${lines}\n` +
  `Total: ${money(order.totalPrice, order.currency ?? "")}${charge}\n` +
  `Payment: ${order.paymentMethod === "Manual" ? "WhatsApp or bank transfer" : order.paymentMethod}` +
  (order.paymentResult?.receipt ? `\nM-Pesa receipt: ${order.paymentResult.receipt}` : "")
 );
};

/**
 * Send a message to the shop's Telegram chat. Skipped when the bot token or
 * chat ID is not set. Never throws: an alert must not break an order.
 */
export const sendTelegram = async (text) => {
 const { apiUrl, botToken, chatId } = telegramConfig();
 if (!botToken || !chatId) return false;
 try {
  await axios.post(
   `${apiUrl}/bot${botToken}/sendMessage`,
   { chat_id: chatId, text, disable_web_page_preview: true },
   { timeout: 5000 }
  );
  return true;
 } catch (error) {
  console.error(`Telegram alert failed: ${error.message}`);
  return false;
 }
};

export const alertNewOrder = (order) => sendTelegram(`🛒 New order\n${describe(order)}`);

export const alertPaidOrder = (order) => sendTelegram(`✅ Paid\n${describe(order)}`);

export const alertPaymentReported = (order) =>
 sendTelegram(
  `💸 Buyer says they've paid\n${describe(order)}` +
   (order.paymentReportNote ? `\nThey wrote: ${order.paymentReportNote}` : "") +
   "\nCheck your account, then mark it paid in Admin > Orders."
 );

export const alertPaymentMethodChanged = (order, from) =>
 sendTelegram(`🔁 Payment method changed from ${from}\n${describe(order)}`);

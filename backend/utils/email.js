import axios from "axios";
import { emailConfig, EMAIL_PROVIDERS } from "../config/settings.js";

/** Whether the server can send email (provider, key and sender all set). */
export const emailReady = (config = emailConfig()) =>
 Boolean(EMAIL_PROVIDERS[config.provider] && config.apiUrl && config.apiKey && parseAddress(config.from));

// "Shop <orders@shop.com>" or "orders@shop.com" -> { name, email }
export const parseAddress = (value) => {
 const text = String(value ?? "").trim();
 const angled = text.match(/^(.*)<([^<>\s]+@[^<>\s]+)>$/);
 const email = angled ? angled[2] : text;
 if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) return null;
 return { name: angled ? angled[1].trim().replace(/^"|"$/g, "") : "", email };
};

/**
 * Send one email. Never throws: a failed email must not break an order.
 * Returns true when the provider accepted it.
 */
export const sendEmail = async ({ to, toName, subject, html, text, replyTo }) => {
 const config = emailConfig();
 if (!emailReady(config) || !parseAddress(to)) return false;
 const from = parseAddress(config.from);
 const reply = parseAddress(replyTo);
 try {
  if (config.provider === "brevo") {
   await axios.post(
    `${config.apiUrl}/v3/smtp/email`,
    {
     sender: { email: from.email, ...(from.name ? { name: from.name } : {}) },
     to: [{ email: to, ...(toName ? { name: toName } : {}) }],
     subject,
     htmlContent: html,
     textContent: text,
     ...(reply ? { replyTo: { email: reply.email } } : {}),
    },
    { headers: { "api-key": config.apiKey }, timeout: 10000 }
   );
  } else {
   await axios.post(
    `${config.apiUrl}/emails`,
    {
     from: config.from,
     to: [to],
     subject,
     html,
     text,
     ...(reply ? { reply_to: reply.email } : {}),
    },
    { headers: { Authorization: `Bearer ${config.apiKey}` }, timeout: 10000 }
   );
  }
  return true;
 } catch (error) {
  console.error(`Email to buyer failed: ${error.response?.status ?? ""} ${error.message}`);
  return false;
 }
};

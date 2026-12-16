// Display only: every amount shown comes from the server already worked out.
// Always two decimals with a comma for thousands: "KES 22,300.00".
export const formatPrice = (amount, currency = "") =>
 amount == null || Number.isNaN(Number(amount))
  ? ""
  : `${currency ? `${currency} ` : ""}${Number(amount).toLocaleString("en-US", {
     minimumFractionDigits: 2,
     maximumFractionDigits: 2,
    })}`;

export const PAYMENT_LABELS = {
 PayPal: "PayPal or card",
 Manual: "WhatsApp or bank transfer",
 "M-Pesa": "M-Pesa",
};

// Store setting key for each payment method name an order carries.
export const METHOD_KEYS = { "M-Pesa": "mpesa", PayPal: "paypal", Manual: "manual" };

export const paymentLabel = (method) => PAYMENT_LABELS[method] ?? method;

export const errorMessage = (error) =>
 error?.data?.message || error?.error || error?.message || "Something went wrong";

// ?redirect=shipping -> "/shipping". Always a path inside this app.
export const safeRedirect = (value) => {
 if (!value) return "/";
 return `/${String(value).replace(/^[/\\]+/, "")}`;
};

// wa.me link for a WhatsApp number (digits only), with an optional message.
export const whatsappLink = (number, text) =>
 number
  ? `https://wa.me/${String(number).replace(/\D/g, "")}${text ? `?text=${encodeURIComponent(text)}` : ""}`
  : "";

// "amazon.com" from a product link, for lists and order lines.
export const siteOf = (url) => {
 try {
  return new URL(url).hostname.replace(/^www\./, "");
 } catch {
  return url;
 }
};

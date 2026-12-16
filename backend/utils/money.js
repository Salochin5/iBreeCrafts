// All money is handled in whole cents. Prices are stored in the display
// currency; PayPal is charged in the charge currency at a fixed rate
// (display units per one charge unit, e.g. 3.6725 AED per USD).

export const toCents = (value) => Math.round(Number(value) * 100);
export const fromCents = (cents) => Math.round(cents) / 100;

/** Convert display-currency cents to charge-currency cents, rounded to the cent. */
export const convertCents = (displayCents, rate) => Math.round(displayCents / rate);

/**
 * What PayPal charges for an order. Orders from before multi-currency carry
 * no charge fields: they were priced and charged in one currency.
 */
export const orderCharge = (order, fallbackCurrency) => ({
 currency: order.chargeCurrency ?? order.currency ?? fallbackCurrency,
 amount: order.chargeTotal ?? order.totalPrice,
});

/** "KES 22,300.00": two decimals and a comma for thousands, for emails and messages. */
export const formatMoney = (amount, currency) => {
 const shown = Number(amount).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
 return currency ? `${currency} ${shown}` : shown;
};

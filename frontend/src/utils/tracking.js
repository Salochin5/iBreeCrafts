// Where a shipped order is, in the buyer's words.
export const STATUS_STEPS = [
 ["processing", "Being prepared"],
 ["shipped", "On the way"],
 ["arrived", "Arrived in the country"],
 ["out_for_delivery", "Out for delivery"],
 ["delivered", "Delivered"],
];
export const STATUS_LABELS = Object.fromEntries(STATUS_STEPS);

export const statusLabel = (order) => {
 if (order.requiresShipping === false) return order.isPaid ? "Paid" : "Awaiting payment";
 if (order.isDelivered) return "Delivered";
 if (order.status) return STATUS_LABELS[order.status] ?? order.status;
 return order.isPaid ? "Paid" : "Awaiting payment";
};

const DAY = 24 * 3600 * 1000;
export const shortDate = (value) =>
 new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

// "Nairobi: 1-2 days", or "1 day" when both ends match.
export const daysText = ({ minDays, maxDays }) =>
 minDays === maxDays ? `${minDays} day${minDays === 1 ? "" : "s"}` : `${minDays}-${maxDays} days`;

/** When the buyer can expect it, or null. The shop's own date wins. */
export const expectedText = (order) => {
 if (order.isDelivered || order.requiresShipping === false) return null;
 if (order.expectedBy) return `Expected by ${shortDate(order.expectedBy)}`;
 const zone = order.deliveryZone;
 if (!zone) return null;
 if (!order.isPaid) return `Arrives ${daysText(zone)} after payment`;
 const paid = new Date(order.paidAt).getTime();
 const from = shortDate(paid + zone.minDays * DAY);
 const to = shortDate(paid + zone.maxDays * DAY);
 return from === to ? `Expected on ${from}` : `Expected between ${from} and ${to}`;
};

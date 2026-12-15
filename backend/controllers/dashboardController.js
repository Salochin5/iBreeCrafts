import asyncHandler from "express-async-handler";
import Order from "../models/orderModel.js";
import Product from "../models/productModel.js";
import ProductRequest from "../models/productRequestModel.js";
import { getStoreSettings } from "../services/storeSettings.js";
import { scoutName } from "../utils/scout.js";

const LOW_STOCK = 3;
const DAYS = 7;

const startOfDay = (d) => {
 const out = new Date(d);
 out.setHours(0, 0, 0, 0);
 return out;
};
const dayKey = (d) => {
 const x = new Date(d);
 return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
};

const orderLine = (o) => ({
 _id: o._id,
 buyer: o.user?.name ?? o.contact?.name ?? "",
 total: o.totalPrice,
 currency: o.currency,
 paymentMethod: o.paymentMethod,
 isPaid: o.isPaid,
 isDelivered: o.isDelivered,
 status: o.status ?? null,
 createdAt: o.createdAt,
 paidAt: o.paidAt ?? null,
 paymentReportedAt: o.paymentReportedAt ?? null,
 paymentReportNote: o.paymentReportNote ?? null,
 items: o.orderItems.reduce((n, i) => n + (i.qty ?? 1), 0),
 firstItem: o.orderItems[0]?.name ?? "",
});

// @desc What needs the shop owner today, for the admin's home page
// @route GET /api/dashboard
// @access Private/Admin
export const getDashboard = asyncHandler(async (req, res) => {
 const settings = await getStoreSettings();
 const currency = settings.displayCurrency;
 const now = new Date();
 const today = startOfDay(now);
 const weekStart = new Date(today);
 weekStart.setDate(weekStart.getDate() - (DAYS - 1));
 const inShopCurrency = { $or: [{ currency }, { currency: { $exists: false } }, { currency: null }] };

 const [paidThisWeek, toConfirm, unpaidCount, toShip, toShipCount, waiting, waitingCount, draftsReady, lowStock, recent] =
  await Promise.all([
   Order.find({ isPaid: true, paidAt: { $gte: weekStart }, ...inShopCurrency }).select("totalPrice paidAt"),
   Order.find({ isPaid: false, paymentMethod: "Manual", paymentReportedAt: { $ne: null } })
    .populate("user", "name")
    .sort({ paymentReportedAt: 1 })
    .limit(5),
   Order.countDocuments({ isPaid: false, createdAt: { $gte: new Date(now - 14 * 864e5) } }),
   Order.find({ isPaid: true, isDelivered: false, requiresShipping: { $ne: false } })
    .populate("user", "name")
    .sort({ paidAt: 1 })
    .limit(5),
   Order.countDocuments({ isPaid: true, isDelivered: false, requiresShipping: { $ne: false } }),
   ProductRequest.find({ status: "requested" }).sort({ createdAt: -1 }).limit(5),
   ProductRequest.countDocuments({ status: "requested" }),
   ProductRequest.countDocuments({ status: "requested", "draft.draftedAt": { $ne: null }, "draft.unavailable": { $ne: true } }),
   Product.find({ isPublished: true, type: { $in: ["physical", null] }, countInStock: { $lte: LOW_STOCK } })
    .select("name image countInStock")
    .sort({ countInStock: 1 })
    .limit(5),
   Order.find({}).populate("user", "name").sort({ createdAt: -1 }).limit(5),
  ]);

 const byDay = new Map();
 for (let i = 0; i < DAYS; i++) {
  const d = new Date(weekStart);
  d.setDate(d.getDate() + i);
  byDay.set(dayKey(d), { day: dayKey(d), total: 0, orders: 0 });
 }
 for (const o of paidThisWeek) {
  const slot = byDay.get(dayKey(o.paidAt));
  if (slot) {
   slot.total = Math.round((slot.total + o.totalPrice) * 100) / 100;
   slot.orders += 1;
  }
 }
 const week = [...byDay.values()];
 const todaySlot = week.at(-1);

 res.json({
  currency,
  scoutName: scoutName(),
  sales: {
   today: todaySlot.total,
   todayOrders: todaySlot.orders,
   week: Math.round(week.reduce((s, d) => s + d.total, 0) * 100) / 100,
   weekOrders: week.reduce((s, d) => s + d.orders, 0),
   byDay: week,
  },
  requests: {
   waiting: waitingCount,
   draftsReady,
   latest: waiting.map((r) => ({
    _id: r._id,
    url: r.url,
    details: r.details,
    qty: r.qty,
    screenshots: r.screenshots?.length ?? 0,
    createdAt: r.createdAt,
    draft: r.draft?.draftedAt
     ? { total: r.draft.total ?? null, currency: r.draft.currency ?? null, unavailable: Boolean(r.draft.unavailable) }
     : null,
   })),
  },
  payments: { toConfirm: toConfirm.map(orderLine), unpaid: unpaidCount },
  shipping: { count: toShipCount, oldest: toShip.map(orderLine) },
  lowStock: lowStock.map((p) => ({ _id: p._id, name: p.name, image: p.image, countInStock: p.countInStock })),
  recentOrders: recent.map(orderLine),
 });
});

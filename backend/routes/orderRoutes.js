import express from "express";
const router = express.Router();
import {
 quoteOrder,
 addOrderItems,
 getOrderById,
 createPayPalOrderForOrder,
 capturePayPalOrderForOrder,
 markOrderPaid,
 updateOrderStatus,
 retiredPayRoute,
 createDownloadLink,
 updateOrderToDelivered,
 getMyOrders,
 getOrders,
} from "../controllers/orderController.js";
import { startMpesaPayment, checkMpesaPayment } from "../controllers/mpesaController.js";
import { protect, admin } from "../middleware/authMiddleware.js";

router.route("/").post(protect, addOrderItems).get(protect, admin, getOrders);
router.post("/quote", quoteOrder);
router.route("/myorders").get(protect, getMyOrders);
router.route("/:id").get(protect, getOrderById);
router.post("/:id/paypal", protect, createPayPalOrderForOrder);
router.post("/:id/paypal/capture", protect, capturePayPalOrderForOrder);
router.post("/:id/mpesa", protect, startMpesaPayment);
router.post("/:id/mpesa/check", protect, checkMpesaPayment);
router.post("/:id/mark-paid", protect, admin, markOrderPaid);
router.put("/:id/status", protect, admin, updateOrderStatus);
router.post("/:id/items/:itemId/download", protect, createDownloadLink);
router.put("/:id/pay", retiredPayRoute);
router.route("/:id/deliver").put(protect, admin, updateOrderToDelivered);

export default router;

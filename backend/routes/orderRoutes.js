import express from "express";
const router = express.Router();
import {
 quoteOrder,
 addOrderItems,
 getOrderById,
 createPayPalOrderForOrder,
 capturePayPalOrderForOrder,
 retiredPayRoute,
 updateOrderToDelivered,
 getMyOrders,
 getOrders,
} from "../controllers/orderController.js";
import { protect, admin } from "../middleware/authMiddleware.js";

router.route("/").post(protect, addOrderItems).get(protect, admin, getOrders);
router.post("/quote", quoteOrder);
router.route("/myorders").get(protect, getMyOrders);
router.route("/:id").get(protect, getOrderById);
router.post("/:id/paypal", protect, createPayPalOrderForOrder);
router.post("/:id/paypal/capture", protect, capturePayPalOrderForOrder);
router.put("/:id/pay", retiredPayRoute);
router.route("/:id/deliver").put(protect, admin, updateOrderToDelivered);

export default router;

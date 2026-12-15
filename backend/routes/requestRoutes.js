import express from "express";
import {
 createRequest,
 getMyRequests,
 getRequests,
 getRequestCount,
 getRequestById,
 quoteRequest,
 declineRequest,
 cancelRequest,
 orderRequest,
 rescoutRequest,
} from "../controllers/requestController.js";
import { protect, admin } from "../middleware/authMiddleware.js";

const router = express.Router();

router.route("/").post(protect, createRequest).get(protect, admin, getRequests);
router.get("/mine", protect, getMyRequests);
router.get("/count", protect, admin, getRequestCount);
router.get("/:id", protect, getRequestById);
router.put("/:id/quote", protect, admin, quoteRequest);
router.put("/:id/decline", protect, admin, declineRequest);
router.post("/:id/scout", protect, admin, rescoutRequest);
router.put("/:id/cancel", protect, cancelRequest);
router.post("/:id/order", protect, orderRequest);

export default router;

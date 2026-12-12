import express from "express";
import {
 getPublicSettings,
 getAdminSettings,
 updateSettings,
} from "../controllers/settingsController.js";
import { protect, admin } from "../middleware/authMiddleware.js";

const router = express.Router();

router.get("/", getPublicSettings);
router.route("/admin").get(protect, admin, getAdminSettings).put(protect, admin, updateSettings);

export default router;

import express from "express";
const router = express.Router();
import {
 authUser,
 registerUser,
 getUserProfile,
 updateUserProfile,
 getUsers,
 deleteUser,
 getUserById,
 updateUser,
} from "../controllers/userController.js";
import { protect, admin } from "../middleware/authMiddleware.js";
import { loginLimiter, registerLimiter } from "../middleware/rateLimit.js";

router.route("/").post(registerLimiter, registerUser).get(protect, admin, getUsers);
router.post("/login", loginLimiter, authUser);
router
 .route("/profile")
 .get(protect, getUserProfile)
 .put(protect, updateUserProfile);
router
 .route("/:id")
 .delete(protect, admin, deleteUser)
 .get(protect, admin, getUserById)
 .put(protect, admin, updateUser);

export default router;

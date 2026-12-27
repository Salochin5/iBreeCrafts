import express from "express";
const router = express.Router();
import {
 authUser,
 logoutUser,
 getSession,
 registerUser,
 getUserProfile,
 updateUserProfile,
 getUsers,
 deleteUser,
 getUserById,
 updateUser,
 sendEmailCode,
 verifyEmail,
} from "../controllers/userController.js";
import { protect, optionalAuth, admin } from "../middleware/authMiddleware.js";
import {
 loginLimiter,
 profileLimiter,
 registerLimiter,
 codeSendLimiter,
 codeCheckLimiter,
} from "../middleware/rateLimit.js";

router.route("/").post(registerLimiter, registerUser).get(protect, admin, getUsers);
router.post("/login", loginLimiter, authUser);
router.post("/logout", logoutUser);
router.get("/session", optionalAuth, getSession);
router.post("/verify-email/send", protect, codeSendLimiter, sendEmailCode);
router.post("/verify-email", protect, codeCheckLimiter, verifyEmail);
router
 .route("/profile")
 .get(protect, getUserProfile)
 .put(protect, profileLimiter, updateUserProfile);
router
 .route("/:id")
 .delete(protect, admin, deleteUser)
 .get(protect, admin, getUserById)
 .put(protect, admin, updateUser);

export default router;

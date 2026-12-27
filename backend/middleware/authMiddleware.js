import jwt from "jsonwebtoken";
import asyncHandler from "express-async-handler";
import User from "../models/userModel.js";
import { requireJwtSecret } from "../config/settings.js";
import { AUTH_COOKIE } from "../utils/authCookie.js";

// The user named by the auth cookie, or null if there is no valid login.
const userFromCookie = async (req) => {
 const token = req.cookies?.[AUTH_COOKIE];
 if (typeof token !== "string" || token === "") return { reason: "no token" };

 let decoded;
 try {
  decoded = jwt.verify(token, requireJwtSecret(), { algorithms: ["HS256"] });
 } catch {
  return { reason: "token failed" };
 }
 // Login tokens carry no audience; other tokens (download links) never log in.
 if (decoded.aud !== undefined || typeof decoded.id !== "string") {
  return { reason: "token failed" };
 }

 const user = await User.findById(decoded.id);
 if (!user) return { reason: "user not found" };
 // The password was changed after this login.
 if ((decoded.stamp ?? null) !== (user.sessionStamp ?? null)) return { reason: "token failed" };
 return { user };
};

const protect = asyncHandler(async (req, res, next) => {
 const { user, reason } = await userFromCookie(req);
 if (!user) {
  res.status(401);
  throw new Error(`Not authorized, ${reason}`);
 }
 req.user = user;
 next();
});

// Sets req.user when logged in, and carries on either way.
const optionalAuth = asyncHandler(async (req, res, next) => {
 const { user } = await userFromCookie(req);
 req.user = user ?? null;
 next();
});

const admin = (req, res, next) => {
 if (req.user && req.user.isAdmin) {
  return next();
 }
 res.status(403);
 throw new Error("Not Authorized as Admin");
};

export { protect, optionalAuth, admin };

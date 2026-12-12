import jwt from "jsonwebtoken";
import asyncHandler from "express-async-handler";
import User from "../models/userModel.js";
import { requireJwtSecret } from "../config/settings.js";

const protect = asyncHandler(async (req, res, next) => {
 const header = req.headers.authorization;
 if (!header || !header.startsWith("Bearer ")) {
  res.status(401);
  throw new Error("Not authorized, no token");
 }

 let decoded;
 try {
  decoded = jwt.verify(header.slice(7), requireJwtSecret(), {
   algorithms: ["HS256"],
  });
 } catch {
  res.status(401);
  throw new Error("Not authorized, token failed");
 }

 const user = await User.findById(decoded.id);
 if (!user) {
  res.status(401);
  throw new Error("Not authorized, user not found");
 }

 req.user = user;
 next();
});

const admin = (req, res, next) => {
 if (req.user && req.user.isAdmin) {
  return next();
 }
 res.status(403);
 throw new Error("Not Authorized as Admin");
};

export { protect, admin };

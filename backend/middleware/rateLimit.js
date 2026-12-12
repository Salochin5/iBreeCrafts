import { rateLimit } from "express-rate-limit";

const limiter = (windowMs, limit, message) =>
 rateLimit({
  windowMs,
  limit,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message },
 });

// 10 login attempts per IP per 15 minutes.
export const loginLimiter = limiter(
 15 * 60 * 1000,
 Number(process.env.LOGIN_RATE_LIMIT) || 10,
 "Too many login attempts, please try again later"
);

// 5 new accounts per IP per hour.
export const registerLimiter = limiter(
 60 * 60 * 1000,
 Number(process.env.REGISTER_RATE_LIMIT) || 5,
 "Too many accounts created, please try again later"
);

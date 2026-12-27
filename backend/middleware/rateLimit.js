import { rateLimit } from "express-rate-limit";

const limiter = (windowMs, limit, message, options = {}) =>
 rateLimit({
  windowMs,
  limit,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message },
  ...options,
 });

// 10 login attempts per IP per 15 minutes.
export const loginLimiter = limiter(
 15 * 60 * 1000,
 Number(process.env.LOGIN_RATE_LIMIT) || 10,
 "Too many login attempts, please try again later"
);

// 10 refused profile changes per IP per 15 minutes, so the current password
// can't be guessed there. Changes that go through don't count.
export const profileLimiter = limiter(15 * 60 * 1000, 10, "Too many tries, please try again later", {
 skipSuccessfulRequests: true,
});

// 5 new accounts per IP per hour.
export const registerLimiter = limiter(
 60 * 60 * 1000,
 Number(process.env.REGISTER_RATE_LIMIT) || 5,
 "Too many accounts created, please try again later"
);

// Email codes: 10 asks and 20 checks per IP per hour, on top of the
// per-account limits (one code a minute, five tries a code).
export const codeSendLimiter = limiter(60 * 60 * 1000, 10, "Too many codes asked for, please try again later");
export const codeCheckLimiter = limiter(60 * 60 * 1000, 20, "Too many tries, please try again later");

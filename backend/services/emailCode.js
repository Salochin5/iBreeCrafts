import crypto from "node:crypto";
import User from "../models/userModel.js";
import { emailReady } from "../utils/email.js";
import { emailVerifyCode } from "./customerEmails.js";

export const CODE_MINUTES = 15;
export const RESEND_SECONDS = 60;
export const MAX_TRIES = 5;

const hashCode = (userId, code) =>
 crypto.createHash("sha256").update(`${userId}:${code}`).digest("hex");

/** Buyers confirm their email only when the store can send email. */
export const emailCodesOn = () => emailReady();

/** Whether this user still has to confirm their email before sending a request. */
export const needsEmailCode = (user) => Boolean(emailCodesOn() && user && !user.isAdmin && !user.emailVerified);

/**
 * Email a fresh code. Returns { sent: true }, or { wait: seconds } when the
 * last code went out less than a minute ago, or { sent: false } when the
 * email could not be sent.
 */
export const sendCode = async (userId) => {
 const user = await User.findById(userId).select("+emailCode");
 const last = user.emailCode?.sentAt?.getTime() ?? 0;
 const wait = Math.ceil((last + RESEND_SECONDS * 1000 - Date.now()) / 1000);
 if (wait > 0) return { wait };
 const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
 user.emailCode = {
  hash: hashCode(user._id, code),
  expiresAt: new Date(Date.now() + CODE_MINUTES * 60 * 1000),
  sentAt: new Date(),
  tries: 0,
 };
 await user.save();
 return { sent: await emailVerifyCode(user, code) };
};

/**
 * Check a typed code. Returns { ok: true, user } or { ok: false, message }.
 * A code works once, for 15 minutes, and for 5 tries.
 */
export const checkCode = async (userId, typed) => {
 const user = await User.findById(userId).select("+emailCode");
 const saved = user.emailCode;
 const code = String(typed ?? "").replace(/\D/g, "");
 if (!saved?.hash) return { ok: false, message: "Ask for a code first" };
 if (saved.expiresAt < new Date()) return { ok: false, message: "That code has expired. Ask for a new one" };
 if (saved.tries >= MAX_TRIES) return { ok: false, message: "Too many tries. Ask for a new code" };
 const match =
  code.length === 6 &&
  crypto.timingSafeEqual(Buffer.from(hashCode(user._id, code)), Buffer.from(saved.hash));
 if (!match) {
  user.emailCode.tries = saved.tries + 1;
  await user.save();
  return { ok: false, message: "That code isn't right. Check the email and try again" };
 }
 user.emailVerified = true;
 user.emailCode = undefined;
 await user.save();
 return { ok: true, user };
};

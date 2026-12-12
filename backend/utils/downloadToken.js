import jwt from "jsonwebtoken";
import { requireJwtSecret, downloadLinkTtlSeconds } from "../config/settings.js";

const AUDIENCE = "download";

/** A short-lived link token for one digital line of one order, for one user. */
export const signDownloadToken = ({ orderId, itemId, userId }, ttlSeconds = downloadLinkTtlSeconds()) =>
 jwt.sign({ o: String(orderId), i: String(itemId), u: String(userId) }, requireJwtSecret(), {
  algorithm: "HS256",
  audience: AUDIENCE,
  expiresIn: ttlSeconds,
 });

/** Returns { orderId, itemId, userId }, or throws if invalid or expired. */
export const verifyDownloadToken = (token) => {
 const d = jwt.verify(token, requireJwtSecret(), {
  algorithms: ["HS256"],
  audience: AUDIENCE,
 });
 return { orderId: d.o, itemId: d.i, userId: d.u };
};

import { getStoreSettings } from "../services/storeSettings.js";
import { normalizeOrigin } from "../config/settings.js";

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

/** The request's origin from Origin, or failing that from Referer. */
export const requestOrigin = (req) => {
 const origin = req.get("origin");
 if (origin !== undefined) return origin === "null" ? null : normalizeOrigin(origin);
 const referer = req.get("referer");
 return referer ? normalizeOrigin(referer) : null;
};

// Refuse (403) any request that changes something unless it comes from an
// allowed origin. SameSite=Lax is not enough: sibling subdomains of a shared
// domain count as same-site and would send our cookie.
const originCheck = async (req, res, next) => {
 if (SAFE.has(req.method)) return next();
 try {
  const origin = requestOrigin(req);
  const { allowedOrigins } = await getStoreSettings();
  if (origin && allowedOrigins.includes(origin)) return next();
  res.status(403).json({ message: "Request refused: origin not allowed" });
 } catch (error) {
  next(error);
 }
};

export default originCheck;

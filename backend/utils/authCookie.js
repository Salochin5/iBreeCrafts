import generateToken from "./generateToken.js";

export const AUTH_COOKIE = "jwt";

const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // matches the token's 30d expiry

const cookieOptions = () => ({
 httpOnly: true,
 secure: process.env.NODE_ENV === "production",
 sameSite: "lax",
 path: "/",
});

export const setAuthCookie = (res, user) => {
 res.cookie(AUTH_COOKIE, generateToken(user._id, user.sessionStamp), {
  ...cookieOptions(),
  maxAge: MAX_AGE_MS,
 });
};

export const clearAuthCookie = (res) => {
 res.clearCookie(AUTH_COOKIE, cookieOptions());
};

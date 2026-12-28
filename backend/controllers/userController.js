import asyncHandler from "express-async-handler";
import { setAuthCookie, clearAuthCookie } from "../utils/authCookie.js";
import User from "../models/userModel.js";
import { emailCodesOn, sendCode, checkCode } from "../services/emailCode.js";

const normalizeEmail = (email) =>
 typeof email === "string" ? email.trim().toLowerCase() : null;

const isNonEmptyString = (v) => typeof v === "string" && v.trim() !== "";

const MIN_PASSWORD = 8;

// Left out or blank means "keep the current password".
const wantsNewPassword = (body) => (body.password ?? "") !== "";

const checkNewPassword = (res, password) => {
 if (!isNonEmptyString(password) || password.length < MIN_PASSWORD) {
  res.status(400);
  throw new Error(`Password must be at least ${MIN_PASSWORD} characters`);
 }
};

// What the browser is told about a user. The login itself lives only in the
// httpOnly cookie, never in a response body.
const publicUser = (user) => ({
 _id: user._id,
 name: user.name,
 email: user.email,
 isAdmin: user.isAdmin,
 emailVerified: Boolean(user.emailVerified),
});

// @desc Log in: sets the httpOnly auth cookie
// @route POST /api/users/login
// @access Public
const authUser = asyncHandler(async (req, res) => {
 const { password } = req.body ?? {};
 const email = normalizeEmail(req.body?.email);

 const user =
  email && typeof password === "string"
   ? await User.findOne({ email }).select("+password")
   : null;

 if (user && (await user.matchPassword(password))) {
  setAuthCookie(res, user);
  res.json(publicUser(user));
 } else {
  res.status(401);
  throw new Error("Invalid email or password");
 }
});

// @desc Register a new user
// @route POST /api/users
// @access Public
const registerUser = asyncHandler(async (req, res) => {
 const { name, password } = req.body ?? {};
 const email = normalizeEmail(req.body?.email);

 if (!isNonEmptyString(name) || !email || !isNonEmptyString(password)) {
  res.status(400);
  throw new Error("Name, email and password are required");
 }
 checkNewPassword(res, password);

 const userExists = await User.findOne({ email });

 if (userExists) {
  res.status(400);
  throw new Error("User already exists");
 }

 const user = await User.create({
  name,
  email,
  password,
 });

 if (user) {
  setAuthCookie(res, user);
  // A code is on its way when the store sends email; it never holds up sign-up.
  if (emailCodesOn()) sendCode(user._id).catch((e) => console.error(`Email code failed: ${e.message}`));
  res.status(201).json(publicUser(user));
 } else {
  res.status(400);
  throw new Error("Invalid user data");
 }
});

const applyNameEmailPassword = (user, body) => {
 if (isNonEmptyString(body.name)) user.name = body.name;
 const email = normalizeEmail(body.email);
 // A new address has to be confirmed again.
 if (email && email !== user.email) {
  user.email = email;
  user.emailVerified = false;
  user.emailCode = undefined;
 }
 if (wantsNewPassword(body)) user.password = body.password;
};

// @desc Log out: clears the auth cookie. Needs no valid login, so a stale
//       or broken cookie can always be cleared.
// @route POST /api/users/logout
// @access Public
const logoutUser = (req, res) => {
 clearAuthCookie(res);
 res.json({ message: "Logged out" });
};

// @desc Who is logged in: { user } or { user: null }. Always 200, so a
//       logged-out visitor is not an error.
// @route GET /api/users/session
// @access Public
const getSession = (req, res) => {
 res.json({ user: req.user ? publicUser(req.user) : null });
};

// @desc GET user Profile
// @route GET /api/user/profile
// @access Private
const getUserProfile = asyncHandler(async (req, res) => {
 const user = await User.findById(req.user._id);

 if (user) {
  res.json(publicUser(user));
 } else {
  res.status(404);
  throw new Error("User Not Found");
 }
});

// @desc Email the logged-in buyer a 6-digit code
// @route POST /api/users/verify-email/send
// @access Private
const sendEmailCode = asyncHandler(async (req, res) => {
 if (req.user.emailVerified) return res.json({ verified: true });
 if (!emailCodesOn()) {
  res.status(503);
  throw new Error("This store can't send email yet");
 }
 const result = await sendCode(req.user._id);
 if (result.wait) {
  res.status(429);
  throw new Error(`Wait ${result.wait} seconds before asking for another code`);
 }
 if (!result.sent) {
  res.status(502);
  throw new Error("The email didn't go out. Try again in a minute");
 }
 res.json({ sent: true, email: req.user.email });
});

// @desc Confirm the buyer's email with the code they were sent
// @route POST /api/users/verify-email
// @access Private
const verifyEmail = asyncHandler(async (req, res) => {
 if (req.user.emailVerified) return res.json(publicUser(req.user));
 const result = await checkCode(req.user._id, req.body?.code);
 if (!result.ok) {
  res.status(400);
  throw new Error(result.message);
 }
 res.json(publicUser(result.user));
});

// @desc Update user Profile. A new email or password needs currentPassword;
//       a new password signs out every other session.
// @route PUT /api/users/profile
// @access Private
const updateUserProfile = asyncHandler(async (req, res) => {
 const user = await User.findById(req.user._id).select("+password");

 if (user) {
  const body = req.body ?? {};
  const email = normalizeEmail(body.email);
  const newPassword = wantsNewPassword(body);
  if (newPassword || (email && email !== user.email)) {
   if (!(await user.matchPassword(body.currentPassword))) {
    res.status(400);
    throw new Error("Enter your current password to change your email or password");
   }
  }
  if (newPassword) checkNewPassword(res, body.password);
  applyNameEmailPassword(user, body);

  const updatedUser = await user.save();

  setAuthCookie(res, updatedUser);
  res.json(publicUser(updatedUser));
 } else {
  res.status(404);
  throw new Error("User Not Found");
 }
});

// @desc GET all users
// @route GET /api/users
// @access Private/Admin
const getUsers = asyncHandler(async (req, res) => {
 const users = await User.find({});
 res.json(users);
});

// @desc Delete user
// @route DELETE /api/users/:id
// @access Private/Admin
const deleteUser = asyncHandler(async (req, res) => {
 const user = await User.findById(req.params.id);

 if (user) {
  await user.deleteOne();
  res.json({ message: "User Deleted" });
 } else {
  res.status(404);
  throw new Error("User Not Found");
 }
});

// @desc GET user by ID
// @route GET /api/users/:id
// @access Private/Admin
const getUserById = asyncHandler(async (req, res) => {
 const user = await User.findById(req.params.id);

 if (user) {
  res.json(user);
 } else {
  res.status(404);
  throw new Error("User Not Found");
 }
});

// @desc Update user
// @route PUT /api/users/:id
// @access Private/Admin
const updateUser = asyncHandler(async (req, res) => {
 const user = await User.findById(req.params.id);

 if (user) {
  const newPassword = wantsNewPassword(req.body ?? {});
  if (newPassword) checkNewPassword(res, req.body.password);
  applyNameEmailPassword(user, req.body ?? {});
  // Explicit boolean check so an admin can also remove admin rights.
  if (typeof req.body?.isAdmin === "boolean") {
   user.isAdmin = req.body.isAdmin;
  }

  const updatedUser = await user.save();

  // An admin who changed their own password here stays signed in on this device.
  if (newPassword && updatedUser._id.equals(req.user._id)) setAuthCookie(res, updatedUser);
  res.json(publicUser(updatedUser));
 } else {
  res.status(404);
  throw new Error("User Not Found");
 }
});

export {
 sendEmailCode,
 verifyEmail,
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
};

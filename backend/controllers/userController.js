import asyncHandler from "express-async-handler";
import { setAuthCookie, clearAuthCookie } from "../utils/authCookie.js";
import User from "../models/userModel.js";

const normalizeEmail = (email) =>
 typeof email === "string" ? email.trim().toLowerCase() : null;

const isNonEmptyString = (v) => typeof v === "string" && v.trim() !== "";

// What the browser is told about a user. The login itself lives only in the
// httpOnly cookie, never in a response body.
const publicUser = (user) => ({
 _id: user._id,
 name: user.name,
 email: user.email,
 isAdmin: user.isAdmin,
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
  setAuthCookie(res, user._id);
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
  setAuthCookie(res, user._id);
  res.status(201).json(publicUser(user));
 } else {
  res.status(400);
  throw new Error("Invalid user data");
 }
});

const applyNameEmailPassword = (user, body) => {
 if (isNonEmptyString(body.name)) user.name = body.name;
 const email = normalizeEmail(body.email);
 if (email) user.email = email;
 if (isNonEmptyString(body.password)) user.password = body.password;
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
  res.json({
   _id: user._id,
   name: user.name,
   email: user.email,
   isAdmin: user.isAdmin,
  });
 } else {
  res.status(404);
  throw new Error("User Not Found");
 }
});

// @desc Update user Profile
// @route PUT /api/users/profile
// @access Private
const updateUserProfile = asyncHandler(async (req, res) => {
 const user = await User.findById(req.user._id);

 if (user) {
  applyNameEmailPassword(user, req.body ?? {});

  const updatedUser = await user.save();

  setAuthCookie(res, updatedUser._id);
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
  applyNameEmailPassword(user, req.body ?? {});
  // Explicit boolean check so an admin can also remove admin rights.
  if (typeof req.body?.isAdmin === "boolean") {
   user.isAdmin = req.body.isAdmin;
  }

  const updatedUser = await user.save();

  res.json({
   _id: updatedUser._id,
   name: updatedUser.name,
   email: updatedUser.email,
   isAdmin: updatedUser.isAdmin,
  });
 } else {
  res.status(404);
  throw new Error("User Not Found");
 }
});

export {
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

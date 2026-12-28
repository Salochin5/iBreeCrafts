import jwt from "jsonwebtoken";
import { requireJwtSecret } from "../config/settings.js";

// The stamp ties the login to the user's current password (see userModel).
const generateToken = (id, stamp) =>
 jwt.sign({ id: id.toString(), ...(stamp ? { stamp } : {}) }, requireJwtSecret(), {
  algorithm: "HS256",
  expiresIn: "30d",
 });

export default generateToken;

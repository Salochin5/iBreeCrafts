import jwt from "jsonwebtoken";
import { requireJwtSecret } from "../config/settings.js";

const generateToken = (id) =>
 jwt.sign({ id: id.toString() }, requireJwtSecret(), {
  algorithm: "HS256",
  expiresIn: "30d",
 });

export default generateToken;

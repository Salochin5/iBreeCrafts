import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import multer from "multer";
import { privateUploadDir } from "../config/settings.js";
import { IMAGE_TYPES, looksLikeImage } from "../utils/imageFiles.js";

export const MAX_SCREENSHOTS = 3;
const MAX_BYTES = 5 * 1024 * 1024;

/** The private folder that holds buyers' request screenshots. */
export const screenshotDir = () => path.join(privateUploadDir(), "requests");

const upload = multer({
 storage: multer.diskStorage({
  async destination(req, file, cb) {
   try {
    await fs.mkdir(screenshotDir(), { recursive: true });
    cb(null, screenshotDir());
   } catch (error) {
    cb(error);
   }
  },
  filename(req, file, cb) {
   const ext = path.extname(file.originalname).toLowerCase();
   cb(null, `shot-${Date.now()}-${crypto.randomBytes(8).toString("hex")}${ext}`);
  },
 }),
 fileFilter(req, file, cb) {
  const ext = path.extname(file.originalname).toLowerCase();
  if (IMAGE_TYPES[ext] && IMAGE_TYPES[ext] === file.mimetype) return cb(null, true);
  const error = new Error("Screenshots must be pictures: jpg, png or webp");
  error.status = 400;
  cb(error);
 },
 limits: { fileSize: MAX_BYTES, files: MAX_SCREENSHOTS, fields: 10 },
});

export const removeFiles = (files = []) =>
 Promise.all(files.map((f) => fs.unlink(f.path).catch(() => {})));

const friendly = (error) => {
 if (error.code === "LIMIT_FILE_SIZE") return "Each screenshot must be under 5 MB";
 if (error.code === "LIMIT_FILE_COUNT" || error.code === "LIMIT_UNEXPECTED_FILE") {
  return `Add up to ${MAX_SCREENSHOTS} screenshots`;
 }
 return error.message;
};

/**
 * Takes up to 3 screenshots with a new request (multipart field
 * "screenshots"). A plain JSON request passes straight through.
 */
export const requestScreenshots = (req, res, next) => {
 upload.array("screenshots", MAX_SCREENSHOTS)(req, res, async (error) => {
  if (error) {
   await removeFiles(req.files);
   res.status(400);
   return next(new Error(friendly(error)));
  }
  for (const file of req.files ?? []) {
   if (!(await looksLikeImage(file.path, file.mimetype))) {
    await removeFiles(req.files);
    res.status(400);
    return next(new Error("Screenshots must be pictures: jpg, png or webp"));
   }
  }
  next();
 });
};

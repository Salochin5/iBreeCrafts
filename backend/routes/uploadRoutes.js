import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import express from "express";
import multer from "multer";
import { protect, admin } from "../middleware/authMiddleware.js";
import { uploadDir, privateUploadDir, digitalMaxBytes } from "../config/settings.js";

const router = express.Router();

const MAX_BYTES = 5 * 1024 * 1024;

// Allowed types: extension -> MIME type, and a check on the file's first bytes.
const TYPES = {
 ".jpg": "image/jpeg",
 ".jpeg": "image/jpeg",
 ".png": "image/png",
 ".webp": "image/webp",
};

const MAGIC = {
 "image/jpeg": (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
 "image/png": (b) =>
  b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
 "image/webp": (b) =>
  b.subarray(0, 4).toString("latin1") === "RIFF" &&
  b.subarray(8, 12).toString("latin1") === "WEBP",
};

const storage = multer.diskStorage({
 destination(req, file, cb) {
  cb(null, uploadDir());
 },
 filename(req, file, cb) {
  const ext = path.extname(file.originalname).toLowerCase();
  cb(null, `image-${Date.now()}-${crypto.randomBytes(6).toString("hex")}${ext}`);
 },
});

const fileFilter = (req, file, cb) => {
 const ext = path.extname(file.originalname).toLowerCase();
 if (TYPES[ext] && TYPES[ext] === file.mimetype) {
  return cb(null, true);
 }
 const error = new Error("Images only: jpg, png or webp");
 error.status = 400;
 cb(error);
};

const upload = multer({
 storage,
 fileFilter,
 limits: { fileSize: MAX_BYTES, files: 1 },
});

const readHead = async (filePath) => {
 const handle = await fs.open(filePath, "r");
 try {
  const buf = Buffer.alloc(12);
  await handle.read(buf, 0, 12, 0);
  return buf;
 } finally {
  await handle.close();
 }
};

router.post("/", protect, admin, upload.single("image"), async (req, res) => {
 if (!req.file) {
  res.status(400);
  throw new Error("No image uploaded");
 }

 const head = await readHead(req.file.path);
 if (!MAGIC[req.file.mimetype]?.(head)) {
  await fs.unlink(req.file.path).catch(() => {});
  res.status(400);
  throw new Error("Images only: jpg, png or webp");
 }

 res.send(`/uploads/${req.file.filename}`);
});

// ---- Digital products: private folder, admin only ----

// Files a customer might buy. Served only as attachments through signed links.
const DIGITAL_EXTENSIONS = new Set([
 ".pdf", ".zip", ".epub", ".mp3", ".wav", ".mp4", ".mov", ".png", ".jpg",
 ".jpeg", ".webp", ".svg", ".txt", ".csv", ".docx", ".xlsx", ".pptx", ".psd",
 ".ai", ".ttf", ".otf", ".woff2",
]);

const digitalUpload = multer({
 storage: multer.diskStorage({
  async destination(req, file, cb) {
   try {
    await fs.mkdir(privateUploadDir(), { recursive: true });
    cb(null, privateUploadDir());
   } catch (error) {
    cb(error);
   }
  },
  filename(req, file, cb) {
   const ext = path.extname(file.originalname).toLowerCase();
   cb(null, `file-${Date.now()}-${crypto.randomBytes(6).toString("hex")}${ext}`);
  },
 }),
 fileFilter(req, file, cb) {
  if (DIGITAL_EXTENSIONS.has(path.extname(file.originalname).toLowerCase())) {
   return cb(null, true);
  }
  const error = new Error(
   `File type not allowed. Allowed: ${[...DIGITAL_EXTENSIONS].join(" ")}`
  );
  error.status = 400;
  cb(error);
 },
 limits: { fileSize: digitalMaxBytes(), files: 1 },
});

// Returns what PUT /api/products/:id takes as `digitalFile`.
router.post("/digital", protect, admin, digitalUpload.single("file"), (req, res) => {
 if (!req.file) {
  res.status(400);
  throw new Error("No file uploaded");
 }
 res.status(201).json({
  storedName: req.file.filename,
  originalName: path.basename(req.file.originalname).slice(0, 200),
  size: req.file.size,
 });
});

export default router;

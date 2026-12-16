import fs from "fs/promises";

// Images we take from people: extension -> MIME type, and a check on the
// file's first bytes, so a renamed file can't pass as a picture.
export const IMAGE_TYPES = {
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

/** True when the file on disk really starts like the image type it claims. */
export const looksLikeImage = async (filePath, mimeType) => {
 try {
  return Boolean(MAGIC[mimeType]?.(await readHead(filePath)));
 } catch {
  return false;
 }
};

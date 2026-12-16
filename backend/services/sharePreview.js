// What a shared link shows on WhatsApp, Facebook, Instagram, X and in search
// results. Those apps read the page's first HTML and never run the shop's
// JavaScript, so the server writes the preview tags into index.html itself:
// a product link shows its photo, name and price; any other link shows the
// store's name, tagline and logo. Also the sitemap and robots.txt for search.
import fs from "node:fs/promises";
import mongoose from "mongoose";
import Product from "../models/productModel.js";
import { emailConfig } from "../config/settings.js";

const PUBLISHED = { isPublished: { $ne: false } };
export const INFO_SLUGS = ["how-it-works", "delivery", "returns", "terms", "privacy"];

const escapeHtml = (value) =>
 String(value ?? "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#39;");

const oneLine = (text, max) => {
 const flat = String(text ?? "").replace(/\s+/g, " ").trim();
 return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
};

/** The shop's public address: PUBLIC_URL, else the first allowed origin, else this request's. */
export const siteBase = (settings, req) =>
 (emailConfig().publicUrl || settings.allowedOrigins?.[0] || `${req.protocol}://${req.get("host")}`).replace(
  /\/+$/,
  ""
 );

const absolute = (base, url) => {
 if (!url) return "";
 if (/^https:\/\//i.test(url)) return url;
 if (/^[a-z]+:/i.test(url) || url.startsWith("//")) return ""; // http:, data:, javascript: and the like
 return `${base}${url.startsWith("/") ? "" : "/"}${url}`;
};

export const priceText = (amount, currency) => {
 const n = Number(amount);
 if (!Number.isFinite(n)) return "";
 const shown = n.toLocaleString("en-US", {
  minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
  maximumFractionDigits: 2,
 });
 return currency ? `${currency} ${shown}` : shown;
};

/** The preview tags for one page, as HTML. */
export const previewTags = ({ settings, base, path, product }) => {
 const store = settings.storeName || "Shop";
 const url = `${base}${path}`;
 let title = settings.tagline ? `${store}: ${oneLine(settings.tagline, 80)}` : store;
 let description = oneLine(settings.tagline || settings.hero?.text || "", 200);
 let image = absolute(base, settings.logoUrl);
 let type = "website";
 const extra = [];

 if (product) {
  const price = priceText(product.price, settings.displayCurrency);
  title = `${oneLine(product.name, 90)}${price ? ` · ${price}` : ""}`;
  description = oneLine(product.description, 200);
  image = absolute(base, product.image) || image;
  type = "product";
  if (price) {
   extra.push(["product:price:amount", String(product.price)]);
   extra.push(["product:price:currency", settings.displayCurrency || ""]);
  }
 }

 const og = [
  ["og:site_name", store],
  ["og:type", type],
  ["og:url", url],
  ["og:title", title],
  ["og:description", description],
  ["og:image", image],
  ...extra,
 ].filter(([, v]) => v);
 const tw = [
  ["twitter:card", image ? "summary_large_image" : "summary"],
  ["twitter:title", title],
  ["twitter:description", description],
  ["twitter:image", image],
 ].filter(([, v]) => v);

 // So the page shows the shop's name and logo before its settings load.
 const brand = [
  ["store-name", settings.storeName],
  ["store-logo", settings.logoUrl],
 ].filter(([, v]) => v);

 return [
  `<link rel="canonical" href="${escapeHtml(url)}" />`,
  ...brand.map(([k, v]) => `<meta name="${k}" content="${escapeHtml(v)}" />`),
  description && `<meta name="description" content="${escapeHtml(description)}" />`,
  ...og.map(([k, v]) => `<meta property="${k}" content="${escapeHtml(v)}" />`),
  ...tw.map(([k, v]) => `<meta name="${k}" content="${escapeHtml(v)}" />`),
 ]
  .filter(Boolean)
  .join("\n  ");
};

/** index.html with the preview tags put in just before </head>. */
export const withPreview = (html, tags) => html.replace("</head>", `  ${tags}\n </head>`);

const productFor = async (path) => {
 const m = /^\/product\/([^/]+)\/?$/.exec(path);
 if (!m || !mongoose.isValidObjectId(m[1])) return null;
 return Product.findOne({ _id: m[1], ...PUBLISHED }).select("name description image price").lean();
};

/** Express handler for every shop page in production: index.html with its preview. */
export const sharePageHandler = (indexFile, getSettings) => {
 // Kept in memory, but read again when the file changes, so a new frontend
 // build shows without restarting the store (the old page would point at
 // scripts the build has deleted, and the shop would show blank).
 let cached = null;
 let stamp = null;
 return async (req, res, next) => {
  try {
   const { mtimeMs, size } = await fs.stat(indexFile);
   if (cached == null || stamp !== `${mtimeMs}:${size}`) {
    cached = await fs.readFile(indexFile, "utf8");
    stamp = `${mtimeMs}:${size}`;
   }
   const settings = await getSettings();
   const tags = previewTags({
    settings,
    base: siteBase(settings, req),
    path: req.path,
    product: await productFor(req.path),
   });
   res.set("Cache-Control", "no-cache").type("html").send(withPreview(cached, tags));
  } catch (error) {
   next(error);
  }
 };
};

const xmlEscape = (s) => escapeHtml(s).replace(/&#39;/g, "&apos;");

export const sitemapHandler = (getSettings) => async (req, res, next) => {
 try {
  const settings = await getSettings();
  const base = siteBase(settings, req);
  const products = await Product.find(PUBLISHED).select("_id updatedAt").sort({ updatedAt: -1 }).limit(5000).lean();
  const entry = (loc, lastmod) =>
   `  <url><loc>${xmlEscape(loc)}</loc>${lastmod ? `<lastmod>${new Date(lastmod).toISOString().slice(0, 10)}</lastmod>` : ""}</url>`;
  const body = [
   '<?xml version="1.0" encoding="UTF-8"?>',
   '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
   entry(`${base}/`),
   ...INFO_SLUGS.map((s) => entry(`${base}/info/${s}`)),
   ...products.map((p) => entry(`${base}/product/${p._id}`, p.updatedAt)),
   "</urlset>",
  ].join("\n");
  res.type("application/xml").send(body);
 } catch (error) {
  next(error);
 }
};

export const robotsHandler = (getSettings) => async (req, res, next) => {
 try {
  const base = siteBase(await getSettings(), req);
  res
   .type("text/plain")
   .send(
    [
     "User-agent: *",
     "Disallow: /admin/",
     "Disallow: /api/",
     "Disallow: /order/",
     "Disallow: /profile",
     "Disallow: /cart",
     "Disallow: /shipping",
     "Disallow: /payment",
     "Disallow: /placeorder",
     "",
     `Sitemap: ${base}/sitemap.xml`,
     "",
    ].join("\n")
   );
 } catch (error) {
  next(error);
 }
};

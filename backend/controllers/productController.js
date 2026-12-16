import fs from "fs/promises";
import path from "path";
import asyncHandler from "express-async-handler";
import Product, { PRODUCT_TYPES } from "../models/productModel.js";
import Order from "../models/orderModel.js";
import { privateUploadDir } from "../config/settings.js";

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const badRequest = (res, message) => {
 res.status(400);
 throw new Error(message);
};

// Drafts are visible to admins only. Older products have no flag: published.
const PUBLISHED = { isPublished: { $ne: false } };
const isAdmin = (req) => Boolean(req.user?.isAdmin);

export const STORED_FILE_NAME = /^file-\d+-[0-9a-f]{12}\.[a-z0-9]{1,8}$/;

const notFound = (res) => {
 res.status(404);
 throw new Error("Product not found");
};

// Words a shopper types are matched literally, in the name, brand,
// category or description, ignoring case.
const searchFilter = (keyword) => {
 const words = { $regex: escapeRegex(keyword), $options: "i" };
 return { $or: [{ name: words }, { brand: words }, { category: words }, { description: words }] };
};

// One category, whatever its case or stray spaces: "electronics" finds
// "Electronics", and "Home" finds " Home ".
const categoryFilter = (category) => ({
 category: { $regex: `^\\s*${escapeRegex(category)}\\s*$`, $options: "i" },
});

const queryText = (value) => (typeof value === "string" ? value.trim().slice(0, 100) : "");

// Shopper's sort choices; anything else keeps the shop's own order (oldest first).
const SORTS = {
 newest: { createdAt: -1, _id: -1 },
 "price-asc": { price: 1, _id: 1 },
 "price-desc": { price: -1, _id: 1 },
 rating: { rating: -1, numReviews: -1, _id: 1 },
};
const DEFAULT_SORT = { createdAt: 1, _id: 1 };

// A price bound from the query, or undefined when missing or not a number >= 0.
const priceBound = (value) => {
 if (typeof value !== "string" || value.trim() === "") return undefined;
 const n = Number(value);
 return Number.isFinite(n) && n >= 0 ? n : undefined;
};

// Physical products with stock, plus digital, service and external ones,
// which keep no stock. A product with no type is physical (older data).
const IN_STOCK = {
 $or: [{ countInStock: { $gt: 0 } }, { type: { $exists: true, $ne: "physical" } }],
};

// @desc Fetch products (published only; admins may add ?drafts=1).
//       ?keyword= searches name, brand, category and description;
//       ?category= keeps one category.
// @route GET /api/products
// @access Public
const getProducts = asyncHandler(async (req, res) => {
 const pageSize = 12;
 const pageNumber = Number(req.query.pageNumber);
 const page = Number.isInteger(pageNumber) && pageNumber > 0 ? pageNumber : 1;

 const keyword = queryText(req.query.keyword);
 const category = queryText(req.query.category);
 const parts = [];
 if (keyword) parts.push(searchFilter(keyword));
 if (category) parts.push(categoryFilter(category));
 const min = priceBound(req.query.minPrice);
 const max = priceBound(req.query.maxPrice);
 if (min !== undefined || max !== undefined) {
  parts.push({ price: { ...(min !== undefined && { $gte: min }), ...(max !== undefined && { $lte: max }) } });
 }
 if (req.query.inStock === "1") parts.push(IN_STOCK);
 if (!(isAdmin(req) && req.query.drafts === "1")) parts.push(PUBLISHED);
 const filter = parts.length ? { $and: parts } : {};
 const sort = (typeof req.query.sort === "string" && Object.hasOwn(SORTS, req.query.sort) && SORTS[req.query.sort]) || DEFAULT_SORT;

 const count = await Product.countDocuments(filter);
 const products = await Product.find(filter)
  .sort(sort)
  .limit(pageSize)
  .skip(pageSize * (page - 1));

 res.json({ products, page, pages: Math.ceil(count / pageSize) });
});

// May this user review this product? Only buyers with a paid order for it,
// once each.
const reviewBlocker = async (product, user) => {
 if (!user) return "Please sign in to write a review";
 if (product.reviews.some((r) => r.user.toString() === user._id.toString())) {
  return "Product Already Reviewed";
 }
 const bought = await Order.exists({
  user: user._id,
  isPaid: true,
  "orderItems.product": product._id,
 });
 return bought ? null : "Only customers who have bought and paid for this product can review it";
};

// @desc Fetch single product (drafts: admins only)
// @route GET /api/products/:id
// @access Public
const getProductById = asyncHandler(async (req, res) => {
 const product = await Product.findById(req.params.id);
 if (!product || (product.isPublished === false && !isAdmin(req))) notFound(res);

 const json = product.toJSON();
 json.canReview = req.user ? !(await reviewBlocker(product, req.user)) : false;
 res.json(json);
});

// @desc Delete a product
// @route DELETE /api/products/:id
// @access Private/Admin
const deleteProduct = asyncHandler(async (req, res) => {
 const product = await Product.findById(req.params.id);

 if (product) {
  await product.deleteOne();
  res.json({ message: "Product Removed" });
 } else {
  notFound(res);
 }
});

// @desc Create a product (as an unpublished draft)
// @route POST /api/products
// @access Private/Admin
const createProduct = asyncHandler(async (req, res) => {
 const product = new Product({
  name: "Sample name",
  price: 0,
  user: req.user._id,
  image: "/images/sample.jpg",
  brand: "Sample brand",
  category: "Sample category",
  countInStock: 0,
  numReviews: 0,
  description: "Sample description",
  type: "physical",
  isPublished: false,
 });

 const createdProduct = await product.save();
 res.status(201).json(createdProduct);
});

const str = (res, value, name, max, { required = true } = {}) => {
 if (value === undefined || value === null) value = "";
 if (typeof value !== "string") badRequest(res, `${name} must be text`);
 const v = value.trim();
 if (required && !v) badRequest(res, `${name} is required`);
 if (v.length > max) badRequest(res, `${name} must be at most ${max} characters`);
 return v;
};

const httpsLink = (res, value, name) => {
 const v = str(res, value, name, 1000, { required: false });
 if (!v) return "";
 try {
  const url = new URL(v);
  if (url.protocol === "https:") return url.href;
 } catch {
  // fall through
 }
 return badRequest(res, `${name} must be a full https:// link`);
};

// A digital file the admin uploaded (POST /api/upload/digital).
const digitalFileFrom = async (res, value) => {
 if (value === null) return null;
 const storedName = value?.storedName;
 if (typeof storedName !== "string" || !STORED_FILE_NAME.test(storedName)) {
  badRequest(res, "Unknown digital file: upload it again");
 }
 try {
  const stat = await fs.stat(path.resolve(privateUploadDir(), storedName));
  if (!stat.isFile()) throw new Error("not a file");
  const originalName = str(res, value.originalName ?? storedName, "File name", 200)
   .replace(/[\\/"\r\n\0]/g, "_");
  return { storedName, originalName, size: stat.size };
 } catch (error) {
  if (error.message === "not a file" || error.code === "ENOENT") {
   badRequest(res, "Unknown digital file: upload it again");
  }
  throw error;
 }
};

// @desc Update a product
// @route PUT /api/products/:id
// @access Private/Admin
const updateProduct = asyncHandler(async (req, res) => {
 const body = req.body ?? {};
 const product = await Product.findById(req.params.id);
 if (!product) notFound(res);

 const type = body.type ?? product.type ?? "physical";
 if (!PRODUCT_TYPES.includes(type)) badRequest(res, "Unknown product type");

 const price = Number(body.price);
 if (!Number.isFinite(price) || price < 0) badRequest(res, "Price must be a number of at least 0");
 const countInStock = Number(body.countInStock ?? 0);
 if (!Number.isInteger(countInStock) || countInStock < 0) {
  badRequest(res, "Count in stock must be a whole number of at least 0");
 }
 const image = str(res, body.image, "Image", 1000);
 if (!/^\/[^/\\]/.test(image) && !/^https:\/\//.test(image)) {
  badRequest(res, "Image must be a path on this site or an https:// link");
 }

 product.name = str(res, body.name, "Name", 200);
 product.price = Math.round(price * 100) / 100;
 product.description = str(res, body.description, "Description", 5000);
 product.image = image;
 product.brand = str(res, body.brand, "Brand", 100);
 product.category = str(res, body.category, "Category", 100);
 product.countInStock = countInStock;
 product.type = type;
 if (body.isPublished !== undefined) {
  if (typeof body.isPublished !== "boolean") badRequest(res, "Published must be true or false");
  product.isPublished = body.isPublished;
 }
 product.externalUrl = httpsLink(res, body.externalUrl, "External link");
 product.externalLabel = str(res, body.externalLabel, "External shop name", 40, { required: false });
 product.serviceNote = str(res, body.serviceNote, "Service note", 1000, { required: false });
 if (body.digitalFile !== undefined) {
  product.digitalFile = await digitalFileFrom(res, body.digitalFile);
 }

 if (type === "external" && !product.externalUrl) {
  badRequest(res, "An external product needs a link to the shop that sells it");
 }
 if (type === "digital" && product.isPublished && !product.digitalFile?.storedName) {
  badRequest(res, "Upload the file before publishing a digital product");
 }

 const updatedProduct = await product.save();
 res.json(updatedProduct);
});

// @desc Create new review (buyers with a paid order only)
// @route POST /api/products/:id/reviews
// @access Private
const createProductReview = asyncHandler(async (req, res) => {
 const { comment } = req.body ?? {};
 const rating = Number(req.body?.rating);

 const product = await Product.findById(req.params.id);
 if (!product || (product.isPublished === false && !isAdmin(req))) notFound(res);

 if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
  badRequest(res, "Rating must be a whole number from 1 to 5");
 }
 const text = str(res, comment, "Comment", 2000);

 const blocker = await reviewBlocker(product, req.user);
 if (blocker) {
  res.status(blocker === "Product Already Reviewed" ? 400 : 403);
  throw new Error(blocker);
 }

 product.reviews.push({
  name: req.user.name,
  rating,
  comment: text,
  user: req.user._id,
 });
 product.numReviews = product.reviews.length;
 product.rating =
  product.reviews.reduce((acc, item) => item.rating + acc, 0) / product.reviews.length;

 await product.save();
 res.status(201).json({ message: "Review Added" });
});

// @desc Get top rated products (published)
// @route GET /api/products/top
// @access Public
const getTopProducts = asyncHandler(async (req, res) => {
 const products = await Product.find(PUBLISHED).sort({ rating: -1 }).limit(6);
 res.json(products);
});

// @desc Up to 4 products like this one: its category first, best rated,
//       then the shop's best rated to fill the row.
// @route GET /api/products/:id/similar
// @access Public
const getSimilarProducts = asyncHandler(async (req, res) => {
 const product = await Product.findById(req.params.id);
 if (!product || (product.isPublished === false && !isAdmin(req))) notFound(res);

 const wanted = 4;
 const others = { $and: [PUBLISHED, { _id: { $ne: product._id } }] };
 const category = String(product.category ?? "").trim();
 const same = category
  ? await Product.find({ $and: [others, categoryFilter(category)] })
     .sort({ rating: -1, numReviews: -1, _id: 1 })
     .limit(wanted)
  : [];
 const fill =
  same.length < wanted
   ? await Product.find({ $and: [others, { _id: { $nin: same.map((p) => p._id) } }] })
      .sort({ rating: -1, numReviews: -1, _id: 1 })
      .limit(wanted - same.length)
   : [];
 res.json([...same, ...fill]);
});

// @desc A few published products matching what a shopper is typing.
// @route GET /api/products/suggest?q=
// @access Public
const suggestProducts = asyncHandler(async (req, res) => {
 const q = queryText(req.query.q);
 if (q.length < 2) return res.json([]);
 const products = await Product.find({ $and: [searchFilter(q), PUBLISHED] })
  .select("name image price brand category")
  .sort({ rating: -1, numReviews: -1, _id: 1 })
  .limit(6)
  .lean();
 // Names that start with the words come first ("pho" puts "Phone case" above "Smartphone").
 const starts = (p) => (p.name.toLowerCase().startsWith(q.toLowerCase()) ? 0 : 1);
 res.json(
  products
   .map((p, i) => ({ p, i }))
   .sort((a, b) => starts(a.p) - starts(b.p) || a.i - b.i)
   .map(({ p }) => ({ _id: p._id, name: p.name, image: p.image, price: p.price, category: p.category }))
 );
});

// @desc The shop's categories with how many products each has and a
//       picture (from its best-rated product), most products first.
// @route GET /api/products/categories
// @access Public
const getCategories = asyncHandler(async (req, res) => {
 const categories = await Product.aggregate([
  { $match: { ...PUBLISHED, category: { $type: "string", $nin: ["", "Sample category"] } } },
  { $sort: { rating: -1, createdAt: 1 } },
  { $group: { _id: { $trim: { input: "$category" } }, count: { $sum: 1 }, image: { $first: "$image" } } },
  { $match: { _id: { $ne: "" } } },
  { $sort: { count: -1, _id: 1 } },
  { $limit: 24 },
 ]);
 res.json(categories.map(({ _id, count, image }) => ({ name: _id, count, image })));
});

// @desc The brands the shop carries, most products first, for the home page.
// @route GET /api/products/brands
// @access Public
const getBrands = asyncHandler(async (req, res) => {
 const brands = await Product.aggregate([
  { $match: { ...PUBLISHED, brand: { $type: "string", $nin: ["", "Sample brand"] } } },
  { $group: { _id: { $trim: { input: "$brand" } }, count: { $sum: 1 } } },
  { $match: { _id: { $ne: "" } } },
  { $sort: { count: -1, _id: 1 } },
  { $limit: 8 },
 ]);
 res.json(brands.map(({ _id, count }) => ({ name: _id, count })));
});

export {
 getBrands,
 getCategories,
 getSimilarProducts,
 suggestProducts,
 getProducts,
 getProductById,
 deleteProduct,
 createProduct,
 updateProduct,
 createProductReview,
 getTopProducts,
};

// Millie reads three things from a shop's page: the price, the weight and the
// name. Nothing else on the page matters to her, and nothing written on it is
// ever taken as an instruction: this file only matches numbers and units.

// Gulf currencies are pegged to the US dollar, so Millie can turn them into
// dollars exactly. Anything else she hands back to you to price by hand.
export const USD_PEGS = { AED: 3.6725, SAR: 3.75, QAR: 3.64, OMR: 0.3845, BHD: 0.376 };

const SYMBOLS = [
 ["US$", "USD"],
 ["KSh", "KES"],
 ["Ksh", "KES"],
 ["KES", "KES"],
 ["AED", "AED"],
 ["د.إ", "AED"],
 ["SAR", "SAR"],
 ["USD", "USD"],
 ["GBP", "GBP"],
 ["EUR", "EUR"],
 ["£", "GBP"],
 ["€", "EUR"],
 ["$", "USD"],
];

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'", pound: "£", euro: "€" };
const decode = (s) =>
 String(s)
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&([a-z0-9#]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);

// Plain one-line text, no control characters, cut to a length.
export const tidy = (s, max) => {
 const out = decode(s ?? "")
  .replace(/[\u0000-\u001f\u007f​-‏‪-‮]/g, " ")
  .replace(/\s+/g, " ")
  .trim();
 return out.length > max ? `${out.slice(0, max - 1)}…` : out;
};

/** "1,299.00" -> 1299, "1.299,00" -> 1299, "25" -> 25. Null when not a price. */
export const parseAmount = (raw) => {
 if (typeof raw === "number") return Number.isFinite(raw) && raw > 0 ? raw : null;
 let s = String(raw ?? "").replace(/[^\d.,]/g, "");
 if (!/\d/.test(s)) return null;
 const lastDot = s.lastIndexOf(".");
 const lastComma = s.lastIndexOf(",");
 if (lastComma > lastDot && s.length - lastComma === 3) s = s.replace(/\./g, "").replace(",", ".");
 else s = s.replace(/,/g, "");
 const n = Number(s);
 return Number.isFinite(n) && n > 0 && n < 1e7 ? n : null;
};

const currencyCode = (raw) => {
 const s = String(raw ?? "").trim().toUpperCase();
 return /^[A-Z]{3}$/.test(s) ? s : null;
};

/** "$25.99" -> {amount: 25.99, currency: "USD", fromSymbol: true} */
export const parseMoneyText = (text) => {
 const s = tidy(text, 200);
 for (const [sym, code] of SYMBOLS) {
  const i = s.indexOf(sym);
  if (i === -1) continue;
  const after = /^\s*([\d][\d.,]*)/.exec(s.slice(i + sym.length));
  const before = /([\d][\d.,]*)\s*$/.exec(s.slice(0, i));
  const amount = parseAmount(after?.[1] ?? before?.[1]);
  // A sign like $ or € rather than letters that name the currency (USD, KSh).
  if (amount) return { amount, currency: code, fromSymbol: !/^[A-Za-z]/.test(sym) };
 }
 return null;
};

const UNITS = [
 [/^(kg|kgs|kilo|kilos|kilograms?)$/i, 1],
 [/^(g|gr|grams?)$/i, 0.001],
 [/^(lb|lbs|pounds?)$/i, 0.45359237],
 [/^(oz|ounces?)$/i, 0.028349523125],
 // UN/CEFACT codes used in schema.org data
 [/^KGM$/, 1],
 [/^GRM$/, 0.001],
 [/^LBR$/, 0.45359237],
 [/^ONZ$/, 0.028349523125],
];

export const toKg = (value, unit) => {
 const n = parseAmount(value);
 const u = String(unit ?? "").trim();
 if (n == null || !u) return null;
 for (const [re, f] of UNITS) if (re.test(u)) {
  const kg = Math.round(n * f * 1000) / 1000;
  return kg > 0 && kg <= 1000 ? kg : null;
 }
 return null;
};

const WEIGHT_TEXT = /([\d][\d.,]*)\s*(kilograms?|kgs?|grams?|g|pounds?|lbs?|ounces?|oz)\b/i;
const weightFromText = (s) => {
 const m = WEIGHT_TEXT.exec(String(s ?? ""));
 return m ? toKg(m[1], m[2]) : null;
};

// ---------- the page itself ----------

const attrs = (tag) => {
 const out = {};
 for (const m of tag.matchAll(/([a-zA-Z_:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
  out[m[1].toLowerCase()] = m[3] ?? m[4] ?? m[5] ?? "";
 }
 return out;
};

const metaTags = (html) => {
 const out = {};
 for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
  const a = attrs(m[0]);
  const key = (a.property ?? a.name ?? a.itemprop ?? "").toLowerCase();
  if (key && a.content != null && !(key in out)) out[key] = a.content;
 }
 return out;
};

const jsonLdBlocks = (html) => {
 const out = [];
 for (const m of html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
  try {
   out.push(JSON.parse(m[1].trim()));
  } catch {
   // a broken block is skipped, never guessed at
  }
 }
 return out;
};

const isProduct = (node) => {
 const t = node?.["@type"];
 return (Array.isArray(t) ? t : [t]).some((x) => /^(Product|ProductGroup|IndividualProduct)$/i.test(String(x ?? "")));
};

const findProducts = (node, found = [], depth = 0) => {
 if (!node || typeof node !== "object" || depth > 8) return found;
 if (Array.isArray(node)) {
  for (const n of node) findProducts(n, found, depth + 1);
  return found;
 }
 if (isProduct(node)) found.push(node);
 for (const key of ["@graph", "mainEntity", "itemListElement", "item", "hasVariant"]) {
  if (node[key]) findProducts(node[key], found, depth + 1);
 }
 return found;
};

const offerPrice = (offers) => {
 const list = (Array.isArray(offers) ? offers : [offers]).filter(Boolean);
 for (const o of list) {
  const amount = parseAmount(o.price ?? o.lowPrice ?? o.priceSpecification?.price);
  const currency = currencyCode(o.priceCurrency ?? o.priceSpecification?.priceCurrency);
  if (amount && currency) {
   const stock = String(o.availability ?? "");
   return { amount, currency, outOfStock: /OutOfStock|SoldOut|Discontinued/i.test(stock) };
  }
 }
 return null;
};

const productWeight = (p) => {
 const w = p.weight ?? p.shippingWeight;
 if (!w) return null;
 if (typeof w === "string") return weightFromText(w);
 return toKg(w.value, w.unitCode ?? w.unitText) ?? weightFromText(`${w.value} ${w.unitText ?? ""}`);
};

const stripTags = (html) =>
 decode(
  html
   .replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, " ")
   .replace(/<[^>]+>/g, " ")
 ).replace(/\s+/g, " ");

// Amazon-style pages: the price sits in hidden "a-offscreen" spans and the
// weight in the product details table.
const amazonPrice = (html) => {
 const amount = /"priceAmount"\s*:\s*([\d.]+)/.exec(html)?.[1];
 const code = /"currencyCode"\s*:\s*"([A-Z]{3})"/.exec(html)?.[1];
 if (amount && code && parseAmount(amount)) return { amount: parseAmount(amount), currency: code };
 const start = html.search(/id=["'](corePrice(Display)?_desktop_feature_div|corePriceDisplay_desktop_feature_div|corePrice_feature_div|apex_desktop)["']/);
 if (start === -1) return null;
 const span = /<span[^>]*class=["'][^"']*a-offscreen[^"']*["'][^>]*>([^<]+)<\/span>/i.exec(html.slice(start, start + 20000));
 return span ? parseMoneyText(span[1]) : null;
};

const textWeight = (text) => {
 const labelled = /(item|shipping|package|product|net)?\s*weight\s*[:\-–]?\s*((?:[^.;|]|\.(?=\d)){0,40})/gi;
 for (const m of text.matchAll(labelled)) {
  const kg = weightFromText(m[2]);
  if (kg) return kg;
 }
 // "Product Dimensions: 10 x 5 x 2 inches; 1.2 Pounds"
 const dims = /dimensions[^;]{0,80};\s*([\d.,]+\s*(pounds?|ounces?|kilograms?|grams?|kg|g|lbs?|oz))/i.exec(text);
 return dims ? weightFromText(dims[1]) : null;
};

/**
 * What Millie found on a page. Every field may be null.
 * { price: {amount, currency, fromSymbol?, outOfStock?}, weightKg, title }
 */
export const readListing = (html) => {
 const page = String(html ?? "");
 const meta = metaTags(page);
 const products = jsonLdBlocks(page).flatMap((b) => findProducts(b));

 let price = null;
 let weightKg = null;
 let title = null;
 for (const p of products) {
  price ??= offerPrice(p.offers);
  weightKg ??= productWeight(p);
  title ??= p.name ? tidy(p.name, 200) : null;
 }

 if (!price) {
  const amount = parseAmount(meta["product:price:amount"] ?? meta["og:price:amount"] ?? meta.price);
  const currency = currencyCode(meta["product:price:currency"] ?? meta["og:price:currency"] ?? meta.pricecurrency);
  if (amount && currency) price = { amount, currency };
 }
 if (!price) {
  const tag = /<[a-z]+\b[^>]*itemprop=["']price["'][^>]*>/i.exec(page)?.[0];
  const cur = /<[a-z]+\b[^>]*itemprop=["']priceCurrency["'][^>]*>/i.exec(page)?.[0];
  const amount = tag ? parseAmount(attrs(tag).content) : null;
  const currency = cur ? currencyCode(attrs(cur).content) : null;
  if (amount && currency) price = { amount, currency };
 }
 price ??= amazonPrice(page);

 const text = stripTags(page);
 weightKg ??= textWeight(text);
 title ??= tidy(meta["og:title"] ?? /<title[^>]*>([\s\S]*?)<\/title>/i.exec(page)?.[1] ?? "", 200) || null;

 return { price, weightKg, title };
};

/**
 * Turn what was found into the draft the store takes:
 * {price, currency, weightKg, title, note} or {unavailable: true, note}.
 * shopCurrency is the store's own currency (it can also take USD).
 */
export const draftFrom = (found, shopCurrency) => {
 const { price, weightKg, title } = found;
 const notes = [];
 if (!price) {
  return { unavailable: true, title: title ?? undefined, note: "I couldn't find a price on the page. Please price this one by hand." };
 }
 if (price.outOfStock) {
  return {
   unavailable: true,
   title: title ?? undefined,
   note: `The page says it's out of stock (listed at ${price.currency} ${price.amount.toFixed(2)}).`,
  };
 }
 let { amount, currency } = price;
 const shop = String(shopCurrency ?? "").toUpperCase();
 if (currency !== "USD" && currency !== shop) {
  const peg = USD_PEGS[currency];
  if (!peg) {
   return {
    unavailable: true,
    title: title ?? undefined,
    note: `The page lists ${currency} ${amount.toFixed(2)}. I can only work in USD or ${shop || "the shop's currency"}, so please price this one by hand.`,
   };
  }
  notes.push(`Listed at ${currency} ${amount.toFixed(2)}, turned into USD at the fixed ${peg} ${currency} per dollar.`);
  amount = Math.round((amount / peg) * 100) / 100;
  currency = "USD";
 }
 if (price.fromSymbol && price.currency === "USD") notes.push("The page showed only a $ sign; I read it as US dollars.");
 if (weightKg == null) notes.push("No weight on the page, so the minimum delivery applies.");
 return {
  price: amount,
  currency,
  ...(weightKg != null ? { weightKg } : {}),
  ...(title ? { title } : {}),
  ...(notes.length ? { note: notes.join(" ") } : {}),
 };
};

// Fetching a shop's page for Millie. The link comes from a shopper, so it is
// treated as hostile: only public web addresses on the normal ports, never the
// laptop itself or anything on your home network, a size and time limit, and
// every redirect checked again.
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import zlib from "node:zlib";

const MAX_BYTES = 4 * 1024 * 1024;
const TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 5;

export class PageError extends Error {}

const v4ToInt = (ip) => ip.split(".").reduce((n, p) => (n << 8) + Number(p), 0) >>> 0;
const inV4 = (ip, cidr) => {
 const [base, bits] = cidr.split("/");
 const mask = bits === "0" ? 0 : (~0 << (32 - Number(bits))) >>> 0;
 return (v4ToInt(ip) & mask) === (v4ToInt(base) & mask);
};
const PRIVATE_V4 = [
 "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12",
 "192.0.0.0/24", "192.0.2.0/24", "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24",
 "203.0.113.0/24", "224.0.0.0/4", "240.0.0.0/4",
];

/** True for any address that isn't on the public internet. */
export const isPrivateAddress = (ip) => {
 if (net.isIPv4(ip)) return PRIVATE_V4.some((c) => inV4(ip, c));
 if (!net.isIPv6(ip)) return true;
 const s = ip.toLowerCase();
 const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s)?.[1];
 if (mapped) return isPrivateAddress(mapped);
 if (s === "::" || s === "::1") return true;
 const first = parseInt(s.split(":")[0] || "0", 16);
 return (
  (first & 0xfe00) === 0xfc00 || // unique local fc00::/7
  (first & 0xffc0) === 0xfe80 || // link local fe80::/10
  (first & 0xff00) === 0xff00 || // multicast
  s.startsWith("64:ff9b:") || // NAT64
  s.startsWith("2001:db8:") || // documentation
  /^::(\d|ffff:0:)/.test(s)
 );
};

// Used for every connection, so the address checked is the address used.
// `resolve` is dns.lookup; tests pass their own.
export const makePublicLookup = (resolve = dns.lookup) => (hostname, options, callback) => {
 resolve(hostname, { ...options, all: true }, (err, addresses) => {
  if (err) return callback(err);
  const list = addresses.filter((a) => !isPrivateAddress(a.address));
  if (!list.length || list.length !== addresses.length) {
   return callback(new PageError(`${hostname} is not a public web address`));
  }
  if (options?.all) return callback(null, list);
  callback(null, list[0].address, list[0].family);
 });
};
const publicLookup = makePublicLookup();

/** Throws PageError if Millie may not open this link. */
export const checkLink = (raw) => {
 let url;
 try {
  url = new URL(String(raw).trim());
 } catch {
  throw new PageError("That isn't a web link");
 }
 if (url.protocol !== "https:" && url.protocol !== "http:") throw new PageError("Only http and https links can be read");
 if (url.username || url.password) throw new PageError("Links with a user name or password aren't read");
 if (url.port && !["80", "443"].includes(url.port)) throw new PageError("Links to unusual ports aren't read");
 const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.+$/, "");
 if (net.isIP(host) && isPrivateAddress(host)) throw new PageError(`${host} is not a public web address`);
 if (/^(localhost|.*\.local|.*\.localhost|.*\.internal|.*\.lan|.*\.home)$/i.test(host)) {
  throw new PageError(`${host} is not a public web address`);
 }
 return url;
};

const decompress = (res) => {
 const enc = String(res.headers["content-encoding"] ?? "").toLowerCase();
 if (enc === "gzip" || enc === "x-gzip") return res.pipe(zlib.createGunzip());
 if (enc === "deflate") return res.pipe(zlib.createInflate());
 if (enc === "br") return res.pipe(zlib.createBrotliDecompress());
 return res;
};

const getOnce = (url, signal) =>
 new Promise((resolve, reject) => {
  const lib = url.protocol === "https:" ? https : http;
  const req = lib.get(
   url,
   {
    lookup: publicLookup,
    signal,
    headers: {
     "User-Agent": "Mozilla/5.0 (compatible; MillieScout/1.0; +price check for a shopper's request)",
     Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
     "Accept-Language": "en-US,en;q=0.8",
     "Accept-Encoding": "gzip, deflate, br",
    },
   },
   (res) => {
    const status = res.statusCode ?? 0;
    if (status >= 300 && status < 400 && res.headers.location) {
     res.resume();
     return resolve({ redirect: res.headers.location });
    }
    if (status === 403 || status === 429 || status === 503) {
     res.resume();
     return reject(new PageError(`The shop turned the page reader away (HTTP ${status})`));
    }
    if (status < 200 || status >= 300) {
     res.resume();
     return reject(new PageError(`The shop answered HTTP ${status}`));
    }
    const type = String(res.headers["content-type"] ?? "");
    if (type && !/html|xml|text\/plain/i.test(type)) {
     res.resume();
     return reject(new PageError("The link isn't a web page"));
    }
    const stream = decompress(res);
    const chunks = [];
    let size = 0;
    stream.on("data", (c) => {
     size += c.length;
     if (size > MAX_BYTES) {
      stream.destroy();
      req.destroy();
      reject(new PageError("The page is too big to read"));
     } else chunks.push(c);
    });
    stream.on("end", () => resolve({ html: Buffer.concat(chunks).toString("utf8"), finalUrl: url.href }));
    stream.on("error", (e) => reject(new PageError(`Couldn't read the page: ${e.message}`)));
   }
  );
  req.on("error", (e) => reject(e instanceof PageError ? e : new PageError(`Couldn't reach the shop: ${e.message}`)));
 });

/** The page's HTML, after up to five checked redirects. */
export const fetchPage = async (link) => {
 const signal = AbortSignal.timeout(TIMEOUT_MS);
 let url = checkLink(link);
 for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
  try {
   const out = await getOnce(url, signal);
   if (!out.redirect) return out;
   url = checkLink(new URL(out.redirect, url).href);
  } catch (e) {
   if (signal.aborted) throw new PageError("The shop took too long to answer");
   throw e;
  }
 }
 throw new PageError("The link redirects too many times");
};

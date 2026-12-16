// Millie's listener. The store calls her the moment a shopper asks for a
// product; she checks the call is really from the store, answers at once, then
// reads the shop's page and sends a draft price back. The draft waits for the
// shop owner in Admin > Requests: Millie never talks to the shopper.
import crypto from "node:crypto";
import http from "node:http";
import { readListing, draftFrom } from "./extract.js";
import { fetchPage as defaultFetchPage, PageError } from "./page.js";

const MAX_BODY = 64 * 1024;
const WINDOW_S = 300;

const signatureOk = (secret, timestamp, raw, given) => {
 const mac = crypto.createHmac("sha256", secret).update(`${timestamp}.`).update(raw).digest("hex");
 const a = crypto.createHash("sha256").update(`sha256=${mac}`).digest();
 const b = crypto.createHash("sha256").update(String(given ?? "")).digest();
 return crypto.timingSafeEqual(a, b);
};

const readBody = (req) =>
 new Promise((resolve, reject) => {
  const chunks = [];
  let size = 0;
  req.on("data", (c) => {
   size += c.length;
   if (size > MAX_BODY) {
    reject(Object.assign(new Error("Too big"), { status: 413 }));
    req.destroy();
   } else chunks.push(c);
  });
  req.on("end", () => resolve(Buffer.concat(chunks)));
  req.on("error", reject);
 });

const send = (res, status, body) => {
 res.writeHead(status, { "Content-Type": "application/json" });
 res.end(JSON.stringify(body));
};

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * options: { secret, apiKey, path = "/requests", name = "Millie",
 *   fetchPage, log = console.log, retryDelayMs = 5000 }
 * Returns { server, idle() } where idle() resolves once no work is running.
 */
export const createMillie = ({
 secret,
 apiKey,
 path = "/requests",
 name = "Millie",
 fetchPage = defaultFetchPage,
 log = console.log,
 retryDelayMs = 5000,
}) => {
 if (!secret || !apiKey) throw new Error("Millie needs SCOUT_WEBHOOK_SECRET and SCOUT_API_KEY");
 const seen = new Map(); // signature -> expiry, so a replayed call is ignored
 const running = new Map(); // request id -> promise
 let pending = Promise.resolve();

 const putDraft = async (replyTo, draft) => {
  for (let attempt = 1; attempt <= 2; attempt++) {
   try {
    const res = await fetch(replyTo, {
     method: "PUT",
     headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
     body: JSON.stringify(draft),
     signal: AbortSignal.timeout(10_000),
    });
    if (res.ok || (res.status >= 400 && res.status < 500)) {
     const text = await res.text();
     return { status: res.status, text };
    }
   } catch (e) {
    if (attempt === 2) return { status: 0, text: e.message };
   }
   await wait(retryDelayMs);
  }
  return { status: 0, text: "the store didn't answer" };
 };

 const work = async ({ request, shop, replyTo }) => {
  let draft;
  try {
   const { html } = await fetchPage(request.url);
   draft = draftFrom(readListing(html), shop?.currency);
  } catch (e) {
   const why = e instanceof PageError ? e.message : "Something went wrong reading the page";
   if (!(e instanceof PageError)) log(`${name}: ${e.stack ?? e.message}`);
   draft = { unavailable: true, note: `${why}. Please price this one by hand.` };
  }
  const { status, text } = await putDraft(replyTo, draft);
  const what = draft.unavailable ? `couldn't price it (${draft.note})` : `${draft.currency} ${draft.price}`;
  log(`${name}: request ${request.id}: ${what}; store answered ${status || "nothing"}${status >= 400 ? ` ${text.slice(0, 200)}` : ""}`);
 };

 const start = (job) => {
  const id = job.request.id;
  if (running.has(id)) return;
  const p = work(job)
   .catch((e) => log(`${name}: request ${id} failed: ${e.message}`))
   .finally(() => running.delete(id));
  running.set(id, p);
  pending = Promise.allSettled([pending, p]);
 };

 const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://millie");
  if (req.method === "GET" && url.pathname === "/") return send(res, 200, { ok: true, name });
  if (url.pathname !== path) return send(res, 404, { message: "Not found" });
  if (req.method !== "POST") return send(res, 405, { message: "Use POST" });

  let raw;
  try {
   raw = await readBody(req);
  } catch (e) {
   return send(res, e.status ?? 400, { message: "Bad body" });
  }
  const timestamp = String(req.headers["x-shop-timestamp"] ?? "");
  const signature = String(req.headers["x-shop-signature"] ?? "");
  const now = Math.floor(Date.now() / 1000);
  if (!/^\d{1,12}$/.test(timestamp) || Math.abs(now - Number(timestamp)) > WINDOW_S) {
   return send(res, 401, { message: "Old or missing timestamp" });
  }
  if (!signatureOk(secret, timestamp, raw, signature)) return send(res, 401, { message: "Bad signature" });
  for (const [sig, until] of seen) if (until < now) seen.delete(sig);
  if (seen.has(signature)) return send(res, 200, { ok: true, duplicate: true });
  seen.set(signature, now + WINDOW_S);

  let body;
  try {
   body = JSON.parse(raw.toString("utf8"));
  } catch {
   return send(res, 400, { message: "Not JSON" });
  }
  if (body?.event !== "request.created") return send(res, 202, { ok: true, ignored: true });
  const id = String(body.request?.id ?? "");
  if (!/^[a-f0-9]{24}$/i.test(id) || typeof body.request?.url !== "string") {
   return send(res, 400, { message: "Missing request id or link" });
  }
  let replyTo;
  try {
   replyTo = new URL(body.replyTo);
  } catch {
   return send(res, 400, { message: "Missing replyTo" });
  }
  if (!/^https?:$/.test(replyTo.protocol) || !replyTo.pathname.endsWith(`/api/scout/requests/${id}/draft`)) {
   return send(res, 400, { message: "replyTo isn't this request's draft address" });
  }

  send(res, 202, { ok: true });
  start({ request: { ...body.request, id }, shop: body.shop, replyTo: replyTo.href });
 });

 return { server, idle: () => pending };
};

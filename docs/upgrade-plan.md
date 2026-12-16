# Backend safety and upgrade plan (branch `e0-safety`)

Goal: make the 2021 Express/Mongo backend safe to run and bring it onto current,
supported versions. The frontend is left alone except where an API change forces it.

## 1. Orders are priced by the server
- `POST /api/orders` reads only `product` and `qty` from each item, plus the shipping address and payment method.
- Name, image and price come from the database. Item prices, items total, shipping, tax and total are worked out on the server in whole cents.
- Config (env): `TAX_RATE` (default `0`), `FREE_SHIPPING_THRESHOLD` (default `100`, so items totals at or above it ship free), `SHIPPING_PRICE` (default `100`, the old frontend value).
- The order is refused (400) for an empty item list, an unknown product, a qty that is not a whole number of at least 1, or a qty above stock. Duplicate lines are merged before the stock check.
- `itemsPrice` is added to the order schema.

## 2. Payment is verified with PayPal
- `PUT /api/orders/:id/pay` can be used only by the order's owner. It is refused if the order is already paid.
- The body's `id` is the PayPal order ID. The server gets an OAuth token (`PAYPAL_CLIENT_ID` / `PAYPAL_CLIENT_SECRET`) and fetches `GET /v2/checkout/orders/:id` from `PAYPAL_API_URL` (default: sandbox).
- The order is marked paid only if the PayPal status is `COMPLETED` and the amount and currency (`PAYPAL_CURRENCY`, default `USD`) equal the order total.
- The PayPal ID is stored, with a unique index, so a reused ID is refused. The update is conditional (`isPaid: false`), so two calls at once cannot both succeed.
- Stock goes down when the order is paid. The decrement is clamped at 0, and an oversell is logged.

## 3. Access control
- `GET /api/orders/:id`: owner or admin only.
- `POST /api/upload`: admin only. **Forced frontend change:** `ProductEditScreen` must send the bearer token.

## 4. Uploads
- Fix the `filaname` typo, so files keep proper names and extensions.
- 5 MB limit. Only jpg, png and webp are accepted: extension, MIME type and the file's magic bytes must all agree.

## 5. Users and HTTP hardening
- The password has `select: false` and is removed in `toJSON`.
- Admins can now remove admin rights. Before, `isAdmin || user.isAdmin` meant `false` was ignored.
- The pre-save hook returns early when the password is unchanged (Mongoose 9 hooks take no `next`; this is the `return next()` fix).
- Emails are stored trimmed and in lower case, and lookups lower-case them too. Existing mixed-case emails in the live database need a one-off migration.
- Login and register are rate-limited (`express-rate-limit`). `TRUST_PROXY` sets this up behind a proxy.
- `helmet` is on, with a CSP that allows the PayPal SDK and the Font Awesome CDN. The build sets `INLINE_RUNTIME_CHUNK=false` so the React build needs no inline script.
- Request fields are type-checked, so objects like `{"$gt": ""}` can't reach queries.
- The error handler returns 400 for validation and duplicate-key errors and 404 for malformed IDs.

## 6–7. Smaller fixes
- The search keyword is regex-escaped (and must be a string).
- `product.remove()` / `user.remove()` become `deleteOne()`.

## 8. Upgrade
- Node: current LTS (26) in `.nvmrc` and `engines`.
- Express 5 (catch-all route syntax `/{*splat}`), Mongoose 9 (drop the removed connect options; see note), jsonwebtoken 9 (pin `HS256`), multer 2, axios 1 (used for the PayPal calls), helmet, express-rate-limit, dotenv 17.
- Drop `colors`. Replace `nodemon` with `node --watch`, which removes its vulnerable glob dependencies.
- `app.js` is split from `server.js` so tests can load the app without listening.
- Target: `npm audit` with 0 high or critical findings for the backend (root package).

## 9. Repo hygiene
- Untrack `frontend/node_modules` and `uploads/*`, keeping `uploads/.gitkeep`. The files stay on disk.
- Delete `Procfile` and the `heroku-postbuild` script, replaced by a generic `build`.
- The seeder exits when `NODE_ENV=production`.

## 10. Tests
- `node --test` + `supertest` + `mongodb-memory-server`. A small local HTTP server stands in for PayPal.
- Covered: tampered prices are ignored; fake, short, wrong-currency and reused payments are refused; another user's order is refused; upload without admin is refused. Each run is capped at 10 minutes.

## Left for the frontend (not done here)
- `ProductEditScreen` must send the auth header to `/api/upload` (done here, as the one forced change).
- `PlaceOrderScreen` still shows its own 15% tax and shipping estimate before the order is placed. The real figures are the server's, which `OrderScreen` shows.
- `react-scripts` 4 does not build on Node 17+ without `NODE_OPTIONS=--openssl-legacy-provider`. The frontend needs its own upgrade (Vite or similar, React 18+, Router 6, a maintained PayPal SDK wrapper), and its own `npm audit`.

## Note: Mongoose 9 instead of 8
Every Mongoose 8 release pins MongoDB driver `~6.20`. npm audit flags every driver below 7.8 as critical (GHSA-qmhq-mh7j-xr7c, SRV redirect) and flags 6.20 as high (GHSA-77w5-j825-v4qm). Mongoose 9 uses driver 7.9, so it was chosen (agreed on 2026-12-13) to meet the 0 high/critical target.

---

# Frontend upgrade plan (branch `e1-frontend`)

Goal: bring the 2021 Create React App frontend up to date on the E0 backend. Same screens and URLs, no redesign.
Commits are made as `Claude Code (Offeet) <claude-code@offeet.shop>`.

## 1. Toolchain and state
- Vite replaces `react-scripts`. `index.html` moves to `frontend/`, files with JSX become `.jsx`, and the build still writes to `frontend/build` so the server path stays the same. The dev server proxies `/api` and `/uploads` to `:5000`.
- React 19, React Router 7 (`react-router`), React Bootstrap 2. `react-router-bootstrap` goes: links use `as={Link}`.
- Redux Toolkit: one RTK Query `apiSlice`, with products, users and orders endpoints injected into it, plus a small `cartSlice`. The hand-written `actions/`, `constants/` and `reducers/` are deleted.
- React 19 drops `defaultProps` on function components, so they become default parameters. `Form.File` becomes `Form.Control type="file"`, and `as="select"` becomes `Form.Select`.
- Every screen renders `<Meta>` with React 19's built-in `<title>`/`<meta>` (no `react-helmet`). The static title and description move out of `index.html`, so they are not duplicated.
- Font Awesome (v6, which still accepts the v5 class names) is bundled from npm instead of the cdnjs link, so the page needs no third-party CSS and the CSP drops cdnjs.
- The Bootswatch theme's Google Fonts `@import` (Nunito) was blocked by E0's CSP, so the font never loaded in production. Nunito is now bundled from `@fontsource/nunito`, and the `@import` is gone.

## 2. Login in an httpOnly cookie
- Login, register and profile update set a `jwt` cookie: `httpOnly`, `SameSite=Lax`, `Secure` when `NODE_ENV=production`, 30 days, `path=/`. The response body has no token.
- `POST /api/users/logout` clears the cookie. It works without a valid login, so a stale cookie can always be cleared.
- `protect` reads only the cookie (`cookie-parser`). The `Authorization: Bearer` header is no longer used.
- `GET /api/users/session` returns `{ user }`, or `{ user: null }` when logged out (200 in both cases, so a logged-out visit logs no browser console error). The frontend learns who is logged in only from this endpoint.
- Nothing auth-related is stored in localStorage. The cart, shipping address and payment method stay there, as before.
- Protected routes (`/shipping`, `/payment`, `/placeorder`, `/profile`, `/order/:id`) and `/admin/*` routes wait for the session, then redirect to `/login?redirect=…` if needed. The redirect target must be a local path.

## 3. Server totals at checkout
- The pricing code moves out of `addOrderItems` into one `priceOrder()` function. `POST /api/orders` and the new `POST /api/orders/quote` both use it.
- `POST /api/orders/quote` takes `{ orderItems: [{ product, qty }] }` and returns priced lines (with `lineTotal`) plus `itemsPrice`, `shippingPrice`, `taxPrice` and `totalPrice`. It refuses bad input exactly as order creation does. It is public, because the cart page (which needs no login) uses it for its subtotal.
- `PlaceOrderScreen` and `CartScreen` show the quote. The order page shows the stored order's totals and each line's `lineTotal`, a virtual worked out on the server. The browser does formatting only, no arithmetic.
- The order is placed from the cart as `{ product, qty }` lines. The cart is cleared once the order is created.

## 4. PayPal on the server
- `@paypal/react-paypal-js` (v10) replaces `react-paypal-button-v2`. It uses the package's JS SDK v5 API (`PayPalScriptProvider`/`PayPalButtons`): that needs only the client ID, not a server-issued client token. A declined card (`INSTRUMENT_DECLINED`) restarts the buttons. `GET /api/config/paypal` returns `{ clientId, currency }`.
- `POST /api/orders/:id/paypal`, owner only and order not yet paid: checks stock, creates a PayPal order (intent `CAPTURE`) for the stored `totalPrice` and currency, with `custom_id` set to the order ID, stores its ID on the order (`paypalOrderId`) and returns `{ id }`.
- `POST /api/orders/:id/paypal/capture`, owner only:
  1. Refuse if the order is already paid, has no PayPal order, or the PayPal ID sent by the browser differs from the stored one.
  2. Refuse if that PayPal ID already paid another order (ID used once; the unique index stays).
  3. Take a short capture lock on the order (conditional update), so two capture calls at once cannot both go ahead.
  4. Re-check and reserve stock atomically (`countInStock >= qty`, then decrement) for every line. If any line is short, undo the reservations and refuse with 409. **PayPal capture is never called, so no money is taken.**
  5. Fetch the PayPal order: it must be `APPROVED`, with exactly one purchase unit whose amount and currency equal the stored order. Otherwise release the stock and refuse.
  6. Capture (with a `PayPal-Request-Id`, so a retry is idempotent). The result must be `COMPLETED`, with the captured amount and currency matching. If the capture fails, release the stock. If money was captured but the result does not match, log it for a refund.
  7. Mark the order paid with a conditional update (`isPaid: false`) and release the lock.
- Stock is now taken at capture (reserved before money moves) rather than after it, so the clamp-and-log oversell path from E0 goes.
- `PUT /api/orders/:id/pay` (browser-reported payment) now refuses with 410 Gone.

## 5. Dependencies
- Removed: `react-scripts`, `react-paypal-button-v2`, `react-helmet`, `redux`, `redux-thunk`, `redux-devtools-extension`, `react-router-bootstrap`, `react-capitalize` (unused), `web-vitals`, `axios` (RTK Query uses `fetch`), the CRA testing-library packages, and `bootstrap` (the Bootswatch CSS is bundled in `src`).
- Target: frontend `npm audit` with 0 high or critical findings.

## 6. Tests
- Backend (`node --test`): the quote (matches order creation, ignores sent prices, refuses bad input); cookie login, register and logout (cookie flags, no token in the body, `protect` reads the cookie); capture against a mock PayPal (stock gone means 409 and no capture call; owner only; amount and currency mismatch refused; ID used once; double capture refused; old `/pay` refuses). The E0 tests move from bearer tokens to cookies.
- Frontend: `vite build` with no warnings, plus ESLint (react-hooks rules).
- Playwright smoke at 390 px and 1280 px: home, product, cart, shipping, place order (ends at the PayPal button), and admin product list. It runs against the production build served by Express, with an in-memory MongoDB seeded from `backend/data`. The PayPal SDK script is stubbed in the browser, so there is no network call to PayPal. The test fails on any console error. Screenshots go to `docs/e1-screens/`.
- Each test run is capped at 10 minutes.

## Bugs fixed on the way
- Cart: `/cart/:id?qty=2` added the item, and the redirect to `/cart` then re-added it with qty 1. The Playwright test caught it.
- Logout cleared the cache while the order page was still mounted, so it refetched and got a 401. The page now navigates away first.
- Old bugs in the rewritten screens: the shipping postal code started as the country; `order.DeliveredAt` crashed the profile once an order was delivered; the product list read the delete state as the create state; ID columns showed `undefined`; the user-edit password fields did nothing; the review form could post rating `0` (a rating and comment are now required).

## Left for E2 (not done here)
- The redesign. At 390 px the admin tables scroll sideways (Bootstrap's responsive table, as before).
- Move to PayPal JS SDK v6 (`@paypal/react-paypal-js/sdk-v6`, which needs a server-issued client token), then test against the real sandbox. Here the server side is tested against a mock and the browser side against a stubbed SDK.
- The JS bundle is 492 kB (155 kB gzip), just under Vite's 500 kB warning. Lazy-load the admin screens and the PayPal code before adding more.
- CSRF: `SameSite=Lax` blocks cross-site POST/PUT/DELETE, but sibling subdomains count as same-site. An `Origin` check, or a CSRF token, would close that.
- Refunds for the "captured but mismatched" case (logged only), and a PayPal webhook to reconcile captures whose response was lost.
- Stock is not held between "Place Order" and payment, so an item can sell out in between. The customer is then refused at capture, without being charged.

---

# E2a: Offeet's store as a reusable product (branch `e2a-store`)

Goal: one codebase that runs Offeet's own store and any client's store, with only settings changed. No redesign (that is E2b).

## 1. Origin check (first)
- Every `POST`/`PUT`/`PATCH`/`DELETE` under `/api` must carry an `Origin` header, or failing that a `Referer`, whose origin is in the allowed list. Otherwise it gets a 403. `Origin: null` is refused. A missing header is refused too, so API scripts must send an allowed `Origin`.
- The allowed list comes from settings (`ALLOWED_ORIGINS`, comma-separated; editable by an admin). Outside production it defaults to `http://localhost:3000,http://localhost:5000`. In production the server refuses to start without the list.
- An admin cannot save a list that leaves out the origin they are saving from, so they cannot lock themselves out.
- Why: client sites share `offeet.shop`, so a sibling subdomain counts as same-site, and `SameSite=Lax` alone would let it send our cookie.

## 2. Settings (one store, many clients)
- One `Setting` document holds what an admin changes. Anything not set there falls back to `.env`.
  - Store: name, tagline, logo URL, primary and navbar colours (hex only).
  - Contact links: WhatsApp, email, Instagram, Facebook, TikTok, website.
  - Money: display currency, charge currency, exchange rate.
  - Pricing: tax rate, shipping price, free-shipping threshold.
  - Access and payment: allowed origins; PayPal and manual payment on or off (at least one stays on).
  - Texts: manual-payment instructions, and the service follow-up note.
- `GET /api/settings` is public (allowed origins are left out). `GET` and `PUT /api/settings/admin` are admin-only. Every field is validated.
- The settings are cached in memory and the cache is cleared on save (one server process; several would need a shared cache).
- Nothing iBreeCrafts-specific is left in the code: the name, logo, titles, footer and keywords all come from settings. The iBreeCrafts logo files are removed, and with no logo set the header shows the store name.

## 3. Product types
- `type`: `physical` (shipping and stock, as now), `digital`, `service` or `external`. Stock is checked and taken for physical lines only.
- `isPublished`: drafts are visible to admins only; the public lists and product pages give a 404, and drafts cannot be quoted or ordered. Products with no flag (existing data) count as published. A product an admin creates starts as a draft.
- **External**: `externalUrl` (https only) and `externalLabel` (for example "Etsy"). There is no cart button, only "Buy on …", and quote and order creation refuse it.
- **Digital**: the file goes to `PRIVATE_UPLOAD_DIR` (default `private/`), which is never served statically. Admins upload with `POST /api/upload/digital`; other extensions are refused, and the size cap is `DIGITAL_MAX_MB`. Digital lines are qty 1.
  - The owner of a **paid** order asks `POST /api/orders/:id/items/:itemId/download` for a link. The link is a JWT (audience `download`; order, line and user; `DOWNLOAD_LINK_TTL_SECONDS`, default 300).
  - `GET /api/downloads/:token` needs that link **and** the same logged-in user. It re-checks that the order is paid, logs a `DownloadLog` entry (user, order, product, IP, user agent), and sends the file as an attachment.
- **Service**: no shipping. Once paid, the order page shows the product's own note, or else the store's follow-up note (how and when we'll be in touch).

## 4. Checkout details
- The quote says `requiresShipping` (true if any line is physical). The details step (still `/shipping`) asks for a shipping address only in that case. Otherwise it asks for name, email and WhatsApp number, which are stored on the order as `contact`.

## 5. Money
- Prices are stored and shown in the display currency (default `AED`). PayPal charges in the charge currency (default `USD`) at a fixed rate (default `3.6725` AED per USD; it must be 1 when the two currencies match).
- The server works in whole cents throughout: `charge = round(totalCents / rate)`. The quote returns `{ currency, totalPrice, charge: { currency, amount, rate } }`, which is exactly what PayPal will be asked for.
- At creation the order stores its currency, charge currency, rate and charge total, so a later change of rate does not change an existing order. PayPal create and capture use these stored values. Orders from before E2a count as their total in `PAYPAL_CURRENCY` at rate 1.
- Prices are shown in the display currency with its code ("AED 249.00"). At place order, and on a PayPal order's page, the AED totals come first and then the exact charge ("PayPal charges USD 67.80 (1 USD = 3.6725 AED)"). The browser never converts; the USD figure is the server's.

## 6. Manual payment: "WhatsApp or bank transfer"
- `paymentMethod: "Manual"`. The order is placed, and the order page shows the instructions from settings plus a WhatsApp link (`wa.me/<number>` with the order ID filled in).
- Only an admin can mark it paid: `POST /api/orders/:id/mark-paid { note }`. That takes stock for physical lines (409 if short) and records who marked it and the note.
- The PayPal routes refuse orders that are not PayPal orders. Digital files unlock only once paid, by either method.
- Order creation refuses a payment method that is switched off.

## 7. Telegram alerts
- A message on every new order and every paid order, if `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` are both set (otherwise skipped). It is sent after the response and never fails the request. `TELEGRAM_API_URL` can be overridden for tests.

## 8. Reviews
- Only a user with a **paid** order containing that product may review it. The product page gets a `canReview` flag, so the form shows only when it would work.

## 9. Seeder and first admin
- `npm run seed:demo`: a demo set with every product type, marked `isDemo: true` and named `[Demo] …`, which it replaces on each run. Demo users are added only outside production.
- `npm run seed:offeet`: Offeet's services as unpublished drafts, upserted by name. They are portfolio website AED 99, business website AED 249, Google Maps listing AED 199, WhatsApp automation AED 399 and YouTube thumbnail AED 25.
- `npm run seed:reset` wipes the database (outside production only).
- `npm run seed:clear-demo` removes the demo set: `[Demo]` products, the demo users (admin@example.com, john@example.com, jane@example.com) and the orders they placed. Real products, users and orders stay. It works in production too.
- The store never goes live with demo data: with `NODE_ENV=production`, the server refuses to start while any demo product or demo user is in the database, and says to run `npm run seed:clear-demo`. If the demo admin was your only admin, run `npm run create-admin` afterwards.
- Users are never seeded in production. `npm run create-admin -- --name … --email …` reads the password from a hidden prompt (or stdin) and refuses if an admin already exists.

## 10. Frontend
- Settings drive the name, logo, colours (a small injected stylesheet), titles, footer contact links, currency formatting and payment options. There is a new admin Settings screen.
- The product page, cart, details, payment, place-order and order screens follow the product types and payment methods above. The admin product edit screen gains type, published, external link, digital file and service note.
- The admin screens and the PayPal code are lazy-loaded (`React.lazy`).

## 11. Tests
- Backend:
  - other origins (and none) refused, allowed ones accepted;
  - a digital link refused before payment, for another user, and after expiry; a download is logged;
  - a manual order marked paid only by an admin;
  - a review without a paid order refused;
  - the quote converts AED to USD correctly;
  - changing settings changes the store name and currency;
  - drafts hidden; Telegram alerts sent to a mock.
- Playwright: the E1 smoke flow at 390 and 1280 px, plus a digital purchase paid by the manual method. The buyer places it, an admin marks it paid, and the buyer downloads the file.

## As built: notes and what is left
- Checked by mutation: removing the paid check on downloads, the admin check on mark-paid, or the origin check each makes a test fail.
- Fixed on the way: with React Router 7, `navigate()` runs as a transition, so clearing the cart after placing an order showed the empty-cart redirect first. Place order now redirects from its own render once the order exists.
- The seeder and `create-admin` were run against a throwaway database in production mode: no users seeded, admin refused twice, reset refused.
- The entry bundle went from 491.7 kB to 480.4 kB (gzip 154.7 to 152.1) despite the new features; admin screens and PayPal load on demand.
- Left for later:
  - Changing the display currency does not convert existing product prices; re-enter them.
  - The settings cache is per process (fine for one server).
  - `favicon.ico` is still the old one; replace it per store (not yet a setting).
  - Demo product images are placeholders.
  - E2b: the redesign.

---

# E3a: KES prices and M-Pesa (branch `e3a-kes-mpesa`)

Goal: a store that sells in Kenyan shillings and takes M-Pesa, first for Duka Ya Majuu, and for any client store by settings alone.

## 1. Currencies
- Set `DISPLAY_CURRENCY=KES` (or in Admin > Settings). Prices are entered and charged in KES.
- The exchange rate is only needed while PayPal is on. The only default left is the AED/USD peg; for any other pair, turning PayPal on without a rate is refused with a plain message.
- "Other currencies" (`VIEW_CURRENCIES`, or Admin > Settings): up to 5 codes with a rate each. Buyers can switch prices to one while browsing; they are marked approximate, and cart, checkout and orders always show KES.

## 2. M-Pesa (STK Push)
- New payment method "M-Pesa". It can only be on with KES, and buyers only see it once the server has all the `MPESA_` keys.
- On the order page the buyer enters a Safaricom number (07…, 01…, +254…). The server sends the prompt for the order total in whole shillings, rounded up (the quote and place-order page show that amount).
- The order is marked paid only when Safaricom confirms it to our server:
  - the callback (`/api/mpesa/callback/<secret>`, before the origin check, refused without the right secret) must carry the right amount, and our own STK query to Safaricom must say it succeeded;
  - or the buyer's page asks the server to check (at most once every 5 seconds per prompt), which runs the same query. This covers a lost callback.
- One prompt at a time per order (90 seconds), at most 10 per order. A cancelled, wrong-PIN or timed-out prompt shows a plain reason and the buyer can try again.
- Paid twice (two prompts both paid): the first payment counts; the second is logged and sent to Telegram as "REFUND NEEDED".
- Stock is taken when payment lands. If it ran out meanwhile, the order is still marked paid and Telegram says to source the item or refund.
- Telegram's paid alert includes the M-Pesa receipt code.

## 3. Fixed on the way
- The search box was positioned absolutely in the navbar and covered the Cart link at 1280 px. It now sits in the navbar's normal flow, next to the currency picker.

## 4. Tests
- Playwright: a Kenyan shop flow at 390 and 1280 px. The admin switches the demo store to KES with M-Pesa, the buyer browses in USD, checks out with M-Pesa against a fake Daraja and downloads the file once paid. Screens 14 to 17 in `docs/e2a-screens`.
- `backend/tests/mpesa.test.js`, against a fake Daraja: phone formats, Kenya-time timestamps, rounding, settings rules, the prompt body and password, callback and query paths, wrong secret, wrong amount, unconfirmed callback, cancelled prompt, owner checks, paying twice, stock running out.

## Before taking real money
- Sandbox first: create an app on developer.safaricom.co.ke, set `MPESA_CONSUMER_KEY` and `MPESA_CONSUMER_SECRET`, keep the test shortcode and passkey from `.env.example`, set `MPESA_CALLBACK_URL` to the store's public https address and a random `MPESA_CALLBACK_SECRET`, then pay a test order from a sandbox number.
- Going live needs a Paybill or Till from Safaricom and their production keys (`MPESA_ENV=production`).
- When Safaricom answers a status check with "The transaction is still under processing" (result code 4999 in the sandbox), the prompt stays waiting. It used to be shown as failed.
- The store asks Safaricom about a prompt at most every 20 seconds (it was 5, and the sandbox turned checks away with HTTP 429). After a refused or failed check it waits a minute, or as long as Safaricom's Retry-After says, up to five minutes.

# E3b: Request a product (branch `e3b-requests`)

Goal: the heart of Duka Ya Majuu. A buyer sees something abroad, pastes the link, gets one all-in price, and pays for it like any order.

## How it works
- "Request a product" in the navbar (signed-in buyers; it sends others to sign in first). The buyer pastes the link, adds size, colour or model, and a quantity from 1 to 20. A buyer can have 20 open requests at most.
- The shop gets a Telegram alert. Admin > Requests lists them, newest first, filtered by status.
- The admin gives a price: price per item landed in Kenya, delivery to the buyer, a note (for example how long it takes) and how many days the price holds (7 by default, 1 to 60). The total is items plus delivery, in the store currency. No tax is added on top, so the price the buyer sees is the price they pay.
- The buyer sees "Price ready" (a count also shows next to the navbar link) and can accept it: address, payment method, "Accept and place order". That creates a normal order at exactly the quoted price, paid by M-Pesa, PayPal or WhatsApp and bank transfer, and shown on the order like any other.
- One quote makes one order: the request is claimed before the order is created. The buyer can't accept an expired price; the admin can price it again.
- The admin can decline with a reason the buyer sees, and the buyer can cancel while the request is still open.
- The shop never copies pictures from other sites: request lines on orders use a plain "From abroad" picture.
- A shop that doesn't want this switches it off in Admin > Settings (or `PRODUCT_REQUESTS=false`).

## Tests
- `backend/tests/requests.test.js`: link and quantity checks, who can see what, quote maths, accepting (method, address, only the buyer, only once), expired prices, cancel and decline, paying the order by M-Pesa, switching the feature off.
- Playwright at 390 and 1280 px: buyer asks, admin prices it, buyer accepts, pays by M-Pesa against the fake Daraja. Screens 18 to 21 in `docs/e2a-screens`.

# E3c: Delivery areas and order tracking (branch `e3c-delivery`)

Goal: buyers know what delivery costs where they live, how long it takes, and where their order is.

## How it works
- Admin > Settings > Delivery areas: one line per town or area, as `Nairobi, 200, 1-2` (name, fee, days after payment). Also `DELIVERY_ZONES` in `.env`. With no areas set, the single shipping price applies as before.
- At checkout the buyer picks their area; the fee and days show in the order summary. Free delivery above the threshold still applies. The order keeps the area it was priced with.
- Once paid, the admin moves the order through Being prepared, On the way, Arrived in the country, Out for delivery and Delivered, forward only, with an optional note for the buyer and an expected date. Mark As Delivered records the last step too.
- The buyer's order page shows the steps, the notes and the expected date (the shop's date, or the area's days counted from payment). My orders and Admin > Orders have a status column.

## Tests
- `backend/tests/delivery.test.js`: area rules, pricing by area, free delivery, orders keeping their area, status steps (paid only, forward only, admin only), notes and dates.
- Playwright at 390 and 1280 px: screens 22 to 24 in `docs/e2a-screens`.

# E3d: Emails to buyers (branch `e3d-emails`)

Goal: buyers hear from the shop without the shop writing to each one.

## What buyers get
- Order placed: the items, delivery, total, how to pay (with the shop's instructions for WhatsApp or bank transfer) and how long delivery takes.
- Payment received: the amount and method (with the M-Pesa receipt code), and what happens next.
- Each delivery step, with the shop's note and expected date. A change of date alone sends nothing.
- Request priced (the all-in price and how long it holds) and request declined (with the reason).
- Each email has a plain-text part and links back to the order or request. Replies go to the store's contact email.

## How it works
- Sent through an email API over HTTPS (Resend or Brevo), with no new package. Emails go out after the response, so a slow or failing provider never holds up or breaks an order.
- Off until `EMAIL_PROVIDER`, `EMAIL_API_KEY` and `EMAIL_FROM` are set. Admin > Settings says whether emails are on.

## Before turning it on
- Make a Resend or Brevo account, add the store's domain (for example dukayamajuu.com) and add the DNS records they give you, so mail isn't marked as spam.
- Set the three `EMAIL_` values and `PUBLIC_URL` on the server, then place a test order with your own email.

## Tests
- `backend/tests/emails.test.js`, against a fake email API: setup rules, each email and its content, HTML escaping, Brevo's request shape, emails off, a failing provider.

# E2b: Redesign, warm market with night mode (branch `e2b-redesign`)

Goal: a store people enjoy spending time in, on phones first.

## The look
- Day ("warm market"): cream background, white cards, deep green buttons, burnt-orange accents. Headings in Fraunces, text in DM Sans.
- Night: near-black background, lime accents. Headings in Space Grotesk, text in Inter.
- Rounded corners (10 to 24 px), soft shadows, pill buttons, more space between sections. Fonts are bundled with the site (no Google Fonts request).
- The old Bootswatch theme and the carousel are gone. Bootstrap 5.3 stays underneath, with its variables pointed at the theme's colours, so every page (admin included) takes the new look.

## What changed on the pages
- Header: sticky, with a rounded search bar, "Request a product", a cart button with a count, and the night mode button. On phones the search sits under the header and the cart and night mode buttons stay in view.
- Home: a headline block with the top-rated product, four short promises (each true for the store's settings), product cards with a quick add button, a "Can't find it?" tile, and "How it works".
- Product page: big picture, price, a buy box with stock, delivery days and how to pay, then the description and reviews.
- Footer: dark, with the store's links and contact icons.
- Forms sit in a panel; checkout steps are pills; admin tables sit in a card with small column titles.

## Night mode
- The moon button switches to night; the sun switches back. The choice is saved in the buyer's browser and applied before the page draws, so there is no flash of the day look.
- The store's own button and navbar colours (Admin > Settings) apply to the day look; night keeps its palette so text stays readable.

## New setting
- Admin > Settings > Home headline, second line and text. Empty uses "Shop the world. / Delivered to your door." `.env`: `STORE_HERO_TITLE`, `STORE_HERO_HIGHLIGHT`, `STORE_HERO_TEXT`.

## Tests
- Backend: the headline setting (saved, shown, cleared, length checked).
- Playwright at 390 and 1280 px: all earlier flows on the new look, plus night mode (switch, remembered after reload, back to day). Screens 1 to 27 in `docs/e2a-screens`; 25 to 27 are night mode.

# Search and categories

## What changed
- Search looks at a product's name, brand, category and description (still literal: "1.7" means 1.7, not a pattern).
- `GET /api/products/categories`: the published categories, most products first, each with a count and a picture from its best-rated product. "Sample category" and empty ones are left out.
- `GET /api/products?category=Electronics`: one category, any case, works together with `keyword`.
- Home page: a "Shop by category" row of tiles under the banner (scrolls sideways on phones). Each tile opens `/category/<name>`.
- A search with no match says so, offers "Ask us to find it" (opens the request form with "Looking for: <words>" filled in, through login if needed), and shows popular products.
- Admin product edit: the Category box offers the shop's existing categories, so spellings stay the same. A new one can still be typed.

## Tests
- Backend: `backend/tests/catalog.test.js` (search fields, literal search, drafts hidden, categories list, category filter).
- Playwright at 390 and 1280 px: tap a category tile, search by brand, search with no match through to the filled-in request form.

# Sorting, filters, similar items and search suggestions

## What changed
- Product lists (front page, search, category) have a bar with **Sort by** (Featured, Newest, Price low to high, Price high to low, Top rated), a **price range** (in the shop's currency) and **In stock only**. Choices live in the address (`?sort=&min=&max=&stock=1`), stay on while paging, and "Clear filters" removes them. A filter with no match says so, with a link to clear it.
- `GET /api/products` takes `sort`, `minPrice`, `maxPrice` and `inStock=1`. In stock counts physical products with stock, plus digital, service and external ones, which keep none. Unknown sorts and bad numbers are ignored.
- Product page: **You may also like**, up to 4 products from the same category (best rated), filled from the shop's best rated. The breadcrumb links the product's category. `GET /api/products/:id/similar` (a draft's list is hidden from shoppers like the draft).
- Search box: after two letters it lists up to 6 matching products with picture and price (names that start with the words first) and a "See all results" line. Arrow keys and Enter work; Escape closes it. `GET /api/products/suggest?q=`.
- While a list reloads, the old results stay in view, dimmed.

## Tests
- Backend: `backend/tests/browsing.test.js` (sorts, price range, in stock, combined filters, similar items, suggestions).
- Playwright at 390 and 1280 px: sort a category, apply a price range, in stock only, similar items on a product page, pick a suggestion with the keyboard, search with Enter.

# Shoppers' requests reach the admin

## What was wrong
A shopper's request was saved and the Telegram alert went out, but an admin who already had the shop open kept seeing the list from when it first loaded. Only the admin's own request refreshed it, so it looked as if only admin requests arrived.

## What changed
- **Admin > Requests** fetches the list fresh each time it opens, when the browser tab comes back into focus, and every 30 seconds while it's open.
- Admins see **Requests to price** in the header, with the number waiting for a price, in place of "Request a product". The number is checked every minute, when the tab regains focus, and when the list opens. `GET /api/requests/count` (admins only) returns `{ waiting }`.
- An admin who opens `/request` gets a note pointing to Requests to price instead of the form. The API still accepts a request from an admin.

## Tests
- Backend: `backend/tests/requests.test.js` (the count: admins only, goes up with a request, down once it's priced).
- Playwright at 1280 px: an admin has the list open, a shopper asks from another browser, and the admin sees the request and the count without reloading.

# Millie drafts prices for requests

## What changed
- Each new request goes straight to Millie, the scout agent, at `SCOUT_WEBHOOK_URL`, signed with `SCOUT_WEBHOOK_SECRET`. No night batch. It carries the link, details, quantity and the shop's pricing rules, never the shopper's name or contact.
- Millie sends a draft to `PUT /api/scout/requests/:id/draft` with `SCOUT_API_KEY`: the price per item abroad (USD or the shop's currency) and the weight. The store works out the price from **Admin > Settings > Requests**: delivery per kg, minimum delivery, markup %, and the USD rate. It can also say a request can't be priced.
- You get a Telegram message with the draft. The request page shows Millie's find and fills in the price form; you change anything and press Send price. The list marks "Draft ready" or "Can't get it". "Ask Millie again" resends a request.
- Shoppers never see drafts or the pricing rules.
- Off until all three SCOUT_ values are set. Details for Millie's side: `docs/millie-scout.md`.

## Tests
- Backend: `backend/tests/scout.test.js` (signed call without buyer details, resend when Millie doesn't answer, key check, price maths, minimum fee, shop-currency prices, can't-price, only while waiting, missing USD rate, settings hidden from visitors).
- Playwright at 1280 px: rules in Settings, a shopper asks, Millie drafts, the list shows "Draft ready", the admin changes delivery and sends, the shopper sees the price.

# Easier paying

## What changed
- **Your requests** has a button on each row: **View and pay** when a price is ready, **View order** once it's ordered, otherwise **View**.
- **WhatsApp or bank transfer** orders show numbered steps: the order number with a **Copy** button, the amount to pay with your instructions, **Open WhatsApp** (the message carries the order number, total and items; **Email us** if no WhatsApp number is set), and **I've sent the payment** with an optional reference. The status reads "Waiting for your payment", then "Payment sent: waiting for the shop to confirm". You get a Telegram message, and the admin view of the order shows what the buyer wrote. Only an admin still marks it paid.
- Unpaid orders have **Change payment method** for any other method the shop takes. The total never changes. It waits while an M-Pesa prompt is open or a PayPal capture is running. An M-Pesa prompt paid after a switch still pays the order. `PUT /api/orders/:id/payment-method`, `POST /api/orders/:id/payment-sent` (owner only).
- **PayPal or card** shows at checkout only once `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET` and an exchange rate are set; Settings says when they're missing. Card payments come through PayPal's "Debit or Credit Card" button.
- Settings shows what the exchange rate means ("A KES 1000 order asks PayPal for USD 7.72") and warns when it looks wrong for the currency, e.g. the dirham's 3.6725 on a shilling shop.

## Tests
- Backend: `backend/tests/api.test.js` (payment sent: owner only, transfer orders only, one ping; change method: owner only, available methods only, same total, not once paid; PayPal hidden without keys).
- Playwright: View and pay from the list, View order after paying, copy the order number, Open WhatsApp link, switch to PayPal and back, I've sent the payment, the admin sees it.

# Admin dashboard

An admin isn't shopping, so their front page (`/`) is now a dashboard:
sales today and over the last 7 days (with a bar chart), requests waiting
for a price (with Millie's drafts), payments buyers say they've sent,
paid orders waiting to ship, products running low, and the latest orders.
"See the shop as a buyer" (`/?shop=1`) shows the shop window. Any filter on
the front page shows the shop too, and the Admin menu has a Dashboard link.

The numbers come from `GET /api/dashboard` (admins only). Sales count paid
orders in the shop's own currency, by the day they were paid. The page
refreshes every minute and when the tab gets focus. No buyer emails or
addresses are sent to it.

# Screenshots with a request

On the request form, a shopper can add up to 3 screenshots of their choices on the shop's page (colour, size and so on), as well as writing details. Each must be a jpg, png or webp under 5 MB, and the server checks the file's first bytes, not only its name.

The pictures are kept in the private folder (`PRIVATE_UPLOAD_DIR/requests`), never in the public uploads folder. Only the shopper who asked and the shop's admins can open them, at `/api/requests/<id>/screenshots/<n>`. Millie gets their links in her webhook and fetches them with her key. The request page shows them to the shopper and the admin, the admin list and dashboard show a camera with the count, and the Telegram ping says how many came. If the request fails (bad link, too many open requests), its pictures are deleted.

# Millie on the laptop

Millie's own side now ships with the store, in `scout/`. `npm run scout` starts her (and `npm run dev` starts her with the store). She listens on this computer only, checks the store's signature on each request, reads the price and weight from the shop's page, and sends the draft back with her key. Pages she can't price come back as "Price by hand" with the reason. Setup is in `docs/millie-scout.md`.

# Help and policy pages

Footer column "Help" and the pages at `/info/how-it-works`, `/info/delivery`, `/info/returns`, `/info/terms` and `/info/privacy`. The text lives in `frontend/src/content/infoPages.jsx` and takes the store name, contact links, delivery areas and payment methods from Admin > Settings. The shop's own promises (hours to report a problem, days to return, days to refund) are the `POLICY` numbers at the top of that file. The register form and Place Order link to the terms. These are a plain starting point, not legal advice: read them before launch and have them checked if you can.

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

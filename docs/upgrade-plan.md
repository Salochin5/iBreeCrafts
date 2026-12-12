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

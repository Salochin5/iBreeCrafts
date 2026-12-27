import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCREENS = path.resolve(
 path.dirname(fileURLToPath(import.meta.url)),
 "../../docs/e2a-screens"
);

// Stands in for https://www.paypal.com/sdk/js: renders a placeholder button
// so the smoke test stops at the PayPal step without calling PayPal.
const PAYPAL_STUB = `
window.paypal = {
 version: "5-e2e-stub",
 Buttons(options) {
  window.__paypalButtonsOptions = options;
  return {
   isEligible: () => true,
   render(container) {
    const el = typeof container === "string" ? document.querySelector(container) : container;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-warning w-100";
    button.textContent = "PayPal (test stub)";
    button.setAttribute("data-testid", "paypal-button");
    el.appendChild(button);
    return Promise.resolve();
   },
   close: () => Promise.resolve(),
   updateProps: () => Promise.resolve(),
  };
 },
};
`;

const ORIGIN = "http://localhost:5055";
const money = (n, currency = "AED") =>
 `${currency} ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Fails the test on any console error or failed request (checked at the end).
const watch = (page) => {
 const consoleErrors = [];
 page.on("console", (msg) => {
  if (msg.type() === "error") consoleErrors.push(msg.text());
 });
 page.on("pageerror", (err) => consoleErrors.push(String(err)));
 // Any failed API or asset request (named here, so a failure says which).
 const badResponses = [];
 page.on("response", (res) => {
  if (res.status() >= 400) badResponses.push(`${res.status()} ${res.request().method()} ${res.url()}`);
 });
 return () => {
  expect(badResponses, `failed requests:\n${badResponses.join("\n")}`).toEqual([]);
  expect(consoleErrors, `console errors:\n${consoleErrors.join("\n")}`).toEqual([]);
 };
};

const signIn = async (page, email) => {
 await page.getByLabel("Email Address").fill(email);
 await page.getByLabel("Password").fill("123456");
 await page.getByRole("button", { name: "SIGN IN" }).click();
};

// Opens the collapsed navbar on narrow screens.
const openNav = async (page) => {
 const toggle = page.getByRole("button", { name: "Toggle navigation" });
 if (await toggle.isVisible()) await toggle.click();
};

const logout = async (page, name) => {
 await openNav(page);
 await page.getByRole("button", { name }).click();
 await page.getByRole("button", { name: "Logout" }).click();
 await expect(page).toHaveURL(/\/login$/);
};

test("shop smoke: home, product, cart, shipping, place order, admin", async ({
 page,
 context,
 request,
}, testInfo) => {
 const width = testInfo.project.name;
 // From the top, so the sticky header sits where a visitor sees it.
 const shot = async (name) => {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(SCREENS, `${width}-${name}.png`), fullPage: true });
 };
 const check = watch(page);

 let paypalSdkRequests = 0;
 await page.route(/^https:\/\/www\.(sandbox\.)?paypal\.com\/sdk\/js/, (route) => {
  paypalSdkRequests++;
  return route.fulfill({ contentType: "application/javascript", body: PAYPAL_STUB });
 });

 // ---- Home ----
 await page.goto("/");
 // Name and currency come from the store settings (.env here).
 await expect(page).toHaveTitle("Demo Store");
 await expect(page.getByRole("heading", { name: "Latest Products" })).toBeVisible();
 // The demo set: 6 physical, 1 digital, 1 service, 1 external. Offeet's
 // five unpublished drafts are not shown.
 const cards = page.locator(".card");
 await expect(cards).toHaveCount(9);
 await expect(cards.first()).toContainText("AED");
 // The opening block: headline and the top-rated product.
 await expect(page.locator(".hero h1")).toBeVisible();
 await expect(page.locator(".hero-pic img")).toBeVisible();
 // The store's name above the headline, and its brands under the buttons.
 await expect(page.getByTestId("hero-name")).toContainText("Demo Store");
 const brandRow = page.getByTestId("hero-brands");
 await expect(brandRow.locator(".brand-pill")).toHaveCount(6);
 await expect(brandRow.getByRole("link", { name: "Apple" })).toHaveAttribute("href", "/search/Apple");
 await page.waitForLoadState("networkidle");
 await shot("1-home");

 // ---- Product ----
 const firstCard = cards.first();
 const productName = (await firstCard.locator(".card-title").innerText()).trim();
 await firstCard.locator(".card-title").click();
 await expect(page.getByRole("heading", { name: productName, level: 1 })).toBeVisible();
 await expect(page).toHaveTitle(`${productName} | Demo Store`);
 const productId = page.url().split("/product/")[1];
 const product = await (await request.get(`/api/products/${productId}`)).json();
 await page.getByLabel("Quantity").selectOption("2");
 await shot("2-product");

 // ---- Cart: the subtotal comes from the server's quote ----
 await page.getByRole("button", { name: "Add To Cart" }).click();
 await expect(page).toHaveURL(/\/cart$/);
 await expect(page.getByRole("heading", { name: "Subtotal (2) items" })).toBeVisible();
 const quote = await (
  await request.post("/api/orders/quote", {
   data: { orderItems: [{ product: productId, qty: 2 }] },
   headers: { Origin: ORIGIN },
  })
 ).json();
 expect(quote.itemsPrice).toBeCloseTo(product.price * 2, 2);
 expect(quote.currency).toBe("AED");
 // What PayPal will charge: AED total / 3.6725, rounded to cents.
 expect(quote.charge.currency).toBe("USD");
 expect(quote.charge.amount).toBe(Math.round((quote.totalPrice * 100) / 3.6725) / 100);
 await expect(page.getByTestId("cart-subtotal")).toHaveText(money(quote.itemsPrice));
 await shot("3-cart");

 // ---- Sign in (cookie), then shipping ----
 await page.getByRole("button", { name: "Proceed To Checkout" }).click();
 await expect(page).toHaveURL(/\/login\?redirect=shipping$/);
 await signIn(page, "john@example.com");
 await expect(page).toHaveURL(/\/shipping$/);

 const jwt = (await context.cookies()).find((c) => c.name === "jwt");
 expect(jwt, "login sets the jwt cookie").toBeTruthy();
 expect(jwt.httpOnly).toBe(true);
 expect(jwt.secure).toBe(true);
 expect(jwt.sameSite).toBe("Lax");
 // Nothing auth-related in localStorage, and page scripts cannot read the cookie.
 const storage = await page.evaluate(() => ({ ...localStorage }));
 for (const key of Object.keys(storage)) {
  expect(["cartItems", "shippingAddress", "contactDetails", "paymentMethod"]).toContain(key);
 }
 expect(JSON.stringify(storage)).not.toContain(jwt.value);
 expect(await page.evaluate(() => document.cookie)).not.toContain("jwt");

 await expect(page.getByRole("heading", { name: "Shipping" })).toBeVisible();
 await page.getByLabel("Address").fill("1 Market Street");
 await page.getByLabel("City").fill("Dubai");
 await page.getByLabel("Postal Code").fill("00000");
 await page.getByLabel("Country").fill("United Arab Emirates");
 await shot("4-shipping");
 await page.getByRole("button", { name: "Continue" }).click();

 // ---- Payment method, then place order: the totals are the server's ----
 await expect(page).toHaveURL(/\/payment$/);
 await page.getByLabel("PayPal or card").check();
 await page.getByRole("button", { name: "Continue" }).click();
 await expect(page).toHaveURL(/\/placeorder$/);
 await expect(page.getByTestId("total-price")).toHaveText(money(quote.totalPrice));
 await expect(page.getByTestId("items-price")).toHaveText(money(quote.itemsPrice));
 await expect(page.getByTestId("shipping-price")).toHaveText(money(quote.shippingPrice));
 await expect(page.getByTestId("tax-price")).toHaveText(money(quote.taxPrice));
 // Both currencies, AED first, then exactly what PayPal will charge.
 await expect(page.getByTestId("charge-total")).toHaveText(money(quote.charge.amount, "USD"));
 await shot("5-placeorder");

 await page.getByRole("button", { name: "Place Order" }).click();
 await expect(page).toHaveURL(/\/order\/[0-9a-f]{24}$/);
 await expect(page.getByTestId("total-price")).toHaveText(money(quote.totalPrice));
 await expect(page.getByTestId("charge-total")).toHaveText(money(quote.charge.amount, "USD"));
 // Stop at the PayPal button (its code loads only now).
 await expect(page.getByTestId("paypal-button")).toBeVisible();
 expect(paypalSdkRequests).toBe(1);
 expect(
  await page.evaluate(() => typeof window.__paypalButtonsOptions?.createOrder)
 ).toBe("function");
 await shot("6-order-paypal");

 // ---- Log out: the cookie is cleared ----
 await logout(page, "John Doe");
 expect((await context.cookies()).find((c) => c.name === "jwt")).toBeUndefined();
 await openNav(page);
 await expect(page.getByRole("link", { name: "Sign In" })).toBeVisible();

 // ---- Admin product list ----
 await page.goto("/admin/productlist");
 await expect(page).toHaveURL(/\/login\?redirect=admin%2Fproductlist$/);
 await signIn(page, "admin@example.com");
 await expect(page).toHaveURL(/\/admin\/productlist$/);
 await expect(page.getByRole("heading", { name: "PRODUCTS" })).toBeVisible();
 // Admins also see the drafts: 9 demo products + 5 Offeet drafts, 12 a page.
 await expect(page.locator("table tbody tr")).toHaveCount(12);
 await expect(page).toHaveTitle("Admin: Products | Demo Store");
 await page.waitForLoadState("networkidle");
 await shot("7-admin-productlist");
 await page.getByRole("link", { name: "2", exact: true }).click();
 await expect(page).toHaveURL(/\/admin\/productlist\/2$/);
 await expect(page.locator("table tbody tr")).toHaveCount(2);
 await expect(page.locator("table tbody tr", { hasText: "YouTube Thumbnail" })).toContainText("Draft");

 // ---- Admin settings (a lazily loaded screen) ----
 await page.goto("/admin/settings");
 await expect(page.getByLabel("Store name")).toHaveValue("Demo Store");
 await expect(page.getByLabel("Prices shown in")).toHaveValue("AED");
 await page.waitForLoadState("networkidle");
 await shot("8-admin-settings");

 // ---- The admin's front page is a dashboard, not the shop window ----
 await page.goto("/");
 await expect(page.getByRole("heading", { level: 1 })).toContainText(/Good|Working late/);
 await expect(page.locator(".hero")).toHaveCount(0);
 await expect(page.locator(".dash-tile")).toHaveCount(4);
 await expect(page.getByText("Sales today")).toBeVisible();
 await expect(page.getByRole("heading", { name: "Latest orders" })).toBeVisible();
 await page.waitForLoadState("networkidle");
 await shot("8b-admin-dashboard");
 await page.getByRole("link", { name: "See the shop as a buyer" }).click();
 await expect(page).toHaveURL(/\/\?shop=1$/);
 await expect(page.locator(".hero h1")).toBeVisible();

 check();
});

test("digital purchase paid by WhatsApp or bank transfer", async ({ page }, testInfo) => {
 const width = testInfo.project.name;
 // From the top, so the sticky header sits where a visitor sees it.
 const shot = async (name) => {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(SCREENS, `${width}-${name}.png`), fullPage: true });
 };
 const check = watch(page);
 let paypalSdkRequests = 0;
 await page.route(/^https:\/\/www\.(sandbox\.)?paypal\.com\/sdk\/js/, (route) => {
  paypalSdkRequests++;
  return route.fulfill({ contentType: "application/javascript", body: PAYPAL_STUB });
 });

 // ---- John buys the planner (digital: no quantity, no shipping) ----
 await page.goto("/");
 await page.getByText("[Demo] Printable Planner (download)").first().click();
 await expect(page.getByText("Instant download once paid")).toBeVisible();
 await expect(page.getByLabel("Quantity")).toHaveCount(0);
 await page.getByRole("button", { name: "Add To Cart" }).click();
 await page.getByRole("button", { name: "Proceed To Checkout" }).click();
 await signIn(page, "john@example.com");

 // Nothing ships: name, email and WhatsApp instead of an address.
 await expect(page).toHaveURL(/\/shipping$/);
 await expect(page.getByRole("heading", { name: "Your details" })).toBeVisible();
 await expect(page.getByLabel("Address")).toHaveCount(0);
 await expect(page.getByRole("textbox", { name: "Name" })).toHaveValue("John Doe");
 await expect(page.getByRole("textbox", { name: "Email" })).toHaveValue("john@example.com");
 await page.getByLabel("WhatsApp number").fill("+971501234567");
 await shot("9-details");
 await page.getByRole("button", { name: "Continue" }).click();

 await expect(page).toHaveURL(/\/payment$/);
 await page.getByLabel("WhatsApp or bank transfer").check();
 await shot("10-payment");
 await page.getByRole("button", { name: "Continue" }).click();
 await expect(page).toHaveURL(/\/placeorder$/);
 // AED 35 + 5% tax, no shipping row.
 await expect(page.getByTestId("total-price")).toHaveText(money(36.75));
 await expect(page.getByTestId("shipping-price")).toHaveCount(0);
 await page.getByRole("button", { name: "Place Order" }).click();

 // ---- Instructions and the WhatsApp link; no download yet ----
 await expect(page).toHaveURL(/\/order\/[0-9a-f]{24}$/);
 const orderUrl = new URL(page.url()).pathname;
 const orderId = orderUrl.split("/").pop();
 const instructions = page.getByTestId("manual-instructions");
 await expect(page.getByText("Waiting for your payment")).toBeVisible();
 await expect(instructions).toContainText("Message us on WhatsApp with your order number");
 await expect(instructions).toContainText(`Pay ${money(36.75)}`);
 await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
 await instructions.getByRole("button", { name: "Copy order number" }).click();
 await expect(instructions.getByRole("button", { name: "Copy order number" })).toContainText("Copied");
 expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(orderId);
 const wa = instructions.getByRole("button", { name: "Open WhatsApp" });
 await expect(wa).toHaveAttribute("href", new RegExp(`^https://wa\\.me/971500000000\\?text=.*${orderId}`));
 await shot("11-order-manual");

 // ---- Pay another way, then back ----
 // The PayPal code loads only once the buyer picks PayPal.
 expect(paypalSdkRequests).toBe(0);
 await page.getByRole("button", { name: "Change payment method" }).click();
 await page.getByRole("button", { name: "Pay with PayPal or card" }).click();
 await expect(page.getByTestId("paypal-checkout")).toBeVisible();
 await expect(page.getByTestId("manual-instructions")).toHaveCount(0);
 await page.getByRole("button", { name: "Change payment method" }).click();
 await page.getByRole("button", { name: "Pay with WhatsApp or bank transfer" }).click();
 await expect(instructions).toBeVisible();

 // ---- "I've sent the payment" ----
 await instructions.getByLabel(/Add the reference/).fill("Bank ref E2E-SENT");
 await instructions.getByRole("button", { name: "I've sent the payment" }).click();
 await expect(page.getByText("Payment sent: waiting for the shop to confirm")).toBeVisible();
 await expect(instructions).toContainText("We're checking your payment");
 await expect(page.getByText("Download available once paid")).toBeVisible();
 await expect(page.getByRole("button", { name: /Download/ })).toHaveCount(0);
 await expect(page.getByTestId("paypal-checkout")).toHaveCount(0);
 await expect(page.getByRole("button", { name: "Mark As Paid" })).toHaveCount(0);
 await shot("11b-order-payment-sent");
 await logout(page, "John Doe");

 // ---- The admin marks it paid, with a note ----
 await signIn(page, "admin@example.com");
 await page.goto(orderUrl);
 await expect(page.getByTestId("manual-instructions")).toHaveCount(0);
 await expect(page.getByText(/Buyer says paid:.*Bank ref E2E-SENT/)).toBeVisible();
 await page.getByLabel("Payment note (admin)").fill("Bank transfer ref E2E-1");
 await page.getByRole("button", { name: "Mark As Paid" }).click();
 await expect(page.getByText(/^Paid on/)).toBeVisible();
 await expect(page.getByText("Bank transfer ref E2E-1")).toBeVisible();
 // Not the buyer: no download for the admin either.
 await expect(page.getByRole("button", { name: /Download/ })).toHaveCount(0);
 await shot("12-order-marked-paid");
 await logout(page, "Admin User");

 // ---- John downloads the file ----
 await signIn(page, "john@example.com");
 await page.goto(orderUrl);
 await expect(page.getByText(/^Paid on/)).toBeVisible();
 await shot("13-order-download");
 const downloadPromise = page.waitForEvent("download");
 await page.getByRole("button", { name: "Download [Demo] Printable Planner (download)" }).click();
 const download = await downloadPromise;
 expect(download.suggestedFilename()).toBe("demo-download.txt");
 const body = fs.readFileSync(await download.path(), "utf8");
 expect(body).toContain("This is a demo download.");

 check();
});

test("Kenyan shop: prices in KES, another currency to browse, paid by M-Pesa", async ({ page }, testInfo) => {
 const width = testInfo.project.name;
 // From the top, so the sticky header sits where a visitor sees it.
 const shot = async (name) => {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(SCREENS, `${width}-${name}.png`), fullPage: true });
 };
 const check = watch(page);
 const admin = page.request;
 const headers = { Origin: ORIGIN };

 // The admin turns the demo store into a KES shop with M-Pesa.
 await admin.post("/api/users/login", { headers, data: { email: "admin@example.com", password: "123456" } });
 const before = await (await admin.get("/api/settings/admin")).json();
 const kes = await admin.put("/api/settings/admin", {
  headers,
  data: {
   storeName: "Duka Ya Majuu",
   displayCurrency: "KES",
   exchangeRate: null,
   paymentMethods: { paypal: false, manual: true, mpesa: true },
   viewCurrencies: [{ code: "USD", rate: 129.5 }],
  },
 });
 expect(kes.status(), await kes.text()).toBe(200);
 await admin.post("/api/users/logout", { headers });

 try {
  // ---- Browsing: KES, or roughly in USD ----
  await page.goto("/");
  await expect(page).toHaveTitle("Duka Ya Majuu");
  const planner = page.locator(".card", { hasText: "[Demo] Printable Planner (download)" });
  await expect(planner).toContainText("KES 35.00");
  await openNav(page);
  await page.getByLabel("Show prices in").selectOption("USD");
  await expect(planner).toContainText("≈ USD 0.27");
  await shot("14-browse-usd");
  await page.getByLabel("Show prices in").selectOption("KES");
  await expect(planner).toContainText("KES 35.00");

  // ---- Checkout with M-Pesa ----
  await planner.getByRole("link").first().click();
  await page.getByRole("button", { name: "Add To Cart" }).click();
  await page.getByRole("button", { name: "Proceed To Checkout" }).click();
  await signIn(page, "john@example.com");
  await expect(page).toHaveURL(/\/shipping$/);
  await page.getByLabel("WhatsApp number").fill("+254712345678");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/payment$/);
  await expect(page.getByLabel("PayPal or card")).toHaveCount(0);
  await page.getByLabel("M-Pesa").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/placeorder$/);
  // KES 35 + 5% tax = 36.75; M-Pesa takes whole shillings.
  await expect(page.getByTestId("total-price")).toHaveText(money(36.75, "KES"));
  await expect(page.getByTestId("mpesa-total")).toHaveText(money(37, "KES"));
  await shot("15-placeorder-mpesa");
  await page.getByRole("button", { name: "Place Order" }).click();

  // ---- The prompt, then paid ----
  await expect(page).toHaveURL(/\/order\/[0-9a-f]{24}$/);
  const pay = page.getByTestId("mpesa-checkout");
  await pay.getByLabel("Safaricom number").fill("0712 345 678");
  await shot("16-order-mpesa");
  await pay.getByRole("button", { name: "Pay KES 37.00" }).click();
  await expect(pay).toContainText("Check your phone (254712345678)");
  await expect(page.getByText(/^Paid on/)).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId("mpesa-checkout")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Download [Demo] Printable Planner (download)" })).toBeVisible();
  await shot("17-order-mpesa-paid");
  check();
 } finally {
  // Put the demo store back for the other tests.
  await admin.post("/api/users/login", { headers, data: { email: "admin@example.com", password: "123456" } });
  const { mpesaConfigured, ...restore } = before; // eslint-disable-line no-unused-vars
  const back = await admin.put("/api/settings/admin", { headers, data: restore });
  expect(back.status(), await back.text()).toBe(200);
  await admin.post("/api/users/logout", { headers });
 }
});

test("Request a product from abroad: buyer asks, shop prices it, buyer orders and pays", async ({ page }, testInfo) => {
 const width = testInfo.project.name;
 // From the top, so the sticky header sits where a visitor sees it.
 const shot = async (name) => {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(SCREENS, `${width}-${name}.png`), fullPage: true });
 };
 const check = watch(page);
 const admin = page.request;
 const headers = { Origin: ORIGIN };

 await admin.post("/api/users/login", { headers, data: { email: "admin@example.com", password: "123456" } });
 const before = await (await admin.get("/api/settings/admin")).json();
 const kes = await admin.put("/api/settings/admin", {
  headers,
  data: {
   storeName: "Duka Ya Majuu",
   displayCurrency: "KES",
   exchangeRate: null,
   paymentMethods: { paypal: false, manual: true, mpesa: true },
   productRequests: true,
  },
 });
 expect(kes.status(), await kes.text()).toBe(200);
 await admin.post("/api/users/logout", { headers });

 try {
  // ---- The buyer asks ----
  await page.goto("/login?redirect=request");
  await signIn(page, "john@example.com");
  await expect(page).toHaveURL(/\/request$/);
  await page.getByLabel("Link to the product").fill("https://www.amazon.com/dp/B0E2ETEST");
  await page.getByLabel("Size, colour, model or anything else").fill("Black, size 42");
  await page.getByLabel("How many").fill("2");
  // A screenshot of the choices on the shop's page.
  const shotFile = path.join(path.dirname(fileURLToPath(import.meta.url)), "../public/images/phone.jpg");
  await page.getByLabel("Screenshots of your choices (optional)").setInputFiles(shotFile);
  await expect(page.getByRole("img", { name: "Screenshot 1" })).toBeVisible();
  await shot("18-request-form");
  await page.getByRole("button", { name: "Ask for a price" }).click();
  await expect(page).toHaveURL(/\/request\/[0-9a-f]{24}$/);
  const requestUrl = page.url();
  await expect(page.getByTestId("request-status")).toHaveText("Waiting for a price");
  const buyerShot = page.getByTestId("request-screenshots").locator("img");
  await expect(buyerShot).toHaveCount(1);
  await expect.poll(() => buyerShot.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  await logout(page, "John Doe");

  // ---- The shop prices it ----
  await signIn(page, "admin@example.com");
  await openNav(page);
  await page.getByRole("button", { name: "Admin", exact: true }).click();
  await page.getByRole("link", { name: "Requests", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/requests$/);
  await page.getByRole("row", { name: /amazon\.com/ }).getByText("PRICE IT").first().click();
  await expect(page.getByTestId("request-screenshots").locator("img")).toHaveCount(1);
  await page.getByLabel("Price per item, landed (KES)").fill("4500");
  await page.getByLabel("Delivery to the buyer (KES)").fill("300");
  await page.getByLabel("Note for the buyer").fill("Arrives in about 2 weeks");
  await expect(page.getByText("Buyer pays: KES 9,300.00")).toBeVisible();
  await shot("19-request-admin-price");
  await page.getByRole("button", { name: "Send price" }).click();
  await expect(page.getByTestId("request-status")).toHaveText("Price ready");
  await logout(page, "Admin User");

  // ---- The buyer accepts and pays by M-Pesa ----
  await signIn(page, "john@example.com");
  await page.goto("/request");
  const mine = page.getByRole("row", { name: /amazon\.com/ }).first();
  await expect(mine.getByTestId("request-status")).toHaveText("Price ready");
  await mine.getByRole("link", { name: "View and pay" }).click();
  await expect(page).toHaveURL(requestUrl);
  await expect(page.getByTestId("request-total")).toHaveText(money(9300, "KES"));
  await page.getByLabel("Address").fill("Moi Avenue 1");
  await page.getByLabel("Town").fill("Nairobi");
  await page.getByLabel("Postal code").fill("00100");
  await page.getByLabel("M-Pesa").check();
  await shot("20-request-accept");
  await page.getByRole("button", { name: "Accept and place order" }).click();
  await expect(page).toHaveURL(/\/order\/[0-9a-f]{24}$/);
  await expect(page.getByTestId("total-price")).toHaveText(money(9300, "KES"));
  await expect(page.getByRole("link", { name: /Request from amazon\.com: Black, size 42/ })).toBeVisible();
  const pay = page.getByTestId("mpesa-checkout");
  await pay.getByLabel("Safaricom number").fill("0712345678");
  await pay.getByRole("button", { name: "Pay KES 9,300.00" }).click();
  await expect(page.getByText(/^Paid on/)).toBeVisible({ timeout: 15000 });
  await shot("21-request-order-paid");
  const orderUrl = page.url();

  await page.goto("/request");
  await page.getByRole("row", { name: /amazon\.com/ }).first().getByRole("link", { name: "View order" }).click();
  await expect(page).toHaveURL(orderUrl);
  await page.goto(requestUrl);
  await expect(page.getByTestId("request-status")).toHaveText("Ordered");
  check();
 } finally {
  await admin.post("/api/users/login", { headers, data: { email: "admin@example.com", password: "123456" } });
  const { mpesaConfigured, ...restore } = before; // eslint-disable-line no-unused-vars
  const back = await admin.put("/api/settings/admin", { headers, data: restore });
  expect(back.status(), await back.text()).toBe(200);
  await admin.post("/api/users/logout", { headers });
 }
});

test("A shopper's request reaches the admin's open page without a reload", async ({ browser }, testInfo) => {
 test.skip(testInfo.project.name !== "1280", "one width is enough for two browsers");
 const adminCtx = await browser.newContext();
 const shopCtx = await browser.newContext();
 const admin = await adminCtx.newPage();
 const shopper = await shopCtx.newPage();
 const headers = { Origin: ORIGIN };
 await admin.request.post("/api/users/login", { headers, data: { email: "admin@example.com", password: "123456" } });
 const before = await (await admin.request.get("/api/settings/admin")).json();
 await admin.request.put("/api/settings/admin", { headers, data: { productRequests: true } });
 try {
  await admin.goto("/admin/requests");
  await expect(admin.getByRole("heading", { name: "Requests" })).toBeVisible();
  // The admin's own link replaces "Request a product".
  const toPrice = admin.getByRole("link", { name: /Requests to price/ });
  await expect(toPrice).toBeVisible();
  await expect(admin.getByRole("banner").getByRole("link", { name: "Request a product" })).toHaveCount(0);
  const rows = admin.getByRole("row", { name: /ebay\.com/ });
  await expect(rows).toHaveCount(0);

  // A shopper asks from their own browser.
  await shopper.goto("/login?redirect=request");
  await signIn(shopper, "john@example.com");
  await shopper.getByLabel("Link to the product").fill("https://www.ebay.com/itm/E2ELIVE");
  await shopper.getByRole("button", { name: "Ask for a price" }).click();
  await expect(shopper).toHaveURL(/\/request\/[0-9a-f]{24}$/);

  // Coming back to the page shows it, with no reload.
  await admin.getByRole("button", { name: "Admin", exact: true }).click();
  await admin.getByRole("link", { name: "Orders", exact: true }).click();
  await admin.getByRole("button", { name: "Admin", exact: true }).click();
  await admin.getByRole("link", { name: "Requests", exact: true }).click();
  await expect(rows).toHaveCount(1);
  await expect(toPrice).toContainText(/\d/);

  // The admin's /request page points to the list instead of a form.
  await admin.goto("/request");
  await expect(admin.getByRole("button", { name: "Ask for a price" })).toHaveCount(0);
  await admin.getByRole("main").getByRole("link", { name: "Requests to price" }).click();
  await expect(admin).toHaveURL(/\/admin\/requests$/);
 } finally {
  const { mpesaConfigured, ...restore } = before; // eslint-disable-line no-unused-vars
  await admin.request.put("/api/settings/admin", { headers, data: restore });
  await adminCtx.close();
  await shopCtx.close();
 }
});

test("Millie drafts a price as soon as a shopper asks; the admin checks it and sends it", async ({ browser }, testInfo) => {
 test.skip(testInfo.project.name !== "1280", "one width is enough for two browsers");
 const adminCtx = await browser.newContext();
 const shopCtx = await browser.newContext();
 const admin = await adminCtx.newPage();
 const shopper = await shopCtx.newPage();
 const headers = { Origin: ORIGIN };
 await admin.request.post("/api/users/login", { headers, data: { email: "admin@example.com", password: "123456" } });
 const before = await (await admin.request.get("/api/settings/admin")).json();
 const set = await admin.request.put("/api/settings/admin", {
  headers,
  data: { productRequests: true, requestPricing: { perKg: 20, minFee: 15, markupPercent: 10, usdRate: 3.6725 } },
 });
 expect(set.status(), await set.text()).toBe(200);
 try {
  await admin.goto("/admin/settings");
  await expect(admin.getByTestId("scout-status")).toContainText("Millie gets each new request");
  await expect(admin.getByLabel("Markup on the item (%)")).toHaveValue("10");

  // The shopper asks.
  await shopCtx.request.post("/api/users/login", { headers, data: { email: "john@example.com", password: "123456" } });
  const asked = await shopCtx.request.post("/api/requests", {
   headers,
   data: { url: "https://www.amazon.com/dp/B0MILLIE1", qty: 1 },
  });
  expect(asked.status(), await asked.text()).toBe(201);
  const { _id: id } = await asked.json();

  // Millie finds it at USD 10 and 0.5 kg. 10 × 3.6725 + 10% = 40.40, rounded
  // up to 41; delivery 0.5 kg × 20 = 10, so the 15 minimum applies.
  const drafted = await shopper.request.put(`/api/scout/requests/${id}/draft`, {
   headers: { Authorization: "Bearer e2e-scout-key" },
   data: { price: 10, currency: "USD", weightKg: 0.5, title: "Desk lamp", note: "In stock, ships in 2 days" },
  });
  expect(drafted.status(), await drafted.text()).toBe(200);

  // The shopper still sees only "waiting".
  await shopper.goto(`/request/${id}`);
  await expect(shopper.getByTestId("request-status")).toHaveText("Waiting for a price");
  await expect(shopper.getByText("Desk lamp")).toHaveCount(0);

  await admin.goto("/admin/requests");
  const row = admin.getByRole("row", { name: /B0MILLIE1|amazon\.com/ }).filter({ has: admin.getByTestId("draft-badge") });
  await expect(row.getByTestId("draft-badge")).toHaveText("Draft ready");
  await expect(row).toContainText("AED 56.00 (draft)");

  await admin.goto(`/request/${id}`);
  const card = admin.getByTestId("scout-draft");
  await expect(card).toContainText("Millie's draft");
  await expect(card).toContainText("Desk lamp");
  await expect(admin.getByTestId("draft-total")).toHaveText(money(56));
  await expect(admin.getByLabel("Price per item, landed (AED)")).toHaveValue("41");
  await expect(admin.getByLabel("Delivery to the buyer (AED)")).toHaveValue("15");
  await admin.getByLabel("Delivery to the buyer (AED)").fill("20");
  await expect(admin.getByText("Buyer pays: AED 61.00")).toBeVisible();
  await admin.getByRole("button", { name: "Send price" }).click();
  await expect(admin.getByTestId("request-status")).toHaveText("Price ready");
  await expect(admin.getByTestId("scout-draft")).toHaveCount(0);

  await shopper.reload();
  await expect(shopper.getByTestId("request-total")).toHaveText(money(61));
 } finally {
  const { mpesaConfigured, emailConfigured, scoutConfigured, scoutName, ...restore } = before; // eslint-disable-line no-unused-vars
  await admin.request.put("/api/settings/admin", { headers, data: restore });
  await adminCtx.close();
  await shopCtx.close();
 }
});

test("Delivery areas and tracking: buyer picks a town, admin moves the order along", async ({ page }, testInfo) => {
 const width = testInfo.project.name;
 // From the top, so the sticky header sits where a visitor sees it.
 const shot = async (name) => {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(SCREENS, `${width}-${name}.png`), fullPage: true });
 };
 const check = watch(page);
 const admin = page.request;
 const headers = { Origin: ORIGIN };

 await admin.post("/api/users/login", { headers, data: { email: "admin@example.com", password: "123456" } });
 const before = await (await admin.get("/api/settings/admin")).json();
 const kes = await admin.put("/api/settings/admin", {
  headers,
  data: {
   storeName: "Duka Ya Majuu",
   displayCurrency: "KES",
   exchangeRate: null,
   paymentMethods: { paypal: false, manual: true, mpesa: true },
   deliveryZones: [
    { name: "Nairobi", fee: 200, minDays: 1, maxDays: 2 },
    { name: "Mombasa", fee: 450, minDays: 2, maxDays: 4 },
   ],
  },
 });
 expect(kes.status(), await kes.text()).toBe(200);
 await admin.post("/api/users/logout", { headers });

 try {
  const { products } = await (await admin.get("/api/products")).json();
  const item = products.find((p) => (p.type ?? "physical") === "physical" && p.countInStock > 0);
  const quote = await (
   await admin.post("/api/orders/quote", {
    headers,
    data: { orderItems: [{ product: item._id, qty: 1 }], deliveryZone: "Mombasa" },
   })
  ).json();
  expect(quote.shippingPrice).toBe(450);

  // ---- The buyer picks Mombasa at checkout ----
  await page.goto(`/product/${item._id}`);
  await page.getByRole("button", { name: "Add To Cart" }).click();
  await page.getByRole("button", { name: "Proceed To Checkout" }).click();
  await signIn(page, "john@example.com");
  await expect(page).toHaveURL(/\/shipping$/);
  await page.getByLabel("Delivery area").selectOption("Mombasa");
  await page.getByLabel("Address").fill("Nkrumah Road 5");
  await page.getByLabel("City").fill("Mombasa");
  await page.getByLabel("Postal Code").fill("80100");
  await page.getByLabel("Country").fill("Kenya");
  await shot("22-delivery-area");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("M-Pesa").check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/placeorder$/);
  await expect(page.getByTestId("shipping-price")).toHaveText(money(450, "KES"));
  await expect(page.getByTestId("total-price")).toHaveText(money(quote.totalPrice, "KES"));
  await expect(page.getByTestId("delivery-area")).toContainText("Mombasa (2-4 days)");
  await page.getByRole("button", { name: "Place Order" }).click();
  await expect(page).toHaveURL(/\/order\/[0-9a-f]{24}$/);
  const orderUrl = page.url();
  await expect(page.getByTestId("expected")).toHaveText("Arrives 2-4 days after payment");
  const pay = page.getByTestId("mpesa-checkout");
  await pay.getByLabel("Safaricom number").fill("0712345678");
  await pay.getByRole("button", { name: /^Pay KES/ }).click();
  await expect(page.getByText(/^Paid on/)).toBeVisible({ timeout: 15000 });
  await expect(page.getByTestId("expected")).toContainText("Expected between");
  await logout(page, "John Doe");

  // ---- The shop updates it ----
  await signIn(page, "admin@example.com");
  await page.goto(orderUrl);
  const form = page.getByTestId("status-form");
  await form.getByLabel("Where is it now?").selectOption("shipped");
  await form.getByLabel("Note for the buyer (optional)").fill("On the bus to Mombasa");
  await form.getByLabel("Expected by (optional)").fill("2026-12-30");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("order-tracking")).toContainText("On the bus to Mombasa");
  await shot("23-tracking-admin");
  await logout(page, "Admin User");

  // ---- The buyer sees where it is ----
  await signIn(page, "john@example.com");
  await page.goto(orderUrl);
  const tracking = page.getByTestId("order-tracking");
  await expect(tracking.locator("li[aria-current='step']")).toHaveText("On the way");
  await expect(page.getByTestId("expected")).toContainText("Expected by");
  await expect(tracking).toContainText("On the bus to Mombasa");
  await expect(page.getByTestId("status-form")).toHaveCount(0);
  await shot("24-tracking-buyer");
  check();
 } finally {
  await admin.post("/api/users/login", { headers, data: { email: "admin@example.com", password: "123456" } });
  const { mpesaConfigured, ...restore } = before; // eslint-disable-line no-unused-vars
  const back = await admin.put("/api/settings/admin", { headers, data: restore });
  expect(back.status(), await back.text()).toBe(200);
  await admin.post("/api/users/logout", { headers });
 }
});

test("Night mode: the button switches the look and the store remembers it", async ({ page }, testInfo) => {
 const width = testInfo.project.name;
 // From the top, so the sticky header sits where a visitor sees it.
 const shot = async (name) => {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(SCREENS, `${width}-${name}.png`), fullPage: true });
 };
 const check = watch(page);
 const html = page.locator("html");
 // The header has one button for phones and one for wider screens.
 const toggle = (name) => page.locator(".theme-toggle:visible").and(page.getByRole("button", { name }));

 await page.goto("/");
 await expect(page.locator(".hero h1")).toBeVisible();
 await expect(html).not.toHaveAttribute("data-theme", "night");
 await page.waitForLoadState("networkidle");
 await toggle("Switch to night mode").click();
 await expect(html).toHaveAttribute("data-theme", "night");
 await expect(html).toHaveAttribute("data-bs-theme", "dark");
 await expect(toggle("Switch to day mode")).toHaveAttribute("aria-pressed", "true");

 // Still night after a reload: the choice is kept in this browser.
 await page.reload();
 await expect(html).toHaveAttribute("data-theme", "night");
 await expect(page.locator("body")).toHaveCSS("background-color", "rgb(11, 14, 19)");
 await page.waitForLoadState("networkidle");
 await shot("25-night-home");

 await page.locator(".card .card-title").first().click();
 await expect(page.locator(".product-title")).toBeVisible();
 await page.waitForLoadState("networkidle");
 await shot("26-night-product");

 await page.goto("/login");
 await signIn(page, "admin@example.com");
 await expect(page).toHaveURL(/\/$/);
 await expect(page.locator(".dash-tile")).toHaveCount(4);
 await page.waitForLoadState("networkidle");
 await shot("27a-night-admin-dashboard");
 await page.goto("/admin/productlist");
 await expect(page.locator("table tbody tr").first()).toBeVisible();
 await shot("27-night-admin-products");
 await logout(page, "Admin User");

 // Back to day, and day stays after a reload.
 await toggle("Switch to day mode").click();
 await expect(html).not.toHaveAttribute("data-theme", "night");
 await page.reload();
 await expect(html).not.toHaveAttribute("data-theme", "night");
 await expect(page.locator("body")).toHaveCSS("background-color", "rgb(251, 246, 238)");
 check();
});

test("The + on a product card adds to the cart and keeps the buyer on the page", async ({ page }) => {
 const check = watch(page);
 await page.goto("/");
 const card = page.locator(".product-card").filter({ has: page.locator(".add-btn") }).first();
 const name = (await card.locator(".card-title").innerText()).trim();
 const plus = card.getByRole("button", { name: `Add ${name} to cart` });

 await plus.click();
 await expect(page).toHaveURL(/\/$/);
 await expect(card.getByRole("status")).toContainText("Added to cart");
 await expect(page.locator(".icon-btn .count:visible, .cart-pill .count:visible").first()).toHaveText("1");

 // A second press adds one more; the cart link takes the buyer there when they're ready.
 await plus.click();
 await expect(page.locator(".icon-btn .count:visible, .cart-pill .count:visible").first()).toHaveText("2");
 await card.getByRole("link", { name: "View cart" }).click();
 await expect(page).toHaveURL(/\/cart$/);
 await expect(page.getByRole("heading", { name: "Subtotal (2) items" })).toBeVisible();
 check();
});

test("Categories and search: a tile opens its category, and a search with no match offers a request", async ({ page }) => {
 const check = watch(page);
 const admin = page.request;
 const headers = { Origin: ORIGIN };
 await admin.post("/api/users/login", { headers, data: { email: "admin@example.com", password: "123456" } });
 const before = await (await admin.get("/api/settings/admin")).json();
 const on = await admin.put("/api/settings/admin", { headers, data: { productRequests: true } });
 expect(on.status(), await on.text()).toBe(200);
 await admin.post("/api/users/logout", { headers });

 try {
  // The tiles sit on the front page; one opens a page with only that category.
  await page.goto("/");
  const row = page.getByRole("navigation", { name: "Shop by category" });
  await row.getByRole("link", { name: /^Electronics/ }).click();
  await expect(page).toHaveURL(/\/category\/Electronics$/);
  await expect(page.getByRole("heading", { name: "Electronics", exact: true })).toBeVisible();
  const cards = page.locator(".product-card");
  await expect(cards.first()).toBeVisible();
  const total = await cards.count();
  expect(total).toBeGreaterThan(0);

  // Search looks at the brand too, not only the name.
  await page.goto("/search/Apple");
  await expect(page.locator(".product-card").first()).toBeVisible();

  // Nothing matches: the buyer gets a way to ask, with their words carried over.
  await page.goto("/search/zzqx%20blender");
  await expect(page.getByText('We don\'t stock "zzqx blender" yet.')).toBeVisible();
  await expect(page.getByRole("heading", { name: "Popular right now" })).toBeVisible();
  await page.getByRole("link", { name: "Ask us to find it" }).click();
  await expect(page).toHaveURL(/\/login\?redirect=/);
  await signIn(page, "john@example.com");
  await expect(page).toHaveURL(/\/request\?q=zzqx%20blender$/);
  await expect(page.getByLabel("Size, colour, model or anything else")).toHaveValue("Looking for: zzqx blender");
  check();
 } finally {
  await admin.post("/api/users/login", { headers, data: { email: "admin@example.com", password: "123456" } });
  const { mpesaConfigured, ...restore } = before; // eslint-disable-line no-unused-vars
  const back = await admin.put("/api/settings/admin", { headers, data: restore });
  expect(back.status(), await back.text()).toBe(200);
  await admin.post("/api/users/logout", { headers });
 }
});

test("Sorting, filters, similar items and suggestions while typing", async ({ page }) => {
 const check = watch(page);
 const prices = async () =>
  (await page.locator(".product-card .price").allInnerTexts()).map((t) => Number(t.replace(/[^\d.]/g, "")));

 // Sort a category by price, low to high, and the order follows.
 await page.goto("/category/Electronics");
 await page.getByLabel("Sort by").selectOption({ label: "Price: low to high" });
 await expect(page).toHaveURL(/\/category\/Electronics\?sort=price-asc$/);
 await expect(page.locator(".product-card").first()).toBeVisible();
 await expect(page.locator(".product-grid")).toHaveAttribute("aria-busy", "false");
 const sorted = await prices();
 expect(sorted.length).toBeGreaterThan(1);
 expect(sorted).toEqual([...sorted].sort((a, b) => a - b));

 // A price range keeps only prices inside it, and the sort stays on.
 const low = sorted[0];
 const high = sorted[1];
 await page.getByLabel(/Lowest price/).fill(String(low));
 await page.getByLabel(/Highest price/).fill(String(high));
 await page.getByRole("button", { name: "Apply" }).click();
 await expect(page).toHaveURL(new RegExp(`sort=price-asc&min=${low}&max=${high}`));
 await expect(page.getByRole("button", { name: "Clear filters" })).toBeVisible();
 const grid = page.locator(".product-grid");
 await expect(grid).toHaveAttribute("aria-busy", "false");
 await expect.poll(async () => (await prices()).every((p) => p >= low && p <= high)).toBe(true);

 // In stock only hides sold-out goods.
 await page.goto("/");
 await page.getByLabel("In stock only").click();
 await expect(page.getByLabel("In stock only")).toBeChecked();
 await expect(page).toHaveURL(/\?stock=1$/);
 await expect(page.locator(".product-card").first()).toBeVisible();
 await expect(page.locator(".product-grid")).toHaveAttribute("aria-busy", "false");
 await expect(page.getByText("Sold out")).toHaveCount(0);
 await page.getByRole("button", { name: "Clear filters" }).click();
 await expect(page).toHaveURL(/\/$/);

 // A product page suggests similar items, never the product itself.
 await page.locator(".product-card .card-title").first().click();
 await expect(page).toHaveURL(/\/product\/[0-9a-f]{24}$/);
 const here = page.url().split("/").pop();
 const also = page.getByRole("region", { name: "You may also like" });
 await expect(also.locator(".product-card").first()).toBeVisible();
 expect(await also.locator(`a[href$="/product/${here}"]`).count()).toBe(0);

 // Typing in the search box lists matching products; arrow down and Enter opens one.
 const box = page.getByRole("combobox", { name: "Search Products" }).filter({ visible: true });
 await box.fill("app");
 const list = page.getByRole("listbox", { name: "Suggestions" });
 await expect(list.getByRole("option").first()).toContainText(/apple|airpods|iphone/i);
 await expect(list.getByRole("option").last()).toHaveText('See all results for "app"');
 await box.press("ArrowDown");
 await box.press("Enter");
 await expect(page).toHaveURL(/\/product\/[0-9a-f]{24}$/);
 await expect(list).toHaveCount(0);

 // Enter with nothing picked still searches the words.
 await box.fill("logitech");
 await expect(list.getByRole("option").first()).toBeVisible();
 await box.press("Enter");
 await expect(page).toHaveURL(/\/search\/logitech$/);
 check();
});

test("Help pages: the footer opens how it works, delivery, returns, terms and privacy", async ({ page }, testInfo) => {
 const check = watch(page);
 const width = testInfo.project.use.viewport.width;
 await page.goto("/");
 const help = page.locator(".site-footer");
 await help.getByRole("link", { name: "How it works" }).click();
 await expect(page).toHaveURL(/\/info\/how-it-works$/);
 await expect(page.getByTestId("info-page").getByRole("heading", { level: 1 })).toHaveText("How it works");
 await page.screenshot({ path: path.join(SCREENS, `${width}-31-help-how-it-works.png`), fullPage: true });

 // Each page is one tap away from the others.
 const pages = [
  ["Delivery", /\/info\/delivery$/],
  ["Returns and refunds", /\/info\/returns$/],
  ["Terms of sale", /\/info\/terms$/],
  ["Privacy", /\/info\/privacy$/],
 ];
 for (const [name, url] of pages) {
  await page.locator(".info-nav").getByRole("link", { name }).click();
  await expect(page).toHaveURL(url);
  await expect(page.getByTestId("info-page").getByRole("heading", { level: 1 })).toHaveText(name);
 }
 await expect(page).toHaveTitle(/^Privacy \| /);
 await page.screenshot({ path: path.join(SCREENS, `${width}-31-help-privacy.png`), fullPage: true });

 // The register form points to the terms.
 await page.goto("/register");
 await page.locator(".form-note").getByRole("link", { name: "Terms of sale" }).click();
 await expect(page).toHaveURL(/\/info\/terms$/);

 // With the business that runs the shop set, Terms and Privacy name it.
 const admin = page.request;
 const headers = { Origin: ORIGIN };
 await admin.post("/api/users/login", { headers, data: { email: "admin@example.com", password: "123456" } });
 const named = await admin.put("/api/settings/admin", { headers, data: { businessName: "Offeet Innovations" } });
 expect(named.status(), await named.text()).toBe(200);
 try {
  await page.goto("/info/terms");
  await expect(page.locator(".info-page .lead")).toContainText("is run by Offeet Innovations");
  await page.goto("/info/privacy");
  await expect(page.getByRole("heading", { name: "Who we are" })).toBeVisible();
  await expect(page.getByTestId("info-page")).toContainText("is run by Offeet Innovations");
 } finally {
  await admin.put("/api/settings/admin", { headers, data: { businessName: "" } });
  await admin.post("/api/users/logout", { headers });
 }

 // An unknown page says so instead of showing a blank screen.
 await page.goto("/info/nothing-here");
 await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
 check();
});

test("A shared product link carries its photo, name and price for WhatsApp and others", async ({ page, request }) => {
 const check = watch(page);
 const list = await (await request.get("/api/products")).json();
 const product = list.products[0];

 // What a chat app reads: the raw page, before any script runs.
 const html = await (await request.get(`/product/${product._id}`)).text();
 const tag = (key) => new RegExp(`<meta property="${key}" content="([^"]*)"`).exec(html)?.[1];
 expect(tag("og:title")).toContain(" · ");
 expect(tag("og:image")).toMatch(/^https?:\/\//);
 expect(tag("og:url")).toMatch(new RegExp(`/product/${product._id}$`));

 // The page itself still opens as usual, with its own title.
 await page.goto(`/product/${product._id}`);
 await expect(page.getByRole("heading", { name: product.name })).toBeVisible();
 await expect(page).toHaveTitle(new RegExp(`^${product.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));

 // Search engines get a map of the shop.
 const sitemap = await (await request.get("/sitemap.xml")).text();
 expect(sitemap).toContain(`/product/${product._id}</loc>`);
 const robots = await (await request.get("/robots.txt")).text();
 expect(robots).toContain("Sitemap: ");
 check();
});

test("The logo shows in the header and the footer, even before the settings load", async ({ page }) => {
 const check = watch(page);
 const admin = page.request;
 const headers = { Origin: ORIGIN };
 await admin.post("/api/users/login", { headers, data: { email: "admin@example.com", password: "123456" } });
 const picture = fs.readFileSync(path.resolve(SCREENS, "../../backend/data/sample-images/nike-air-force-1.webp"));
 const upload = await admin.post("/api/upload", {
  headers,
  multipart: { image: { name: "logo.webp", mimeType: "image/webp", buffer: picture } },
 });
 expect(upload.status(), await upload.text()).toBe(200);
 const logoUrl = await upload.text();
 const saved = await admin.put("/api/settings/admin", { headers, data: { logoUrl } });
 expect(saved.status(), await saved.text()).toBe(200);
 await admin.post("/api/users/logout", { headers });

 try {
  // Slow settings (as over a slow tunnel): the header already has the logo.
  let release;
  const held = new Promise((r) => (release = r));
  await page.route("**/api/settings", async (route) => {
   await held;
   await route.continue();
  });
  await page.goto("/");
  const headerLogo = page.locator("header img.logo");
  await expect(headerLogo).toBeVisible();
  await expect(headerLogo).toHaveAttribute("src", logoUrl);
  release();

  // The home page names the store above its headline, logo or not.
  await expect(page.getByTestId("hero-name")).toContainText("Demo Store");

  const footerLogo = page.locator("footer img.logo");
  await expect(footerLogo).toBeVisible();
  await expect(footerLogo).toHaveAttribute("alt", "Demo Store");
  for (const logo of [headerLogo, footerLogo]) {
   expect(await logo.evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
  }
 } finally {
  await admin.post("/api/users/login", { headers, data: { email: "admin@example.com", password: "123456" } });
  await admin.put("/api/settings/admin", { headers, data: { logoUrl: "" } });
  await admin.post("/api/users/logout", { headers });
 }
 check();
});

test("A new buyer confirms their email with a code before the request form opens", async ({ page }, testInfo) => {
 const width = testInfo.project.name;
 const check = watch(page);
 const admin = page.request;
 const headers = { Origin: ORIGIN };
 await admin.post("/api/users/login", { headers, data: { email: "admin@example.com", password: "123456" } });
 const on = await admin.put("/api/settings/admin", { headers, data: { productRequests: true } });
 expect(on.status(), await on.text()).toBe(200);
 await admin.post("/api/users/logout", { headers });

 // This test server sends no email, so the page is told codes are on and the
 // code check is answered here; the server side is covered by the backend tests.
 let verified = false;
 const sent = [];
 await page.route("**/api/settings", async (route) => {
  const res = await route.fetch();
  await route.fulfill({ response: res, json: { ...(await res.json()), emailCodes: true } });
 });
 await page.route("**/api/users/session", async (route) => {
  const res = await route.fetch();
  const body = await res.json();
  await route.fulfill({
   response: res,
   json: body.user ? { user: { ...body.user, emailVerified: verified } } : body,
  });
 });
 await page.route("**/api/users/verify-email/send", (route) => {
  sent.push(Date.now());
  return route.fulfill({ json: { sent: true, email: "john@example.com" } });
 });
 await page.route("**/api/users/verify-email", (route) => {
  expect(route.request().postDataJSON()).toEqual({ code: "246810" });
  verified = true;
  return route.fulfill({
   json: { _id: "x", name: "John Doe", email: "john@example.com", isAdmin: false, emailVerified: true },
  });
 });

 try {
  await page.goto("/login?redirect=request");
  await signIn(page, "john@example.com");
  await expect(page).toHaveURL(/\/request$/);
  const box = page.getByTestId("verify-email");
  await expect(box).toContainText("Confirm your email");
  await expect(box).toContainText("john@example.com");
  await expect(page.getByLabel("Link to the product")).toHaveCount(0);

  await box.getByRole("button", { name: "Send a new code" }).click();
  await expect(box).toContainText("A new code is on its way");
  await expect(box.getByRole("button", { name: /Send a new code in \d+s/ })).toBeDisabled();
  expect(sent).toHaveLength(1);

  const confirm = box.getByRole("button", { name: "Confirm" });
  await expect(confirm).toBeDisabled();
  await page.getByLabel("Code from the email").fill("246810");
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: path.join(SCREENS, `${width}-18a-request-confirm-email.png`), fullPage: true });
  await confirm.click();

  await expect(page.getByLabel("Link to the product")).toBeVisible();
  await expect(page.getByTestId("verify-email")).toHaveCount(0);
 } finally {
  await page.unrouteAll({ behavior: "ignoreErrors" });
 }
 check();
});

test("The buyer's name menu has Profile, Orders and Logout, each on its own page", async ({ page }, testInfo) => {
 const width = testInfo.project.name;
 const check = watch(page);
 await page.goto("/login?redirect=profile");
 await signIn(page, "john@example.com");
 await expect(page).toHaveURL(/\/profile$/);
 await expect(page.getByRole("heading", { name: "Profile" })).toBeVisible();
 await expect(page.getByRole("heading", { name: "My orders" })).toHaveCount(0);

 await openNav(page);
 await page.getByRole("button", { name: "John Doe" }).click();
 const menu = page.locator(".dropdown-menu.show");
 await expect(menu.locator(".dropdown-item")).toHaveText(["Profile", "Orders", "Logout"]);
 // On a phone the menu opens inside the sliding navbar, so only the wide screen gets a picture.
 if (width === "1280") await page.screenshot({ path: path.join(SCREENS, `${width}-28-buyer-menu.png`) });
 await menu.getByRole("button", { name: "Orders" }).or(menu.getByRole("link", { name: "Orders" })).click();
 await expect(page).toHaveURL(/\/orders$/);
 await expect(page.getByRole("heading", { name: "My orders" })).toBeVisible();

 await logout(page, "John Doe");
 check();
});

test("Passwords: the forms stop a short one, and the profile asks for the current one", async ({ page }, testInfo) => {
 const check = watch(page);
 const sent = [];
 page.on("request", (req) => {
  if (["POST", "PUT"].includes(req.method()) && /\/api\/users(\/profile)?$/.test(req.url())) sent.push(req.method());
 });
 const tooShort = (label) => page.getByLabel(label, { exact: true }).evaluate((el) => el.validity.tooShort);

 await page.goto("/register?redirect=profile");
 await page.getByLabel("Name", { exact: true }).fill("Pat Buyer");
 await page.getByLabel("Email Address").fill(`pat-${testInfo.project.name}@example.com`);
 await page.getByLabel("Password", { exact: true }).fill("1234567");
 await page.getByLabel("Confirm Password").fill("1234567");
 await page.getByRole("button", { name: "Register" }).click();
 expect(await tooShort("Password")).toBe(true);
 expect(sent).toEqual([]);

 await page.getByLabel("Password", { exact: true }).fill("first-password");
 await page.getByLabel("Confirm Password").fill("first-password");
 await page.getByRole("button", { name: "Register" }).click();
 await expect(page).toHaveURL(/\/profile$/);
 expect(sent).toEqual(["POST"]);

 // Only a new email or password asks for the current password.
 const current = page.getByLabel("Current Password");
 await expect(page.getByLabel("New Password")).toBeVisible();
 await expect(current).toHaveCount(0);
 await page.getByLabel("Email Address").fill("other@example.com");
 await expect(current).toBeVisible();
 await page.getByLabel("Email Address").fill(`pat-${testInfo.project.name}@example.com`);
 await expect(current).toHaveCount(0);

 const update = page.getByRole("button", { name: "Update" });
 await page.getByLabel("New Password").fill("1234567");
 await page.getByLabel("Confirm Password").fill("1234567");
 await current.fill("first-password");
 await update.click();
 expect(await tooShort("New Password")).toBe(true);

 await page.getByLabel("New Password").fill("second-password");
 await page.getByLabel("Confirm Password").fill("second-password");
 await current.fill("");
 await update.click();
 expect(await current.evaluate((el) => el.validity.valueMissing)).toBe(true);
 expect(sent).toEqual(["POST"]);

 await current.fill("first-password");
 await update.click();
 await expect(page.getByText("Profile Updated")).toBeVisible();
 expect(sent).toEqual(["POST", "PUT"]);
 check();
});

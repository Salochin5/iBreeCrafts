import { test, expect } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCREENS = path.resolve(
 path.dirname(fileURLToPath(import.meta.url)),
 "../../docs/e1-screens"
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

const money = (n) => `$${n.toFixed(2)}`;

test("shop smoke: home, product, cart, shipping, place order, admin", async ({
 page,
 context,
 request,
}, testInfo) => {
 const width = testInfo.project.name;
 const shot = (name) =>
  page.screenshot({ path: path.join(SCREENS, `${width}-${name}.png`), fullPage: true });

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

 let paypalSdkRequests = 0;
 await page.route(/^https:\/\/www\.(sandbox\.)?paypal\.com\/sdk\/js/, (route) => {
  paypalSdkRequests++;
  return route.fulfill({ contentType: "application/javascript", body: PAYPAL_STUB });
 });

 // Opens the collapsed navbar on narrow screens.
 const openNav = async () => {
  const toggle = page.getByRole("button", { name: "Toggle navigation" });
  if (await toggle.isVisible()) await toggle.click();
 };

 // ---- Home ----
 await page.goto("/");
 await expect(page).toHaveTitle("Welcome to iBreeCrafts");
 await expect(page.getByRole("heading", { name: "Latest Products" })).toBeVisible();
 const cards = page.locator(".card");
 await expect(cards).toHaveCount(6);
 await expect(page.locator(".carousel")).toBeVisible();
 await page.waitForLoadState("networkidle");
 await shot("1-home");

 // ---- Product ----
 const firstCard = cards.first();
 const productName = (await firstCard.locator(".card-title").innerText()).trim();
 await firstCard.locator(".card-title").click();
 await expect(page.getByRole("heading", { name: productName, level: 2 })).toBeVisible();
 await expect(page).toHaveTitle(productName);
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
  })
 ).json();
 expect(quote.itemsPrice).toBeCloseTo(product.price * 2, 2);
 await expect(page.getByTestId("cart-subtotal")).toHaveText(money(quote.itemsPrice));
 await shot("3-cart");

 // ---- Sign in (cookie), then shipping ----
 await page.getByRole("button", { name: "Proceed To Checkout" }).click();
 await expect(page).toHaveURL(/\/login\?redirect=shipping$/);
 await page.getByLabel("Email Address").fill("john@example.com");
 await page.getByLabel("Password").fill("123456");
 await page.getByRole("button", { name: "SIGN IN" }).click();
 await expect(page).toHaveURL(/\/shipping$/);

 const jwt = (await context.cookies()).find((c) => c.name === "jwt");
 expect(jwt, "login sets the jwt cookie").toBeTruthy();
 expect(jwt.httpOnly).toBe(true);
 expect(jwt.secure).toBe(true);
 expect(jwt.sameSite).toBe("Lax");
 // Nothing auth-related in localStorage, and page scripts cannot read the cookie.
 const storage = await page.evaluate(() => ({ ...localStorage }));
 for (const key of Object.keys(storage)) {
  expect(["cartItems", "shippingAddress", "paymentMethod"]).toContain(key);
 }
 expect(JSON.stringify(storage)).not.toContain(jwt.value);
 expect(await page.evaluate(() => document.cookie)).not.toContain("jwt");

 await page.getByLabel("Address").fill("1 Bead Lane");
 await page.getByLabel("City").fill("Lagos");
 await page.getByLabel("Postal Code").fill("100001");
 await page.getByLabel("Country").fill("Nigeria");
 await shot("4-shipping");
 await page.getByRole("button", { name: "Continue" }).click();

 // ---- Payment method, then place order: the totals are the server's ----
 await expect(page).toHaveURL(/\/payment$/);
 await page.getByRole("button", { name: "Continue" }).click();
 await expect(page).toHaveURL(/\/placeorder$/);
 await expect(page.getByTestId("total-price")).toHaveText(money(quote.totalPrice));
 await expect(page.getByTestId("items-price")).toHaveText(money(quote.itemsPrice));
 await expect(page.getByTestId("shipping-price")).toHaveText(money(quote.shippingPrice));
 await expect(page.getByTestId("tax-price")).toHaveText(money(quote.taxPrice));
 await shot("5-placeorder");

 await page.getByRole("button", { name: "Place Order" }).click();
 await expect(page).toHaveURL(/\/order\/[0-9a-f]{24}$/);
 await expect(page.getByTestId("total-price")).toHaveText(money(quote.totalPrice));
 // Stop at the PayPal button.
 await expect(page.getByTestId("paypal-button")).toBeVisible();
 expect(paypalSdkRequests).toBe(1);
 expect(
  await page.evaluate(() => typeof window.__paypalButtonsOptions?.createOrder)
 ).toBe("function");
 await shot("6-order-paypal");

 // ---- Log out: the cookie is cleared ----
 await openNav();
 await page.getByRole("button", { name: "John Doe" }).click();
 await page.getByRole("button", { name: "Logout" }).click();
 await expect(page).toHaveURL(/\/login$/);
 expect((await context.cookies()).find((c) => c.name === "jwt")).toBeUndefined();
 await openNav();
 await expect(page.getByRole("link", { name: "Sign In" })).toBeVisible();

 // ---- Admin product list ----
 await page.goto("/admin/productlist");
 await expect(page).toHaveURL(/\/login\?redirect=admin%2Fproductlist$/);
 await page.getByLabel("Email Address").fill("admin@example.com");
 await page.getByLabel("Password").fill("123456");
 await page.getByRole("button", { name: "SIGN IN" }).click();
 await expect(page).toHaveURL(/\/admin\/productlist$/);
 await expect(page.getByRole("heading", { name: "PRODUCTS" })).toBeVisible();
 await expect(page.locator("table tbody tr")).toHaveCount(6);
 await expect(page).toHaveTitle("Products | iBreeCrafts Admin");
 await page.waitForLoadState("networkidle");
 await shot("7-admin-productlist");

 expect(badResponses, `failed requests:\n${badResponses.join("\n")}`).toEqual([]);
 expect(consoleErrors, `console errors:\n${consoleErrors.join("\n")}`).toEqual([]);
});

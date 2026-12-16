import { test } from "node:test";
import assert from "node:assert/strict";
import { formatMoney } from "../utils/money.js";
import { formatPrice } from "../../frontend/src/utils/format.js";

test("amounts show a comma for thousands and two decimals", () => {
 assert.equal(formatMoney(22300, "KES"), "KES 22,300.00");
 assert.equal(formatMoney(1234567.5, "KES"), "KES 1,234,567.50");
 assert.equal(formatMoney(950, "USD"), "USD 950.00");
 assert.equal(formatMoney(0.27), "0.27");
});

test("the shop shows prices the same way", () => {
 assert.equal(formatPrice(22300, "KES"), "KES 22,300.00");
 assert.equal(formatPrice(9300, "KES"), "KES 9,300.00");
 assert.equal(formatPrice(35, "KES"), "KES 35.00");
 assert.equal(formatPrice(null, "KES"), "");
});

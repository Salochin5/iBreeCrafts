import { createSelector, createSlice } from "@reduxjs/toolkit";

// Same localStorage keys as the old app, so existing carts survive.
const read = (key, fallback) => {
 try {
  const raw = localStorage.getItem(key);
  return raw ? JSON.parse(raw) : fallback;
 } catch {
  return fallback;
 }
};

export const saveCart = ({ cartItems, shippingAddress, paymentMethod }) => {
 localStorage.setItem("cartItems", JSON.stringify(cartItems));
 localStorage.setItem("shippingAddress", JSON.stringify(shippingAddress));
 if (paymentMethod) {
  localStorage.setItem("paymentMethod", JSON.stringify(paymentMethod));
 } else {
  localStorage.removeItem("paymentMethod");
 }
};

const cartSlice = createSlice({
 name: "cart",
 initialState: () => ({
  cartItems: read("cartItems", []),
  shippingAddress: read("shippingAddress", {}),
  paymentMethod: read("paymentMethod", null),
 }),
 reducers: {
  // item: { product, name, image, price, countInStock, qty }. The price is
  // only for display; totals always come from the server's quote.
  addToCart(state, { payload: item }) {
   const i = state.cartItems.findIndex((x) => x.product === item.product);
   if (i >= 0) state.cartItems[i] = item;
   else state.cartItems.push(item);
  },
  setCartQty(state, { payload: { product, qty } }) {
   const item = state.cartItems.find((x) => x.product === product);
   if (item) item.qty = qty;
  },
  removeFromCart(state, { payload: product }) {
   state.cartItems = state.cartItems.filter((x) => x.product !== product);
  },
  saveShippingAddress(state, { payload }) {
   state.shippingAddress = payload;
  },
  savePaymentMethod(state, { payload }) {
   state.paymentMethod = payload;
  },
  clearCartItems(state) {
   state.cartItems = [];
  },
 },
});

export const {
 addToCart,
 setCartQty,
 removeFromCart,
 saveShippingAddress,
 savePaymentMethod,
 clearCartItems,
} = cartSlice.actions;

// What the server needs to price or place an order.
export const selectOrderLines = createSelector(
 (state) => state.cart.cartItems,
 (items) => items.map(({ product, qty }) => ({ product, qty }))
);

export default cartSlice.reducer;

import { configureStore } from "@reduxjs/toolkit";
import { setupListeners } from "@reduxjs/toolkit/query";
import { apiSlice } from "./slices/apiSlice";
import cartReducer, { saveCart } from "./slices/cartSlice";

const store = configureStore({
 reducer: {
  [apiSlice.reducerPath]: apiSlice.reducer,
  cart: cartReducer,
 },
 middleware: (getDefault) => getDefault().concat(apiSlice.middleware),
});

setupListeners(store.dispatch);

// Keep the cart (not auth: that is an httpOnly cookie) across reloads.
let lastCart = store.getState().cart;
store.subscribe(() => {
 const { cart } = store.getState();
 if (cart !== lastCart) {
  lastCart = cart;
  saveCart(cart);
 }
});

export default store;

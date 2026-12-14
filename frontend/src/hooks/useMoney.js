import { useSyncExternalStore } from "react";
import useStore from "./useStore";
import { formatPrice } from "../utils/format";

// The currency a buyer picked to see prices in while browsing. Saved in this
// browser only. Display only: cart, checkout and orders stay in the shop's
// own currency.
const KEY = "viewCurrency";
const listeners = new Set();

const read = () => {
 try {
  return localStorage.getItem(KEY) || "";
 } catch {
  return "";
 }
};

export const setViewCurrency = (code) => {
 try {
  if (code) localStorage.setItem(KEY, code);
  else localStorage.removeItem(KEY);
 } catch {
  // private mode: the choice lasts for this page only
 }
 listeners.forEach((l) => l());
};

const subscribe = (listener) => {
 listeners.add(listener);
 const onStorage = (e) => e.key === KEY && listener();
 window.addEventListener("storage", onStorage);
 return () => {
  listeners.delete(listener);
  window.removeEventListener("storage", onStorage);
 };
};

/** Prices for browsing, in the buyer's chosen currency when there is one. */
export default function useMoney() {
 const { displayCurrency, viewCurrencies = [] } = useStore();
 const code = useSyncExternalStore(subscribe, read, () => "");
 const view = viewCurrencies.find((v) => v.code === code) ?? null;
 return {
  displayCurrency,
  view,
  choices: [displayCurrency, ...viewCurrencies.map((v) => v.code)].filter(Boolean),
  current: view?.code ?? displayCurrency,
  // e.g. "KES 1250.00", or "≈ USD 9.65" when the buyer picked USD.
  browsePrice: (amount) =>
   view
    ? `≈ ${formatPrice(Number(amount) / view.rate, view.code)}`
    : formatPrice(amount, displayCurrency),
 };
}

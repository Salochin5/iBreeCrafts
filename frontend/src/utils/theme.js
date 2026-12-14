// The day (warm market) and night looks. The choice is kept in the browser.
const KEY = "theme";
const listeners = new Set();

export const currentTheme = () =>
 document.documentElement.getAttribute("data-theme") === "night" ? "night" : "day";

export const setTheme = (theme) => {
 const root = document.documentElement;
 if (theme === "night") {
  root.setAttribute("data-theme", "night");
  root.setAttribute("data-bs-theme", "dark");
 } else {
  root.removeAttribute("data-theme");
  root.removeAttribute("data-bs-theme");
 }
 try {
  if (theme === "night") localStorage.setItem(KEY, "night");
  else localStorage.removeItem(KEY);
 } catch {
  // Storage blocked: the look still changes for this visit.
 }
 listeners.forEach((fn) => fn());
};

export const subscribeTheme = (fn) => {
 listeners.add(fn);
 return () => listeners.delete(fn);
};

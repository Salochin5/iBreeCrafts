// Applies the buyer's saved day or night look before the page draws, so it
// never flashes the wrong colours. Loaded from index.html.
try {
 if (localStorage.getItem("theme") === "night") {
  document.documentElement.setAttribute("data-theme", "night");
  document.documentElement.setAttribute("data-bs-theme", "dark");
 }
} catch {
 // Storage blocked: stay on the day look.
}

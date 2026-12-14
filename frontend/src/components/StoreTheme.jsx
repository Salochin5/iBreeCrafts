import useStore from "../hooks/useStore";

// The store's colours from settings, for the day look. Night mode keeps its
// own palette so text stays readable. The server only accepts #rrggbb, so the
// values are safe to place in CSS.
const HEX = /^#[0-9a-f]{6}$/i;

const rgb = (hex) =>
 [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(",");

// Light text on dark colours, dark text on light ones.
const isDark = (hex) => {
 const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
 return 0.299 * r + 0.587 * g + 0.114 * b < 150;
};

const StoreTheme = () => {
 const { colors } = useStore();
 const primary = HEX.test(colors?.primary ?? "") ? colors.primary : null;
 const navbar = HEX.test(colors?.navbar ?? "") ? colors.navbar : null;
 if (!primary && !navbar) return null;
 const vars = [
  primary &&
   `--brand:${primary};--brand-rgb:${rgb(primary)};--on-brand:${isDark(primary) ? "#fff" : "#1F2A24"}`,
  navbar &&
   `--nav-bg:rgba(${rgb(navbar)},.94);--nav-ink:${isDark(navbar) ? "#fff" : "#1F2A24"}` +
    (isDark(navbar) ? ";--nav-muted:rgba(255,255,255,.72);--nav-line:rgba(255,255,255,.16)" : ""),
 ]
  .filter(Boolean)
  .join(";");
 return <style>{`:root:not([data-theme="night"]){${vars}}`}</style>;
};

export default StoreTheme;

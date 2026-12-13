import useStore from "../hooks/useStore";

// The store's colours from settings. The server only accepts #rrggbb, so the
// values are safe to place in CSS.
const HEX = /^#[0-9a-f]{6}$/i;

const StoreTheme = () => {
 const { colors } = useStore();
 const primary = HEX.test(colors?.primary ?? "") ? colors.primary : null;
 const navbar = HEX.test(colors?.navbar ?? "") ? colors.navbar : null;
 if (!primary && !navbar) return null;
 const css = [
  navbar && `.navbar.bg-dark{background-color:${navbar}!important}`,
  primary &&
   `.btn-primary{background-color:${primary};border-color:${primary}}` +
    `.btn-primary:hover,.btn-primary:focus{filter:brightness(.92);background-color:${primary};border-color:${primary}}` +
    `.btn-outline-primary{color:${primary};border-color:${primary}}` +
    `a{color:${primary}}.page-item.active .page-link{background-color:${primary};border-color:${primary}}`,
 ]
  .filter(Boolean)
  .join("");
 return <style>{css}</style>;
};

export default StoreTheme;

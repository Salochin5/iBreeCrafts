import { useSyncExternalStore } from "react";
import { currentTheme, setTheme, subscribeTheme } from "../utils/theme";

// Switches between the day look and night mode.
const ThemeToggle = ({ className = "" }) => {
 const theme = useSyncExternalStore(subscribeTheme, currentTheme);
 const night = theme === "night";
 return (
  <button
   type='button'
   className={`theme-toggle ${className}`}
   aria-label={night ? "Switch to day mode" : "Switch to night mode"}
   title={night ? "Day mode" : "Night mode"}
   aria-pressed={night}
   onClick={() => setTheme(night ? "day" : "night")}
  >
   <i className={night ? "fas fa-sun" : "fas fa-moon"}></i>
  </button>
 );
};

export default ThemeToggle;

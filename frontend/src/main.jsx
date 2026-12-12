import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import { BrowserRouter } from "react-router";
import store from "./store";
import "@fontsource/nunito/400.css";
import "@fontsource/nunito/600.css";
import "@fontsource/nunito/700.css";
import "./bootstrap.min.css";
import "@fortawesome/fontawesome-free/css/all.min.css";
import "./index.css";
import App from "./App";

// Logins used to be kept in localStorage. They now live only in an httpOnly
// cookie, so drop any token an older version of the app left behind.
localStorage.removeItem("userInfo");

createRoot(document.getElementById("root")).render(
 <StrictMode>
  <Provider store={store}>
   <BrowserRouter>
    <App />
   </BrowserRouter>
  </Provider>
 </StrictMode>
);

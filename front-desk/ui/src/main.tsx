import { PhoneControllerPage, readPhoneControllerLink } from "@kumori/web-stream-ui";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "@kumori/ui";
import "./styles.css";
import { App } from "./App";
const phonePage = new URLSearchParams(window.location.search).get("controller") === "1";
const phoneLink = phonePage ? readPhoneControllerLink(true) : null;

createRoot(document.getElementById("root")!).render(
  <ThemeProvider>
    {phonePage ? <PhoneControllerPage link={phoneLink} relayed /> : <App />}
  </ThemeProvider>,
);

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ThemeProvider } from "@kumori/ui";
import "@kumori/ui/styles.css";
import "./styles.css";
import { App } from "./App";

try {
  const storedTheme = localStorage.getItem("kumori-theme");
  if (storedTheme === "dark") document.documentElement.dataset.theme = "dark";
} catch {
  /* Theme controls remain available when storage is restricted. */
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <App />
    </ThemeProvider>
  </StrictMode>,
);

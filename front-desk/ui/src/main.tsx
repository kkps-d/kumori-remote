import { createRoot } from "react-dom/client";
import { ThemeProvider } from "@kumori/ui";
import "./styles.css";
import { App } from "./App";
createRoot(document.getElementById("root")!).render(
  <ThemeProvider>
    <App />
  </ThemeProvider>,
);

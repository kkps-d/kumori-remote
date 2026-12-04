import { hydrateRoot, createRoot } from "react-dom/client";
import { getPage } from "./pages";
import "@kumori/ui/styles.css";
import "./styles.css";
import "./cloud-scene.css";

const root = document.getElementById("root")!;
const page = getPage(window.location.pathname);
const Page = page.component;
document.title = page.title;
document.querySelector('meta[name="description"]')?.setAttribute("content", page.description);
if (root.hasChildNodes() && root.querySelector("main")) {
  hydrateRoot(root, <Page />);
} else {
  createRoot(root).render(<Page />);
}

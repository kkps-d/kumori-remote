import { PhoneControllerPage, readPhoneControllerLink } from "./index"
import { StrictMode } from "react"
import { createRoot } from "react-dom/client"

import App from "@/App"
import { ThemeProvider, TooltipProvider } from "@kumori/ui"
import "./index.css"

const phonePage = new URLSearchParams(window.location.search).get("controller") === "1"
const phoneLink = phonePage ? readPhoneControllerLink(false) : null

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <TooltipProvider>
        {phonePage ? <PhoneControllerPage link={phoneLink} /> : <App />}
      </TooltipProvider>
    </ThemeProvider>
  </StrictMode>,
)

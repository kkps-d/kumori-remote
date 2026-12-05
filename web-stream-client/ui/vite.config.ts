import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    fs: {
      allow: [
        path.resolve(import.meta.dirname, ".."),
        path.resolve(import.meta.dirname, "../../web/packages/ui"),
        path.resolve(import.meta.dirname, "../../web/aesthetics"),
      ],
    },
  },
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "./src") },
    dedupe: ["react", "react-dom", "@base-ui/react", "lucide-react"],
  },
})

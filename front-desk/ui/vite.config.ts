import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5174,
    strictPort: true,
    fs: {
      allow: [
        path.resolve(import.meta.dirname, ".."),
        path.resolve(import.meta.dirname, "../../web"),
        path.resolve(import.meta.dirname, "../../web-stream-client"),
      ],
    },
    proxy: { "/api": "http://127.0.0.1:8080" },
  },
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "../../web-stream-client/ui/src") },
    dedupe: ["react", "react-dom", "@base-ui/react", "lucide-react"],
  },
});

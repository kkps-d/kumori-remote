import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
export default defineConfig({
  plugins: [react()],
  server: {
    fs: {
      allow: [
        path.resolve(import.meta.dirname, ".."),
        path.resolve(import.meta.dirname, "../../web"),
      ],
    },
    proxy: { "/api": "http://127.0.0.1:8090" },
  },
  resolve: { dedupe: ["react", "react-dom", "@base-ui/react", "lucide-react"] },
});

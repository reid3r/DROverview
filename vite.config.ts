import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// base "./" keeps the build portable (GitHub Pages subpath or any static host).
export default defineConfig({
  base: "./",
  plugins: [react()],
  worker: { format: "es" },
});
